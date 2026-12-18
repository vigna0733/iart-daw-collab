/**
 * Browser voices for the v3 "Modal 16" live jam sequencer.
 *
 * modal-16 builds its sounds with Tone.js synths. This module re-creates the
 * remaining ones (supersaw / Juno / Acid / string and pad polys / the Moog-ish
 * bass family) with plain Web Audio oscillators, biquad filters and gain
 * envelopes, and ports the five drum voices from Tone's MembraneSynth and
 * NoiseSynth. Instruments already tuned in v2.18 (FM Rhodes, AM vibes / bells /
 * tape flute, Wurly, Kalimba, warm pad) reuse the kit recipes through
 * `createInstrument`; the piano gets a brighter jam-specific recipe below.
 *
 * Sequencer-specific tuning (short 16-step loops, 4n. bass notes, mono leads):
 *  - modal-16's Tone.MonoSynth presets — melody `SUPERSW`, `JUNO`, `ACID303`
 *    and every bass preset — play through a monophonic adapter: a new note
 *    fades the previous note out at the new note's scheduled time (~15 ms), so
 *    long bass releases and scheduler look-ahead never stack notes. The
 *    fretless and acid voices glide from the previous pitch like modal-16.
 *  - The electric bass uses modal-16's triangle MonoSynth recipe instead of the
 *    kit's electric bass, so every bass lane is tight and mono.
 *  - The jam piano is a new percussive, multi-partial recipe (see `PIANO_SPEC`).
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
  /** Harmonic multiplier of the note frequency (default 1). */
  readonly harmonic?: number;
  /** Relative gain of this partial inside the oscillator mix (default 1). */
  readonly gain?: number;
  /**
   * When set, this partial gets its own gain stage that decays exponentially
   * to 4% of `gain` over this many seconds (used for piano upper partials).
   */
  readonly decay?: number;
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
  /** Static low-pass cutoff when there is no filter envelope (default 20 kHz). */
  readonly frequency?: number;
  readonly envelope?: FilterEnvelopeSpec;
}

interface SynthPresetSpec {
  readonly oscillators: readonly OscillatorPart[];
  readonly amp: EnvelopeSpec;
  readonly filter?: FilterSpec;
  /** Tone.js `volume` (dB). */
  readonly volumeDb: number;
  /**
   * True for modal-16's Tone.MonoSynth voices. A mono adapter fades the
   * previous note at the new note's scheduled time (even inside look-ahead).
   */
  readonly mono: boolean;
  /** Portamento time in seconds for mono voices (undefined/0 = no glide). */
  readonly glide?: number;
  /** Extra output trim in dB on top of `volumeDb` (default 0). */
  readonly trimDb?: number;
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
 * Jam-specific piano (replaces the kit `piano` reuse). Compared with the v2.18
 * kit recipe it is brighter and more percussive: a triangle + sine body with
 * octave, twelfth and double-octave partials whose own decays are progressively
 * shorter, a fast amp attack that settles to a low sustain, a 5.2 kHz low-pass
 * and a 1.6 s release. It stays polyphonic, like modal-16's sampler piano.
 */
const PIANO_SPEC: SynthPresetSpec = {
  oscillators: [
    { type: "triangle", detuneCents: 0, harmonic: 1, gain: 0.8, decay: 2.2 },
    { type: "sine", detuneCents: 0, harmonic: 1, gain: 0.3, decay: 1.6 },
    { type: "sine", detuneCents: 0, harmonic: 2, gain: 0.36, decay: 0.9 },
    { type: "sine", detuneCents: 0, harmonic: 3, gain: 0.22, decay: 0.55 },
    { type: "sine", detuneCents: 0, harmonic: 4, gain: 0.12, decay: 0.35 }
  ],
  amp: { attack: 0.003, decay: 1.4, sustain: 0.22, release: 1.6 },
  filter: { Q: 0.7, frequency: 5200 },
  volumeDb: -8,
  mono: false
};

/**
 * Presets re-implemented below. Every other catalog key is covered by the
 * v2.18 kit recipes in `KIT_REUSE`.
 *
 * Tone types like `triangle8` / `sawtooth8` are additive oscillators with a
 * fixed partial count; a single band-limited Web Audio oscillator of the same
 * waveform is the accepted approximation here.
 */
const MELODY_SPECS: Record<string, SynthPresetSpec> = {
  PIANO: PIANO_SPEC,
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
    volumeDb: -9,
    mono: true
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
    volumeDb: -11,
    mono: true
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
    volumeDb: -18,
    mono: true,
    glide: 0.08
  }
};

