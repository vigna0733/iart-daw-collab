/**
 * Browser voices for the v3 "Modal 16" live jam sequencer (v3.2 sound pass).
 *
 * modal-16 builds its sounds with Tone.js 14.7.77 synths. This module ports
 * those recipes directly to plain Web Audio so every one of the 25 jam presets
 * gets the reference's oscillator/filter/modulation character instead of a
 * simplified "basic waveform" approximation:
 *
 *   - FM presets (RHODES, WURLY, KALIMBA): Tone.FMSynth — carrier oscillator +
 *     modulation oscillator at carrier × harmonicity with its own ADSR and the
 *     internal −10 dB headroom feeding the carrier frequency deviation.
 *   - AM presets (VIBES, BELLS, MLTRON): Tone.AMSynth — carrier × (0.5 +
 *     0.1581·modOsc·modEnv), giving true symmetric AM sidebands.
 *   - Mono synths (SUPERSW, JUNO, ACID303 + all 7 basses): Tone.MonoSynth —
 *     periodic-wave partial oscillators, faithful fat-oscillator stacks
 *     (detune spread + per-oscillator phase + Tone's per-oscillator gain),
 *     cascaded −24 dB filters where modal-16 used them, filter envelope, amp
 *     ADSR; monophonic with a short note-cut and portamento where modal-16
 *     used it (FRETLESS .07 s, ACID303/ACID .08 s).
 *   - Poly synths (PAD, STRINGS, ORGAN, GLASS, CHOIR, CELLO, BRSST, SWPAD):
 *     Tone.PolySynth(Tone.Synth) with the exact `triangle8` / `sawtooth8` /
 *     `sawtooth4` partial waves and fat saw stacks.
 *   - PIANO: a jam-specific polyphonic synthesized piano with stretched
 *     (inharmonic) partials, two detuned primary strings, per-partial decays,
 *     a short filtered-noise hammer transient and velocity-dependent
 *     brightness.
 *   - Drums: classic 808/909-flavoured synthesis (punchy low kick with a ~50 Hz
 *     body and short pitch drop, body+noise snare, metallic six-oscillator
 *     hats with noise air, multi-burst clap).
 *
 * Period-limited waves follow Tone's `_getRealImaginary`:
 *   sawtooth r: a = (2/(πr))·(odd ? 1 : −1)
 *   square   r: a = odd ? 4/(πr) : 0
 *   triangle r: a = odd ? (2/(πr))²·2·(−1)^((r−1)/2) : 0
 *   sine     r: a = r === 1 ? 1 : 0
 * with phase 0 (real = 0, imag = a) and default periodic-wave normalization.
 *
 * Note on fat-oscillator phase: `OscillatorNode.start()` only accepts a start
 * time in the Web Audio API (unlike AudioBufferSourceNode), so Tone's per-
 * oscillator phase offsets are realized here by baking the phase shift into a
 * per-oscillator PeriodicWave (`real[r] = a_r·sin(2πrφ)`,
 * `imag[r] = a_r·cos(2πrφ)`). Native wave shapes with a non-zero phase use a
 * 64-partial periodic approximation; phase 0 keeps the native oscillator type.
 *
 * Everything works on `BaseAudioContext`, uses deterministic buffers and no
 * samples/network.
 */

import {
  BASS_INSTRUMENTS,
  CHORD_INSTRUMENTS,
  MELODY_INSTRUMENTS
} from "@iart/shared";
import { midiToFrequency } from "./synth.js";
import type { InstrumentAdapter } from "./types.js";

export type JamInstrumentLayer = "melody" | "chords" | "bass";
export type JamDrumId = "kick" | "snare" | "hihat" | "clap" | "openhat";

/* ------------------------------------------------------------------- utils */

function hasOwnKey(object: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.max(min, Math.min(max, value));
}

function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

/* ------------------------------------------------------- periodic waves */

export type JamNativeWave = "sine" | "square" | "sawtooth" | "triangle";
export type JamPartialWaveId =
  | "sine4"
  | "sine8"
  | "square4"
  | "square8"
  | "triangle4"
  | "triangle8"
  | "sawtooth4"
  | "sawtooth8";
export type JamWaveId = JamNativeWave | JamPartialWaveId;

interface PartialWaveDefinition {
  readonly wave: JamNativeWave;
  readonly partials: number;
}

const PARTIAL_WAVE_DEFINITIONS: Record<JamPartialWaveId, PartialWaveDefinition> = {
  sine4: { wave: "sine", partials: 4 },
  sine8: { wave: "sine", partials: 8 },
  square4: { wave: "square", partials: 4 },
  square8: { wave: "square", partials: 8 },
  triangle4: { wave: "triangle", partials: 4 },
  triangle8: { wave: "triangle", partials: 8 },
  sawtooth4: { wave: "sawtooth", partials: 4 },
  sawtooth8: { wave: "sawtooth", partials: 8 }
};

function isPartialWaveId(wave: JamWaveId): wave is JamPartialWaveId {
  return hasOwnKey(PARTIAL_WAVE_DEFINITIONS, wave);
}

export interface PartialWaveCoefficients {
  readonly real: Float32Array<ArrayBuffer>;
  readonly imag: Float32Array<ArrayBuffer>;
}

/** Partial count used when a native wave needs a phase-shifted periodic form. */
const PHASE_SHIFT_PARTIALS = 64;

function normalizePhaseCycles(phaseCycles: number): number {
  if (!Number.isFinite(phaseCycles)) {
    return 0;
  }
  const wrapped = phaseCycles % 1;
  return wrapped < 0 ? wrapped + 1 : wrapped;
}

/**
 * Sine-series coefficients for a band-limited periodic wave. With phase 0
 * real = 0 and imag = a (Tone's `_getRealImaginary` phase-0 case); a non-zero
 * `phaseCycles` shifts the waveform by that many cycles:
 *   real[r] = a_r·sin(2πrφ), imag[r] = a_r·cos(2πrφ).
 * Pure and exported so tests/documentation can verify the exact Tone.js
 * partial formulas without creating an AudioContext.
 */
export function partialWaveCoefficients(
  wave: JamNativeWave,
  partialCount: number,
  phaseCycles = 0
): PartialWaveCoefficients {
  const count = Math.max(1, Math.floor(Number.isFinite(partialCount) ? partialCount : 1));
  const phase = normalizePhaseCycles(phaseCycles);
  const real = new Float32Array(new ArrayBuffer((count + 1) * 4));
  const imag = new Float32Array(new ArrayBuffer((count + 1) * 4));
  for (let index = 1; index <= count; index += 1) {
    const odd = index % 2 === 1;
    let amplitude = 0;
    switch (wave) {
      case "sine":
        amplitude = index === 1 ? 1 : 0;
        break;
      case "square":
        amplitude = odd ? 4 / (Math.PI * index) : 0;
        break;
      case "sawtooth":
        amplitude = (2 / (Math.PI * index)) * (odd ? 1 : -1);
        break;
      case "triangle":
        amplitude = odd
          ? Math.pow(2 / (Math.PI * index), 2) * 2 * (index % 4 === 1 ? 1 : -1)
          : 0;
        break;
    }
    if (phase === 0) {
      imag[index] = amplitude;
    } else {
      const angle = 2 * Math.PI * phase * index;
      real[index] = amplitude * Math.sin(angle);
      imag[index] = amplitude * Math.cos(angle);
    }
  }
  return { real, imag };
}

const periodicWaveCache = new WeakMap<BaseAudioContext, Map<string, PeriodicWave>>();

function getPeriodicWave(
  ctx: BaseAudioContext,
  wave: JamWaveId,
  phaseCycles: number
): PeriodicWave {
  const phase = normalizePhaseCycles(phaseCycles);
  let cache = periodicWaveCache.get(ctx);
  if (!cache) {
    cache = new Map<string, PeriodicWave>();
    periodicWaveCache.set(ctx, cache);
  }
  const key = `${wave}:${phase}`;
  const cached = cache.get(key);
  if (cached) {
    return cached;
  }
  let baseWave: JamNativeWave;
  let partials: number;
  if (isPartialWaveId(wave)) {
    const definition = PARTIAL_WAVE_DEFINITIONS[wave];
    baseWave = definition.wave;
    partials = definition.partials;
  } else {
    baseWave = wave;
    partials = wave === "sine" ? 1 : PHASE_SHIFT_PARTIALS;
  }
  const coefficients = partialWaveCoefficients(baseWave, partials, phase);
  const periodic = ctx.createPeriodicWave(coefficients.real, coefficients.imag);
  cache.set(key, periodic);
  return periodic;
}

function applyOscillatorWave(
  ctx: BaseAudioContext,
  osc: OscillatorNode,
  wave: JamWaveId,
  phaseCycles = 0
): void {
  const phase = normalizePhaseCycles(phaseCycles);
  if (isPartialWaveId(wave)) {
    osc.setPeriodicWave(getPeriodicWave(ctx, wave, phase));
    return;
  }
  if (phase !== 0) {
    // Phase-shifted native wave: use the periodic equivalent with baked phase.
    osc.setPeriodicWave(getPeriodicWave(ctx, wave, phase));
    return;
  }
  osc.type = wave;
}

