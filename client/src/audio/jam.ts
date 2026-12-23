/**
 * Live jam audio engine for the v3 "Modal 16" sequencer.
 *
 * Signal flow (matching modal-16, re-built with plain Web Audio nodes):
 *
 *   melody  instrument → level/mute → LP → chorus → reverb → delay → master
 *   chords  instrument → level/mute → LP → chorus ×2 → reverb → delay → master
 *   bass    instrument → level/mute → HP55 → LP → reverb → delay → master
 *   drums   5 × drum voice → level/mute → drum bus LP → delay → reverb → master
 *   master  low-pass → saturation → room → wobble → compressor → gain → limiter
 *
 * A 16-step look-ahead scheduler triggers the current `SequencerState` so the
 * UI can keep editing patterns/tempo/FX while the loop is running. This
 * module never creates an AudioContext until `unlock()`/`play()` is called
 * from a user gesture.
 */

import {
  DRUM_VELOCITY,
  SEQUENCER_DRUM_TRACKS,
  SEQUENCER_LP_RANGES,
  SEQUENCER_MELODIC_TRACKS,
  SEQUENCER_REVERB_SECONDS,
  SEQUENCER_STEPS,
  SEQUENCER_TRACKS,
  createSequencerState,
  jamDelaySeconds,
  jamNoteSeconds,
  jamStepSeconds,
  lpFrequency,
  type SequencerDrumTrackId,
  type SequencerMelodicTrackId,
  type SequencerPatterns,
  type SequencerState,
  type SequencerStep,
  type SequencerTrackId
} from "@iart/shared";
import {
  awaitAudioContextRunning,
  capReverbSecondsForMobile,
  createStereoPannerCompat,
  primeAudioContext,
  resumeAudioContext
} from "./audio-compat.js";
import { recoverLateStepClock } from "./jam-clock.js";
import { planSequencerPatternSync } from "./jam-patterns.js";
import type {
  JamAudioProbe,
  JamAudioState,
  JamEngine,
  JamLiveFx,
  JamSensorNoteProvider,
  JamStutterMode
} from "./jam-types.js";
import {
  createJamDrum,
  createJamInstrument,
  isJamPresetCovered
} from "./jam-voices.js";
import { createMasterChain, type MasterChain } from "./master.js";
import type { InstrumentAdapter } from "./types.js";

export type { JamEngine, JamStutterMode };

/* --------------------------------------------------------------- constants */

// 240 ms look-ahead absorbs main-thread stalls on mobile WebViews (React step
// highlights, GC, browser chrome); the late-clock recovery below skips missed
// steps instead of bursting them into the present.
const LOOKAHEAD_SECONDS = 0.24;
const SCHEDULER_INTERVAL_MS = 25;
const START_DELAY_SECONDS = 0.08;
const PARAM_SMOOTHING = 0.03;
const MAX_DELAY_SECONDS = 4;

/** Per-lane delay feedback (modal-16: .28 melody, .2 chords/bass, .18 drums). */
const DELAY_FEEDBACK: Record<SequencerMelodicTrackId | "drumBus", number> = {
  melody: 0.28,
  chords: 0.2,
  bass: 0.2,
  drumBus: 0.18
};

const REVERB_SECONDS_MAP = SEQUENCER_REVERB_SECONDS;

/* ----------------------------------------------------------------- helpers */

function clamp01(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(1, value));
}

function clampCutoff(value: number): number {
  if (!Number.isFinite(value)) {
    return 10;
  }
  return Math.max(10, Math.min(20000, value));
}

function clampDelayTime(value: number): number {
  if (!Number.isFinite(value)) {
    return 0.1;
  }
  return Math.max(0.01, Math.min(MAX_DELAY_SECONDS - 0.1, value));
}

function smoothParam(
  param: AudioParam,
  target: number,
  at: number,
  timeConstant = PARAM_SMOOTHING
): void {
  const safe = Number.isFinite(target) ? target : 0;
  param.setTargetAtTime(safe, at, timeConstant);
}

/* -------------------------------------------------------------- reverb IRs */

const reverbBufferCache = new WeakMap<BaseAudioContext, Map<number, AudioBuffer>>();

