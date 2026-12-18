import {
  cloneTrackEffects,
  createTrackEffects,
  secondsToTicks,
  snapshotEndTick,
  swingTickOffset,
  ticksToSeconds,
  type InstrumentRef,
  type MixerState,
  type PlaybackSnapshot,
  type Tick,
  type TrackEffects,
  type TrackId
} from "@iart/shared";
import { computeAudibility, TrackChannel } from "./channel.js";
import { createInstrument } from "./instruments.js";
import { createMasterChain, type MasterChain } from "./master.js";
import { DEFAULT_PRESET_ID } from "./presets.js";
import {
  BEAT_INSTRUMENT,
  BEAT_MIXER,
  BEAT_TRACK_ID,
  buildBeatEvents,
  loopLengthTicks,
  wrapLoopTick
} from "./beat.js";
import {
  buildPlaybackEvents,
  collectDueEvents,
  type PlaybackEvent
} from "./scheduler.js";
import type {
  AudioEngine,
  AudioEngineOptions,
  TrackMix
} from "./types.js";

const DEFAULTS = {
  lookaheadSeconds: 0.12,
  startDelaySeconds: 0.08,
  tickIntervalMs: 25,
  maxVoicesPerTrack: 32
} as const;

const DEFAULT_INSTRUMENT: InstrumentRef = {
  kind: "synth",
  preset: DEFAULT_PRESET_ID
};

/** Stable identity for "the same sound", used to detect stale channels. */
function instrumentKey(instrument: InstrumentRef): string {
  return `${instrument.kind}:${instrument.preset}`;
}

const DEFAULT_MIXER: MixerState = {
  volume: 0.8,
  pan: 0,
  muted: false,
  soloed: false
};

/**
 * Web Audio playback engine.
 *
 * - Positions are ticks; scheduling converts to AudioContext seconds.
 * - Notes are scheduled ahead of time (lookahead) instead of on a timer.
 * - `loadSnapshot` replaces the playback plan; snapshots are immutable, so
 *   edits made after a play request never leak into the current playback.
 */
export class WebAudioEngine implements AudioEngine {
  private readonly lookaheadSeconds: number;
  private readonly startDelaySeconds: number;
  private readonly tickIntervalMs: number;
  private readonly maxVoicesPerTrack: number;

  private ctx: AudioContext | null = null;
  private master: MasterChain | null = null;
  private snapshot: PlaybackSnapshot | null = null;
  private channels = new Map<TrackId, TrackChannel>();
  /** Instrument each live channel was built with (see `previewNote`). */
  private readonly channelInstruments = new Map<TrackId, InstrumentRef>();

  private events: PlaybackEvent[] = [];
  private cursor = 0;
  private startTick: Tick = 0;
  private startTime = 0;
  private endTick: Tick = 0;
  /** Loop length in ticks (v2.15); 0 = play once through `endTick`. */
  private loopLength = 0;
  private loopEvents: PlaybackEvent[] = [];
  /** Furthest loop-relative tick already scheduled (loop mode only). */
  private scheduledUntil = -1;
  private pausedTick: Tick = 0;
  private playing = false;
  private playRequest = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly pendingMixes = new Map<TrackId, TrackMix>();
  private readonly pendingEffects = new Map<TrackId, TrackEffects>();

  private readonly positionListeners = new Set<(tick: Tick) => void>();
  private readonly endedListeners = new Set<() => void>();

  constructor(options: AudioEngineOptions = {}) {
    this.lookaheadSeconds =
      options.lookaheadSeconds ?? DEFAULTS.lookaheadSeconds;
    this.startDelaySeconds =
      options.startDelaySeconds ?? DEFAULTS.startDelaySeconds;
    this.tickIntervalMs = options.tickIntervalMs ?? DEFAULTS.tickIntervalMs;
    this.maxVoicesPerTrack =
      options.maxVoicesPerTrack ?? DEFAULTS.maxVoicesPerTrack;
  }

  async unlock(): Promise<void> {
    const ctx = this.ensureContext();
    if (ctx.state !== "running") {
      await ctx.resume();
    }
  }