/* ------------------------------------------------------- fat oscillators */

export interface FatOscillatorLayout {
  readonly count: number;
  readonly spreadCents: number;
  readonly detuneCents: readonly number[];
  readonly phaseCycles: readonly number[];
  /** Tone's per-oscillator gain: dbToLinear(-6 - 1.1 * count). */
  readonly gainPerOscillator: number;
}

/**
 * Tone.FatOscillator layout: `count` oscillators spread evenly across
 * −spread/2 … +spread/2 cents with phase offsets 0, 1/count, 2/count, … cycles,
 * each at dbToLinear(-6 - 1.1 * count) (summed directly; no 1/√N scaling).
 */
export function fatOscillatorLayout(count: number, spreadCents: number): FatOscillatorLayout {
  const safeCount = Math.max(1, Math.floor(Number.isFinite(count) ? count : 1));
  const detuneCents: number[] = [];
  const phaseCycles: number[] = [];
  for (let index = 0; index < safeCount; index += 1) {
    detuneCents.push(
      safeCount === 1 ? 0 : -spreadCents / 2 + (spreadCents * index) / (safeCount - 1)
    );
    phaseCycles.push(index / safeCount);
  }
  return {
    count: safeCount,
    spreadCents,
    detuneCents,
    phaseCycles,
    gainPerOscillator: dbToLinear(-6 - 1.1 * safeCount)
  };
}

/* ------------------------------------------------------- preset model */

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
  /** Tone filter rolloff: −12 dB (one biquad) or −24 dB (two cascaded). */
  readonly rolloff?: -12 | -24;
  /** Static low-pass cutoff when there is no filter envelope (default 20 kHz). */
  readonly frequency?: number;
  readonly envelope?: FilterEnvelopeSpec;
}

interface FatSpec {
  readonly count: number;
  readonly spreadCents: number;
}

interface OscillatorLayerSpec {
  readonly wave: JamWaveId;
  readonly detuneCents: number;
  readonly harmonic: number;
  readonly gain: number;
  readonly decaySeconds?: number;
  readonly fat?: FatSpec;
}

function makeOsc(
  wave: JamWaveId,
  options: {
    detuneCents?: number;
    harmonic?: number;
    gain?: number;
    decaySeconds?: number;
  } = {}
): OscillatorLayerSpec {
  return {
    wave,
    detuneCents: options.detuneCents ?? 0,
    harmonic: options.harmonic ?? 1,
    gain: options.gain ?? 1,
    decaySeconds: options.decaySeconds
  };
}

function makeFat(wave: JamWaveId, count: number, spreadCents: number): OscillatorLayerSpec {
  return {
    wave,
    detuneCents: 0,
    harmonic: 1,
    gain: 1,
    fat: { count, spreadCents }
  };
}

export interface JamOscillatorMetadata {
  readonly wave: JamWaveId;
  readonly harmonic: number;
  readonly detuneCents: number;
  readonly phaseCycles: number;
  readonly gain: number;
  readonly decaySeconds: number | null;
}

function resolveOscillatorLayers(
  layers: readonly OscillatorLayerSpec[]
): JamOscillatorMetadata[] {
  const resolved: JamOscillatorMetadata[] = [];
  for (const layer of layers) {
    if (layer.fat) {
      const layout = fatOscillatorLayout(layer.fat.count, layer.fat.spreadCents);
      for (let index = 0; index < layout.count; index += 1) {
        resolved.push({
          wave: layer.wave,
          harmonic: layer.harmonic,
          detuneCents: layout.detuneCents[index] ?? 0,
          phaseCycles: layout.phaseCycles[index] ?? 0,
          gain: layer.gain * layout.gainPerOscillator,
          decaySeconds: layer.decaySeconds ?? null
        });
      }
    } else {
      resolved.push({
        wave: layer.wave,
        harmonic: layer.harmonic,
        detuneCents: layer.detuneCents,
        phaseCycles: 0,
        gain: layer.gain,
        decaySeconds: layer.decaySeconds ?? null
      });
    }
  }
  return resolved;
}

/* ---------------------------------------------------------- spec unions */

interface FmPresetSpec {
  readonly kind: "fm";
  readonly carrierWave: JamWaveId;
  readonly carrierAmp: EnvelopeSpec;
  readonly modWave: JamWaveId;
  readonly harmonicity: number;
  readonly modulationIndex: number;
  readonly modAmp: EnvelopeSpec;
  readonly volumeDb: number;
  readonly trimDb?: number;
  readonly mono: false;
}

interface AmPresetSpec {
  readonly kind: "am";
  readonly carrierWave: JamWaveId;
  readonly carrierAmp: EnvelopeSpec;
  readonly modWave: JamWaveId;
  readonly harmonicity: number;
  readonly modAmp: EnvelopeSpec;
  readonly volumeDb: number;
  readonly trimDb?: number;
  readonly mono: false;
}

interface SynthPresetSpec {
  readonly kind: "mono-synth" | "poly-synth";
  readonly oscillators: readonly OscillatorLayerSpec[];
  readonly amp: EnvelopeSpec;
  readonly filter?: FilterSpec;
  readonly volumeDb: number;
  readonly trimDb?: number;
  readonly mono: boolean;
  readonly glide?: number;
}

interface HammerSpec {
  readonly level: number;
  readonly attackSeconds: number;
  readonly decaySeconds: number;
  readonly highpassHz: number;
  readonly bandpassHz: number;
  readonly bandpassQ: number;
}

interface PianoPresetSpec {
  readonly kind: "piano";
  readonly partials: readonly OscillatorLayerSpec[];
  readonly amp: EnvelopeSpec;
  readonly lowpassHz: number;
  /** Fraction of lowpass cut at velocity 0 (rest opens with velocity). */
  readonly lowpassVelocityFloor: number;
  readonly hammer: HammerSpec;
  /** Output RMS calibration relative to a unit-amplitude sine partial. */
  readonly rmsGain: number;
  readonly volumeDb: number;
  readonly trimDb?: number;
  readonly mono: false;
}

type JamPresetSpec = FmPresetSpec | AmPresetSpec | SynthPresetSpec | PianoPresetSpec;

/* --------------------------------------------------------------- piano */

const PIANO_INHARMONICITY = 0.0004;
/** Stretched partial ratios for upper partials n = 2…10. */
const PIANO_UPPER_GAINS: readonly number[] = [
  0.38, 0.24, 0.16, 0.11, 0.08, 0.062, 0.048, 0.038, 0.03
];
const PIANO_UPPER_DECAYS: readonly number[] = [
  1.7, 1.05, 0.78, 0.58, 0.45, 0.36, 0.29, 0.24, 0.2
];

function buildPianoPartials(): OscillatorLayerSpec[] {
  const partials: OscillatorLayerSpec[] = [
    // Two slightly detuned primary strings give the unison body/chorus.
    makeOsc("triangle", { detuneCents: -3, gain: 0.4, decaySeconds: 2.8 }),
    makeOsc("triangle", { detuneCents: 3, gain: 0.36, decaySeconds: 2.6 })
  ];
  for (let index = 0; index < PIANO_UPPER_GAINS.length; index += 1) {
    const ordinal = index + 2;
    const stretched =
      ordinal * Math.sqrt(1 + PIANO_INHARMONICITY * ordinal * ordinal);
    partials.push(
      makeOsc("sine", {
        harmonic: stretched,
        gain: PIANO_UPPER_GAINS[index] ?? 0,
        decaySeconds: PIANO_UPPER_DECAYS[index] ?? 0.2
      })
    );
  }
  return partials;
}

const PIANO_PARTIALS = buildPianoPartials();

/**
 * Jam piano: fuller than the previous 5-partial version. Two detuned triangle
 * strings + nine stretched sine partials, each with its own fast-to-slow decay;
 * a short band-passed noise hammer transient; velocity opens the lowpass.
 */
const PIANO_SPEC: PianoPresetSpec = {
  kind: "piano",
  partials: PIANO_PARTIALS,
  amp: { attack: 0.002, decay: 1.8, sustain: 0.18, release: 1.6 },
  lowpassHz: 6800,
  lowpassVelocityFloor: 0.58,
  hammer: {
    level: 0.55,
    attackSeconds: 0.0005,
    decaySeconds: 0.008,
    highpassHz: 1200,
    bandpassHz: 3200,
    bandpassQ: 0.9
  },
  rmsGain: 0.7,
  volumeDb: -8,
  mono: false
};

/* -------------------------------------------------------- melody presets */