const CHORD_SPECS: Record<string, SynthPresetSpec> = {
  STRINGS: {
    oscillators: single("sawtooth"),
    amp: { attack: 2.0, decay: 0.5, sustain: 0.88, release: 6 },
    volumeDb: -16,
    mono: false
  },
  ORGAN: {
    oscillators: single("square"),
    amp: { attack: 0.008, decay: 0.01, sustain: 1.0, release: 0.08 },
    volumeDb: -19,
    mono: false
  },
  GLASS: {
    oscillators: single("sine"),
    amp: { attack: 2.8, decay: 1.0, sustain: 0.55, release: 9 },
    volumeDb: -11,
    mono: false
  },
  CHOIR: {
    oscillators: single("triangle"),
    amp: { attack: 2.4, decay: 0.4, sustain: 0.88, release: 5.0 },
    volumeDb: -13,
    mono: false
  },
  CELLO: {
    oscillators: single("sawtooth"),
    amp: { attack: 1.0, decay: 0.3, sustain: 0.9, release: 6.0 },
    volumeDb: -16,
    mono: false
  },
  BRSST: {
    oscillators: fat("sawtooth", 2, 20),
    amp: { attack: 0.005, decay: 0.28, sustain: 0.05, release: 1.2 },
    volumeDb: -9,
    mono: false
  },
  SWPAD: {
    oscillators: fat("sawtooth", 3, 25),
    amp: { attack: 1.4, decay: 0.3, sustain: 0.88, release: 5.0 },
    volumeDb: -15,
    mono: false
  }
};

