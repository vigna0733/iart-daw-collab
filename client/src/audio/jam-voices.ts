/**
 * Browser voices for the v3 "Modal 16" live jam sequencer.
 *
 * modal-16 builds its sounds with Tone.js synths. This module re-creates the
 * remaining ones (supersaw / Juno / Acid / string and pad polys / the Moog-ish
 * bass family) with plain Web Audio oscillators, biquad filters and gain
 * envelopes, and ports the five drum voices from Tone's MembraneSynth and
 * NoiseSynth. Instruments that were already tuned in v2.18 (FM Rhodes, AM
 * vibes/bells/tape flute, warm pad, electric bass, ...) reuse the kit recipes
 * through `createInstrument`.
 *
 * Everything works on `BaseAudioContext` and uses no samples or network.
 */

import {
  BASS_INSTRUMENTS,
  CHORD_INSTRUMENTS,
  MELODY_INSTRUMENTS
} from "@iart/shared";
import { createInstrument } from "./instruments.js";
import type { KitPresetId } from "./kit.js";
import { midiToFrequency } from "./synth.js";
import type { InstrumentAdapter } from "./types.js";

export type JamInstrumentLayer = "melody" | "chords" | "bass";
export type JamDrumId = "kick" | "snare" | "hihat" | "clap" | "openhat";

/* --------------------------------------------------------------- catalogs */

type OscillatorWave = "sine" | "square" | "sawtooth" | "triangle";

interface OscillatorPart {
  readonly type: OscillatorWave;
  readonly detuneCents: number;
}

interface EnvelopeSpec {
  readonly attack: number;
  readonly decay: number;
  readonly sustain: number;
  readonly release: number;
}

interface FilterEnvelopeSpec extends EnvelopeSpec {
  readonly baseFrequency: number;
  readonly octaves: number;
}

interface FilterSpec {
  readonly Q: number;
  readonly envelope?: FilterEnvelopeSpec;
}

interface SynthPresetSpec {
  readonly oscillators: readonly OscillatorPart[];
  readonly amp: EnvelopeSpec;
  readonly filter?: FilterSpec;
  /** Tone.js `volume` (dB). */
  readonly volumeDb: number;
}

function single(type: OscillatorWave, detuneCents = 0): OscillatorPart[] {
  return [{ type, detuneCents }];
}

/**
 * Tone's "fat" oscillators spread `count` copies evenly across `spread`
 * cents (−spread/2 … +spread/2). Plain sawtooth/square copies match that
 * shape closely enough.
 */
function fat(type: OscillatorWave, count: number, spreadCents: number): OscillatorPart[] {
  if (count <= 1) {
    return single(type);
  }
  const parts: OscillatorPart[] = [];
  for (let index = 0; index < count; index += 1) {
    const detuneCents = -spreadCents / 2 + (spreadCents * index) / (count - 1);
    parts.push({ type, detuneCents });
  }
  return parts;
}

/**
 * Presets re-implemented below. Every other catalog key is covered by the v2.18
 * kit recipes in `KIT_REUSE`.
 *
 * Tone types like `triangle8` / `sawtooth8` are additive oscillators with a
 * fixed partial count; a single band-limited Web Audio oscillator of the same
 * waveform is the accepted approximation here.
 */
const MELODY_SPECS: Record<string, SynthPresetSpec> = {
  SUPERSW: {
    oscillators: fat("sawtooth", 3, 30),
    amp: { attack: 0.006, decay: 0.12, sustain: 0.65, release: 0.9 },
    filter: {
      Q: 2.5,
      envelope: {
        attack: 0.006,
        decay: 0.12,
        sustain: 0.75,
        release: 0.6,
        baseFrequency: 600,
        octaves: 2.5
      }
    },
    volumeDb: -9
  },
  JUNO: {
    oscillators: fat("square", 2, 15),
    amp: { attack: 0.012, decay: 0.08, sustain: 0.88, release: 0.7 },
    filter: {
      Q: 1.8,
      envelope: {
        attack: 0.01,
        decay: 0.1,
        sustain: 0.85,
        release: 0.5,
        baseFrequency: 500,
        octaves: 3
      }
    },
    volumeDb: -11
  },
  ACID303: {
    oscillators: single("sawtooth"),
    amp: { attack: 0.018, decay: 0.08, sustain: 0.88, release: 0.55 },
    filter: {
      Q: 7,
      envelope: {
        attack: 0.04,
        decay: 0.45,
        sustain: 0.68,
        release: 0.5,
        baseFrequency: 220,
        octaves: 2.6
      }
    },
    volumeDb: -18
  }
};