const MELODY_SPECS: Record<string, JamPresetSpec> = {
  PIANO: PIANO_SPEC,
  RHODES: {
    kind: "fm",
    carrierWave: "triangle",
    carrierAmp: { attack: 0.008, decay: 0.12, sustain: 0.82, release: 2.0 },
    modWave: "square",
    harmonicity: 3.01,
    modulationIndex: 3.5,
    modAmp: { attack: 0.002, decay: 0.22, sustain: 0.45, release: 0.9 },
    volumeDb: -7,
    mono: false
  },
  VIBES: {
    kind: "am",
    carrierWave: "sine",
    carrierAmp: { attack: 0.004, decay: 0.75, sustain: 0.12, release: 1.6 },
    modWave: "sine",
    harmonicity: 4.0,
    modAmp: { attack: 0.5, decay: 0.1, sustain: 1.0, release: 0.5 },
    volumeDb: -7,
    mono: false
  },
  BELLS: {
    kind: "am",
    carrierWave: "sine",
    carrierAmp: { attack: 0.001, decay: 1.1, sustain: 0.0, release: 1.0 },
    modWave: "sine",
    harmonicity: 5.5,
    modAmp: { attack: 0.001, decay: 0.35, sustain: 0.05, release: 0.6 },
    volumeDb: -5,
    mono: false
  },
  MLTRON: {
    kind: "am",
    carrierWave: "sine",
    carrierAmp: { attack: 0.06, decay: 0.08, sustain: 0.94, release: 0.8 },
    modWave: "sine",
    harmonicity: 2.8,
    modAmp: { attack: 0.55, decay: 0.1, sustain: 0.88, release: 0.6 },
    volumeDb: -9,
    mono: false
  },
  WURLY: {
    kind: "fm",
    carrierWave: "triangle",
    carrierAmp: { attack: 0.001, decay: 0.28, sustain: 0.32, release: 1.4 },
    modWave: "square",
    harmonicity: 3.5,
    modulationIndex: 4.2,
    modAmp: { attack: 0.001, decay: 0.1, sustain: 0.06, release: 0.6 },
    volumeDb: -9,
    mono: false
  },
  KALIMBA: {
    kind: "fm",
    carrierWave: "sine",
    carrierAmp: { attack: 0.001, decay: 1.1, sustain: 0.0, release: 0.8 },
    modWave: "sine",
    harmonicity: 3.5,
    modulationIndex: 1.0,
    modAmp: { attack: 0.001, decay: 0.22, sustain: 0.0, release: 0.4 },
    volumeDb: -5,
    mono: false
  },
  SUPERSW: {
    kind: "mono-synth",
    oscillators: [makeFat("sawtooth", 3, 30)],
    amp: { attack: 0.006, decay: 0.12, sustain: 0.65, release: 0.9 },
    filter: {
      Q: 2.5,
      rolloff: -24,
      envelope: {
        attack: 0.006,
        decay: 0.12,
        sustain: 0.75,
        release: 0.6,
        baseFrequency: 600,
        octaves: 2.5
      }
    },
    volumeDb: -9,
    mono: true
  },
  JUNO: {
    kind: "mono-synth",
    oscillators: [makeFat("square", 2, 15)],
    amp: { attack: 0.012, decay: 0.08, sustain: 0.88, release: 0.7 },
    filter: {
      Q: 1.8,
      rolloff: -12,
      envelope: {
        attack: 0.01,
        decay: 0.1,
        sustain: 0.85,
        release: 0.5,
        baseFrequency: 500,
        octaves: 3
      }
    },
    volumeDb: -11,
    mono: true
  },
  ACID303: {
    kind: "mono-synth",
    oscillators: [makeOsc("sawtooth")],
    amp: { attack: 0.018, decay: 0.08, sustain: 0.88, release: 0.55 },
    filter: {
      Q: 7,
      rolloff: -24,
      envelope: {
        attack: 0.04,
        decay: 0.45,
        sustain: 0.68,
        release: 0.5,
        baseFrequency: 220,
        octaves: 2.6
      }
    },
    volumeDb: -18,
    mono: true,
    glide: 0.08
  }
};

/* -------------------------------------------------------- chord presets */

const CHORD_SPECS: Record<string, JamPresetSpec> = {
  PAD: {
    kind: "poly-synth",
    oscillators: [makeOsc("triangle8")],
    amp: { attack: 1.4, decay: 0.6, sustain: 0.72, release: 5 },
    volumeDb: -13,
    mono: false
  },
  STRINGS: {
    kind: "poly-synth",
    oscillators: [makeOsc("sawtooth8")],
    amp: { attack: 2.0, decay: 0.5, sustain: 0.88, release: 6 },
    volumeDb: -16,
    mono: false
  },
  ORGAN: {
    kind: "poly-synth",
    oscillators: [makeOsc("square")],
    amp: { attack: 0.008, decay: 0.01, sustain: 1.0, release: 0.08 },
    volumeDb: -19,
    mono: false
  },
  GLASS: {
    kind: "poly-synth",
    oscillators: [makeOsc("sine")],
    amp: { attack: 2.8, decay: 1.0, sustain: 0.55, release: 9 },
    volumeDb: -11,
    mono: false
  },
  CHOIR: {
    kind: "poly-synth",
    oscillators: [makeOsc("triangle8")],
    amp: { attack: 2.4, decay: 0.4, sustain: 0.88, release: 5.0 },
    volumeDb: -13,
    mono: false
  },
  CELLO: {
    kind: "poly-synth",
    oscillators: [makeOsc("sawtooth4")],
    amp: { attack: 1.0, decay: 0.3, sustain: 0.9, release: 6.0 },
    volumeDb: -16,
    mono: false
  },
  BRSST: {
    kind: "poly-synth",
    oscillators: [makeFat("sawtooth", 2, 20)],
    amp: { attack: 0.005, decay: 0.28, sustain: 0.05, release: 1.2 },
    volumeDb: -9,
    mono: false
  },
  SWPAD: {
    kind: "poly-synth",
    oscillators: [makeFat("sawtooth", 3, 25)],
    amp: { attack: 1.4, decay: 0.3, sustain: 0.88, release: 5.0 },
    volumeDb: -15,
    mono: false
  }
};

/* --------------------------------------------------------- bass presets */

const BASS_SPECS: Record<string, JamPresetSpec> = {
  ELECTRIC: {
    kind: "mono-synth",
    oscillators: [makeOsc("triangle")],
    amp: { attack: 0.04, decay: 0.45, sustain: 0.55, release: 2.2 },
    filter: {
      Q: 3.5,
      rolloff: -24,
      envelope: {
        attack: 0.06,
        decay: 0.45,
        sustain: 0.28,
        release: 2.2,
        baseFrequency: 110,
        octaves: 2.8
      }
    },
    volumeDb: -7,
    mono: true
  },
  SUB: {
    kind: "mono-synth",
    oscillators: [makeOsc("sine")],
    amp: { attack: 0.06, decay: 0.3, sustain: 0.85, release: 3.2 },
    filter: {
      Q: 1.5,
      rolloff: -24,
      envelope: {
        attack: 0.1,
        decay: 0.6,
        sustain: 0.7,
        release: 3.0,
        baseFrequency: 80,
        octaves: 1.5
      }
    },
    volumeDb: -9,
    mono: true
  },
  SYNTH: {
    kind: "mono-synth",
    oscillators: [makeOsc("sawtooth")],
    amp: { attack: 0.01, decay: 0.35, sustain: 0.4, release: 1.4 },
    filter: {
      Q: 5,
      rolloff: -24,
      envelope: {
        attack: 0.02,
        decay: 0.28,
        sustain: 0.18,
        release: 1.2,
        baseFrequency: 80,
        octaves: 3.8
      }
    },
    volumeDb: -9,
    mono: true
  },
  MOOG: {
    kind: "mono-synth",
    oscillators: [makeOsc("sawtooth")],
    amp: { attack: 0.005, decay: 0.2, sustain: 0.22, release: 1.2 },
    filter: {
      Q: 9,
      rolloff: -24,
      envelope: {
        attack: 0.004,
        decay: 0.16,
        sustain: 0.05,
        release: 1.2,
        baseFrequency: 60,
        octaves: 4.8
      }
    },
    volumeDb: -6,
    mono: true
  },
  FRETLESS: {
    kind: "mono-synth",
    oscillators: [makeOsc("triangle")],
    amp: { attack: 0.025, decay: 0.4, sustain: 0.72, release: 2.8 },
    filter: {
      Q: 1.8,
      rolloff: -12,
      envelope: {
        attack: 0.05,
        decay: 0.5,
        sustain: 0.55,
        release: 2.5,
        baseFrequency: 90,
        octaves: 1.8
      }
    },
    volumeDb: -5,
    mono: true,
    glide: 0.07
  },
  ACID: {
    kind: "mono-synth",
    oscillators: [makeOsc("sawtooth")],
    amp: { attack: 0.018, decay: 0.1, sustain: 0.88, release: 0.6 },
    filter: {
      Q: 7,
      rolloff: -24,
      envelope: {
        attack: 0.04,
        decay: 0.5,
        sustain: 0.68,
        release: 0.55,
        baseFrequency: 100,
        octaves: 2.6
      }
    },
    volumeDb: -17,
    mono: true,
    glide: 0.08
  },
  REESE: {
    kind: "mono-synth",
    oscillators: [makeFat("sawtooth", 2, 10)],
    amp: { attack: 0.015, decay: 0.5, sustain: 0.75, release: 2.0 },
    filter: {
      Q: 4,
      rolloff: -24,
      envelope: {
        attack: 0.02,
        decay: 0.6,
        sustain: 0.45,
        release: 1.5,
        baseFrequency: 55,
        octaves: 2.8
      }
    },
    volumeDb: -7,
    mono: true
  }
};