const BASS_SPECS: Record<string, SynthPresetSpec> = {
  // modal-16 electricBass: triangle MonoSynth, tight 4n. notes, no glide.
  ELECTRIC: {
    oscillators: single("triangle"),
    amp: { attack: 0.04, decay: 0.45, sustain: 0.55, release: 2.2 },
    filter: {
      Q: 3.5,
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
    volumeDb: -9,
    mono: true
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
    volumeDb: -9,
    mono: true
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
    volumeDb: -6,
    mono: true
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
    volumeDb: -5,
    mono: true,
    glide: 0.07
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
    volumeDb: -17,
    mono: true,
    glide: 0.08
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
    volumeDb: -7,
    mono: true
  }
};

const SYNTH_SPECS: Record<JamInstrumentLayer, Record<string, SynthPresetSpec>> = {
  melody: MELODY_SPECS,
  chords: CHORD_SPECS,
  bass: BASS_SPECS
};

/** Modal-16 presets kept as the v2.18 kit recipes (piano and ELECTRIC are jam voices). */
const KIT_REUSE: Record<JamInstrumentLayer, Record<string, KitPresetId>> = {
  melody: {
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
  bass: {}
};

/**
 * Output level calibration (dB) for the reused v2.18 kit voices.
 *
 * Jam layers pass MIDI velocity 0..127 to every adapter. The v2.18 kit recipes
 * scale by velocity/100 (clamped 0.05..1.25), while the jam synth builder
 * scales by velocity/127, so an untouched kit voice sits ~2 dB hot. The trims
 * below offset that plus the small difference between each kit recipe's peak
 * and `10^(modal-16 volume / 20) · 100/127`, using the modal-16 volumes
 * (RHODES/VIBES -7, BELLS/KALIMBA -5, MLTRON/WURLY -9, PAD -13 dB). The result
 * keeps the reused timbres level-matched to the modal synths and drums in the
 * sequencer mix without touching `kit.ts`.
 */
const KIT_TRIM_DB: Record<JamInstrumentLayer, Record<string, number>> = {
  melody: {
    RHODES: -0.2,
    VIBES: 0.3,
    BELLS: 0.45,
    MLTRON: -0.6,
    WURLY: -0.6,
    KALIMBA: 0.45
  },
  chords: {
    PAD: -1.1
  },
  bass: {}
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

/* ------------------------------------------------------------ voice profile */

/** Which implementation family produces a jam preset. */
export type JamPresetSource = "kit" | "jam-piano" | "modal-synth";

/** Pure, serialisable metadata describing how a jam preset is voiced. */
export interface JamVoiceProfile {
  readonly source: JamPresetSource;
  /** True for modal-16's Tone.MonoSynth voices (only one note sounds at a time). */
  readonly mono: boolean;
  /** Portamento time in seconds (0 = none); only meaningful when `mono`. */
  readonly glideSeconds: number;
  /** Extra output trim in dB on top of the voice recipe (0 = none). */
  readonly trimDb: number;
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
  if (layer === "melody" && preset === "PIANO") {
    return { source: "jam-piano", mono: false, glideSeconds: 0, trimDb: 0 };
  }
  const kitPreset = KIT_REUSE[layer][preset];
  if (kitPreset !== undefined) {
    return {
      source: "kit",
      mono: false,
      glideSeconds: 0,
      trimDb: KIT_TRIM_DB[layer][preset] ?? 0
    };
  }
  const spec = SYNTH_SPECS[layer][preset];
  if (spec !== undefined) {
    return {
      source: "modal-synth",
      mono: spec.mono,
      glideSeconds: spec.mono ? Math.max(0, spec.glide ?? 0) : 0,
      trimDb: spec.trimDb ?? 0
    };
  }
  // Unreachable for catalog keys; keep the metadata total for safety.
  return { source: "modal-synth", mono: false, glideSeconds: 0, trimDb: 0 };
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
 * Pure data: safe to read from tests and UI documentation without Web Audio.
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

/** Portamento info handed to the voice builder for a mono note. */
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

function buildSynthVoice(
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
  const level = clamp(velocity, 0, 127) / 127;
  const peak = Math.max(
    0.0001,
    dbToLinear(spec.volumeDb + (spec.trimDb ?? 0)) * level
  );

  let entry: AudioNode = out;
  let filter: BiquadFilterNode | null = null;
  if (spec.filter) {
    filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.Q.value = spec.filter.Q;
    filter.frequency.value = Math.max(
      10,
      spec.filter.frequency ?? spec.filter.envelope?.baseFrequency ?? 20000
    );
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
  const glideFrom =
    glide !== undefined &&
    glide.seconds > 0 &&
    Number.isFinite(glide.fromFrequency) &&
    glide.fromFrequency > 0
      ? glide
      : null;
  const glideEnd = glideFrom ? when + glideFrom.seconds : when;

  for (const part of spec.oscillators) {
    const harmonic = part.harmonic ?? 1;
    const partGain = part.gain ?? 1;

    let destination: AudioNode = mix;
    if (part.decay !== undefined || partGain !== 1) {
      const partialGain = ctx.createGain();
      const partialPeak = Math.max(0.0001, partGain);
      if (part.decay !== undefined && part.decay > 0) {
        // Upper partials fade faster than the main amp envelope so attacks
        // stay bright and the tail settles naturally.
        partialGain.gain.setValueAtTime(partialPeak, when);
        partialGain.gain.exponentialRampToValueAtTime(
          Math.max(0.0001, partialPeak * 0.04),
          when + Math.max(0.02, part.decay)
        );
      } else {
        partialGain.gain.value = partialPeak;
      }
      partialGain.connect(mix);
      destination = partialGain;
      nodes.push(partialGain);
    }

    const osc = ctx.createOscillator();
    osc.type = part.type;
    const targetFrequency = frequency * harmonic;
    if (glideFrom) {
      // Same pitch ramp on every stacked oscillator; detune cents stay
      // relative to the sliding fundamental.
      osc.frequency.setValueAtTime(glideFrom.fromFrequency * harmonic, when);
      osc.frequency.exponentialRampToValueAtTime(targetFrequency, glideEnd);
    } else {
      osc.frequency.value = targetFrequency;
    }
    osc.detune.value = part.detuneCents;
    osc.connect(destination);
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
 * Adapter shared by the modal-style synths and the drum voices. With
 * `options.mono` it behaves like modal-16's Tone.MonoSynth: a new note cuts
 * the previous note at its scheduled time (never before the previous note's
 * start) and, when `glideSeconds > 0`, slides from the last pitch. Portamento
 * memory resets on `allNotesOff()` and `dispose()` so a fresh transport starts
 * at the first note's own pitch.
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

/** Applies a small output trim to a reused kit adapter without touching `kit.ts`. */
class TrimmedInstrument implements InstrumentAdapter {
  readonly ready: Promise<void>;

  constructor(
    private readonly inner: InstrumentAdapter,
    private readonly trim: GainNode
  ) {
    this.ready = inner.ready;
  }

  noteOn(
    pitch: number,
    velocity: number,
    when: number,
    durationSeconds?: number
  ): void {
    this.inner.noteOn(pitch, velocity, when, durationSeconds);
  }

  noteOff(pitch: number, when: number): void {
    this.inner.noteOff(pitch, when);
  }

  allNotesOff(when: number): void {
    this.inner.allNotesOff(when);
  }

  dispose(): void {
    this.inner.dispose();
    try {
      this.trim.disconnect();
    } catch {
      // Already disconnected.
    }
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

  const profile = jamVoiceProfile(layer, preset);
  const kitPreset = KIT_REUSE[layer][preset];
  if (kitPreset !== undefined) {
    const trimDb = profile?.trimDb ?? 0;
    if (trimDb === 0) {
      return createInstrument(
        ctx,
        destination,
        { kind: "synth", preset: kitPreset },
        POLY_MAX_VOICES
      );
    }
    const trim = ctx.createGain();
    trim.gain.value = dbToLinear(trimDb);
    trim.connect(destination);
    return new TrimmedInstrument(
      createInstrument(ctx, trim, { kind: "synth", preset: kitPreset }, POLY_MAX_VOICES),
      trim
    );
  }

  const spec = SYNTH_SPECS[layer][preset];
  if (spec === undefined) {
    throw new Error(`Jam ${layer} preset "${preset}" has no voice implementation`);
  }
  const mono = spec.mono;
  const glideSeconds = mono ? Math.max(0, spec.glide ?? 0) : 0;
  return new JamPolyInstrument(
    ctx,
    destination,
    (audioCtx, out, pitch, velocity, when, duration, glide) =>
      buildSynthVoice(audioCtx, out, spec, pitch, velocity, when, duration, glide),
    mono ? MONO_MAX_VOICES : POLY_MAX_VOICES,
    { mono, glideSeconds }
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
    POLY_MAX_VOICES
  );
}