/** Deterministic decaying-noise impulse response, cached per context + length. */
function getReverbBuffer(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  // Phones get a shorter (still stereo) impulse so long convolutions such as
  // the 9 s chords reverb do not starve the mobile audio render thread.
  const safeSeconds = Math.max(
    0.1,
    Number.isFinite(seconds) ? capReverbSecondsForMobile(seconds) : 1
  );
  let bySeconds = reverbBufferCache.get(ctx);
  if (!bySeconds) {
    bySeconds = new Map<number, AudioBuffer>();
    reverbBufferCache.set(ctx, bySeconds);
  }
  const cached = bySeconds.get(safeSeconds);
  if (cached) {
    return cached;
  }
  const length = Math.max(1, Math.floor(ctx.sampleRate * safeSeconds));
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  let seed = (0x9e3779b9 ^ Math.floor(safeSeconds * 1000)) >>> 0;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };
  for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
    const data = buffer.getChannelData(channel);
    for (let index = 0; index < length; index += 1) {
      const decay = Math.pow(1 - index / length, 2.8);
      data[index] = (random() * 2 - 1) * decay * 0.6;
    }
  }
  bySeconds.set(safeSeconds, buffer);
  return buffer;
}

/* -------------------------------------------------------------- FX stages */

interface FxStage {
  readonly input: GainNode;
  readonly output: GainNode;
  setWet(wet: number, at: number): void;
}

interface DelayStage extends FxStage {
  setTime(seconds: number, at: number): void;
}

interface WetDryNodes {
  readonly input: GainNode;
  readonly output: GainNode;
  readonly dry: GainNode;
  readonly wetGain: GainNode;
}

/**
 * Parallel dry/wet scaffolding: input → dry → output, with a wet gain that
 * effects feed into and connect to `output`. `wet` is the wet share (0..1) so
 * dry is `1 - wet`, like a Tone.js effect's `wet` parameter.
 */
function createWetDry(
  ctx: BaseAudioContext,
  nodes: AudioNode[],
  wet: number
): WetDryNodes {
  const input = ctx.createGain();
  const output = ctx.createGain();
  const dry = ctx.createGain();
  const wetGain = ctx.createGain();
  const amount = clamp01(wet);
  dry.gain.value = 1 - amount;
  wetGain.gain.value = amount;
  input.connect(dry);
  dry.connect(output);
  nodes.push(input, output, dry, wetGain);
  return { input, output, dry, wetGain };
}

function updateWetDry(dry: GainNode, wetGain: GainNode, wet: number, at: number): void {
  const amount = clamp01(wet);
  smoothParam(wetGain.gain, amount, at);
  smoothParam(dry.gain, 1 - amount, at);
}

interface ChorusOptions {
  readonly rateHz: number;
  readonly baseDelaySeconds: number;
  readonly depth: number;
  readonly wet: number;
}

/**
 * Stereo chorus (Tone.Chorus, spread 180): two short delay lines whose delay
 * times are modulated 180° out of phase and panned hard left/right, so a mono
 * lane turns into a wide moving stereo signal.
 */
function createChorusStage(
  ctx: BaseAudioContext,
  nodes: AudioNode[],
  sources: AudioScheduledSourceNode[],
  options: ChorusOptions
): FxStage {
  const { input, output, dry, wetGain } = createWetDry(ctx, nodes, options.wet);

  const lfo = ctx.createOscillator();
  lfo.type = "sine";
  lfo.frequency.value = options.rateHz;
  lfo.start(0);
  sources.push(lfo);
  nodes.push(lfo);

  const modulation =
    options.baseDelaySeconds * 0.5 * clamp01(options.depth);

  for (const direction of [-1, 1] as const) {
    const delay = ctx.createDelay(0.05);
    delay.delayTime.value = options.baseDelaySeconds;
    const depthGain = ctx.createGain();
    depthGain.gain.value = direction * modulation;
    lfo.connect(depthGain);
    depthGain.connect(delay.delayTime);
    const panner = createStereoPannerCompat(ctx);
    panner.setPan(direction);
    input.connect(delay);
    delay.connect(panner.node);
    panner.node.connect(wetGain);
    nodes.push(delay, depthGain, panner.node);
  }
  wetGain.connect(output);

  return {
    input,
    output,
    setWet(wet: number, at: number): void {
      updateWetDry(dry, wetGain, wet, at);
    }
  };
}