const SYNTH_SPECS: Record<JamInstrumentLayer, Record<string, JamPresetSpec>> = {
  melody: MELODY_SPECS,
  chords: CHORD_SPECS,
  bass: BASS_SPECS
};

/* ------------------------------------------------------------ coverage */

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

/* ------------------------------------------------------------ voice profile */

/** Which synthesis family produces a jam preset. */
export type JamPresetSource = "modal-fm" | "modal-am" | "modal-synth" | "modal-poly" | "jam-piano";

/** Pure, serialisable metadata describing how a jam preset is voiced. */
export interface JamVoiceProfile {
  readonly source: JamPresetSource;
  /** True for modal-16's Tone.MonoSynth voices (only one note sounds at a time). */
  readonly mono: boolean;
  /** Portamento time in seconds (0 = none); only meaningful when `mono`. */
  readonly glideSeconds: number;
  /** Extra output trim in dB on top of the recipe (0 = none). */
  readonly trimDb: number;
}

function sourceForSpec(spec: JamPresetSpec): JamPresetSource {
  switch (spec.kind) {
    case "fm":
      return "modal-fm";
    case "am":
      return "modal-am";
    case "mono-synth":
      return "modal-synth";
    case "poly-synth":
      return "modal-poly";
    case "piano":
      return "jam-piano";
  }
}

function catalogKeys(layer: JamInstrumentLayer): string[] {
  switch (layer) {
    case "melody":
      return Object.keys(MELODY_INSTRUMENTS);
    case "chords":
      return Object.keys(CHORD_INSTRUMENTS);
    case "bass":
      return Object.keys(BASS_INSTRUMENTS);
    default:
      return [];
  }
}

function computeVoiceProfile(layer: JamInstrumentLayer, preset: string): JamVoiceProfile {
  const spec = SYNTH_SPECS[layer][preset];
  if (!spec) {
    // Unreachable for catalog keys; keep the metadata total for safety.
    return { source: "modal-synth", mono: false, glideSeconds: 0, trimDb: 0 };
  }
  const mono = spec.mono;
  const glideSeconds =
    mono && spec.kind === "mono-synth" ? Math.max(0, spec.glide ?? 0) : 0;
  return {
    source: sourceForSpec(spec),
    mono,
    glideSeconds,
    trimDb: spec.trimDb ?? 0
  };
}

const JAM_LAYERS: readonly JamInstrumentLayer[] = ["melody", "chords", "bass"];

function buildVoiceProfiles(): Record<JamInstrumentLayer, Record<string, JamVoiceProfile>> {
  const profiles = {} as Record<JamInstrumentLayer, Record<string, JamVoiceProfile>>;
  for (const layer of JAM_LAYERS) {
    const byPreset: Record<string, JamVoiceProfile> = {};
    for (const preset of catalogKeys(layer)) {
      byPreset[preset] = computeVoiceProfile(layer, preset);
    }
    profiles[layer] = byPreset;
  }
  return profiles;
}

/**
 * Per-layer/per-preset voice metadata (source family, mono, glide, trim).
 * Pure data: safe to read from tests/UI documentation without Web Audio.
 */
export const JAM_VOICE_PROFILE: Readonly<
  Record<JamInstrumentLayer, Readonly<Record<string, JamVoiceProfile>>>
> = buildVoiceProfiles();

/** Profile for a known catalog preset, else null. */
export function jamVoiceProfile(
  layer: JamInstrumentLayer,
  preset: string
): JamVoiceProfile | null {
  const byPreset = JAM_VOICE_PROFILE[layer];
  if (!byPreset || !hasOwnKey(byPreset, preset)) {
    return null;
  }
  return byPreset[preset] ?? null;
}

/** True when the preset is one of modal-16's monophonic synth voices. */
export function isJamMonoPreset(layer: JamInstrumentLayer, preset: string): boolean {
  return jamVoiceProfile(layer, preset)?.mono ?? false;
}

/** Portamento time in seconds for a mono preset (0 for everything else). */
export function jamGlideSeconds(layer: JamInstrumentLayer, preset: string): number {
  return jamVoiceProfile(layer, preset)?.glideSeconds ?? 0;
}

/** Implementation family for a catalog preset, else null. */
export function jamPresetSource(
  layer: JamInstrumentLayer,
  preset: string
): JamPresetSource | null {
  return jamVoiceProfile(layer, preset)?.source ?? null;
}

/** Output calibration trim in dB for a preset (0 when no trim applies). */
export function jamVoiceTrimDb(layer: JamInstrumentLayer, preset: string): number {
  return jamVoiceProfile(layer, preset)?.trimDb ?? 0;
}

/* ------------------------------------------------------- recipe metadata */

export interface JamModulationMetadata {
  readonly type: "fm" | "am";
  readonly harmonicity: number;
  /** FM modulation index; null for AM. */
  readonly modulationIndex: number | null;
}

/**
 * Resolved oscillator layout for a catalog preset (flat list, including the
 * carrier/modulator pair for FM/AM and all partials for the piano). Null for
 * unknown/cross-layer presets.
 */
export function jamPresetOscillators(
  layer: JamInstrumentLayer,
  preset: string
): readonly JamOscillatorMetadata[] | null {
  const spec = SYNTH_SPECS[layer][preset];
  if (!spec) {
    return null;
  }
  switch (spec.kind) {
    case "fm":
    case "am":
      return [
        {
          wave: spec.carrierWave,
          harmonic: 1,
          detuneCents: 0,
          phaseCycles: 0,
          gain: 1,
          decaySeconds: null
        },
        {
          wave: spec.modWave,
          harmonic: spec.harmonicity,
          detuneCents: 0,
          phaseCycles: 0,
          gain: 1,
          decaySeconds: null
        }
      ];
    case "mono-synth":
    case "poly-synth":
      return resolveOscillatorLayers(spec.oscillators);
    case "piano":
      return resolveOscillatorLayers(spec.partials);
  }
}

/**
 * Filter rolloff used by the preset: −24 for the cascaded modal-16 filters,
 * −12 for single-biquad filters, null when the voice has no filter.
 */
export function jamPresetRolloff(
  layer: JamInstrumentLayer,
  preset: string
): -12 | -24 | null {
  const spec = SYNTH_SPECS[layer][preset];
  if (!spec) {
    return null;
  }
  if (spec.kind === "mono-synth" || spec.kind === "poly-synth") {
    return spec.filter ? spec.filter.rolloff ?? -12 : null;
  }
  if (spec.kind === "piano") {
    return -12;
  }
  return null;
}

/** FM/AM modulation metadata for a preset, or null for other families. */
export function jamPresetModulation(
  layer: JamInstrumentLayer,
  preset: string
): JamModulationMetadata | null {
  const spec = SYNTH_SPECS[layer][preset];
  if (!spec) {
    return null;
  }
  if (spec.kind === "fm") {
    return {
      type: "fm",
      harmonicity: spec.harmonicity,
      modulationIndex: spec.modulationIndex
    };
  }
  if (spec.kind === "am") {
    return { type: "am", harmonicity: spec.harmonicity, modulationIndex: null };
  }
  return null;
}

/* -------------------------------------------------------- drum recipes */

export interface JamKickRecipe {
  readonly bodyHz: number;
  readonly pitchStartHz: number;
  readonly pitchDecaySeconds: number;
  readonly attackSeconds: number;
  readonly ampDecaySeconds: number;
  readonly clickLevel: number;
  readonly clickDecaySeconds: number;
  readonly clickBandpassHz: number;
  readonly clickQ: number;
  readonly drive: number;
}

export interface JamSnareBodyMode {
  readonly hz: number;
  readonly wave: JamNativeWave;
  readonly gain: number;
  readonly decaySeconds: number;
}

export interface JamSnareRecipe {
  readonly bodyModes: readonly JamSnareBodyMode[];
  readonly attackSeconds: number;
  readonly noiseHighpassHz: number;
  readonly noiseBandpassHz: number;
  readonly noiseQ: number;
  readonly noiseGain: number;
  readonly noiseDecaySeconds: number;
  readonly snapGain: number;
  readonly snapHighpassHz: number;
  readonly snapDecaySeconds: number;
}

export interface JamHatStage {
  readonly seconds: number;
  readonly endLevel: number;
}

export interface JamHatRecipe {
  readonly fundamentalHz: number;
  readonly oscillatorRatios: readonly number[];
  readonly oscillatorGain: number;
  readonly highpassHz: number;
  readonly peakingHz: number;
  readonly peakingQ: number;
  readonly peakingGainDb: number;
  readonly metalBoost: number;
  readonly noiseHighpassHz: number;
  readonly noiseGain: number;
  readonly attackSeconds: number;
  readonly stages: readonly JamHatStage[];
}

export interface JamClapRecipe {
  readonly bursts: number;
  readonly burstSpacingSeconds: number;
  readonly burstDecaySeconds: number;
  readonly tailDecaySeconds: number;
  readonly highpassHz: number;
  readonly bandpassHz: number;
  readonly bandpassQ: number;
  /** Parallel bright noise layer for the airy 909-style clap top. */
  readonly airHighpassHz: number;
  readonly airGain: number;
}