const CHORD_SPECS: Record<string, SynthPresetSpec> = {
  STRINGS: {
    oscillators: single("sawtooth"),
    amp: { attack: 2.0, decay: 0.5, sustain: 0.88, release: 6 },
    volumeDb: -16
  },
  ORGAN: {
    oscillators: single("square"),
    amp: { attack: 0.008, decay: 0.01, sustain: 1.0, release: 0.08 },
    volumeDb: -19
  },
  GLASS: {
    oscillators: single("sine"),
    amp: { attack: 2.8, decay: 1.0, sustain: 0.55, release: 9 },
    volumeDb: -11
  },
  CHOIR: {
    oscillators: single("triangle"),
    amp: { attack: 2.4, decay: 0.4, sustain: 0.88, release: 5.0 },
    volumeDb: -13
  },
  CELLO: {
    oscillators: single("sawtooth"),
    amp: { attack: 1.0, decay: 0.3, sustain: 0.9, release: 6.0 },
    volumeDb: -16
  },
  BRSST: {
    oscillators: fat("sawtooth", 2, 20),
    amp: { attack: 0.005, decay: 0.28, sustain: 0.05, release: 1.2 },
    volumeDb: -9
  },
  SWPAD: {
    oscillators: fat("sawtooth", 3, 25),
    amp: { attack: 1.4, decay: 0.3, sustain: 0.88, release: 5.0 },
    volumeDb: -15
  }
};

const BASS_SPECS: Record<string, SynthPresetSpec> = {
  SUB: {
    oscillators: single("sine"),
    amp: { attack: 0.06, decay: 0.3, sustain: 0.85, release: 3.2 },
    filter: {
      Q: 1.5,
      envelope: {
        attack: 0.1,
        decay: 0.6,
        sustain: 0.7,
        release: 3.0,
        baseFrequency: 80,
        octaves: 1.5
      }
    },
    volumeDb: -9
  },
  SYNTH: {
    oscillators: single("sawtooth"),
    amp: { attack: 0.01, decay: 0.35, sustain: 0.4, release: 1.4 },
    filter: {
      Q: 5,
      envelope: {
        attack: 0.02,
        decay: 0.28,
        sustain: 0.18,
        release: 1.2,
        baseFrequency: 80,
        octaves: 3.8
      }
    },
    volumeDb: -9
  },
  MOOG: {
    oscillators: single("sawtooth"),
    amp: { attack: 0.005, decay: 0.2, sustain: 0.22, release: 1.2 },
    filter: {
      Q: 9,
      envelope: {
        attack: 0.004,
        decay: 0.16,
        sustain: 0.05,
        release: 1.2,
        baseFrequency: 60,
        octaves: 4.8
      }
    },
    volumeDb: -6
  },
  FRETLESS: {
    oscillators: single("triangle"),
    amp: { attack: 0.025, decay: 0.4, sustain: 0.72, release: 2.8 },
    filter: {
      Q: 1.8,
      envelope: {
        attack: 0.05,
        decay: 0.5,
        sustain: 0.55,
        release: 2.5,
        baseFrequency: 90,
        octaves: 1.8
      }
    },
    volumeDb: -5
  },
  ACID: {
    oscillators: single("sawtooth"),
    amp: { attack: 0.018, decay: 0.1, sustain: 0.88, release: 0.6 },
    filter: {
      Q: 7,
      envelope: {
        attack: 0.04,
        decay: 0.5,
        sustain: 0.68,
        release: 0.55,
        baseFrequency: 100,
        octaves: 2.6
      }
    },
    volumeDb: -17
  },
  REESE: {
    oscillators: fat("sawtooth", 2, 10),
    amp: { attack: 0.015, decay: 0.5, sustain: 0.75, release: 2.0 },
    filter: {
      Q: 4,
      envelope: {
        attack: 0.02,
        decay: 0.6,
        sustain: 0.45,
        release: 1.5,
        baseFrequency: 55,
        octaves: 2.8
      }
    },
    volumeDb: -7
  }
};