  loadSnapshot(snapshot: PlaybackSnapshot): void {
    this.stop();
    this.snapshot = snapshot;
    this.endTick = snapshotEndTick(snapshot);
    this.loopLength = loopLengthTicks(snapshot);
    this.events = [];
    this.loopEvents = [];
    this.cursor = 0;
    this.scheduledUntil = -1;
    this.pendingEffects.clear();
    if (this.ctx) {
      this.rebuildChannels();
    }
  }

  async play(fromTick: Tick = this.pausedTick): Promise<void> {
    if (!this.snapshot) {
      return;
    }
    this.hardStopVoices();
    const request = ++this.playRequest;

    const ctx = this.ensureContext();
    if (ctx.state !== "running") {
      await ctx.resume();
    }
    await this.whenChannelsReady();
    if (request !== this.playRequest) {
      return;
    }

    const start =
      this.loopLength > 0
        ? wrapLoopTick(Math.round(fromTick), this.loopLength)
        : this.clampTick(Math.round(fromTick));
    if (this.loopLength > 0) {
      this.loopEvents = this.buildLoopEvents();
      this.scheduledUntil = -1;
      this.events = [];
      this.cursor = 0;
    } else {
      this.events = this.mergeEvents(
        buildPlaybackEvents(this.snapshot, start),
        buildBeatEvents(this.snapshot, start, this.endTick)
      );
      this.cursor = 0;
    }
    this.startTick = start;
    this.pausedTick = start;
    this.startTime = ctx.currentTime + this.startDelaySeconds;
    this.playing = true;

    this.pump();
    if (this.playing) {
      this.startTimer();
    }
    this.emitPosition(this.getPositionTick());
  }

  pause(): void {
    this.playRequest += 1;
    if (!this.playing) {
      return;
    }
    this.pausedTick = this.getPositionTick();
    this.playing = false;
    this.stopTimer();
    this.hardStopVoices();
    this.emitPosition(this.pausedTick);
  }

  stop(): void {
    this.playRequest += 1;
    this.playing = false;
    this.stopTimer();
    this.hardStopVoices();
    this.pausedTick = 0;
    this.cursor = 0;
    this.emitPosition(0);
  }

  seek(tick: Tick): void {
    this.playRequest += 1;
    const target =
      this.loopLength > 0
        ? wrapLoopTick(Math.round(tick), this.loopLength)
        : this.clampTick(Math.round(tick));
    this.pausedTick = target;

    if (!this.playing) {
      this.emitPosition(target);
      return;
    }
    if (!this.snapshot || !this.ctx) {
      return;
    }

    this.hardStopVoices();
    if (this.loopLength > 0) {
      if (this.loopEvents.length === 0) {
        this.loopEvents = this.buildLoopEvents();
      }
      this.scheduledUntil = -1;
      this.events = [];
      this.cursor = 0;
    } else {
      this.events = this.mergeEvents(
        buildPlaybackEvents(this.snapshot, target),
        buildBeatEvents(this.snapshot, target, this.endTick)
      );
      this.cursor = 0;
    }
    this.startTick = target;
    this.startTime = this.ctx.currentTime + this.startDelaySeconds;
    this.pump();
    this.emitPosition(this.getPositionTick());
  }

  async setTrackInstrument(
    trackId: TrackId,
    instrument: InstrumentRef
  ): Promise<void> {
    if (!this.snapshot) {
      return;
    }
    const index = this.snapshot.tracks.findIndex(
      (track) => track.trackId === trackId
    );
    if (index < 0) {
      throw new Error(`unknown track: ${trackId}`);
    }

    const wasPlaying = this.playing;
    const at = this.getPositionTick();
    if (wasPlaying) {
      this.pause();
    } else {
      // Cancel a play request that is still loading the old instrument.
      this.playRequest += 1;
    }

    const nextTracks = this.snapshot.tracks.map((track, trackIndex) =>
      trackIndex === index
        ? { ...track, instrument: { ...instrument } }
        : track
    );
    this.snapshot = { ...this.snapshot, tracks: nextTracks };
    const track = nextTracks[index]!;

    if (!this.ctx || !this.master) {
      return;
    }

    const previous = this.channels.get(trackId);
    const mixer = previous
      ? { ...previous.getMix(), soloed: track.mixer.soloed }
      : track.mixer;
    const effects =
      this.pendingEffects.get(trackId) ??
      previous?.getEffects() ??
      track.effects;
    const ctx = this.ctx;
    const master = this.master.input;
    const channel = new TrackChannel(
      ctx,
      master,
      mixer,
      effects,
      (destination) =>
        createInstrument(
          ctx,
          destination,
          track.instrument,
          this.maxVoicesPerTrack
        )
    );

    previous?.instrument.allNotesOff(ctx.currentTime);
    previous?.dispose();
    this.channels.set(trackId, channel);
    this.channelInstruments.set(trackId, track.instrument);
    this.pendingEffects.delete(trackId);

    const pending = this.pendingMixes.get(trackId);
    if (pending) {
      channel.setMix(pending);
      this.pendingMixes.delete(trackId);
    }
    this.refreshAudibility();

    await channel.ready;
    if (wasPlaying) {
      await this.play(at);
    }
  }