function createReverbStage(
  ctx: BaseAudioContext,
  nodes: AudioNode[],
  seconds: number,
  wet: number
): FxStage {
  const { input, output, dry, wetGain } = createWetDry(ctx, nodes, wet);
  const convolver = ctx.createConvolver();
  convolver.buffer = getReverbBuffer(ctx, seconds);
  input.connect(convolver);
  convolver.connect(wetGain);
  wetGain.connect(output);
  nodes.push(convolver);
  return {
    input,
    output,
    setWet(nextWet: number, at: number): void {
      updateWetDry(dry, wetGain, nextWet, at);
    }
  };
}

interface DelayOptions {
  readonly timeSeconds: number;
  readonly feedback: number;
  readonly wet: number;
}

function createDelayStage(
  ctx: BaseAudioContext,
  nodes: AudioNode[],
  options: DelayOptions
): DelayStage {
  const { input, output, dry, wetGain } = createWetDry(ctx, nodes, options.wet);
  const delay = ctx.createDelay(MAX_DELAY_SECONDS);
  delay.delayTime.value = clampDelayTime(options.timeSeconds);
  const feedback = ctx.createGain();
  feedback.gain.value = clamp01(options.feedback);
  input.connect(delay);
  delay.connect(feedback);
  feedback.connect(delay);
  delay.connect(wetGain);
  wetGain.connect(output);
  nodes.push(delay, feedback);
  return {
    input,
    output,
    setWet(nextWet: number, at: number): void {
      updateWetDry(dry, wetGain, nextWet, at);
    },
    setTime(seconds: number, at: number): void {
      smoothParam(delay.delayTime, clampDelayTime(seconds), at, 0.05);
    }
  };
}

/* ------------------------------------------------------------------- graph */

interface MelodicLane {
  readonly layer: SequencerMelodicTrackId;
  readonly level: GainNode;
  readonly lowpass: BiquadFilterNode[];
  readonly chorus: FxStage[];
  readonly reverb: FxStage;
  readonly delay: DelayStage;
  instrument: InstrumentAdapter;
  preset: string;
}

interface DrumLane {
  readonly lane: SequencerDrumTrackId;
  readonly level: GainNode;
  readonly instrument: InstrumentAdapter;
}

interface DrumBus {
  readonly input: GainNode;
  readonly lowpass: BiquadFilterNode;
  readonly delay: DelayStage;
  readonly reverb: FxStage;
}

interface JamGraph {
  readonly ctx: AudioContext;
  readonly master: MasterChain;
  readonly nodes: AudioNode[];
  readonly sources: AudioScheduledSourceNode[];
  readonly melodic: Record<SequencerMelodicTrackId, MelodicLane>;
  readonly drums: Record<SequencerDrumTrackId, DrumLane>;
  readonly drumBus: DrumBus;
}

function buildDrumBus(
  ctx: AudioContext,
  nodes: AudioNode[],
  sources: AudioScheduledSourceNode[],
  state: SequencerState,
  masterInput: GainNode
): DrumBus {
  const input = ctx.createGain();
  const lowpass = ctx.createBiquadFilter();
  lowpass.type = "lowpass";
  lowpass.Q.value = 0.7;
  const range = SEQUENCER_LP_RANGES.drumBus;
  lowpass.frequency.value = clampCutoff(
    lpFrequency(state.drumBus.lpVal, range[0], range[1])
  );
  input.connect(lowpass);

  const delay = createDelayStage(ctx, nodes, {
    timeSeconds: jamDelaySeconds("drumBus", state.bpm),
    feedback: DELAY_FEEDBACK.drumBus,
    wet: state.drumBus.dlyVal / 100
  });
  lowpass.connect(delay.input);

  const reverb = createReverbStage(
    ctx,
    nodes,
    REVERB_SECONDS_MAP.drumBus,
    state.drumBus.revVal / 100
  );
  delay.output.connect(reverb.input);
  reverb.output.connect(masterInput);

  nodes.push(input, lowpass);
  return { input, lowpass, delay, reverb };
}

function buildDrumLane(
  ctx: AudioContext,
  lane: SequencerDrumTrackId,
  state: SequencerState,
  busInput: GainNode,
  nodes: AudioNode[]
): DrumLane {
  const track = state.tracks[lane];
  const level = ctx.createGain();
  level.gain.value = track.muted ? 0 : clamp01(track.level);
  level.connect(busInput);
  nodes.push(level);
  return {
    lane,
    level,
    instrument: createJamDrum(ctx, level, lane)
  };
}