const SYNTH_SPECS: Record<JamInstrumentLayer, Record<string, SynthPresetSpec>> = {
  melody: MELODY_SPECS,
  chords: CHORD_SPECS,
  bass: BASS_SPECS
};

/** Modal-16 presets already tuned in v2.18 as kit recipes. */
const KIT_REUSE: Record<JamInstrumentLayer, Record<string, KitPresetId>> = {
  melody: {
    PIANO: "piano",
    RHODES: "rhodes",
    VIBES: "vibes",
    BELLS: "bells",
    MLTRON: "mellotron",
    WURLY: "wurly",
    KALIMBA: "kalimba"
  },
  chords: {
    PAD: "warm-pad"
  },
  bass: {
    ELECTRIC: "electric-bass"
  }
};

function hasOwnKey(object: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(object, key);
}

/** True only for keys that exist in the given lane's shared instrument catalog. */
export function isJamPresetCovered(layer: JamInstrumentLayer, preset: string): boolean {
  switch (layer) {
    case "melody":
      return hasOwnKey(MELODY_INSTRUMENTS, preset);
    case "chords":
      return hasOwnKey(CHORD_INSTRUMENTS, preset);
    case "bass":
      return hasOwnKey(BASS_INSTRUMENTS, preset);
    default:
      return false;
  }
}

/* -------------------------------------------------------------- envelopes */

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.max(min, Math.min(max, value));
}

function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

/**
 * Attack → exponential decay to sustain → hold → exponential release.
 * Returns the time at which the envelope has fully released.
 */
function scheduleAmpEnvelope(
  param: AudioParam,
  t: number,
  peak: number,
  env: EnvelopeSpec,
  duration: number
): number {
  const safePeak = Math.max(0.0001, peak);
  const attack = Math.max(0.0005, env.attack);
  const decay = Math.max(0.001, env.decay);
  const release = Math.max(0.01, env.release);
  const sustain = Math.max(0.0001, env.sustain);
  const off = Math.max(t + Math.max(0.03, duration), t + attack + 0.002);
  param.cancelScheduledValues(t);
  param.setValueAtTime(0.0001, t);
  param.linearRampToValueAtTime(safePeak, t + attack);
  if (t + attack + decay <= off) {
    const held = Math.max(0.0001, safePeak * sustain);
    param.exponentialRampToValueAtTime(held, t + attack + decay);
    param.setValueAtTime(held, off);
  } else {
    // The note ends before the decay completes; ramp toward the sustain value
    // until the release point so there is no jump.
    const fraction = Math.min(1, (off - (t + attack)) / decay);
    const value = Math.max(0.0001, safePeak * Math.pow(sustain, fraction));
    param.exponentialRampToValueAtTime(value, off);
  }
  param.exponentialRampToValueAtTime(0.0001, off + release);
  return off + release;
}

/**
 * Tone's filter envelope: cutoff = baseFrequency · 2^(octaves · env).
 * Returns the time at which the filter has returned to its base frequency.
 */
function scheduleFilterEnvelope(
  param: AudioParam,
  env: FilterEnvelopeSpec,
  t: number,
  duration: number
): number {
  const base = Math.max(10, env.baseFrequency);
  const octaves = env.octaves;
  const attack = Math.max(0.0005, env.attack);
  const decay = Math.max(0.001, env.decay);
  const release = Math.max(0.01, env.release);
  const sustain = clamp(env.sustain, 0.0001, 1);
  const off = Math.max(t + Math.max(0.03, duration), t + attack + 0.002);
  const peak = base * Math.pow(2, octaves);
  const held = base * Math.pow(2, octaves * sustain);
  param.cancelScheduledValues(t);
  param.setValueAtTime(base, t);
  param.exponentialRampToValueAtTime(peak, t + attack);
  if (t + attack + decay <= off) {
    param.exponentialRampToValueAtTime(held, t + attack + decay);
    param.setValueAtTime(held, off);
  } else {
    const fraction = Math.min(1, (off - (t + attack)) / decay);
    const value = Math.max(base, peak * Math.pow(held / peak, fraction));
    param.exponentialRampToValueAtTime(value, off);
  }
  param.exponentialRampToValueAtTime(base, off + release);
  return off + release;
}