  async previewNote(
    trackId: TrackId,
    pitch: number,
    velocity = 100,
    instrument?: InstrumentRef
  ): Promise<void> {
    const ctx = this.ensureContext();
    if (ctx.state !== "running") {
      await ctx.resume();
    }

    // Audition follows the track's current sound. A channel can be older than
    // the requested instrument when the sound changed before the engine ever
    // saw a play request (the workbench applies settings locally); rebuilding
    // it while stopped keeps the audition faithful. Never touches playback.
    if (instrument && !this.playing) {
      const stale = this.channels.get(trackId);
      const builtWith = this.channelInstruments.get(trackId);
      if (
        stale &&
        builtWith &&
        instrumentKey(builtWith) !== instrumentKey(instrument)
      ) {
        stale.instrument.allNotesOff(ctx.currentTime);
        stale.dispose();
        this.channels.delete(trackId);
        this.channelInstruments.delete(trackId);
      }
    }

    const channel = this.getChannel(trackId, instrument);
    if (!channel) {
      return;
    }
    await channel.ready;
    channel.instrument.noteOn(pitch, velocity, ctx.currentTime + 0.01, 0.4);
  }

  setTrackMix(trackId: TrackId, mix: TrackMix): void {
    const channel = this.getChannel(trackId);
    if (channel) {
      channel.setMix(mix);
      if (mix.muted !== undefined || mix.soloed !== undefined) {
        this.refreshAudibility();
      }
      return;
    }
    // AudioContext not created yet (no user gesture): remember the last frame.
    const previous = this.pendingMixes.get(trackId) ?? {};
    this.pendingMixes.set(trackId, { ...previous, ...mix });
  }

  setTrackMuted(trackId: TrackId, muted: boolean): void {
    this.setTrackMix(trackId, { muted });
  }

  setTrackSoloed(trackId: TrackId, soloed: boolean): void {
    this.setTrackMix(trackId, { soloed });
  }

  setTrackEffects(trackId: TrackId, effects: TrackEffects): void {
    if (!this.snapshot) {
      return;
    }
    const index = this.snapshot.tracks.findIndex(
      (track) => track.trackId === trackId
    );
    if (index < 0) {
      throw new Error(`unknown track: ${trackId}`);
    }

    const nextTracks = this.snapshot.tracks.map((track, trackIndex) =>
      trackIndex === index
        ? { ...track, effects: cloneTrackEffects(effects) }
        : track
    );
    this.snapshot = { ...this.snapshot, tracks: nextTracks };

    const channel = this.channels.get(trackId);
    if (channel) {
      channel.setEffects(effects);
      return;
    }
    if (!this.ctx) {
      this.pendingEffects.set(trackId, cloneTrackEffects(effects));
      return;
    }
    this.getChannel(trackId)?.setEffects(effects);
  }

  getPositionTick(): Tick {
    if (!this.playing || !this.ctx || !this.snapshot) {
      return this.pausedTick;
    }
    const elapsed = this.ctx.currentTime - this.startTime;
    if (elapsed <= 0) {
      return this.startTick;
    }
    const tick =
      this.startTick +
      secondsToTicks(elapsed, this.snapshot.bpm, this.snapshot.ppq);
    if (this.loopLength > 0) {
      return wrapLoopTick(tick, this.loopLength);
    }
    return Math.min(tick, this.endTick);
  }

  getSnapshot(): PlaybackSnapshot | null {
    return this.snapshot;
  }

  isPlaying(): boolean {
    return this.playing;
  }