function buildMelodicLane(
  ctx: AudioContext,
  nodes: AudioNode[],
  sources: AudioScheduledSourceNode[],
  layer: SequencerMelodicTrackId,
  state: SequencerState,
  preset: string,
  masterInput: GainNode
): MelodicLane {
  const track = state.tracks[layer];

  const level = ctx.createGain();
  level.gain.value = track.muted ? 0 : clamp01(track.level);
  nodes.push(level);

  let prev: AudioNode = level;

  // Modal-16 rolls off sub-bass below 55 Hz on the bass lane.
  if (layer === "bass") {
    const highpass = ctx.createBiquadFilter();
    highpass.type = "highpass";
    highpass.frequency.value = 55;
    highpass.Q.value = 0.7;
    prev.connect(highpass);
    nodes.push(highpass);
    prev = highpass;
  }

  const lowpass: BiquadFilterNode[] = [];
  // Melody used a 12 dB/oct filter in modal-16, chords and bass 24 dB/oct.
  const lowpassCount = layer === "melody" ? 1 : 2;
  const range = SEQUENCER_LP_RANGES[layer];
  const cutoff = clampCutoff(lpFrequency(track.lpVal, range[0], range[1]));
  for (let index = 0; index < lowpassCount; index += 1) {
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.Q.value = 0.7;
    filter.frequency.value = cutoff;
    prev.connect(filter);
    nodes.push(filter);
    lowpass.push(filter);
    prev = filter;
  }

  const instrument = createJamInstrument(ctx, level, layer, preset);

  const chorus: FxStage[] = [];
  if (layer === "melody") {
    const stage = createChorusStage(ctx, nodes, sources, {
      rateHz: 0.3,
      baseDelaySeconds: 0.0035,
      depth: 0.75,
      wet: track.spreadVal / 100
    });
    prev.connect(stage.input);
    prev = stage.output;
    chorus.push(stage);
  } else if (layer === "chords") {
    const spreadStage = createChorusStage(ctx, nodes, sources, {
      rateHz: 0.22,
      baseDelaySeconds: 0.004,
      depth: 0.85,
      wet: track.spreadVal / 100
    });
    const textureStage = createChorusStage(ctx, nodes, sources, {
      rateHz: 0.28,
      baseDelaySeconds: 0.006,
      depth: 0.55,
      wet: 0.5
    });
    prev.connect(spreadStage.input);
    spreadStage.output.connect(textureStage.input);
    prev = textureStage.output;
    chorus.push(spreadStage, textureStage);
  }

  const reverb = createReverbStage(
    ctx,
    nodes,
    REVERB_SECONDS_MAP[layer],
    track.revVal / 100
  );
  prev.connect(reverb.input);

  const delay = createDelayStage(ctx, nodes, {
    timeSeconds: jamDelaySeconds(layer, state.bpm),
    feedback: DELAY_FEEDBACK[layer],
    wet: track.dlyVal / 100
  });
  reverb.output.connect(delay.input);
  delay.output.connect(masterInput);

  return { layer, level, lowpass, chorus, reverb, delay, instrument, preset };
}

function buildGraph(
  ctx: AudioContext,
  master: MasterChain,
  state: SequencerState
): JamGraph {
  const nodes: AudioNode[] = [];
  const sources: AudioScheduledSourceNode[] = [];

  const drumBus = buildDrumBus(ctx, nodes, sources, state, master.input);

  const drums = {} as Record<SequencerDrumTrackId, DrumLane>;
  for (const lane of SEQUENCER_DRUM_TRACKS) {
    drums[lane] = buildDrumLane(ctx, lane, state, drumBus.input, nodes);
  }

  const melodic = {} as Record<SequencerMelodicTrackId, MelodicLane>;
  for (const layer of SEQUENCER_MELODIC_TRACKS) {
    melodic[layer] = buildMelodicLane(
      ctx,
      nodes,
      sources,
      layer,
      state,
      state.instruments[layer],
      master.input
    );
  }

  return { ctx, master, nodes, sources, melodic, drums, drumBus };
}