/* ----------------------------------------------------------------- voices */

interface BuiltVoice {
  sources: AudioScheduledSourceNode[];
  nodes: AudioNode[];
}

type VoiceBuilder = (
  ctx: BaseAudioContext,
  out: GainNode,
  pitch: number,
  velocity: number,
  when: number,
  duration: number
) => BuiltVoice;

function buildSynthVoice(
  ctx: BaseAudioContext,
  out: GainNode,
  spec: SynthPresetSpec,
  pitch: number,
  velocity: number,
  when: number,
  duration: number
): BuiltVoice {
  const sources: AudioScheduledSourceNode[] = [];
  const nodes: AudioNode[] = [];
  const level = clamp(velocity, 0, 127) / 127;
  const peak = Math.max(0.0001, dbToLinear(spec.volumeDb) * level);

  let entry: AudioNode = out;
  let filter: BiquadFilterNode | null = null;
  if (spec.filter) {
    filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.Q.value = spec.filter.Q;
    filter.frequency.value = Math.max(10, spec.filter.envelope?.baseFrequency ?? 20000);
    filter.connect(out);
    nodes.push(filter);
    entry = filter;
  }

  const oscillatorCount = spec.oscillators.length;
  const mix = ctx.createGain();
  // Keep stacked oscillators at a comparable loudness to a single voice.
  mix.gain.value = oscillatorCount > 1 ? 1 / Math.sqrt(oscillatorCount) : 1;
  mix.connect(entry);
  nodes.push(mix);

  const ampEnd = scheduleAmpEnvelope(out.gain, when, peak, spec.amp, duration);
  let filterEnd = ampEnd;
  if (filter && spec.filter?.envelope) {
    filterEnd = scheduleFilterEnvelope(filter.frequency, spec.filter.envelope, when, duration);
  }
  const end = Math.max(ampEnd, filterEnd) + 0.05;
  const frequency = midiToFrequency(pitch);

  for (const part of spec.oscillators) {
    const osc = ctx.createOscillator();
    osc.type = part.type;
    osc.frequency.value = frequency;
    osc.detune.value = part.detuneCents;
    osc.connect(mix);
    osc.start(when);
    osc.stop(end);
    sources.push(osc);
    nodes.push(osc);
  }

  return { sources, nodes };
}

/* ------------------------------------------------------------------ drums */

interface DrumSpec {
  readonly envelope: EnvelopeSpec;
  readonly volumeDb: number;
  readonly filter?: {
    readonly type: "bandpass" | "highpass";
    readonly frequency: number;
    readonly Q?: number;
  };
  readonly kick?: {
    readonly baseFrequency: number;
    readonly pitchDecay: number;
    readonly octaves: number;
  };
}

/** Tone.js note C1, the pitch modal-16 triggers its MembraneSynth kick on. */
const KICK_BASE_FREQUENCY = 32.70319566257483;

const DRUM_SPECS: Record<JamDrumId, DrumSpec> = {
  kick: {
    volumeDb: -3,
    envelope: { attack: 0.001, decay: 0.38, sustain: 0, release: 0.38 },
    kick: { baseFrequency: KICK_BASE_FREQUENCY, pitchDecay: 0.07, octaves: 7 }
  },
  snare: {
    volumeDb: -14,
    envelope: { attack: 0.001, decay: 0.17, sustain: 0, release: 0.17 },
    filter: { type: "bandpass", frequency: 3400, Q: 1.3 }
  },
  hihat: {
    volumeDb: -11,
    envelope: { attack: 0.001, decay: 0.042, sustain: 0, release: 0.042 },
    filter: { type: "highpass", frequency: 7000 }
  },
  clap: {
    volumeDb: -8,
    envelope: { attack: 0.002, decay: 0.12, sustain: 0, release: 0.1 },
    filter: { type: "highpass", frequency: 1200 }
  },
  openhat: {
    volumeDb: -12,
    envelope: { attack: 0.002, decay: 0.38, sustain: 0.08, release: 0.45 },
    filter: { type: "highpass", frequency: 4500 }
  }
};