  onPosition(listener: (tick: Tick) => void): () => void {
    this.positionListeners.add(listener);
    listener(this.getPositionTick());
    return () => {
      this.positionListeners.delete(listener);
    };
  }

  onEnded(listener: () => void): () => void {
    this.endedListeners.add(listener);
    return () => {
      this.endedListeners.delete(listener);
    };
  }

  async dispose(): Promise<void> {
    this.stop();
    this.stopTimer();
    for (const channel of this.channels.values()) {
      channel.dispose();
    }
    this.channels.clear();
    this.channelInstruments.clear();
    this.positionListeners.clear();
    this.endedListeners.clear();
    this.pendingMixes.clear();
    this.pendingEffects.clear();
    this.snapshot = null;
    this.events = [];
    this.loopEvents = [];
    this.loopLength = 0;
    this.scheduledUntil = -1;

    const ctx = this.ctx;
    this.master?.dispose();
    this.ctx = null;
    this.master = null;
    if (ctx && ctx.state !== "closed") {
      await ctx.close();
    }
  }

  private ensureContext(): AudioContext {
    if (this.ctx) {
      return this.ctx;
    }
    const Ctor =
      globalThis.AudioContext ??
      (globalThis as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctor) {
      throw new Error("Web Audio API is not available in this browser");
    }

    const ctx = new Ctor({ latencyHint: "interactive" });
    // v2.18: modal-16 inspired master chain (low-pass → saturation → room
    // reverb → tape wobble → compressor → gain → safety limiter).
    const master = createMasterChain(ctx, ctx.destination);

    this.ctx = ctx;
    this.master = master;
    this.rebuildChannels();
    return ctx;
  }

  private rebuildChannels(): void {
    const previous = new Map(this.channels);
    const previousInstruments = new Map(this.channelInstruments);
    this.channels.clear();
    this.channelInstruments.clear();

    if (!this.ctx || !this.master || !this.snapshot) {
      for (const channel of previous.values()) {
        channel.dispose();
      }
      return;
    }
    const ctx = this.ctx;
    const master = this.master.input;
    for (const track of this.snapshot.tracks) {
      const effects =
        this.pendingEffects.get(track.trackId) ?? track.effects;
      const existing = previous.get(track.trackId);
      const builtWith = previousInstruments.get(track.trackId);
      // Reuse a channel when the sound did not change: a new TrackChannel would
      // create a fresh sampler and re-parse its SF2 file, which is what made the
      // first note after every commit wait for megabytes of samples.
      if (
        existing &&
        builtWith &&
        instrumentKey(builtWith) === instrumentKey(track.instrument)
      ) {
        existing.setMix(track.mixer);
        existing.setEffects(effects);
        this.pendingEffects.delete(track.trackId);
        const pending = this.pendingMixes.get(track.trackId);
        if (pending) {
          existing.setMix(pending);
          this.pendingMixes.delete(track.trackId);
        }
        this.channels.set(track.trackId, existing);
        this.channelInstruments.set(track.trackId, track.instrument);
        previous.delete(track.trackId);
        continue;
      }
      if (existing) {
        existing.dispose();
        previous.delete(track.trackId);
      }
      const channel = new TrackChannel(
        ctx,
        master,
        track.mixer,
        effects,
        (destination) =>
          createInstrument(
            ctx,
            destination,
            track.instrument,
            this.maxVoicesPerTrack
          )
      );
      this.pendingEffects.delete(track.trackId);
      const pending = this.pendingMixes.get(track.trackId);
      if (pending) {
        channel.setMix(pending);
        this.pendingMixes.delete(track.trackId);
      }
      this.channels.set(track.trackId, channel);
      this.channelInstruments.set(track.trackId, track.instrument);
    }
    // v2.15: the auto beat is a synthetic drums channel, not a project track.
    if (this.snapshot.rhythm && this.snapshot.rhythm.style !== "none") {
      const existing = previous.get(BEAT_TRACK_ID);
      const builtWith = previousInstruments.get(BEAT_TRACK_ID);
      if (
        existing &&
        builtWith &&
        instrumentKey(builtWith) === instrumentKey(BEAT_INSTRUMENT)
      ) {
        existing.setMix(BEAT_MIXER);
        existing.setEffects(createTrackEffects());
        this.channels.set(BEAT_TRACK_ID, existing);
        this.channelInstruments.set(BEAT_TRACK_ID, BEAT_INSTRUMENT);
        previous.delete(BEAT_TRACK_ID);
      } else {
        if (existing) {
          existing.dispose();
          previous.delete(BEAT_TRACK_ID);
        }
        const channel = new TrackChannel(
          ctx,
          master,
          BEAT_MIXER,
          createTrackEffects(),
          (destination) =>
            createInstrument(
              ctx,
              destination,
              BEAT_INSTRUMENT,
              this.maxVoicesPerTrack
            )
        );
        this.channels.set(BEAT_TRACK_ID, channel);
        this.channelInstruments.set(BEAT_TRACK_ID, BEAT_INSTRUMENT);
      }
    }
    // Channels for tracks that left the snapshot (or were only auditioned).
    for (const channel of previous.values()) {
      channel.dispose();
    }
    this.refreshAudibility();
  }