function applyStateToGraph(
  graph: JamGraph,
  state: SequencerState,
  liveFx: JamLiveFx | null = null
): void {
  const at = graph.ctx.currentTime;
  graph.master.setFx(liveFx ? { ...state.fx, ...liveFx } : state.fx);

  for (const layer of SEQUENCER_MELODIC_TRACKS) {
    const lane = graph.melodic[layer];
    const track = state.tracks[layer];

    smoothParam(lane.level.gain, track.muted ? 0 : clamp01(track.level), at, 0.02);

    const range = SEQUENCER_LP_RANGES[layer];
    const cutoff = clampCutoff(lpFrequency(track.lpVal, range[0], range[1]));
    for (const filter of lane.lowpass) {
      smoothParam(filter.frequency, cutoff, at, 0.05);
    }

    if (layer === "melody") {
      lane.chorus[0]?.setWet(track.spreadVal / 100, at);
    } else if (layer === "chords") {
      lane.chorus[0]?.setWet(track.spreadVal / 100, at);
    }

    lane.reverb.setWet(track.revVal / 100, at);
    lane.delay.setWet(track.dlyVal / 100, at);
    lane.delay.setTime(jamDelaySeconds(layer, state.bpm), at);

    const nextPreset = state.instruments[layer];
    if (
      nextPreset !== lane.preset &&
      isJamPresetCovered(layer, nextPreset)
    ) {
      lane.instrument.dispose();
      lane.instrument = createJamInstrument(graph.ctx, lane.level, layer, nextPreset);
      lane.preset = nextPreset;
    }
  }

  for (const laneId of SEQUENCER_DRUM_TRACKS) {
    const lane = graph.drums[laneId];
    const track = state.tracks[laneId];
    smoothParam(lane.level.gain, track.muted ? 0 : clamp01(track.level), at, 0.02);
  }

  const bus = state.drumBus;
  const busRange = SEQUENCER_LP_RANGES.drumBus;
  smoothParam(
    graph.drumBus.lowpass.frequency,
    clampCutoff(lpFrequency(bus.lpVal, busRange[0], busRange[1])),
    at,
    0.05
  );
  graph.drumBus.delay.setWet(bus.dlyVal / 100, at);
  graph.drumBus.delay.setTime(jamDelaySeconds("drumBus", state.bpm), at);
  graph.drumBus.reverb.setWet(bus.revVal / 100, at);
}

function disposeGraph(graph: JamGraph): void {
  for (const layer of SEQUENCER_MELODIC_TRACKS) {
    try {
      graph.melodic[layer].instrument.dispose();
    } catch {
      // Instrument already disposed.
    }
  }
  for (const lane of SEQUENCER_DRUM_TRACKS) {
    try {
      graph.drums[lane].instrument.dispose();
    } catch {
      // Instrument already disposed.
    }
  }
  for (const source of graph.sources) {
    try {
      source.stop();
    } catch {
      // Already stopped.
    }
  }
  for (const node of graph.nodes) {
    try {
      node.disconnect();
    } catch {
      // Already disconnected.
    }
  }
  try {
    graph.master.dispose();
  } catch {
    // Master chain already disposed.
  }
}

/* ---------------------------------------------------------------- triggers */

function triggerStep(
  graph: JamGraph,
  state: SequencerState,
  patterns: SequencerPatterns,
  stepIndex: number,
  when: number
): void {
  for (const layer of SEQUENCER_MELODIC_TRACKS) {
    const track = state.tracks[layer];
    if (track.muted) {
      continue;
    }
    const step = patterns[layer][stepIndex];
    if (!step || !step.active || step.notes.length === 0) {
      continue;
    }
    const velocity = Math.round(clamp01(step.vel) * 127);
    if (velocity <= 0) {
      continue;
    }
    const duration = jamNoteSeconds(layer, state.bpm);
    const instrument = graph.melodic[layer].instrument;
    for (const note of step.notes) {
      instrument.noteOn(note, velocity, when, duration);
    }
  }

  for (const lane of SEQUENCER_DRUM_TRACKS) {
    const track = state.tracks[lane];
    if (track.muted) {
      continue;
    }
    const step = patterns[lane][stepIndex];
    if (!step || !step.active) {
      continue;
    }
    const stepVelocity = step.vel > 0 ? step.vel : DRUM_VELOCITY[lane];
    const velocity = Math.round(clamp01(stepVelocity) * 127);
    if (velocity <= 0) {
      continue;
    }
    graph.drums[lane].instrument.noteOn(
      0,
      velocity,
      when,
      jamNoteSeconds(lane, state.bpm)
    );
  }
}

/* ------------------------------------------------------------------ engine */