const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();

/** One shared, deterministic 2 s white-noise buffer per context. */
function drumNoiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const cached = noiseCache.get(ctx);
  if (cached) {
    return cached;
  }
  const length = Math.max(1, Math.floor(ctx.sampleRate * 2));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let seed = 0x1f2e3d4c;
  for (let index = 0; index < data.length; index += 1) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    data[index] = (seed / 0xffffffff) * 2 - 1;
  }
  noiseCache.set(ctx, buffer);
  return buffer;
}

function buildDrumVoice(
  ctx: BaseAudioContext,
  out: GainNode,
  lane: JamDrumId,
  velocity: number,
  when: number,
  duration: number
): BuiltVoice {
  const spec = DRUM_SPECS[lane];
  const sources: AudioScheduledSourceNode[] = [];
  const nodes: AudioNode[] = [];
  const level = clamp(velocity, 0, 127) / 127;
  const peak = Math.max(0.0001, dbToLinear(spec.volumeDb) * level);

  let entry: AudioNode = out;
  if (spec.filter) {
    const filter = ctx.createBiquadFilter();
    filter.type = spec.filter.type;
    filter.frequency.value = spec.filter.frequency;
    if (spec.filter.Q !== undefined) {
      filter.Q.value = spec.filter.Q;
    }
    filter.connect(out);
    entry = filter;
    nodes.push(filter);
  }

  const end = scheduleAmpEnvelope(out.gain, when, peak, spec.envelope, duration) + 0.05;

  if (spec.kick) {
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(
      spec.kick.baseFrequency * Math.pow(2, spec.kick.octaves),
      when
    );
    osc.frequency.exponentialRampToValueAtTime(
      spec.kick.baseFrequency,
      when + Math.max(0.001, spec.kick.pitchDecay)
    );
    osc.connect(entry);
    osc.start(when);
    osc.stop(end);
    sources.push(osc);
    nodes.push(osc);
  } else {
    const noise = ctx.createBufferSource();
    noise.buffer = drumNoiseBuffer(ctx);
    noise.loop = true;
    noise.connect(entry);
    noise.start(when);
    noise.stop(end);
    sources.push(noise);
    nodes.push(noise);
  }

  return { sources, nodes };
}

/* --------------------------------------------------------------- adapters */

/** One note: its own output gain makes early stop/cleanup trivial. */
class JamVoice {
  readonly pitch: number;
  released = false;
  onEnded?: (voice: JamVoice) => void;

  private readonly out: GainNode;
  private readonly sources: AudioScheduledSourceNode[];
  private readonly nodes: AudioNode[];
  private readonly startAt: number;
  private remaining: number;
  private cleaned = false;

  constructor(
    ctx: BaseAudioContext,
    destination: AudioNode,
    pitch: number,
    when: number,
    build: (out: GainNode) => BuiltVoice
  ) {
    this.pitch = pitch;
    this.startAt = when;
    this.out = ctx.createGain();
    this.out.connect(destination);
    const built = build(this.out);
    this.sources = built.sources;
    this.nodes = [...built.nodes, this.out];
    this.remaining = this.sources.length;
    if (this.remaining === 0) {
      this.cleanup();
    }
    for (const source of this.sources) {
      source.addEventListener("ended", () => {
        this.remaining -= 1;
        if (this.remaining <= 0) {
          this.cleanup();
        }
      });
    }
  }

  get isReleased(): boolean {
    return this.released;
  }

  /** Fade the voice out and stop every source (noteOff / allNotesOff). */
  stop(when: number): void {
    if (this.released) {
      return;
    }
    this.released = true;
    if (when <= this.startAt) {
      // The note has not sounded yet (still inside the scheduler look-ahead):
      // cancel it outright instead of letting the gain jump to its peak.
      for (const source of this.sources) {
        try {
          source.stop(Math.max(0, when));
        } catch {
          // Already stopped or ended.
        }
      }
      this.cleanup();
      return;
    }
    const at = Math.max(when, this.startAt);
    try {
      this.out.gain.cancelScheduledValues(at);
      this.out.gain.setTargetAtTime(0.0001, at, 0.01);
    } catch {
      // Gain automation on a disconnected node is harmless.
    }
    for (const source of this.sources) {
      try {
        source.stop(at + 0.04);
      } catch {
        // Already stopped or ended.
      }
    }
  }