  /**
   * Returns the track channel, creating it on demand. `instrument` is only
   * used when the channel is created: it lets `previewNote` audition a draft
   * track that is not part of the playback snapshot yet with its own sound.
   */
  private getChannel(
    trackId: TrackId,
    instrument?: InstrumentRef
  ): TrackChannel | null {
    const existing = this.channels.get(trackId);
    if (existing) {
      return existing;
    }
    if (!this.ctx || !this.master) {
      return null;
    }
    const track = this.snapshot?.tracks.find(
      (candidate) => candidate.trackId === trackId
    );
    const ctx = this.ctx;
    const master = this.master.input;
    const effects =
      this.pendingEffects.get(trackId) ??
      track?.effects ??
      createTrackEffects();
    const resolvedInstrument = instrument ?? track?.instrument ?? DEFAULT_INSTRUMENT;
    const channel = new TrackChannel(
      ctx,
      master,
      track?.mixer ?? DEFAULT_MIXER,
      effects,
      (destination) =>
        createInstrument(
          ctx,
          destination,
          resolvedInstrument,
          this.maxVoicesPerTrack
        )
    );
    this.pendingEffects.delete(trackId);
    const pending = this.pendingMixes.get(trackId);
    if (pending) {
      channel.setMix(pending);
      this.pendingMixes.delete(trackId);
    }
    this.channels.set(trackId, channel);
    this.channelInstruments.set(trackId, resolvedInstrument);
    this.refreshAudibility();
    return channel;
  }

  private pump = (): void => {
    if (!this.playing || !this.ctx || !this.snapshot) {
      return;
    }
    const now = this.ctx.currentTime;
    const { bpm, ppq } = this.snapshot;
    const horizonSeconds = Math.max(
      0,
      now + this.lookaheadSeconds - this.startTime
    );
    const horizonT = secondsToTicks(horizonSeconds, bpm, ppq);

    if (this.loopLength > 0) {
      // v2.15: loop mode repeats the first 4 or 8 bars forever until stopped.
      this.scheduleLoop(horizonT);
      this.emitPosition(this.getPositionTick());
      return;
    }

    const position = this.getPositionTick();
    if (now >= this.startTime && position >= this.endTick) {
      this.finish();
      return;
    }

    const horizonTick = this.startTick + horizonT;
    const { due, cursor } = collectDueEvents(
      this.events,
      this.cursor,
      horizonTick
    );
    this.cursor = cursor;

    for (const event of due) {
      this.scheduleEvent(event);
    }

    this.emitPosition(this.getPositionTick());
  };

  private scheduleEvent(event: PlaybackEvent): void {
    this.scheduleEventAt(event, event.startTick - this.startTick);
  }