export interface JamDrumProfile {
  readonly lane: JamDrumId;
  readonly volumeDb: number;
  readonly kick?: JamKickRecipe;
  readonly snare?: JamSnareRecipe;
  readonly hat?: JamHatRecipe;
  readonly clap?: JamClapRecipe;
}

/**
 * Classic drum-machine inspired recipes. Peaks were chosen so the kit stays
 * roughly balanced (kick > clap/snare > hats) while keeping enough headroom;
 * velocity scales each voice linearly in `buildDrumVoice`.
 */
export const JAM_DRUM_PROFILES: Readonly<Record<JamDrumId, JamDrumProfile>> = {
  kick: {
    lane: "kick",
    volumeDb: -1.3,
    kick: {
      // 808/909 hybrid tuned against the Tone reference measurements:
      // 52 Hz body, a 215→52 Hz drop over 60 ms (upper-bass punch, no kHz
      // sweep), a 580 ms exponential body ramp (measured against Tone's
      // MembraneSynth tail so the 52 Hz body is not gone after ~0.1 s), a 3 ms
      // low-level click and gentle saturation.
      bodyHz: 52,
      pitchStartHz: 215,
      pitchDecaySeconds: 0.06,
      attackSeconds: 0.001,
      ampDecaySeconds: 0.58,
      clickLevel: 0.12,
      clickDecaySeconds: 0.003,
      clickBandpassHz: 1800,
      clickQ: 0.9,
      drive: 1.15
    }
  },
  snare: {
    lane: "snare",
    volumeDb: -13,
    snare: {
      bodyModes: [
        { hz: 185, wave: "sine", gain: 0.55, decaySeconds: 0.075 },
        { hz: 330, wave: "triangle", gain: 0.32, decaySeconds: 0.06 }
      ],
      attackSeconds: 0.001,
      noiseHighpassHz: 1100,
      noiseBandpassHz: 3100,
      noiseQ: 0.8,
      noiseGain: 0.9,
      noiseDecaySeconds: 0.2,
      snapGain: 0.42,
      snapHighpassHz: 4500,
      snapDecaySeconds: 0.014
    }
  },
  hihat: {
    lane: "hihat",
    volumeDb: -11,
    hat: {
      fundamentalHz: 40,
      oscillatorRatios: [2, 3, 4.16, 5.43, 6.79, 8.21],
      oscillatorGain: 0.22,
      highpassHz: 7000,
      peakingHz: 9500,
      peakingQ: 1.2,
      peakingGainDb: 11,
      metalBoost: 3.5,
      noiseHighpassHz: 8000,
      noiseGain: 0.46,
      attackSeconds: 0.0005,
      stages: [{ seconds: 0.055, endLevel: 0.0001 }]
    }
  },
  clap: {
    lane: "clap",
    volumeDb: -3.5,
    clap: {
      bursts: 4,
      burstSpacingSeconds: 0.011,
      burstDecaySeconds: 0.008,
      tailDecaySeconds: 0.16,
      highpassHz: 650,
      bandpassHz: 1150,
      bandpassQ: 0.9,
      // Airy top: a parallel high-passed noise layer carries the 909 sizzle.
      airHighpassHz: 6000,
      airGain: 0.3
    }
  },
  openhat: {
    lane: "openhat",
    volumeDb: -8.5,
    hat: {
      fundamentalHz: 40,
      oscillatorRatios: [2, 3, 4.16, 5.43, 6.79, 8.21],
      oscillatorGain: 0.22,
      highpassHz: 7000,
      peakingHz: 9500,
      peakingQ: 1.2,
      peakingGainDb: 11,
      metalBoost: 3.5,
      noiseHighpassHz: 8000,
      noiseGain: 0.46,
      attackSeconds: 0.0005,
      stages: [
        { seconds: 0.03, endLevel: 0.22 },
        { seconds: 0.35, endLevel: 0.0001 }
      ]
    }
  }
};

/* -------------------------------------------------------- envelopes */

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

/** Simple attack → exponential decay to near-silence (one-shot drum parts). */
function scheduleDecayEnvelope(
  param: AudioParam,
  when: number,
  peak: number,
  attackSeconds: number,
  decaySeconds: number
): number {
  const safePeak = Math.max(0.0001, peak);
  const attack = Math.max(0.0002, attackSeconds);
  const decay = Math.max(0.002, decaySeconds);
  const end = when + attack + decay;
  param.cancelScheduledValues(when);
  param.setValueAtTime(0.0001, when);
  param.linearRampToValueAtTime(safePeak, when + attack);
  param.exponentialRampToValueAtTime(0.0001, end);
  return end;
}

/** One-shot hat: attack then a list of exponential decay stages. */
function scheduleHatEnvelope(
  param: AudioParam,
  when: number,
  attackSeconds: number,
  stages: readonly JamHatStage[]
): number {
  const attack = Math.max(0.0002, attackSeconds);
  param.cancelScheduledValues(when);
  param.setValueAtTime(0.0001, when);
  param.linearRampToValueAtTime(1, when + attack);
  let cursor = when + attack;
  for (const stage of stages) {
    cursor += Math.max(0.002, stage.seconds);
    param.exponentialRampToValueAtTime(Math.max(0.0001, stage.endLevel), cursor);
  }
  return cursor;
}

/** Multi-burst clap envelope: short bursts + one longer tail. */
function scheduleClapEnvelope(
  param: AudioParam,
  when: number,
  recipe: JamClapRecipe
): number {
  const bursts = Math.max(1, Math.floor(recipe.bursts));
  const spacing = Math.max(0.002, recipe.burstSpacingSeconds);
  const burstDecay = Math.max(0.002, recipe.burstDecaySeconds);
  const tailDecay = Math.max(0.01, recipe.tailDecaySeconds);
  param.cancelScheduledValues(when);
  param.setValueAtTime(0.0001, when);
  let lastStart = when;
  for (let index = 0; index < bursts; index += 1) {
    const start = when + index * spacing;
    lastStart = start;
    const isLast = index === bursts - 1;
    param.setValueAtTime(1, start);
    param.exponentialRampToValueAtTime(0.0001, start + (isLast ? tailDecay : burstDecay));
  }
  return lastStart + tailDecay;
}

/* -------------------------------------------------------- drive curve */

const SATURATION_CURVE_SIZE = 1024;

function softClipCurve(drive: number): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(new ArrayBuffer(SATURATION_CURVE_SIZE * 4));
  for (let index = 0; index < SATURATION_CURVE_SIZE; index += 1) {
    const x = (index / (SATURATION_CURVE_SIZE - 1)) * 2 - 1;
    curve[index] = Math.tanh(drive * x);
  }
  return curve;
}

const KICK_SATURATION_CURVE = softClipCurve(1.15);

/* --------------------------------------------------------- shared noise */

const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();

