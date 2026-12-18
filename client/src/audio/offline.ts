import {
  createTrackEffects,
  snapshotEndTick,
  swingTickOffset,
  ticksToSeconds,
  type PlaybackSnapshot
} from "@iart/shared";
import { TrackChannel, computeAudibility } from "./channel.js";
import { createInstrument } from "./instruments.js";
import { createMasterChain } from "./master.js";
import {
  BEAT_INSTRUMENT,
  BEAT_MIXER,
  BEAT_TRACK_ID,
  buildBeatEvents,
  loopLengthTicks
} from "./beat.js";
import { buildPlaybackEvents } from "./scheduler.js";

export interface RenderSnapshotOptions {
  sampleRate?: number;
  numberOfChannels?: number;
  /** Defaults to the last clip end in the snapshot. */
  durationTick?: number;
  tailSeconds?: number;
}

/**
 * Renders a snapshot without real-time playback. Useful for export and for
 * deterministic tests: scheduling happens up front against an offline clock.
 */
export async function renderSnapshotToBuffer(
  snapshot: PlaybackSnapshot,
  options: RenderSnapshotOptions = {}
): Promise<AudioBuffer> {
  const sampleRate = options.sampleRate ?? 44100;
  const numberOfChannels = options.numberOfChannels ?? 2;
  // v2.15: a loop renders one pass of the loop (like "Save audio" on the site).
  const loopLength = loopLengthTicks(snapshot);
  const endTick =
    options.durationTick ?? (loopLength > 0 ? loopLength : snapshotEndTick(snapshot));
  const tailSeconds = options.tailSeconds ?? 1;
  const seconds =
    ticksToSeconds(endTick, snapshot.bpm, snapshot.ppq) + tailSeconds;

  if (!Number.isFinite(seconds) || seconds <= 0) {
    throw new RangeError("snapshot has no renderable duration");
  }

  const ctx = new OfflineAudioContext(
    numberOfChannels,
    Math.ceil(seconds * sampleRate),
    sampleRate
  );
  // v2.18: the same modal-16 inspired master chain as real-time playback.
  const master = createMasterChain(ctx, ctx.destination);
  const masterInput = master.input;

  const strips = new Map<string, TrackChannel>();
  for (const track of snapshot.tracks) {
    strips.set(
      track.trackId,
      new TrackChannel(
        ctx,
        masterInput,
        track.mixer,
        track.effects,
        (destination) =>
          createInstrument(ctx, destination, track.instrument)
      )
    );
  }
  if (snapshot.rhythm && snapshot.rhythm.style !== "none") {
    strips.set(
      BEAT_TRACK_ID,
      new TrackChannel(
        ctx,
        masterInput,
        BEAT_MIXER,
        createTrackEffects(),
        (destination) =>
          createInstrument(ctx, destination, BEAT_INSTRUMENT)
      )
    );
  }

  await Promise.all([...strips.values()].map((strip) => strip.ready));

  const stripList = [...strips.values()];
  const audibility = computeAudibility(
    stripList.map((strip) => strip.getMix())
  );
  stripList.forEach((strip, index) => {
    strip.setAudible(audibility[index]!);
  });

  const trackEvents = buildPlaybackEvents(snapshot, 0)
    .filter((event) => event.startTick < endTick)
    .map((event) => ({
      ...event,
      durationTick: Math.max(1, Math.min(event.durationTick, endTick - event.startTick))
    }));
  const beatEvents = buildBeatEvents(snapshot, 0, endTick);
  for (const event of [...trackEvents, ...beatEvents]) {
    const strip = strips.get(event.trackId);
    if (!strip) {
      continue;
    }
    // v2.18: note tracks follow the project's swing at playback time; the beat
    // channel's event ticks already include their swing.
    const swing =
      event.trackId === BEAT_TRACK_ID ||
      !snapshot.rhythm ||
      snapshot.rhythm.style === "none"
        ? 0
        : swingTickOffset(
            snapshot.rhythm.style,
            event.startTick,
            snapshot.ppq,
            snapshot.rhythm.swing
          );
    const when = ticksToSeconds(
      event.startTick + swing,
      snapshot.bpm,
      snapshot.ppq
    );
    const duration = ticksToSeconds(
      event.durationTick,
      snapshot.bpm,
      snapshot.ppq
    );
    strip.instrument.noteOn(event.pitch, event.velocity, when, duration);
  }

  const buffer = await ctx.startRendering();
  for (const strip of strips.values()) {
    strip.dispose();
  }
  master.dispose();
  return buffer;
}