  private scheduleEventAt(event: PlaybackEvent, offsetTicks: number): void {
    if (!this.ctx || !this.snapshot) {
      return;
    }
    const channel = this.channels.get(event.trackId);
    if (!channel) {
      return;
    }
    const { bpm, ppq } = this.snapshot;
    const now = this.ctx.currentTime;
    let startOffset = offsetTicks;
    // v2.18: global swing for note tracks (the beat channel already has its
    // own swing baked into the event ticks by buildBeatEvents).
    if (
      event.trackId !== BEAT_TRACK_ID &&
      this.snapshot.rhythm &&
      this.snapshot.rhythm.style !== "none"
    ) {
      startOffset += swingTickOffset(
        this.snapshot.rhythm.style,
        event.startTick,
        ppq,
        this.snapshot.rhythm.swing
      );
    }
    const eventTime = this.startTime + ticksToSeconds(startOffset, bpm, ppq);
    const eventEnd =
      eventTime + ticksToSeconds(event.durationTick, bpm, ppq);
    const when = Math.max(eventTime, now + 0.005);
    if (eventEnd <= when) {
      return;
    }
    channel.instrument.noteOn(
      event.pitch,
      event.velocity,
      when,
      eventEnd - when
    );
  }

  /** Schedules loop passes whose event offsets fall in (scheduledUntil, horizonT]. */
  private scheduleLoop(horizonT: number): void {
    if (
      !this.snapshot ||
      this.loopLength <= 0 ||
      horizonT <= this.scheduledUntil
    ) {
      return;
    }
    const length = this.loopLength;
    // Event offsets are `pass * length + event.startTick - startTick`; find the
    // first pass that can still contain an unscheduled offset.
    const firstPass = Math.max(
      0,
      Math.floor((this.scheduledUntil + this.startTick) / length)
    );
    for (let pass = firstPass; pass < firstPass + 64; pass += 1) {
      const base = pass * length - this.startTick;
      if (base > horizonT) {
        break;
      }
      for (const event of this.loopEvents) {
        const offset = base + event.startTick;
        if (offset > horizonT) {
          break;
        }
        if (offset <= this.scheduledUntil) {
          continue;
        }
        this.scheduleEventAt(event, offset);
      }
    }
    this.scheduledUntil = horizonT;
  }

  private buildLoopEvents(): PlaybackEvent[] {
    if (!this.snapshot || this.loopLength <= 0) {
      return [];
    }
    const length = this.loopLength;
    const trackEvents = buildPlaybackEvents(this.snapshot, 0)
      .filter((event) => event.startTick < length)
      .map((event) => ({
        ...event,
        durationTick: Math.max(
          1,
          Math.min(event.durationTick, length - event.startTick)
        )
      }));
    return this.mergeEvents(trackEvents, buildBeatEvents(this.snapshot, 0, length));
  }

  private mergeEvents(a: PlaybackEvent[], b: PlaybackEvent[]): PlaybackEvent[] {
    return [...a, ...b].sort((left, right) => {
      if (left.startTick !== right.startTick) {
        return left.startTick - right.startTick;
      }
      if (left.trackId !== right.trackId) {
        return left.trackId < right.trackId ? -1 : 1;
      }
      return left.pitch - right.pitch;
    });
  }

  private finish(): void {
    this.playing = false;
    this.stopTimer();
    this.hardStopVoices();
    this.pausedTick = 0;
    this.emitPosition(0);
    for (const listener of [...this.endedListeners]) {
      listener();
    }
  }

  private hardStopVoices(): void {
    if (!this.ctx) {
      return;
    }
    const now = this.ctx.currentTime;
    for (const channel of this.channels.values()) {
      channel.instrument.allNotesOff(now);
    }
  }

  private refreshAudibility(): void {
    const entries = [...this.channels.entries()];
    if (entries.length === 0) {
      return;
    }
    const flags = computeAudibility(
      entries.map(([, channel]) => channel.getMix())
    );
    entries.forEach(([, channel], index) => {
      channel.setAudible(flags[index]!);
    });
  }

  private async whenChannelsReady(): Promise<void> {
    const waits = [...this.channels.values()].map((channel) => channel.ready);
    if (waits.length > 0) {
      await Promise.all(waits);
    }
  }

  private emitPosition(tick: Tick): void {
    for (const listener of this.positionListeners) {
      listener(tick);
    }
  }

  private clampTick(tick: Tick): Tick {
    if (!Number.isFinite(tick)) {
      return 0;
    }
    return Math.max(0, Math.min(tick, this.endTick));
  }

  private startTimer(): void {
    this.stopTimer();
    this.timer = setInterval(this.pump, this.tickIntervalMs);
  }

  private stopTimer(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}

export function createAudioEngine(
  options: AudioEngineOptions = {}
): AudioEngine {
  return new WebAudioEngine(options);
}