/** One shared, deterministic 2 s white-noise buffer per context. */
function sharedNoiseBuffer(ctx: BaseAudioContext): AudioBuffer {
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

/* ------------------------------------------------------------- voices */

interface BuiltVoice {
  sources: AudioScheduledSourceNode[];
  nodes: AudioNode[];
}

interface VoiceGlide {
  readonly fromFrequency: number;
  readonly seconds: number;
}

type VoiceBuilder = (
  ctx: BaseAudioContext,
  out: GainNode,
  pitch: number,
  velocity: number,
  when: number,
  duration: number,
  glide?: VoiceGlide
) => BuiltVoice;

/** Tone's internal −10 dB headroom for FM/AM modulators. */
const MODULATION_HEADROOM = dbToLinear(-10);

function velocityLevel(velocity: number): number {
  return clamp(velocity, 0, 127) / 127;
}

function presetPeak(volumeDb: number, trimDb: number | undefined, velocity: number): number {
  return Math.max(0.0001, dbToLinear(volumeDb + (trimDb ?? 0)) * velocityLevel(velocity));
}

function createStackOscillator(
  ctx: BaseAudioContext,
  part: JamOscillatorMetadata,
  baseFrequency: number,
  when: number,
  stopAt: number,
  glide: VoiceGlide | null,
  sources: AudioScheduledSourceNode[],
  nodes: AudioNode[]
): OscillatorNode {
  const osc = ctx.createOscillator();
  // Tone's per-oscillator phase offset (i/count cycles) is baked into the
  // periodic wave because OscillatorNode.start() only takes a start time.
  applyOscillatorWave(ctx, osc, part.wave, part.phaseCycles);
  const harmonic = part.harmonic;
  const targetFrequency = baseFrequency * harmonic;
  const glideFrom =
    glide !== null &&
    glide.seconds > 0 &&
    Number.isFinite(glide.fromFrequency) &&
    glide.fromFrequency > 0
      ? glide
      : null;
  if (glideFrom) {
    // Same pitch ramp on every stacked oscillator; detune cents stay relative.
    osc.frequency.setValueAtTime(glideFrom.fromFrequency * harmonic, when);
    osc.frequency.exponentialRampToValueAtTime(
      targetFrequency,
      when + glideFrom.seconds
    );
  } else {
    osc.frequency.value = targetFrequency;
  }
  osc.detune.value = part.detuneCents;
  osc.start(when);
  osc.stop(stopAt);
  sources.push(osc);
  nodes.push(osc);
  return osc;
}

/** Shared builder for Tone.Synth/MonoSynth-style additive/fat/filter voices. */
function buildStackVoice(
  ctx: BaseAudioContext,
  out: GainNode,
  spec: SynthPresetSpec,
  pitch: number,
  velocity: number,
  when: number,
  duration: number,
  glide?: VoiceGlide
): BuiltVoice {
  const sources: AudioScheduledSourceNode[] = [];
  const nodes: AudioNode[] = [];
  const peak = presetPeak(spec.volumeDb, spec.trimDb, velocity);

  let entry: AudioNode = out;
  const filters: BiquadFilterNode[] = [];
  if (spec.filter) {
    const filterCount = spec.filter.rolloff === -24 ? 2 : 1;
    for (let index = 0; index < filterCount; index += 1) {
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      // Both cascaded biquads get the same Q and cutoff (Tone's −24 filter).
      filter.Q.value = spec.filter.Q;
      filter.frequency.value = Math.max(
        10,
        spec.filter.frequency ?? spec.filter.envelope?.baseFrequency ?? 20000
      );
      filter.connect(entry);
      nodes.push(filter);
      filters.push(filter);
      entry = filter;
    }
  }

  const ampEnd = scheduleAmpEnvelope(out.gain, when, peak, spec.amp, duration);
  let filterEnd = ampEnd;
  if (spec.filter?.envelope) {
    for (const filter of filters) {
      filterEnd = Math.max(
        filterEnd,
        scheduleFilterEnvelope(filter.frequency, spec.filter.envelope, when, duration)
      );
    }
  }
  const end = Math.max(ampEnd, filterEnd) + 0.05;
  const baseFrequency = midiToFrequency(pitch);
  const oscillators = resolveOscillatorLayers(spec.oscillators);

  for (const part of oscillators) {
    const osc = createStackOscillator(
      ctx,
      part,
      baseFrequency,
      when,
      end,
      glide ?? null,
      sources,
      nodes
    );
    if (part.gain !== 1 || part.decaySeconds !== null) {
      const gainNode = ctx.createGain();
      const partialPeak = Math.max(0.0001, part.gain);
      if (part.decaySeconds !== null && part.decaySeconds > 0) {
        gainNode.gain.setValueAtTime(partialPeak, when);
        gainNode.gain.exponentialRampToValueAtTime(
          Math.max(0.0001, partialPeak * 0.04),
          when + Math.max(0.02, part.decaySeconds)
        );
      } else {
        gainNode.gain.value = partialPeak;
      }
      gainNode.connect(entry);
      nodes.push(gainNode);
      osc.connect(gainNode);
    } else {
      osc.connect(entry);
    }
  }

  return { sources, nodes };
}

/** Tone.FMSynth: carrier + modulator→carrier.frequency deviation. */
function buildFmVoice(
  ctx: BaseAudioContext,
  out: GainNode,
  spec: FmPresetSpec,
  pitch: number,
  velocity: number,
  when: number,
  duration: number
): BuiltVoice {
  const sources: AudioScheduledSourceNode[] = [];
  const nodes: AudioNode[] = [];
  const peak = presetPeak(spec.volumeDb, spec.trimDb, velocity);
  const carrierFrequency = midiToFrequency(pitch);

  const carrier = ctx.createOscillator();
  applyOscillatorWave(ctx, carrier, spec.carrierWave);
  carrier.frequency.value = carrierFrequency;

  const modulator = ctx.createOscillator();
  applyOscillatorWave(ctx, modulator, spec.modWave);
  modulator.frequency.value = carrierFrequency * spec.harmonicity;

  const modulationGain = ctx.createGain();
  modulationGain.gain.value = 0;
  modulator.connect(modulationGain);
  modulationGain.connect(carrier.frequency);
  carrier.connect(out);

  const carrierEnd = scheduleAmpEnvelope(
    out.gain,
    when,
    peak,
    spec.carrierAmp,
    duration
  );
  const deviation = carrierFrequency * spec.modulationIndex * MODULATION_HEADROOM;
  const modEnd = scheduleAmpEnvelope(
    modulationGain.gain,
    when,
    Math.max(0.0001, deviation),
    spec.modAmp,
    duration
  );
  const end = Math.max(carrierEnd, modEnd) + 0.05;
  carrier.start(when);
  modulator.start(when);
  carrier.stop(end);
  modulator.stop(end);
  sources.push(carrier, modulator);
  nodes.push(carrier, modulator, modulationGain);

  return { sources, nodes };
}

/** Tone.AMSynth: carrier × (0.5 + 0.1581·modOsc·modEnv). */
function buildAmVoice(
  ctx: BaseAudioContext,
  out: GainNode,
  spec: AmPresetSpec,
  pitch: number,
  velocity: number,
  when: number,
  duration: number
): BuiltVoice {
  const sources: AudioScheduledSourceNode[] = [];
  const nodes: AudioNode[] = [];
  const peak = presetPeak(spec.volumeDb, spec.trimDb, velocity);
  const carrierFrequency = midiToFrequency(pitch);

  const carrier = ctx.createOscillator();
  applyOscillatorWave(ctx, carrier, spec.carrierWave);
  carrier.frequency.value = carrierFrequency;

  const modulator = ctx.createOscillator();
  applyOscillatorWave(ctx, modulator, spec.modWave);
  modulator.frequency.value = carrierFrequency * spec.harmonicity;

  const amGain = ctx.createGain();
  amGain.gain.value = 0.5;
  const modulationGain = ctx.createGain();
  modulationGain.gain.value = 0;
  modulator.connect(modulationGain);
  modulationGain.connect(amGain.gain);
  carrier.connect(amGain);
  amGain.connect(out);

  const carrierEnd = scheduleAmpEnvelope(
    out.gain,
    when,
    peak,
    spec.carrierAmp,
    duration
  );
  const modEnd = scheduleAmpEnvelope(
    modulationGain.gain,
    when,
    Math.max(0.0001, 0.5 * MODULATION_HEADROOM),
    spec.modAmp,
    duration
  );
  const end = Math.max(carrierEnd, modEnd) + 0.05;
  carrier.start(when);
  modulator.start(when);
  carrier.stop(end);
  modulator.stop(end);
  sources.push(carrier, modulator);
  nodes.push(carrier, modulator, amGain, modulationGain);

  return { sources, nodes };
}

/** Jam-specific synthesized piano (see PIANO_SPEC). */
function buildPianoVoice(
  ctx: BaseAudioContext,
  out: GainNode,
  spec: PianoPresetSpec,
  pitch: number,
  velocity: number,
  when: number,
  duration: number
): BuiltVoice {
  const sources: AudioScheduledSourceNode[] = [];
  const nodes: AudioNode[] = [];
  const level = velocityLevel(velocity);
  const peak = presetPeak(spec.volumeDb, spec.trimDb, velocity);

  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.Q.value = 0.7;
  filter.frequency.value = clamp(
    spec.lowpassHz *
      (spec.lowpassVelocityFloor + (1 - spec.lowpassVelocityFloor) * level),
    200,
    20000
  );
  filter.connect(out);
  nodes.push(filter);

  const ampEnd = scheduleAmpEnvelope(out.gain, when, peak, spec.amp, duration);
  const baseFrequency = midiToFrequency(pitch);
  const oscillators = resolveOscillatorLayers(spec.partials);
  let sumOfSquares = 0;
  for (const part of oscillators) {
    sumOfSquares += part.gain * part.gain;
  }
  const normalization = spec.rmsGain / Math.sqrt(Math.max(1e-6, sumOfSquares));
  const oscillatorStop = ampEnd + 0.05;

  for (const part of oscillators) {
    const osc = createStackOscillator(
      ctx,
      part,
      baseFrequency,
      when,
      oscillatorStop,
      null,
      sources,
      nodes
    );
    const gainNode = ctx.createGain();
    const partialPeak = Math.max(0.0001, part.gain * normalization);
    if (part.decaySeconds !== null && part.decaySeconds > 0) {
      gainNode.gain.setValueAtTime(partialPeak, when);
      gainNode.gain.exponentialRampToValueAtTime(
        Math.max(0.0001, partialPeak * 0.04),
        when + Math.max(0.02, part.decaySeconds)
      );
    } else {
      gainNode.gain.value = partialPeak;
    }
    osc.connect(gainNode);
    gainNode.connect(filter);
    nodes.push(gainNode);
  }

  // Short filtered-noise hammer transient, mixed low and scaled by velocity.
  const hammer = spec.hammer;
  const noise = ctx.createBufferSource();
  noise.buffer = sharedNoiseBuffer(ctx);
  noise.loop = true;
  const hammerHighpass = ctx.createBiquadFilter();
  hammerHighpass.type = "highpass";
  hammerHighpass.frequency.value = hammer.highpassHz;
  hammerHighpass.Q.value = 0.7;
  const hammerBandpass = ctx.createBiquadFilter();
  hammerBandpass.type = "bandpass";
  hammerBandpass.frequency.value = hammer.bandpassHz;
  hammerBandpass.Q.value = hammer.bandpassQ;
  const hammerGain = ctx.createGain();
  const hammerEnd = scheduleDecayEnvelope(
    hammerGain.gain,
    when,
    Math.max(0.0001, hammer.level * level),
    hammer.attackSeconds,
    hammer.decaySeconds
  );
  noise.connect(hammerHighpass);
  hammerHighpass.connect(hammerBandpass);
  hammerBandpass.connect(hammerGain);
  hammerGain.connect(filter);
  noise.start(when);
  noise.stop(hammerEnd + 0.02);
  sources.push(noise);
  nodes.push(noise, hammerHighpass, hammerBandpass, hammerGain);

  return { sources, nodes };
}

/* ---------------------------------------------------------- drum voices */

function buildKickVoice(
  ctx: BaseAudioContext,
  out: GainNode,
  recipe: JamKickRecipe,
  when: number,
  sources: AudioScheduledSourceNode[],
  nodes: AudioNode[]
): void {
  // Low sine body with a short pitch drop from ~165 Hz to ~52 Hz (never kHz).
  const body = ctx.createOscillator();
  body.type = "sine";
  body.frequency.setValueAtTime(recipe.pitchStartHz, when);
  body.frequency.exponentialRampToValueAtTime(
    recipe.bodyHz,
    when + Math.max(0.005, recipe.pitchDecaySeconds)
  );
  const bodyGain = ctx.createGain();
  const bodyEnd = scheduleDecayEnvelope(
    bodyGain.gain,
    when,
    1,
    recipe.attackSeconds,
    recipe.ampDecaySeconds
  );
  body.connect(bodyGain);

  // Very short band-passed beater click for attack/punch.
  const click = ctx.createBufferSource();
  click.buffer = sharedNoiseBuffer(ctx);
  click.loop = true;
  const clickFilter = ctx.createBiquadFilter();
  clickFilter.type = "bandpass";
  clickFilter.frequency.value = recipe.clickBandpassHz;
  clickFilter.Q.value = recipe.clickQ;
  const clickGain = ctx.createGain();
  const clickEnd = scheduleDecayEnvelope(
    clickGain.gain,
    when,
    recipe.clickLevel,
    0.0002,
    recipe.clickDecaySeconds
  );
  click.connect(clickFilter);
  clickFilter.connect(clickGain);

  // Gentle tanh warmth/harmonics on the summed body + click.
  const mix = ctx.createGain();
  bodyGain.connect(mix);
  clickGain.connect(mix);
  const shaper = ctx.createWaveShaper();
  shaper.curve = KICK_SATURATION_CURVE;
  shaper.oversample = "2x";
  mix.connect(shaper);
  shaper.connect(out);

  body.start(when);
  body.stop(bodyEnd + 0.05);
  click.start(when);
  click.stop(clickEnd + 0.02);
  sources.push(body, click);
  nodes.push(
    body,
    bodyGain,
    click,
    clickFilter,
    clickGain,
    mix,
    shaper
  );
}

function buildSnareVoice(
  ctx: BaseAudioContext,
  out: GainNode,
  recipe: JamSnareRecipe,
  when: number,
  sources: AudioScheduledSourceNode[],
  nodes: AudioNode[]
): void {
  let longestEnd = when;

  // Two quick tonal modes + band-limited noise + a tiny high transient.
  for (const mode of recipe.bodyModes) {
    const osc = ctx.createOscillator();
    osc.type = mode.wave;
    osc.frequency.value = mode.hz;
    const gain = ctx.createGain();
    const end = scheduleDecayEnvelope(
      gain.gain,
      when,
      mode.gain,
      recipe.attackSeconds,
      mode.decaySeconds
    );
    osc.connect(gain);
    gain.connect(out);
    osc.start(when);
    osc.stop(end + 0.03);
    sources.push(osc);
    nodes.push(osc, gain);
    longestEnd = Math.max(longestEnd, end);
  }

  const noise = ctx.createBufferSource();
  noise.buffer = sharedNoiseBuffer(ctx);
  noise.loop = true;

  const noiseHighpass = ctx.createBiquadFilter();
  noiseHighpass.type = "highpass";
  noiseHighpass.frequency.value = recipe.noiseHighpassHz;
  noiseHighpass.Q.value = 0.7;
  const noiseBandpass = ctx.createBiquadFilter();
  noiseBandpass.type = "bandpass";
  noiseBandpass.frequency.value = recipe.noiseBandpassHz;
  noiseBandpass.Q.value = recipe.noiseQ;
  const noiseGain = ctx.createGain();
  const noiseEnd = scheduleDecayEnvelope(
    noiseGain.gain,
    when,
    recipe.noiseGain,
    recipe.attackSeconds,
    recipe.noiseDecaySeconds
  );
  noise.connect(noiseHighpass);
  noiseHighpass.connect(noiseBandpass);
  noiseBandpass.connect(noiseGain);
  noiseGain.connect(out);

  const snapHighpass = ctx.createBiquadFilter();
  snapHighpass.type = "highpass";
  snapHighpass.frequency.value = recipe.snapHighpassHz;
  snapHighpass.Q.value = 0.7;
  const snapGain = ctx.createGain();
  const snapEnd = scheduleDecayEnvelope(
    snapGain.gain,
    when,
    recipe.snapGain,
    0.0003,
    recipe.snapDecaySeconds
  );
  noise.connect(snapHighpass);
  snapHighpass.connect(snapGain);
  snapGain.connect(out);

  const end = Math.max(longestEnd, noiseEnd, snapEnd);
  noise.start(when);
  noise.stop(end + 0.03);
  sources.push(noise);
  nodes.push(
    noise,
    noiseHighpass,
    noiseBandpass,
    noiseGain,
    snapHighpass,
    snapGain
  );
}

function buildHatVoice(
  ctx: BaseAudioContext,
  out: GainNode,
  recipe: JamHatRecipe,
  when: number,
  sources: AudioScheduledSourceNode[],
  nodes: AudioNode[]
): void {
  const envelopeGain = ctx.createGain();
  const envEnd = scheduleHatEnvelope(
    envelopeGain.gain,
    when,
    recipe.attackSeconds,
    recipe.stages
  );
  envelopeGain.connect(out);

  const mix = ctx.createGain();
  mix.connect(envelopeGain);

  // Six inharmonic square oscillators = the classic metallic 808 hat source.
  const metalLevel = ctx.createGain();
  metalLevel.gain.value = recipe.oscillatorGain;
  for (const ratio of recipe.oscillatorRatios) {
    const osc = ctx.createOscillator();
    osc.type = "square";
    osc.frequency.value = recipe.fundamentalHz * ratio;
    osc.connect(metalLevel);
    osc.start(when);
    osc.stop(envEnd + 0.05);
    sources.push(osc);
    nodes.push(osc);
  }
  const metalHighpass = ctx.createBiquadFilter();
  metalHighpass.type = "highpass";
  metalHighpass.frequency.value = recipe.highpassHz;
  metalHighpass.Q.value = 0.7;
  const peaking = ctx.createBiquadFilter();
  peaking.type = "peaking";
  peaking.frequency.value = recipe.peakingHz;
  peaking.Q.value = recipe.peakingQ;
  peaking.gain.value = recipe.peakingGainDb;
  const metalBoost = ctx.createGain();
  metalBoost.gain.value = recipe.metalBoost;
  metalLevel.connect(metalHighpass);
  metalHighpass.connect(peaking);
  peaking.connect(metalBoost);
  metalBoost.connect(mix);

  // Noise layer supplies the sizzle/air above the metallic partials.
  const noise = ctx.createBufferSource();
  noise.buffer = sharedNoiseBuffer(ctx);
  noise.loop = true;
  const noiseHighpass = ctx.createBiquadFilter();
  noiseHighpass.type = "highpass";
  noiseHighpass.frequency.value = recipe.noiseHighpassHz;
  noiseHighpass.Q.value = 0.7;
  const noiseGain = ctx.createGain();
  noiseGain.gain.value = recipe.noiseGain;
  noise.connect(noiseHighpass);
  noiseHighpass.connect(noiseGain);
  noiseGain.connect(mix);
  noise.start(when);
  noise.stop(envEnd + 0.05);
  sources.push(noise);

  nodes.push(
    envelopeGain,
    mix,
    metalLevel,
    metalHighpass,
    peaking,
    metalBoost,
    noise,
    noiseHighpass,
    noiseGain
  );
}

function buildClapVoice(
  ctx: BaseAudioContext,
  out: GainNode,
  recipe: JamClapRecipe,
  when: number,
  sources: AudioScheduledSourceNode[],
  nodes: AudioNode[]
): void {
  const noise = ctx.createBufferSource();
  noise.buffer = sharedNoiseBuffer(ctx);
  noise.loop = true;
  const highpass = ctx.createBiquadFilter();
  highpass.type = "highpass";
  highpass.frequency.value = recipe.highpassHz;
  highpass.Q.value = 0.7;
  const bandpass = ctx.createBiquadFilter();
  bandpass.type = "bandpass";
  bandpass.frequency.value = recipe.bandpassHz;
  bandpass.Q.value = recipe.bandpassQ;

  // Parallel bright noise layer (high-passed air) keeps the 1.15 kHz body for
  // the clap's "clap" character while restoring the 909-style airy top end.
  const airHighpass = ctx.createBiquadFilter();
  airHighpass.type = "highpass";
  airHighpass.frequency.value = recipe.airHighpassHz;
  airHighpass.Q.value = 0.7;
  const airGain = ctx.createGain();
  airGain.gain.value = recipe.airGain;
  const mix = ctx.createGain();
  const envelopeGain = ctx.createGain();
  const end = scheduleClapEnvelope(envelopeGain.gain, when, recipe);
  noise.connect(highpass);
  highpass.connect(bandpass);
  bandpass.connect(mix);
  noise.connect(airHighpass);
  airHighpass.connect(airGain);
  airGain.connect(mix);
  mix.connect(envelopeGain);
  envelopeGain.connect(out);
  noise.start(when);
  noise.stop(end + 0.03);

  sources.push(noise);
  nodes.push(noise, highpass, bandpass, airHighpass, airGain, mix, envelopeGain);
}

function buildDrumVoice(
  ctx: BaseAudioContext,
  out: GainNode,
  lane: JamDrumId,
  velocity: number,
  when: number,
  _duration: number
): BuiltVoice {
  const recipe = JAM_DRUM_PROFILES[lane];
  const sources: AudioScheduledSourceNode[] = [];
  const nodes: AudioNode[] = [];
  out.gain.value = Math.max(0.0001, dbToLinear(recipe.volumeDb) * velocityLevel(velocity));

  switch (lane) {
    case "kick":
      if (recipe.kick) {
        buildKickVoice(ctx, out, recipe.kick, when, sources, nodes);
      }
      break;
    case "snare":
      if (recipe.snare) {
        buildSnareVoice(ctx, out, recipe.snare, when, sources, nodes);
      }
      break;
    case "hihat":
    case "openhat":
      if (recipe.hat) {
        buildHatVoice(ctx, out, recipe.hat, when, sources, nodes);
      }
      break;
    case "clap":
      if (recipe.clap) {
        buildClapVoice(ctx, out, recipe.clap, when, sources, nodes);
      }
      break;
  }

  return { sources, nodes };
}

function buildPresetVoice(
  ctx: BaseAudioContext,
  out: GainNode,
  spec: JamPresetSpec,
  pitch: number,
  velocity: number,
  when: number,
  duration: number,
  glide?: VoiceGlide
): BuiltVoice {
  switch (spec.kind) {
    case "fm":
      return buildFmVoice(ctx, out, spec, pitch, velocity, when, duration);
    case "am":
      return buildAmVoice(ctx, out, spec, pitch, velocity, when, duration);
    case "mono-synth":
    case "poly-synth":
      return buildStackVoice(ctx, out, spec, pitch, velocity, when, duration, glide);
    case "piano":
      return buildPianoVoice(ctx, out, spec, pitch, velocity, when, duration);
  }
}

/* ----------------------------------------------------------- adapters */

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

  /**
   * Fade the voice out and stop every source (noteOff / allNotesOff / mono
   * voice cut). `fadeSeconds` is the total fade-to-stop window; the default
   * keeps the original 40 ms release, mono note cuts use ~15 ms.
   */
  stop(when: number, fadeSeconds = 0.04): void {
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
    const fade = Math.max(0.01, Math.min(0.2, fadeSeconds));
    const at = Math.max(when, this.startAt);
    try {
      this.out.gain.cancelScheduledValues(at);
      this.out.gain.setTargetAtTime(0.0001, at, fade / 4);
    } catch {
      // Gain automation on a disconnected node is harmless.
    }
    for (const source of this.sources) {
      try {
        source.stop(at + fade);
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

interface JamInstrumentOptions {
  readonly mono: boolean;
  readonly glideSeconds: number;
}

const POLY_MAX_VOICES = 64;
const MONO_MAX_VOICES = 8;
/** Short fade used when a mono note cuts the previous note (modal-16 steals). */
const MONO_VOICE_FADE_SECONDS = 0.015;

/**
 * Adapter shared by all synth and drum voices. With `options.mono` it behaves
 * like modal-16's Tone.MonoSynth: a new note cuts the previous note at its
 * scheduled time (never before the previous note's start) and, when
 * `glideSeconds > 0`, slides from the last pitch. Portamento memory resets on
 * `allNotesOff()` and `dispose()` so a fresh transport starts at the first
 * note's own pitch.
 */
class JamPolyInstrument implements InstrumentAdapter {
  readonly ready: Promise<void> = Promise.resolve();

  private readonly voices = new Set<JamVoice>();
  private activeMonoVoice: JamVoice | null = null;
  private lastPitch: number | null = null;

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly destination: AudioNode,
    private readonly build: VoiceBuilder,
    private readonly maxVoices = POLY_MAX_VOICES,
    private readonly options: JamInstrumentOptions = { mono: false, glideSeconds: 0 }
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

    if (this.options.mono) {
      this.startMonoVoice(pitch, velocity, when, start, duration);
      return;
    }

    const voice = new JamVoice(this.ctx, this.destination, pitch, start, (out) =>
      this.build(this.ctx, out, pitch, velocity, start, duration)
    );
    voice.onEnded = (ended) => {
      this.voices.delete(ended);
    };
    this.voices.add(voice);
    this.enforceVoiceLimit(start);
  }

  noteOff(pitch: number, when: number): void {
    if (this.options.mono) {
      const active = this.activeMonoVoice;
      if (active && active.pitch === pitch && !active.isReleased) {
        active.stop(when);
        return;
      }
    }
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
    this.activeMonoVoice = null;
    // Reset portamento: the next note after a stop starts on its own pitch.
    this.lastPitch = null;
  }

  dispose(): void {
    for (const voice of [...this.voices]) {
      voice.dispose();
    }
    this.voices.clear();
    this.activeMonoVoice = null;
    this.lastPitch = null;
  }

  private startMonoVoice(
    pitch: number,
    velocity: number,
    when: number,
    start: number,
    duration: number
  ): void {
    const glideSeconds = Math.max(0, this.options.glideSeconds);
    const glide: VoiceGlide | undefined =
      glideSeconds > 0 && this.lastPitch !== null
        ? { fromFrequency: midiToFrequency(this.lastPitch), seconds: glideSeconds }
        : undefined;

    const previous = this.activeMonoVoice;
    if (previous) {
      // Cut at the new note's scheduled time. JamVoice.stop() fades the old
      // note over ~15 ms and cancels it outright if it has not started yet, so
      // look-ahead scheduling never leaves two bass/lead notes stacked.
      previous.stop(when, MONO_VOICE_FADE_SECONDS);
    }

    const voice = new JamVoice(this.ctx, this.destination, pitch, start, (out) =>
      this.build(this.ctx, out, pitch, velocity, start, duration, glide)
    );
    voice.onEnded = (ended) => {
      this.voices.delete(ended);
      if (this.activeMonoVoice === ended) {
        this.activeMonoVoice = null;
      }
    };
    this.voices.add(voice);
    this.activeMonoVoice = voice;
    this.lastPitch = pitch;
    this.enforceVoiceLimit(start);
  }

  private enforceVoiceLimit(now: number): void {
    while (this.voices.size > this.maxVoices) {
      const oldest = this.voices.values().next().value as JamVoice | undefined;
      if (!oldest) {
        return;
      }
      oldest.stop(now);
      this.voices.delete(oldest);
    }
  }
}

/* ----------------------------------------------------------- factories */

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
  const spec = SYNTH_SPECS[layer][preset];
  if (!spec) {
    throw new Error(`Jam ${layer} preset "${preset}" has no voice implementation`);
  }
  const mono = spec.mono;
  const glideSeconds =
    mono && spec.kind === "mono-synth" ? Math.max(0, spec.glide ?? 0) : 0;
  return new JamPolyInstrument(
    ctx,
    destination,
    (audioCtx, out, pitch, velocity, when, duration, glide) =>
      buildPresetVoice(audioCtx, out, spec, pitch, velocity, when, duration, glide),
    mono ? MONO_MAX_VOICES : POLY_MAX_VOICES,
    { mono, glideSeconds }
  );
}

/** Creates one of the five classic drum voices. */
export function createJamDrum(
  ctx: BaseAudioContext,
  destination: AudioNode,
  lane: JamDrumId
): InstrumentAdapter {
  if (!hasOwnKey(JAM_DRUM_PROFILES, lane)) {
    throw new Error(`Unknown jam drum lane "${String(lane)}"`);
  }
  return new JamPolyInstrument(
    ctx,
    destination,
    (audioCtx, out, _pitch, velocity, when, duration) =>
      buildDrumVoice(audioCtx, out, lane, velocity, when, duration),
    POLY_MAX_VOICES
  );
}