type AudioContextConstructor = new (
  contextOptions?: AudioContextOptions
) => AudioContext;

function resolveAudioContextConstructor(): AudioContextConstructor | null {
  const scope = globalThis as unknown as {
    AudioContext?: AudioContextConstructor;
    webkitAudioContext?: AudioContextConstructor;
  };
  const ctor = scope.AudioContext ?? scope.webkitAudioContext;
  return ctor ?? null;
}

export function createJamEngine(): JamEngine {
  let graph: JamGraph | null = null;
  let latestState: SequencerState | null = null;
  // Patterns actually heard by the scheduler. Auto (unseated) lane changes are
  // queued until the next bar line so drift / RANDOM mutate at phrase
  // boundaries like modal-16; seated lanes apply edits immediately.
  let livePatterns: SequencerPatterns | null = null;
  let pendingPatterns: Partial<Record<SequencerTrackId, SequencerStep[]>> = {};
  // Local-only FX overlay for the sensor sidechain; never pushed to rooms.
  let liveFx: JamLiveFx | null = null;
  let sensorNoteProvider: JamSensorNoteProvider | null = null;
  let playing = false;
  let timer: ReturnType<typeof setInterval> | null = null;
  let nextStepTime = 0;
  let nextStepIndex = 0;
  let lastScheduledStep = 0;
  let stutterMode: JamStutterMode | null = null;
  let frozenStep = -1;
  let nextStutterTime = 0;
  let stepListener: ((step: number) => void) | null = null;
  const uiTimers = new Set<ReturnType<typeof setTimeout>>();

  const clearUiTimers = (): void => {
    for (const uiTimer of uiTimers) {
      clearTimeout(uiTimer);
    }
    uiTimers.clear();
  };

  const resetLivePatterns = (state: SequencerState): void => {
    livePatterns = { ...state.patterns };
    pendingPatterns = {};
  };

  /** Applies queued auto-lane patterns; called right before step 0 is scheduled. */
  const applyPendingPatterns = (): void => {
    if (!livePatterns) {
      return;
    }
    const queued = Object.keys(pendingPatterns) as SequencerTrackId[];
    if (queued.length === 0) {
      return;
    }
    const merged: SequencerPatterns = { ...livePatterns };
    for (const track of queued) {
      const steps = pendingPatterns[track];
      if (steps) {
        merged[track] = [...steps];
      }
    }
    livePatterns = merged;
    pendingPatterns = {};
  };

  const scheduleStepListener = (
    ctx: AudioContext,
    step: number,
    when: number
  ): void => {
    if (!stepListener) {
      return;
    }
    const delayMs = Math.max(0, (when - ctx.currentTime) * 1000);
    const uiTimer = setTimeout(() => {
      uiTimers.delete(uiTimer);
      if (playing && stepListener) {
        stepListener(step);
      }
    }, delayMs);
    uiTimers.add(uiTimer);
  };

  const schedule = (): void => {
    const activeGraph = graph;
    if (!playing || !activeGraph || !latestState) {
      return;
    }
    const ctx = activeGraph.ctx;
    const now = ctx.currentTime;
    const horizon = now + LOOKAHEAD_SECONDS;

    // If the main thread stalled past the look-ahead window (mobile WebViews,
    // background throttling), skip whole past-due steps instead of firing a
    // burst; at most one step may trigger slightly late.
    const stepSeconds = jamStepSeconds(latestState.bpm);
    const recovered = recoverLateStepClock(
      nextStepTime,
      nextStepIndex,
      now,
      stepSeconds,
      SEQUENCER_STEPS
    );
    if (recovered.skipped > 0) {
      nextStepTime = recovered.nextStepTime;
      nextStepIndex = recovered.nextStepIndex;
    }

    let guard = 0;
    while (nextStepTime < horizon && guard < 64) {
      guard += 1;
      const state = latestState;
      if (!state) {
        return;
      }
      const index = nextStepIndex;
      const when = nextStepTime;
      lastScheduledStep = index;
      if (index === 0) {
        // Auto-lane drift / RANDOM becomes audible exactly on the bar line.
        applyPendingPatterns();
      }
      const patterns = livePatterns ?? state.patterns;
      // While stuttering, the frozen-step repeats below handle the triggering
      // and the main sequence only advances its playhead.
      if (stutterMode === null) {
        triggerStep(activeGraph, state, patterns, index, when);
        // Sensor overlay: live-only note on the selected melodic lane, sampled
        // in the same look-ahead pass and never written to SequencerState.
        if (sensorNoteProvider) {
          try {
            const liveNote = sensorNoteProvider(index, state.bpm);
            if (liveNote) {
              const laneState = state.tracks[liveNote.track];
              const velocity = Math.round(clamp01(liveNote.velocity) * 127);
              const lane = activeGraph.melodic[liveNote.track];
              if (laneState && !laneState.muted && lane && velocity > 0) {
                const steps =
                  liveNote.durationSteps !== undefined && liveNote.durationSteps > 0
                    ? liveNote.durationSteps
                    : 2;
                lane.instrument.noteOn(
                  liveNote.note,
                  velocity,
                  when,
                  jamStepSeconds(state.bpm) * steps
                );
              }
            }
          } catch {
            // A faulty sensor provider must never break the step scheduler.
          }
        }
      }
      scheduleStepListener(ctx, index, when);
      nextStepIndex = (index + 1) % SEQUENCER_STEPS;
      nextStepTime += jamStepSeconds(state.bpm);
    }

    if (stutterMode !== null && frozenStep >= 0) {
      const state = latestState;
      if (!state) {
        return;
      }
      const baseStep = jamStepSeconds(state.bpm);
      const repeatInterval = stutterMode === "2x" ? baseStep / 2 : baseStep;
      if (nextStutterTime < now - repeatInterval * 4) {
        const skipped = Math.floor((now - nextStutterTime) / repeatInterval);
        nextStutterTime += skipped * repeatInterval;
      }
      let repeatGuard = 0;
      const stutterPatterns = livePatterns ?? state.patterns;
      while (nextStutterTime < horizon && repeatGuard < 64) {
        repeatGuard += 1;
        triggerStep(activeGraph, state, stutterPatterns, frozenStep, nextStutterTime);
        nextStutterTime += repeatInterval;
      }
    }
  };

  const stop = (): void => {
    playing = false;
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
    clearUiTimers();
    stutterMode = null;
    frozenStep = -1;
    nextStutterTime = 0;
    nextStepTime = 0;
    nextStepIndex = 0;
    lastScheduledStep = 0;
    if (latestState) {
      resetLivePatterns(latestState);
    } else {
      livePatterns = null;
      pendingPatterns = {};
    }

    const activeGraph = graph;
    if (activeGraph) {
      const when = activeGraph.ctx.currentTime;
      for (const layer of SEQUENCER_MELODIC_TRACKS) {
        activeGraph.melodic[layer].instrument.allNotesOff(when);
      }
      for (const lane of SEQUENCER_DRUM_TRACKS) {
        activeGraph.drums[lane].instrument.allNotesOff(when);
      }
    }
  };

  const unlock = async (): Promise<void> => {
    if (graph && graph.ctx.state === "closed") {
      disposeGraph(graph);
      graph = null;
    }
    if (!graph) {
      const Ctor = resolveAudioContextConstructor();
      if (!Ctor) {
        throw new Error("Web Audio API is not available in this browser");
      }
      const context = new Ctor();
      // Resume inside the user gesture before the (expensive) graph + impulse
      // buffer construction, so mobile autoplay policies see an immediate
      // gesture-bound resume() rather than one delayed by synchronous setup.
      const earlyResume = primeAudioContext(context);
      const initialState = latestState ?? createSequencerState();
      latestState = initialState;
      if (livePatterns === null) {
        resetLivePatterns(initialState);
      }
      let nextGraph: JamGraph;
      try {
        const master = createMasterChain(context, context.destination);
        nextGraph = buildGraph(context, master, initialState);
        applyStateToGraph(nextGraph, initialState, liveFx);
      } catch (error) {
        try {
          void context.close().catch(() => {
            // Closing a half-built context may fail; nothing else to do.
          });
        } catch {
          // Ignore close failures on a half-built context.
        }
        throw error instanceof Error ? error : new Error(String(error));
      }
      graph = nextGraph;
      await awaitAudioContextRunning(context, earlyResume);
      return;
    }
    await resumeAudioContext(graph.ctx);
  };

  const play = async (): Promise<void> => {
    await unlock();
    if (playing) {
      return;
    }
    const activeGraph = graph;
    if (!activeGraph) {
      return;
    }
    playing = true;
    stutterMode = null;
    frozenStep = -1;
    nextStutterTime = 0;
    nextStepIndex = 0;
    lastScheduledStep = 0;
    // A new performance starts from the freshest shared patterns.
    if (latestState) {
      resetLivePatterns(latestState);
    }
    nextStepTime = activeGraph.ctx.currentTime + START_DELAY_SECONDS;
    schedule();
    if (timer === null) {
      timer = setInterval(schedule, SCHEDULER_INTERVAL_MS);
    }
  };

  const setState = (state: SequencerState): void => {
    latestState = state;
    if (graph) {
      applyStateToGraph(graph, state, liveFx);
    }
    if (!playing || livePatterns === null) {
      resetLivePatterns(state);
      return;
    }
    // Shared state is authoritative; only the moment auto patterns become
    // audible is deferred to the next bar. Member-controlled lanes stay
    // immediate so hand edits / sliders feel responsive.
    const plan = planSequencerPatternSync(livePatterns, state);
    const nextLive: SequencerPatterns = { ...livePatterns };
    const nextPending: Partial<Record<SequencerTrackId, SequencerStep[]>> = {};
    for (const track of SEQUENCER_TRACKS) {
      const action = plan[track];
      if (action === "immediate") {
        nextLive[track] = [...state.patterns[track]];
      } else if (action === "deferred") {
        nextPending[track] = [...state.patterns[track]];
      }
      // "unchanged" keeps the live pattern and drops any stale queued one.
    }
    livePatterns = nextLive;
    pendingPatterns = nextPending;
  };

  const setStutter = (mode: JamStutterMode | null): void => {
    if (mode === null) {
      stutterMode = null;
      frozenStep = -1;
      nextStutterTime = 0;
      return;
    }
    if (!playing || !graph) {
      return;
    }
    // Freeze the most recently scheduled step at the next 16th/32nd grid slot.
    stutterMode = mode;
    frozenStep = lastScheduledStep;
    nextStutterTime = nextStepTime;
  };

  const setStepListener = (listener: ((step: number) => void) | null): void => {
    stepListener = listener;
  };

  const getAudioState = (): JamAudioState => {
    if (!graph) {
      return "off";
    }
    return graph.ctx.state as JamAudioState;
  };

  const setLiveFx = (fx: JamLiveFx | null): void => {
    liveFx = fx;
    if (graph && latestState) {
      graph.master.setFx(liveFx ? { ...latestState.fx, ...liveFx } : latestState.fx);
    }
  };

  const setSensorNoteProvider = (provider: JamSensorNoteProvider | null): void => {
    sensorNoteProvider = provider;
  };

  const probeAudio = async (): Promise<JamAudioProbe> => {
    await unlock();
    const activeGraph = graph;
    if (!activeGraph) {
      throw new Error("音频环境尚未就绪");
    }
    const context = activeGraph.ctx;
    await resumeAudioContext(context);
    // Direct, graph-independent 660 Hz beep so this tests the actual output
    // path (and media volume) even if an instrument/FX chain is at fault.
    const at = context.currentTime + 0.02;
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(660, at);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.2, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.28);
    osc.connect(gain);
    gain.connect(context.destination);
    osc.start(at);
    osc.stop(at + 0.32);
    const outputLatency = (context as AudioContext & { outputLatency?: number })
      .outputLatency;
    return {
      state: context.state as JamAudioState,
      sampleRate: context.sampleRate,
      baseLatency:
        typeof context.baseLatency === "number" ? context.baseLatency : undefined,
      outputLatency:
        typeof outputLatency === "number" ? outputLatency : undefined,
      graphReady: true
    };
  };

  const dispose = (): void => {
    sensorNoteProvider = null;
    liveFx = null;
    stop();
    const activeGraph = graph;
    graph = null;
    if (!activeGraph) {
      return;
    }
    disposeGraph(activeGraph);
    const context = activeGraph.ctx;
    if (context.state !== "closed") {
      try {
        void context.close().catch(() => {
          // The context may already be closing.
        });
      } catch {
        // Ignore close failures during teardown.
      }
    }
  };

  return {
    unlock,
    play,
    stop,
    isPlaying: () => playing,
    setState,
    setStutter,
    setStepListener,
    getAudioState,
    setLiveFx,
    setSensorNoteProvider,
    probeAudio,
    dispose
  };
}