  dispose(): void {
    this.stop(0);
    this.cleanup();
  }

  private cleanup(): void {
    if (this.cleaned) {
      return;
    }
    this.cleaned = true;
    for (const node of this.nodes) {
      try {
        node.disconnect();
      } catch {
        // Already disconnected.
      }
    }
    this.onEnded?.(this);
  }
}

/** Polyphonic adapter shared by the modal-style synths and the drum voices. */
class JamPolyInstrument implements InstrumentAdapter {
  readonly ready: Promise<void> = Promise.resolve();

  private readonly voices = new Set<JamVoice>();

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly destination: AudioNode,
    private readonly build: VoiceBuilder,
    private readonly maxVoices = 64
  ) {}

  noteOn(
    pitch: number,
    velocity: number,
    when: number,
    durationSeconds?: number
  ): void {
    if (velocity <= 0) {
      return;
    }
    const start = Math.max(when, this.ctx.currentTime);
    const duration = durationSeconds ?? 0.4;
    const voice = new JamVoice(this.ctx, this.destination, pitch, start, (out) =>
      this.build(this.ctx, out, pitch, velocity, start, duration)
    );
    voice.onEnded = (ended) => {
      this.voices.delete(ended);
    };
    this.voices.add(voice);

    while (this.voices.size > this.maxVoices) {
      const oldest = this.voices.values().next().value as JamVoice | undefined;
      if (!oldest) {
        break;
      }
      oldest.stop(start);
      this.voices.delete(oldest);
    }
  }

  noteOff(pitch: number, when: number): void {
    for (const voice of this.voices) {
      if (voice.pitch === pitch && !voice.isReleased) {
        voice.stop(when);
        return;
      }
    }
  }

  allNotesOff(when: number): void {
    for (const voice of [...this.voices]) {
      voice.stop(when);
    }
    this.voices.clear();
  }

  dispose(): void {
    for (const voice of [...this.voices]) {
      voice.dispose();
    }
    this.voices.clear();
  }
}

/* --------------------------------------------------------------- factories */

/**
 * Creates the modal-16 voice for a jam lane/preset. Unknown layer/preset
 * combinations throw a clear error instead of silently falling back.
 */
export function createJamInstrument(
  ctx: BaseAudioContext,
  destination: AudioNode,
  layer: JamInstrumentLayer,
  preset: string
): InstrumentAdapter {
  if (!isJamPresetCovered(layer, preset)) {
    throw new Error(`Unknown ${layer} jam preset "${preset}"`);
  }
  const kitPreset = KIT_REUSE[layer][preset];
  if (kitPreset !== undefined) {
    return createInstrument(ctx, destination, { kind: "synth", preset: kitPreset }, 64);
  }
  const spec = SYNTH_SPECS[layer][preset];
  if (spec === undefined) {
    throw new Error(`Jam ${layer} preset "${preset}" has no voice implementation`);
  }
  return new JamPolyInstrument(
    ctx,
    destination,
    (audioCtx, out, pitch, velocity, when, duration) =>
      buildSynthVoice(audioCtx, out, spec, pitch, velocity, when, duration),
    64
  );
}

/** Creates one of the five modal-16 drum voices. */
export function createJamDrum(
  ctx: BaseAudioContext,
  destination: AudioNode,
  lane: JamDrumId
): InstrumentAdapter {
  if (!hasOwnKey(DRUM_SPECS, lane)) {
    throw new Error(`Unknown jam drum lane "${String(lane)}"`);
  }
  return new JamPolyInstrument(
    ctx,
    destination,
    (audioCtx, out, _pitch, velocity, when, duration) =>
      buildDrumVoice(audioCtx, out, lane, velocity, when, duration),
    64
  );
}
