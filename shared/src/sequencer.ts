/**
 * v3 "Modal 16" live jam sequencer model (shared).
 *
 * A room is a 16-step, 8-lane instrument: melody / chords / bass plus
 * kick / snare / hi-hat / clap / open-hat. Every lane can either run on its
 * own (probabilistic modal patterns that drift with the harmony) or be
 * claimed by a member who then owns its pattern and controls until they leave.
 *
 * The state is intentionally self-contained and JSON-serialisable; the server
 * is authoritative, clients render/play the same object. Nothing here touches
 * the DAW document model (`Project` / `Track` / `Clip`) — the two room kinds
 * only share the session/credential layer.
 *
 * Ported from modal-16 (MIT, https://github.com/madmonk13/modal-16): pattern
 * densities, chord picking, harmonic progressions and drift rules follow its
 * implementation; the pitch model uses MIDI numbers instead of note names.
 */

import type { ValidationIssue, ValidationResult } from "./validation.js";

export const SEQUENCER_STEPS = 16;
export const SEQUENCER_TRACKS = [
  "melody",
  "chords",
  "bass",
  "kick",
  "snare",
  "hihat",
  "clap",
  "openhat"
] as const;
export type SequencerTrackId = (typeof SEQUENCER_TRACKS)[number];

export const SEQUENCER_MELODIC_TRACKS = ["melody", "chords", "bass"] as const;
export type SequencerMelodicTrackId = (typeof SEQUENCER_MELODIC_TRACKS)[number];

export const SEQUENCER_DRUM_TRACKS = ["kick", "snare", "hihat", "clap", "openhat"] as const;
export type SequencerDrumTrackId = (typeof SEQUENCER_DRUM_TRACKS)[number];

export const SEQUENCER_SCALES = [
  "dorian",
  "phrygian",
  "aeolian",
  "pentatonic",
  "mixolydian"
] as const;
export type SequencerScale = (typeof SEQUENCER_SCALES)[number];

export const SEQUENCER_SCALE_INTERVALS: Record<SequencerScale, readonly number[]> = {
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  aeolian: [0, 2, 3, 5, 7, 8, 10],
  pentatonic: [0, 3, 5, 7, 10],
  mixolydian: [0, 2, 4, 5, 7, 9, 10]
};

export const NOTE_NAMES = [
  "C",
  "C#",
  "D",
  "D#",
  "E",
  "F",
  "F#",
  "G",
  "G#",
  "A",
  "A#",
  "B"
] as const;

/** Root progressions (semitones above the key root), same table as modal-16. */
export const HARMONIC_PROGRESSIONS = {
  STATIC: [0],
  "i-bVII": [0, 10],
  "i-bII": [0, 1],
  "i-bVI": [0, 8],
  "i-bIII": [0, 3],
  "i-iv": [0, 5],
  "i-bVI-bVII": [0, 8, 10],
  "i-bIII-bVII": [0, 3, 10],
  "i-iv-bVII": [0, 5, 10],
  CIRCLE4: [0, 5, 10, 3, 8, 1, 6, 11],
  CIRCLE5: [0, 7, 2, 9, 4, 11, 6, 1]
} as const;
export type HarmonicProgressionId = keyof typeof HARMONIC_PROGRESSIONS;
export const HARMONIC_PROGRESSION_IDS = Object.keys(
  HARMONIC_PROGRESSIONS
) as HarmonicProgressionId[];

export const MELODY_INSTRUMENTS = {
  PIANO: "Piano",
  RHODES: "Rhodes FM",
  VIBES: "Vibraphone",
  BELLS: "Bells",
  MLTRON: "Mlt. Flute",
  WURLY: "Wurlitzer",
  KALIMBA: "Kalimba",
  SUPERSW: "Supersaw",
  JUNO: "Juno Lead",
  ACID303: "Acid 303"
} as const;
export type MelodyInstrumentId = keyof typeof MELODY_INSTRUMENTS;

export const CHORD_INSTRUMENTS = {
  PAD: "Warm Pad",
  STRINGS: "Strings",
  ORGAN: "Organ",
  GLASS: "Glass",
  CHOIR: "Tape Choir",
  CELLO: "Cello Ens.",
  BRSST: "Brass Stab",
  SWPAD: "Synth Pad"
} as const;
export type ChordInstrumentId = keyof typeof CHORD_INSTRUMENTS;

export const BASS_INSTRUMENTS = {
  ELECTRIC: "Electric",
  SUB: "Sub",
  SYNTH: "Synth",
  MOOG: "Moog",
  FRETLESS: "Fretless",
  ACID: "Acid 303",
  REESE: "Reese"
} as const;
export type BassInstrumentId = keyof typeof BASS_INSTRUMENTS;

export const DRUM_LABELS: Record<SequencerDrumTrackId, string> = {
  kick: "KICK",
  snare: "SNARE",
  hihat: "HI-HAT",
  clap: "CLAP",
  openhat: "OPEN HT"
};

/** Modal-16 octave pools per melodic lane. */
export const SEQUENCER_OCTAVES: Record<SequencerMelodicTrackId, readonly number[]> = {
  melody: [4, 5],
  chords: [3, 4],
  bass: [2, 3]
};

/** Note lengths in 16th-note steps (modal-16: 8n / 2n / 4n. / drums). */
export const SEQUENCER_NOTE_STEPS: Record<SequencerTrackId, number> = {
  melody: 2,
  chords: 8,
  bass: 6,
  kick: 2,
  snare: 2,
  hihat: 1,
  clap: 2,
  openhat: 2
};

/** Modal-16 drum velocities (pre-level). */
export const DRUM_VELOCITY: Record<SequencerDrumTrackId, number> = {
  kick: 0.9,
  snare: 0.75,
  hihat: 0.88,
  clap: 0.9,
  openhat: 0.85
};

/** Default velocity for a freshly activated step. */
export const DEFAULT_STEP_VELOCITY: Record<SequencerTrackId, number> = {
  melody: 0.7,
  chords: 0.5,
  bass: 0.75,
  kick: DRUM_VELOCITY.kick,
  snare: DRUM_VELOCITY.snare,
  hihat: DRUM_VELOCITY.hihat,
  clap: DRUM_VELOCITY.clap,
  openhat: DRUM_VELOCITY.openhat
};

/** Low-pass ranges used by modal-16 for each lane. */
export const SEQUENCER_LP_RANGES = {
  melody: [500, 15000],
  chords: [200, 8000],
  bass: [80, 3000],
  drumBus: [100, 20000]
} as const;

/** Delay length in quarter-note beats for each lane. */
export const SEQUENCER_DELAY_BEATS = {
  melody: 0.75,
  chords: 1.5,
  bass: 1,
  drumBus: 0.25
} as const;

/** Reverb decay seconds per lane. */
export const SEQUENCER_REVERB_SECONDS = {
  melody: 2.5,
  chords: 9,
  bass: 1.2,
  drumBus: 1.4
} as const;

export const SEQUENCER_SONG_NAME_ADJECTIVES = [
  "ambient",
  "spectral",
  "hollow",
  "fading",
  "distant",
  "liquid",
  "golden",
  "amber",
  "drifting",
  "worn",
  "hazy",
  "muted",
  "velvet",
  "rusted",
  "pale",
  "ghostly",
  "luminous",
  "trembling",
  "frozen",
  "wandering",
  "ancient",
  "woven",
  "scattered",
  "darkened",
  "floating",
  "braided",
  "smoky",
  "fractured",
  "quiet",
  "copper",
  "twilight",
  "slow",
  "blurred",
  "tender",
  "open",
  "hushed",
  "jade",
  "dusty",
  "fleeting",
  "warm",
  "gentle",
  "melting",
  "glowing",
  "swirling",
  "rippling",
  "forgotten",
  "hidden",
  "lost",
  "winding",
  "wavering",
  "echoing",
  "breathing",
  "shifting",
  "rising",
  "dissolving",
  "silver",
  "lacquered",
  "indigo",
  "cobalt",
  "burnished",
  "weathered",
  "overgrown",
  "submerged",
  "suspended",
  "untethered",
  "recursive",
  "peripheral",
  "residual",
  "transient",
  "liminal",
  "nocturnal",
  "crystalline",
  "mercurial",
  "ephemeral",
  "vestigial",
  "interstitial",
  "phosphorescent",
  "opalescent",
  "iridescent",
  "translucent",
  "incandescent",
  "bioluminescent"
] as const;

export const SEQUENCER_SONG_NAME_NOUNS = [
  "echo",
  "drift",
  "cascade",
  "ember",
  "shore",
  "veil",
  "current",
  "silence",
  "threshold",
  "meridian",
  "gradient",
  "lattice",
  "canopy",
  "sediment",
  "undertow",
  "haze",
  "mirage",
  "residue",
  "spiral",
  "fragment",
  "membrane",
  "aperture",
  "circuit",
  "vessel",
  "harbor",
  "archive",
  "frequency",
  "signal",
  "interval",
  "oscillation",
  "resonance",
  "decay",
  "envelope",
  "filter",
  "feedback",
  "modulation",
  "carrier",
  "horizon",
  "margin",
  "periphery",
  "boundary",
  "transition",
  "passage",
  "sequence",
  "pattern",
  "cycle",
  "pulse",
  "wave",
  "tone",
  "chord",
  "phrase",
  "measure",
  "timbre",
  "texture",
  "grain",
  "dust",
  "ash",
  "smoke",
  "mist",
  "fog",
  "vapor",
  "cloud",
  "stream",
  "river",
  "lake",
  "tide",
  "cliff",
  "valley",
  "plain",
  "field",
  "forest",
  "grove",
  "root",
  "branch",
  "bloom",
  "seed",
  "soil",
  "stone",
  "mineral",
  "crystal",
  "prism",
  "lens",
  "mirror",
  "shadow",
  "warmth",
  "depth",
  "weight",
  "motion",
  "stillness",
  "distance",
  "memory",
  "dream",
  "ghost",
  "trace",
  "remnant",
  "specter",
  "ruin",
  "monument",
  "chronicle",
  "lament"
] as const;

/* ------------------------------------------------------------------ model */

export interface SequencerStep {
  active: boolean;
  /** MIDI notes (melody/bass: 0–1, chords: 0–4, drums: always empty). */
  notes: number[];
  /** Normalised velocity (0–1); multiplied by the lane level when triggered. */
  vel: number;
}

export interface SequencerTrackState {
  level: number;
  density: number;
  muted: boolean;
  /** 0–100, log-mapped by the audio engine (melodic lanes). */
  lpVal: number;
  revVal: number;
  dlyVal: number;
  spreadVal: number;
}

export interface SequencerDrumBusState {
  revVal: number;
  dlyVal: number;
  lpVal: number;
}

export interface SequencerInstruments {
  melody: MelodyInstrumentId;
  chords: ChordInstrumentId;
  bass: BassInstrumentId;
}

export interface SequencerFxState {
  wobble: number;
  lofi: number;
  vinyl: number;
}

export interface SequencerDriftState {
  /** Bars between pattern mutations (0 = off). */
  patternBars: number;
  /** Bars between harmonic changes (0 = off). */
  harmonicBars: number;
  progression: HarmonicProgressionId;
  harmonicPosition: number;
  frozen: boolean;
}

export type SequencerPatterns = Record<SequencerTrackId, SequencerStep[]>;
export type SequencerSeats = Record<SequencerTrackId, string | null>;

export interface SequencerState {
  /** Optimistic/concurrency marker (not used for conflict rejection). */
  revision: number;
  name: string;
  bpm: number;
  /** Key root pitch class 0–11 (C = 0). */
  key: number;
  scale: SequencerScale;
  tracks: Record<SequencerTrackId, SequencerTrackState>;
  drumBus: SequencerDrumBusState;
  instruments: SequencerInstruments;
  patterns: SequencerPatterns;
  fx: SequencerFxState;
  drift: SequencerDriftState;
  /** Member id controlling each lane; null means auto-generative. */
  seats: SequencerSeats;
  /** Bars elapsed on the authoritative clock (server/room timer). */
  bar: number;
}

export interface SequencerTrackPatch {
  steps?: SequencerStep[];
  level?: number;
  density?: number;
  muted?: boolean;
  lpVal?: number;
  revVal?: number;
  dlyVal?: number;
  spreadVal?: number;
  /** Only for melodic lanes; validated against that lane's instrument list. */
  instrument?: string;
}

export interface SequencerGlobalPatch {
  name?: string;
  bpm?: number;
  key?: number;
  scale?: SequencerScale;
  fx?: Partial<SequencerFxState>;
  drift?: Partial<SequencerDriftState>;
  drumBus?: Partial<SequencerDrumBusState>;
}

export type SequencerRandomizeScope = "auto" | "all" | SequencerTrackId;

/* --------------------------------------------------------------- defaults */

const TRACK_DEFAULTS: Record<SequencerTrackId, SequencerTrackState> = {
  melody: { level: 0.72, density: 0.32, muted: false, lpVal: 66, revVal: 22, dlyVal: 0, spreadVal: 100 },
  chords: { level: 0.48, density: 0.16, muted: false, lpVal: 41, revVal: 58, dlyVal: 0, spreadVal: 100 },
  bass: { level: 0.55, density: 0.26, muted: false, lpVal: 55, revVal: 10, dlyVal: 0, spreadVal: 0 },
  kick: { level: 0.88, density: 0.55, muted: false, lpVal: 0, revVal: 0, dlyVal: 0, spreadVal: 0 },
  snare: { level: 0.72, density: 0.5, muted: false, lpVal: 0, revVal: 0, dlyVal: 0, spreadVal: 0 },
  hihat: { level: 0.68, density: 0.55, muted: false, lpVal: 0, revVal: 0, dlyVal: 0, spreadVal: 0 },
  clap: { level: 0.72, density: 0.4, muted: false, lpVal: 0, revVal: 0, dlyVal: 0, spreadVal: 0 },
  openhat: { level: 0.62, density: 0.4, muted: false, lpVal: 0, revVal: 0, dlyVal: 0, spreadVal: 0 }
};

const DEFAULT_DRUM_BUS: SequencerDrumBusState = { revVal: 15, dlyVal: 0, lpVal: 100 };
const DEFAULT_INSTRUMENTS: SequencerInstruments = { melody: "VIBES", chords: "PAD", bass: "ELECTRIC" };
const DEFAULT_FX: SequencerFxState = { wobble: 0.25, lofi: 0, vinyl: 0 };
/**
 * Unlike modal-16's silent-by-default drift, a jam room starts with gentle
 * drift enabled so unclaimed lanes keep evolving on their own.
 */
const DEFAULT_DRIFT: SequencerDriftState = {
  patternBars: 8,
  harmonicBars: 16,
  progression: "i-bVII",
  harmonicPosition: 0,
  frozen: false
};

/* ---------------------------------------------------------------- helpers */

function mod12(value: number): number {
  return ((value % 12) + 12) % 12;
}

function chance(probability: number, random: () => number): boolean {
  return random() < probability;
}

function pick<T>(list: readonly T[], random: () => number): T {
  return list[Math.min(list.length - 1, Math.max(0, Math.floor(random() * list.length)))] as T;
}

export function isSequencerTrackId(value: unknown): value is SequencerTrackId {
  return typeof value === "string" && (SEQUENCER_TRACKS as readonly string[]).includes(value);
}

export function isSequencerMelodicTrack(track: SequencerTrackId): track is SequencerMelodicTrackId {
  return (SEQUENCER_MELODIC_TRACKS as readonly string[]).includes(track);
}

export function isSequencerDrumTrack(track: SequencerTrackId): track is SequencerDrumTrackId {
  return (SEQUENCER_DRUM_TRACKS as readonly string[]).includes(track);
}

export function midiToNoteName(midi: number): string {
  return `${NOTE_NAMES[mod12(midi)]}${Math.floor(midi / 12) - 1}`;
}

/** Scale MIDI notes for a root/scale over octave numbers (24–108 range). */
export function sequencerScaleNotes(
  root: number,
  scale: SequencerScale,
  octaves: readonly number[]
): number[] {
  const intervals = SEQUENCER_SCALE_INTERVALS[scale] ?? SEQUENCER_SCALE_INTERVALS.dorian;
  const out: number[] = [];
  for (const octave of octaves) {
    for (const interval of intervals) {
      const midi = (octave + 1) * 12 + mod12(root) + interval;
      if (midi >= 24 && midi <= 108) {
        out.push(midi);
      }
    }
  }
  return out;
}

/** Two-line degree label used by the step note pickers (e.g. "1[4]"). */
export function sequencerDegreeLabel(
  root: number,
  scale: SequencerScale,
  midi: number
): string {
  const intervals = SEQUENCER_SCALE_INTERVALS[scale] ?? SEQUENCER_SCALE_INTERVALS.dorian;
  const semitones = mod12(midi - mod12(root));
  const degree = intervals.indexOf(semitones);
  const octave = Math.floor(midi / 12) - 1;
  return degree >= 0 ? `${degree + 1}[${octave}]` : midiToNoteName(midi);
}

export function currentJamRoot(state: Pick<SequencerState, "key" | "drift">): number {
  const progression = HARMONIC_PROGRESSIONS[state.drift.progression] ?? [0];
  const offset = progression[state.drift.harmonicPosition % progression.length] ?? 0;
  return mod12(state.key + offset);
}

export function lpFrequency(value: number, min: number, max: number): number {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  return min * Math.pow(max / min, clamped / 100);
}

export function jamStepSeconds(bpm: number): number {
  return 60 / Math.max(1, bpm) / 4;
}

export function jamBarSeconds(bpm: number): number {
  return (60 / Math.max(1, bpm)) * 4;
}

export function jamNoteSeconds(track: SequencerTrackId, bpm: number): number {
  return SEQUENCER_NOTE_STEPS[track] * jamStepSeconds(bpm);
}

export function jamDelaySeconds(
  layer: keyof typeof SEQUENCER_DELAY_BEATS,
  bpm: number
): number {
  return (SEQUENCER_DELAY_BEATS[layer] * 60) / Math.max(1, bpm);
}

/** Builds the deterministic chord (root + third + fifth) from a root note. */
export function sequencerChordFromRoot(notes: readonly number[], rootMidi: number): number[] {
  const above = notes.filter((note) => {
    const distance = note - rootMidi;
    return distance > 1 && distance <= 14;
  });
  if (above.length === 0) {
    return [rootMidi];
  }
  const third =
    above.find((note) => {
      const distance = note - rootMidi;
      return distance >= 3 && distance <= 5;
    }) ?? above[0]!;
  const fifth = above.find((note) => {
    const distance = note - rootMidi;
    return distance >= 6 && distance <= 9;
  });
  return fifth ? [rootMidi, third, fifth] : [rootMidi, third];
}

function pickChord(notes: readonly number[], random: () => number): number[] {
  if (notes.length === 0) {
    return [];
  }
  const low = notes.slice(0, Math.ceil(notes.length / 2));
  const root = pick(low, random);
  const above = notes.filter((note) => {
    const distance = note - root;
    return distance > 1 && distance <= 14;
  });
  if (above.length === 0) {
    return [root];
  }
  const index = Math.floor(random() * above.length);
  const second = above[index]!;
  if (above.length > 1 && chance(0.55, random)) {
    const rest = above.filter((_, i) => i !== index);
    return [root, second, pick(rest, random)];
  }
  return [root, second];
}

const KICK_OFFBEATS = [1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15] as const;
const SNARE_OFFBEATS = [0, 1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 13, 14, 15] as const;

export function makeSequencerStep(track: SequencerTrackId): SequencerStep {
  return { active: false, notes: [], vel: DEFAULT_STEP_VELOCITY[track] };
}

export function makeStepForTrack(track: SequencerTrackId): SequencerStep {
  return makeSequencerStep(track);
}

export function emptySequencerPatterns(): SequencerPatterns {
  const patterns = {} as SequencerPatterns;
  for (const track of SEQUENCER_TRACKS) {
    patterns[track] = Array.from({ length: SEQUENCER_STEPS }, () => makeSequencerStep(track));
  }
  return patterns;
}

export function emptySequencerSeats(): SequencerSeats {
  const seats = {} as SequencerSeats;
  for (const track of SEQUENCER_TRACKS) {
    seats[track] = null;
  }
  return seats;
}

export function defaultSequencerTrackState(track: SequencerTrackId): SequencerTrackState {
  return { ...TRACK_DEFAULTS[track] };
}

export function generateSequencerName(random: () => number = Math.random): string {
  const adjective = pick(SEQUENCER_SONG_NAME_ADJECTIVES, random);
  const noun = pick(SEQUENCER_SONG_NAME_NOUNS, random);
  return `${adjective.charAt(0).toUpperCase()}${adjective.slice(1)} ${noun.charAt(0).toUpperCase()}${noun.slice(1)}`;
}

/* --------------------------------------------------------------- patterns */

function noteOptionsFor(
  state: Pick<SequencerState, "scale">,
  track: SequencerMelodicTrackId,
  root: number
): number[] {
  return sequencerScaleNotes(root, state.scale, SEQUENCER_OCTAVES[track]);
}

function generateTrackPattern(
  state: SequencerState,
  track: SequencerTrackId,
  root: number,
  random: () => number
): SequencerStep[] {
  const t = state.tracks[track];
  if (track === "melody") {
    const notes = noteOptionsFor(state, "melody", root);
    return Array.from({ length: SEQUENCER_STEPS }, () => ({
      active: chance(t.density, random),
      notes: notes.length ? [pick(notes, random)] : [],
      vel: 0.5 + random() * 0.38
    }));
  }
  if (track === "chords") {
    const notes = noteOptionsFor(state, "chords", root);
    return Array.from({ length: SEQUENCER_STEPS }, () => ({
      active: chance(t.density, random),
      notes: pickChord(notes, random),
      vel: 0.38 + random() * 0.25
    }));
  }
  if (track === "bass") {
    const notes = noteOptionsFor(state, "bass", root);
    const pool = notes.slice(0, Math.min(5, notes.length));
    return Array.from({ length: SEQUENCER_STEPS }, (_, i) => {
      const active = [0, 4, 8, 12].includes(i % 16)
        ? chance(0.78, random)
        : chance(t.density * 0.35, random);
      return {
        active,
        notes: pool.length ? [pick(pool, random)] : [],
        vel: 0.62 + random() * 0.28
      };
    });
  }
  const i = track;
  const density = t.density;
  const probability = (step: number): number => {
    if (i === "kick") {
      return [0, 8].includes(step % 16)
        ? 0.52 + density * 0.46
        : step % 16 === 4
          ? density * 0.48
          : density * 0.2;
    }
    if (i === "snare") {
      return [4, 12].includes(step % 16) ? 0.42 + density * 0.52 : density * 0.16;
    }
    if (i === "hihat") {
      return density;
    }
    if (i === "clap") {
      return [4, 12].includes(step % 16) ? density * 0.7 : density * 0.1;
    }
    return step % 8 === 6 ? density * 0.88 : density * 0.18;
  };
  return Array.from({ length: SEQUENCER_STEPS }, (_, step) => ({
    active: chance(probability(step), random),
    notes: [],
    vel: DRUM_VELOCITY[i]
  }));
}

function replacePatterns(
  state: SequencerState,
  tracks: readonly SequencerTrackId[],
  build: (track: SequencerTrackId) => SequencerStep[]
): SequencerState {
  if (tracks.length === 0) {
    return state;
  }
  const patterns: SequencerPatterns = { ...state.patterns };
  for (const track of tracks) {
    patterns[track] = build(track);
  }
  return { ...state, patterns };
}

/**
 * Regenerates patterns for the given lanes. `resetHarmonic` (default true)
 * rewinds the progression to its first chord, matching modal-16's RANDOM.
 */
export function regenerateSequencerPatterns(
  state: SequencerState,
  random: () => number,
  tracks: readonly SequencerTrackId[],
  options: { resetHarmonic?: boolean } = {}
): SequencerState {
  const base =
    options.resetHarmonic === false
      ? state
      : { ...state, drift: { ...state.drift, harmonicPosition: 0 } };
  const root = currentJamRoot(base);
  const next = replacePatterns(base, tracks, (track) =>
    generateTrackPattern(base, track, root, random)
  );
  // RANDOM auto rewinds the progression to the first chord while leaving
  // member-controlled lanes alone; if that changed the root, their notes that
  // no longer fit the mode are repaired (single-lane randomize keeps root).
  const harmonicRewound =
    options.resetHarmonic !== false && state.drift.harmonicPosition !== 0;
  const seatedMelodic = harmonicRewound
    ? SEQUENCER_MELODIC_TRACKS.filter(
        (track) => state.seats[track] !== null && !tracks.includes(track)
      )
    : [];
  const repaired = repairOffModeMelodicNotes(next, random, seatedMelodic, root);
  if (repaired === base) {
    return state;
  }
  return { ...repaired, revision: state.revision + 1 };
}

export function createSequencerState(options: {
  name?: string;
  random?: () => number;
} = {}): SequencerState {
  const random = options.random ?? Math.random;
  const name = options.name?.trim() || generateSequencerName(random);
  const tracks = {} as Record<SequencerTrackId, SequencerTrackState>;
  for (const track of SEQUENCER_TRACKS) {
    tracks[track] = defaultSequencerTrackState(track);
  }
  const seed: SequencerState = {
    revision: 0,
    name,
    bpm: 78,
    key: 0,
    scale: "dorian",
    tracks,
    drumBus: { ...DEFAULT_DRUM_BUS },
    instruments: { ...DEFAULT_INSTRUMENTS },
    patterns: emptySequencerPatterns(),
    fx: { ...DEFAULT_FX },
    drift: { ...DEFAULT_DRIFT },
    seats: emptySequencerSeats(),
    bar: 0
  };
  const root = currentJamRoot(seed);
  const patterns = { ...seed.patterns };
  for (const track of SEQUENCER_TRACKS) {
    patterns[track] = generateTrackPattern(seed, track, root, random);
  }
  return { ...seed, patterns };
}

/* ------------------------------------------------------------------ drift */

function applyPatternDrift(
  state: SequencerState,
  random: () => number,
  tracks: readonly SequencerTrackId[]
): SequencerState {
  if (tracks.length === 0) {
    return state;
  }
  const root = currentJamRoot(state);
  const patterns: SequencerPatterns = { ...state.patterns };
  for (const track of tracks) {
    const t = state.tracks[track];
    const current = state.patterns[track].map((step) => ({
      ...step,
      notes: [...step.notes]
    }));
    const len = current.length;
    if (track === "melody") {
      const notes = noteOptionsFor(state, "melody", root);
      for (let n = 0; n < 5; n += 1) {
        const index = Math.floor(random() * len);
        const step = current[index]!;
        if (chance(0.55, random)) {
          step.active = chance(t.density, random);
        } else if (notes.length) {
          step.notes = [pick(notes, random)];
        }
      }
    } else if (track === "chords") {
      const notes = noteOptionsFor(state, "chords", root);
      for (let n = 0; n < 4; n += 1) {
        const index = Math.floor(random() * len);
        const step = current[index]!;
        if (notes.length) {
          step.notes = pickChord(notes, random);
        }
        if (chance(0.55, random)) {
          step.active = chance(t.density, random);
        }
      }
    } else if (track === "bass") {
      const notes = noteOptionsFor(state, "bass", root);
      const pool = notes.slice(0, Math.min(5, notes.length));
      const mutations = chance(0.5, random) ? 2 : 3;
      for (let n = 0; n < mutations; n += 1) {
        const index = Math.floor(random() * len);
        const step = current[index]!;
        if (pool.length) {
          step.notes = [pick(pool, random)];
        }
        step.active = [0, 4, 8, 12].includes(index % 16)
          ? chance(0.78, random)
          : chance(t.density * 0.35, random);
      }
    } else if (track === "hihat") {
      for (let n = 0; n < 4; n += 1) {
        const index = Math.floor(random() * 16);
        current[index]!.active = chance(t.density, random);
      }
    } else if (track === "kick") {
      for (let n = 0; n < 2; n += 1) {
        const index = pick(KICK_OFFBEATS, random);
        current[index]!.active = chance(
          index === 4 ? t.density * 0.48 : t.density * 0.2,
          random
        );
      }
    } else if (track === "snare") {
      for (let n = 0; n < 2; n += 1) {
        const index = pick(SNARE_OFFBEATS, random);
        current[index]!.active = chance(t.density * 0.16, random);
      }
    } else if (track === "clap") {
      for (let n = 0; n < 2; n += 1) {
        const index = Math.floor(random() * 16);
        current[index]!.active = chance(
          index === 4 || index === 12 ? t.density * 0.7 : t.density * 0.1,
          random
        );
      }
    } else {
      for (let n = 0; n < 2; n += 1) {
        const index = Math.floor(random() * 16);
        current[index]!.active = chance(
          index % 8 === 6 ? t.density * 0.88 : t.density * 0.18,
          random
        );
      }
    }
    for (const step of current) {
      if (track === "melody" || track === "bass" || track === "chords") {
        if (step.active && step.notes.length === 0) {
          const notes = noteOptionsFor(state, track, root);
          if (notes.length) {
            step.notes = track === "chords" ? pickChord(notes, random) : [pick(notes, random)];
          }
        }
      } else {
        step.notes = [];
      }
    }
    patterns[track] = current;
  }
  return { ...state, patterns };
}

export function driftSequencerPatterns(
  state: SequencerState,
  random: () => number,
  tracks: readonly SequencerTrackId[]
): SequencerState {
  // Auto drift never overwrites a lane a member is controlling.
  const unseated = tracks.filter((track) => !state.seats[track]);
  const next = applyPatternDrift(state, random, unseated);
  return next === state ? state : { ...next, revision: state.revision + 1 };
}

/** Re-roots melodic notes to `root` without changing active flags. */
function rerollMelodicNotes(
  state: SequencerState,
  random: () => number,
  tracks: readonly SequencerMelodicTrackId[],
  root: number
): SequencerState {
  if (tracks.length === 0) {
    return state;
  }
  const patterns: SequencerPatterns = { ...state.patterns };
  for (const track of tracks) {
    const notes = noteOptionsFor(state, track, root);
    if (notes.length === 0) {
      continue;
    }
    const current = state.patterns[track].map((step) => ({ ...step, notes: [...step.notes] }));
    if (track === "chords") {
      for (const step of current) {
        step.notes = pickChord(notes, random);
      }
    } else if (track === "bass") {
      const pool = notes.slice(0, Math.min(5, notes.length));
      for (const step of current) {
        step.notes = [pick(pool, random)];
      }
    } else {
      for (const step of current) {
        step.notes = [pick(notes, random)];
      }
    }
    patterns[track] = current;
  }
  return { ...state, patterns };
}

/**
 * Repairs stored notes on member-controlled (seated) melodic lanes after the
 * harmony/mode changes. Notes that are still inside the current mode/octave
 * pool are kept untouched (active flags, velocity and hand-drawn rhythm
 * survive); out-of-mode notes are replaced with the normal generation pools:
 * melody/bass get a random allowed note (bass uses its usual first-five pool),
 * chords are rebuilt with `pickChord`. Cleared steps with no notes stay empty.
 */
function repairOffModeMelodicNotes(
  state: SequencerState,
  random: () => number,
  tracks: readonly SequencerMelodicTrackId[],
  root: number
): SequencerState {
  if (tracks.length === 0) {
    return state;
  }
  let patterns: SequencerPatterns | null = null;
  for (const track of tracks) {
    const pool = noteOptionsFor(state, track, root);
    if (pool.length === 0) {
      continue;
    }
    const allowed = new Set(pool);
    const current = state.patterns[track].map((step) => ({
      ...step,
      notes: [...step.notes]
    }));
    let changed = false;
    if (track === "chords") {
      for (const step of current) {
        if (step.notes.length === 0) {
          continue;
        }
        if (step.notes.some((note) => !allowed.has(note))) {
          step.notes = pickChord(pool, random);
          changed = true;
        }
      }
    } else {
      const replacementPool =
        track === "bass" ? pool.slice(0, Math.min(5, pool.length)) : pool;
      for (const step of current) {
        const note = step.notes[0];
        if (note === undefined) {
          continue;
        }
        if (!allowed.has(note)) {
          step.notes = [pick(replacementPool, random)];
          changed = true;
        }
      }
    }
    if (changed) {
      if (!patterns) {
        patterns = { ...state.patterns };
      }
      patterns[track] = current;
    }
  }
  return patterns ? { ...state, patterns } : state;
}

/**
 * Advances the progression by one chord: unseated melodic lanes are fully
 * re-rolled like modal-16's harmonic drift, while member-controlled lanes keep
 * their pattern and only out-of-mode notes are repaired to the new mode.
 */
export function driftSequencerHarmonic(
  state: SequencerState,
  random: () => number,
  tracks: readonly SequencerMelodicTrackId[]
): SequencerState {
  const progression =
    HARMONIC_PROGRESSIONS[state.drift.progression] ?? HARMONIC_PROGRESSIONS.STATIC;
  if (progression.length <= 1) {
    return state;
  }
  const withPosition: SequencerState = {
    ...state,
    drift: {
      ...state.drift,
      harmonicPosition: (state.drift.harmonicPosition + 1) % progression.length
    }
  };
  const root = currentJamRoot(withPosition);
  const unseated = tracks.filter((track) => !state.seats[track]);
  const seated = tracks.filter((track) => state.seats[track] !== null);
  const rerolled = rerollMelodicNotes(withPosition, random, unseated, root);
  const repaired = repairOffModeMelodicNotes(rerolled, random, seated, root);
  return { ...repaired, revision: state.revision + 1 };
}

/**
 * One bar boundary on the authoritative clock. Mutates only unseated lanes
 * when drift is due; returns whether the shared state changed.
 */
export function advanceSequencerBar(
  state: SequencerState,
  random: () => number = Math.random
): { state: SequencerState; changed: boolean } {
  const bar = state.bar + 1;
  let working: SequencerState = { ...state, bar };
  const { drift } = state;
  if (!drift.frozen) {
    const unseated = SEQUENCER_TRACKS.filter((track) => !state.seats[track]);
    const unseatedMelodic = SEQUENCER_MELODIC_TRACKS.filter(
      (track) => !state.seats[track]
    );
    if (drift.patternBars > 0 && bar % drift.patternBars === 0 && unseated.length > 0) {
      working = applyPatternDrift(working, random, unseated);
    }
    if (drift.harmonicBars > 0 && bar % drift.harmonicBars === 0) {
      const progression =
        HARMONIC_PROGRESSIONS[drift.progression] ?? HARMONIC_PROGRESSIONS.STATIC;
      if (progression.length > 1) {
        // modal-16 advances harmonicPosition unconditionally: the current
        // root moves on even if every melodic lane is held, and only unclaimed
        // lanes get their notes re-rolled against it.
        const withPosition: SequencerState = {
          ...working,
          drift: {
            ...working.drift,
            harmonicPosition: (working.drift.harmonicPosition + 1) % progression.length
          }
        };
        const root = currentJamRoot(withPosition);
        working = rerollMelodicNotes(withPosition, random, unseatedMelodic, root);
        const seatedMelodic = SEQUENCER_MELODIC_TRACKS.filter(
          (track) => state.seats[track] !== null
        );
        working = repairOffModeMelodicNotes(working, random, seatedMelodic, root);
      }
    }
  }
  const changed = working.patterns !== state.patterns;
  return {
    state: changed ? { ...working, revision: state.revision + 1 } : working,
    changed
  };
}

/**
 * RANDOM from modal-16: regenerate lanes. `auto` only touches unclaimed
 * lanes, `all` regenerates everything, a track id regenerates just that lane
 * (without rewinding the harmonic progression).
 */
export function randomizeSequencer(
  state: SequencerState,
  random: () => number,
  scope: SequencerRandomizeScope
): SequencerState {
  if (scope === "auto" || scope === "all") {
    const tracks =
      scope === "auto"
        ? SEQUENCER_TRACKS.filter((track) => !state.seats[track])
        : [...SEQUENCER_TRACKS];
    if (tracks.length === 0) {
      return state;
    }
    return regenerateSequencerPatterns(state, random, tracks, { resetHarmonic: true });
  }
  return regenerateSequencerPatterns(state, random, [scope], { resetHarmonic: false });
}

/* ---------------------------------------------------- step drawing (v3.1) */

export interface SequencerDrawPoint {
  /** Step column 0–15 (clamped/rounded). */
  step: number;
  /** Drawn pitch (MIDI, snapped to the lane's mode-constrained octave pool). */
  midi: number;
}

/**
 * How many step columns a hand-drawn stroke keeps, derived from the lane's
 * density slider: 4 = quarter notes (every 4th step), 2 = eighth notes,
 * 1 = sixteenth notes. A stroke's endpoints are always kept, so even sparse
 * drawings land their first and last pitch. This keeps gestures from turning
 * into a solid 16th-note wall and makes Density double as "笔触落点密度".
 */
export function sequencerDrawStride(
  track: SequencerMelodicTrackId,
  density: number
): 1 | 2 | 4 {
  const value = Number.isFinite(density) ? Math.max(0, Math.min(1, density)) : 0;
  const sparseBelow = track === "chords" ? 0.25 : 0.2;
  const mediumBelow = track === "chords" ? 0.5 : 0.45;
  if (value < sparseBelow) return 4;
  if (value < mediumBelow) return 2;
  return 1;
}

/** Nearest allowed scale note (ties resolve to the lower pitch). */
export function sequencerNearestNote(
  notes: readonly number[],
  midi: number
): number | null {
  if (notes.length === 0) {
    return null;
  }
  let best = notes[0]!;
  let bestDistance = Math.abs(best - midi);
  for (const note of notes) {
    const distance = Math.abs(note - midi);
    if (distance < bestDistance || (distance === bestDistance && note < best)) {
      best = note;
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * v3.1 step piano-roll input: turns a click or a hand-drawn stroke into
 * sequencer steps for a melodic lane.
 *
 * - Pitches snap to `sequencerScaleNotes(currentJamRoot(state), state.scale,
 *   SEQUENCER_OCTAVES[track])`, i.e. the current mode and the lane's octave pool.
 * - Between visited columns the pitch is interpolated linearly.
 * - Interior columns keep the lane's draw stride (`sequencerDrawStride`), the
 *   first/last visited columns are always written.
 * - `toggle: true` handles a single click on one cell: clicking the active
 *   note/root again clears the step, clicking another pitch writes it.
 * - Chords store `sequencerChordFromRoot` (root + third + fifth) at the snapped
 *   root; melody/bass store one note.
 * Existing velocity is kept; newly activated steps use `DEFAULT_STEP_VELOCITY`.
 */
export function applySequencerDraw(
  track: SequencerMelodicTrackId,
  state: Pick<SequencerState, "key" | "scale" | "drift" | "tracks">,
  currentSteps: readonly SequencerStep[],
  points: readonly SequencerDrawPoint[],
  options: { toggle?: boolean } = {}
): SequencerStep[] {
  const result: SequencerStep[] = currentSteps.map((step) => ({
    ...step,
    notes: [...step.notes]
  }));
  const scaleNotes = sequencerScaleNotes(
    currentJamRoot(state),
    state.scale,
    SEQUENCER_OCTAVES[track]
  );
  if (scaleNotes.length === 0) {
    return result;
  }
  const normalized = points
    .filter((point) => Number.isFinite(point.step) && Number.isFinite(point.midi))
    .map((point) => ({
      step: Math.max(0, Math.min(SEQUENCER_STEPS - 1, Math.round(point.step))),
      midi: Math.max(24, Math.min(108, Math.round(point.midi)))
    }));
  if (normalized.length === 0) {
    return result;
  }

  const writeStep = (index: number, midi: number): void => {
    const note = sequencerNearestNote(scaleNotes, midi);
    if (note === null) {
      return;
    }
    const current = result[index]!;
    result[index] = {
      active: true,
      notes:
        track === "chords" ? sequencerChordFromRoot(scaleNotes, note) : [note],
      vel: current.vel > 0 ? current.vel : DEFAULT_STEP_VELOCITY[track]
    };
  };

  if (options.toggle) {
    const point = normalized[0]!;
    const current = result[point.step]!;
    const root = current.notes[0];
    const note = sequencerNearestNote(scaleNotes, point.midi);
    if (current.active && root !== undefined && note !== null && root === note) {
      result[point.step] = { active: false, notes: [], vel: current.vel };
    } else {
      writeStep(point.step, point.midi);
    }
    return result;
  }

  // Last pitch drawn in each column, interpolated across skipped columns.
  const known = new Map<number, number>();
  for (const point of normalized) {
    known.set(point.step, point.midi);
  }
  const visited = [...known.keys()].sort((a, b) => a - b);
  const start = visited[0]!;
  const end = visited[visited.length - 1]!;
  const pitchAt = (step: number): number => {
    const exact = known.get(step);
    if (exact !== undefined) {
      return exact;
    }
    let lower = visited[0]!;
    let upper = visited[visited.length - 1]!;
    for (const column of visited) {
      if (column <= step) lower = column;
      if (column >= step) {
        upper = column;
        break;
      }
    }
    if (lower === upper) {
      return known.get(lower)!;
    }
    const fraction = (step - lower) / (upper - lower);
    return known.get(lower)! + (known.get(upper)! - known.get(lower)!) * fraction;
  };
  const stride = sequencerDrawStride(
    track,
    state.tracks[track]?.density ?? 0.3
  );
  for (let step = start; step <= end; step += 1) {
    if (step !== start && step !== end && step % stride !== 0) {
      // A stroke owns the columns it crosses: interior columns skipped by the
      // density stride are cleared so a sparse gesture replaces a dense
      // pattern instead of leaving the old notes mixed in (better listening).
      if (result[step]!.active) {
        result[step] = { active: false, notes: [], vel: result[step]!.vel };
      }
      continue;
    }
    writeStep(step, pitchAt(step));
  }
  return result;
}

/* ------------------------------------------------------------ permissions */

export function jamSeatHolder(
  state: Pick<SequencerState, "seats">,
  track: SequencerTrackId
): string | null {
  return state.seats[track] ?? null;
}

export function canJoinJamTrack(
  state: Pick<SequencerState, "seats">,
  track: SequencerTrackId,
  userId: string
): boolean {
  const holder = jamSeatHolder(state, track);
  return holder === null || holder === userId;
}

/** A member may edit a lane only while they hold its seat. */
export function canControlJamTrack(
  state: Pick<SequencerState, "seats">,
  track: SequencerTrackId,
  userId: string
): boolean {
  return jamSeatHolder(state, track) === userId;
}

export function canControlJamGlobal(userId: string, ownerId: string): boolean {
  return userId === ownerId;
}

/* ----------------------------------------------------------------- patches */

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function patchSequencerTrack(
  state: SequencerState,
  track: SequencerTrackId,
  patch: SequencerTrackPatch
): SequencerState {
  assert(isSequencerTrackId(track), "Invalid sequencer track");
  const rawPatch: unknown = patch;
  assert(isPlainObject(rawPatch), "Invalid track patch");
  const allowed = new Set([
    "steps",
    "level",
    "density",
    "muted",
    "lpVal",
    "revVal",
    "dlyVal",
    "spreadVal",
    "instrument"
  ]);
  for (const key of Object.keys(rawPatch)) {
    assert(allowed.has(key), `Unknown track patch field: ${key}`);
  }
  let tracks = state.tracks;
  let instruments = state.instruments;
  let patterns = state.patterns;

  if (patch.instrument !== undefined) {
    assert(isSequencerMelodicTrack(track), "Drum lanes have no instrument");
    if (track === "melody") {
      assert(
        patch.instrument in MELODY_INSTRUMENTS,
        "Unknown melody instrument"
      );
      instruments = { ...instruments, melody: patch.instrument as MelodyInstrumentId };
    } else if (track === "chords") {
      assert(
        patch.instrument in CHORD_INSTRUMENTS,
        "Unknown chord instrument"
      );
      instruments = { ...instruments, chords: patch.instrument as ChordInstrumentId };
    } else {
      assert(patch.instrument in BASS_INSTRUMENTS, "Unknown bass instrument");
      instruments = { ...instruments, bass: patch.instrument as BassInstrumentId };
    }
  }
  const current = state.tracks[track];
  const nextTrack: SequencerTrackState = { ...current };
  if (patch.level !== undefined) nextTrack.level = patch.level;
  if (patch.density !== undefined) nextTrack.density = patch.density;
  if (patch.muted !== undefined) nextTrack.muted = patch.muted;
  if (patch.lpVal !== undefined) nextTrack.lpVal = patch.lpVal;
  if (patch.revVal !== undefined) nextTrack.revVal = patch.revVal;
  if (patch.dlyVal !== undefined) nextTrack.dlyVal = patch.dlyVal;
  if (patch.spreadVal !== undefined) nextTrack.spreadVal = patch.spreadVal;
  tracks = { ...tracks, [track]: nextTrack };

  if (patch.steps !== undefined) {
    assert(Array.isArray(patch.steps) && patch.steps.length === SEQUENCER_STEPS, "steps must have 16 entries");
    const steps: SequencerStep[] = [];
    for (const step of patch.steps) {
      assert(isPlainObject(step), "Invalid step");
      assert(Array.isArray(step.notes), "Invalid step notes");
      steps.push({
        active: Boolean(step.active),
        notes: step.notes.slice(),
        vel: Number(step.vel)
      });
    }
    patterns = { ...patterns, [track]: steps };
  }

  const next: SequencerState = {
    ...state,
    revision: state.revision + 1,
    tracks,
    instruments,
    patterns
  };
  const result = validateSequencerState(next);
  if (!result.ok) {
    const issue = result.errors[0];
    throw new Error(`${issue?.path ?? "state"}: ${issue?.message ?? "Invalid sequencer state"}`);
  }
  return next;
}

export function patchSequencerGlobal(
  state: SequencerState,
  patch: SequencerGlobalPatch,
  random: () => number = Math.random
): SequencerState {
  const rawPatch: unknown = patch;
  assert(isPlainObject(rawPatch), "Invalid global patch");
  const allowed = new Set(["name", "bpm", "key", "scale", "fx", "drift", "drumBus"]);
  for (const key of Object.keys(rawPatch)) {
    assert(allowed.has(key), `Unknown global patch field: ${key}`);
  }
  const previousProgression = state.drift.progression;
  let next: SequencerState = {
    ...state,
    revision: state.revision + 1,
    name: patch.name !== undefined ? patch.name : state.name,
    bpm: patch.bpm !== undefined ? patch.bpm : state.bpm,
    key: patch.key !== undefined ? patch.key : state.key,
    scale: patch.scale !== undefined ? patch.scale : state.scale,
    fx: patch.fx ? { ...state.fx, ...patch.fx } : state.fx,
    drumBus: patch.drumBus ? { ...state.drumBus, ...patch.drumBus } : state.drumBus,
    drift: patch.drift ? { ...state.drift, ...patch.drift } : state.drift
  };
  const keyOrScaleChanged = patch.key !== undefined || patch.scale !== undefined;
  const progressionChanged =
    patch.drift?.progression !== undefined && patch.drift.progression !== previousProgression;
  const requestedHarmonicPosition = patch.drift?.harmonicPosition;
  const harmonicPositionChanged =
    requestedHarmonicPosition !== undefined &&
    requestedHarmonicPosition !== state.drift.harmonicPosition;
  if (keyOrScaleChanged || progressionChanged || harmonicPositionChanged) {
    next = {
      ...next,
      drift: {
        ...next.drift,
        harmonicPosition:
          keyOrScaleChanged || progressionChanged
            ? requestedHarmonicPosition ?? 0
            : requestedHarmonicPosition ?? state.drift.harmonicPosition
      }
    };
    const unseatedMelodic = SEQUENCER_MELODIC_TRACKS.filter(
      (track) => !state.seats[track]
    );
    if (keyOrScaleChanged) {
      const unseated = SEQUENCER_TRACKS.filter((track) => !state.seats[track]);
      if (unseated.length > 0) {
        const root = currentJamRoot(next);
        const patterns: SequencerPatterns = { ...next.patterns };
        for (const track of unseated) {
          patterns[track] = generateTrackPattern(next, track, root, random);
        }
        next = { ...next, patterns };
      }
    } else if (unseatedMelodic.length > 0) {
      next = {
        ...next,
        patterns: rerollMelodicNotes(next, random, unseatedMelodic, currentJamRoot(next)).patterns
      };
    }
    // Member-controlled lanes keep their hand-drawn rhythm/notes, but any
    // stored note that no longer belongs to the new mode is replaced using the
    // normal generation pools (same repair helper as harmonic drift).
    const seatedMelodic = SEQUENCER_MELODIC_TRACKS.filter(
      (track) => state.seats[track] !== null
    );
    next = repairOffModeMelodicNotes(next, random, seatedMelodic, currentJamRoot(next));
  }
  const result = validateSequencerState(next);
  if (!result.ok) {
    const issue = result.errors[0];
    throw new Error(`${issue?.path ?? "state"}: ${issue?.message ?? "Invalid sequencer state"}`);
  }
  return next;
}

/* -------------------------------------------------------------- validation */

export function validateSequencerState(value: unknown): ValidationResult {
  const errors: ValidationIssue[] = [];
  const issue = (code: ValidationIssue["code"], path: string, message: string) => {
    errors.push({ code, path, message });
  };
  const finish = (): ValidationResult =>
    errors.length === 0 ? { ok: true, errors: [] } : { ok: false, errors };
  const isNum = (value: unknown): value is number =>
    typeof value === "number" && Number.isFinite(value);
  const checkRange = (v: unknown, path: string, min: number, max: number) => {
    if (!isNum(v)) {
      issue("INVALID_TYPE", path, "expected a finite number");
      return;
    }
    if (v < min || v > max) {
      issue("OUT_OF_RANGE", path, `must be between ${min} and ${max}`);
    }
  };
  const checkInt = (v: unknown, path: string, min: number, max: number) => {
    if (!isNum(v) || !Number.isInteger(v)) {
      issue("NOT_INTEGER", path, "expected an integer");
      return;
    }
    if (v < min || v > max) {
      issue("OUT_OF_RANGE", path, `must be between ${min} and ${max}`);
    }
  };

  if (!isPlainObject(value)) {
    issue("INVALID_TYPE", "sequencer", "expected an object");
    return finish();
  }
  const state = value as Record<string, unknown>;
  checkInt(state.revision, "sequencer.revision", 0, Number.MAX_SAFE_INTEGER);
  if (typeof state.name !== "string" || state.name.trim().length === 0 || state.name.length > 80) {
    issue("INVALID_NAME", "sequencer.name", "must have 1–80 characters");
  }
  checkRange(state.bpm, "sequencer.bpm", 50, 160);
  checkInt(state.key, "sequencer.key", 0, 11);
  if (typeof state.scale !== "string" || !(SEQUENCER_SCALES as readonly string[]).includes(state.scale)) {
    issue("OUT_OF_RANGE", "sequencer.scale", "unknown scale");
  }
  checkInt(state.bar, "sequencer.bar", 0, Number.MAX_SAFE_INTEGER);

  // tracks
  if (!isPlainObject(state.tracks)) {
    issue("INVALID_TYPE", "sequencer.tracks", "expected an object");
  } else {
    const tracks = state.tracks as Record<string, unknown>;
    for (const track of SEQUENCER_TRACKS) {
      const raw = tracks[track];
      const path = `sequencer.tracks.${track}`;
      if (!isPlainObject(raw)) {
        issue("INVALID_TYPE", path, "expected an object");
        continue;
      }
      checkRange(raw.level, `${path}.level`, 0, 1);
      checkRange(raw.density, `${path}.density`, 0, 1);
      if (typeof raw.muted !== "boolean") {
        issue("INVALID_TYPE", `${path}.muted`, "expected a boolean");
      }
      if (isSequencerMelodicTrack(track)) {
        checkRange(raw.lpVal, `${path}.lpVal`, 0, 100);
        checkRange(raw.revVal, `${path}.revVal`, 0, 100);
        checkRange(raw.dlyVal, `${path}.dlyVal`, 0, 100);
        checkRange(raw.spreadVal, `${path}.spreadVal`, 0, 100);
      } else {
        // Drum lanes ignore the FX values but keep them numeric for uniformity.
        for (const key of ["lpVal", "revVal", "dlyVal", "spreadVal"] as const) {
          checkRange(raw[key], `${path}.${key}`, 0, 100);
        }
      }
    }
    for (const key of Object.keys(tracks)) {
      if (!(SEQUENCER_TRACKS as readonly string[]).includes(key)) {
        issue("OUT_OF_RANGE", `sequencer.tracks.${key}`, "unknown track");
      }
    }
  }

  // drum bus
  if (!isPlainObject(state.drumBus)) {
    issue("INVALID_TYPE", "sequencer.drumBus", "expected an object");
  } else {
    checkRange(state.drumBus.revVal, "sequencer.drumBus.revVal", 0, 100);
    checkRange(state.drumBus.dlyVal, "sequencer.drumBus.dlyVal", 0, 100);
    checkRange(state.drumBus.lpVal, "sequencer.drumBus.lpVal", 0, 100);
  }

  // instruments
  if (!isPlainObject(state.instruments)) {
    issue("INVALID_TYPE", "sequencer.instruments", "expected an object");
  } else {
    const instruments = state.instruments as Record<string, unknown>;
    if (typeof instruments.melody !== "string" || !(instruments.melody in MELODY_INSTRUMENTS)) {
      issue("OUT_OF_RANGE", "sequencer.instruments.melody", "unknown melody instrument");
    }
    if (typeof instruments.chords !== "string" || !(instruments.chords in CHORD_INSTRUMENTS)) {
      issue("OUT_OF_RANGE", "sequencer.instruments.chords", "unknown chord instrument");
    }
    if (typeof instruments.bass !== "string" || !(instruments.bass in BASS_INSTRUMENTS)) {
      issue("OUT_OF_RANGE", "sequencer.instruments.bass", "unknown bass instrument");
    }
  }

  // patterns
  if (!isPlainObject(state.patterns)) {
    issue("INVALID_TYPE", "sequencer.patterns", "expected an object");
  } else {
    const patterns = state.patterns as Record<string, unknown>;
    for (const track of SEQUENCER_TRACKS) {
      const steps = patterns[track];
      const path = `sequencer.patterns.${track}`;
      if (!Array.isArray(steps) || steps.length !== SEQUENCER_STEPS) {
        issue("INVALID_TYPE", path, "expected 16 steps");
        continue;
      }
      steps.forEach((step, index) => {
        const stepPath = `${path}[${index}]`;
        if (!isPlainObject(step)) {
          issue("INVALID_TYPE", stepPath, "expected an object");
          return;
        }
        if (typeof step.active !== "boolean") {
          issue("INVALID_TYPE", `${stepPath}.active`, "expected a boolean");
        }
        checkRange(step.vel, `${stepPath}.vel`, 0, 1);
        if (!Array.isArray(step.notes)) {
          issue("INVALID_TYPE", `${stepPath}.notes`, "expected an array");
          return;
        }
        const maxNotes = track === "chords" ? 4 : track === "melody" || track === "bass" ? 1 : 0;
        if (step.notes.length > maxNotes) {
          issue("OUT_OF_RANGE", `${stepPath}.notes`, `expected at most ${maxNotes} notes`);
        }
        const seen = new Set<number>();
        for (const note of step.notes) {
          if (typeof note !== "number" || !Number.isInteger(note) || note < 24 || note > 108) {
            issue("OUT_OF_RANGE", `${stepPath}.notes`, "notes must be MIDI 24–108");
          } else if (seen.has(note)) {
            issue("DUPLICATE_ID", `${stepPath}.notes`, "duplicate note");
          } else {
            seen.add(note);
          }
        }
        if (step.active && track !== "kick" && track !== "snare" && track !== "hihat" && track !== "clap" && track !== "openhat") {
          if (step.notes.length === 0) {
            issue("REQUIRED", `${stepPath}.notes`, "active pitched steps need a note");
          }
        }
      });
    }
    for (const key of Object.keys(patterns)) {
      if (!(SEQUENCER_TRACKS as readonly string[]).includes(key)) {
        issue("OUT_OF_RANGE", `sequencer.patterns.${key}`, "unknown track");
      }
    }
  }

  // fx
  if (!isPlainObject(state.fx)) {
    issue("INVALID_TYPE", "sequencer.fx", "expected an object");
  } else {
    checkRange(state.fx.wobble, "sequencer.fx.wobble", 0, 1);
    checkRange(state.fx.lofi, "sequencer.fx.lofi", 0, 1);
    checkRange(state.fx.vinyl, "sequencer.fx.vinyl", 0, 1);
  }

  // drift
  if (!isPlainObject(state.drift)) {
    issue("INVALID_TYPE", "sequencer.drift", "expected an object");
  } else {
    const drift = state.drift as Record<string, unknown>;
    checkInt(drift.patternBars, "sequencer.drift.patternBars", 0, 64);
    checkInt(drift.harmonicBars, "sequencer.drift.harmonicBars", 0, 128);
    const progression =
      typeof drift.progression === "string" && drift.progression in HARMONIC_PROGRESSIONS
        ? HARMONIC_PROGRESSIONS[drift.progression as HarmonicProgressionId]
        : undefined;
    if (!progression) {
      issue("OUT_OF_RANGE", "sequencer.drift.progression", "unknown progression");
    } else {
      checkInt(drift.harmonicPosition, "sequencer.drift.harmonicPosition", 0, Math.max(0, progression.length - 1));
    }
    if (typeof drift.frozen !== "boolean") {
      issue("INVALID_TYPE", "sequencer.drift.frozen", "expected a boolean");
    }
  }

  // seats
  if (!isPlainObject(state.seats)) {
    issue("INVALID_TYPE", "sequencer.seats", "expected an object");
  } else {
    const seats = state.seats as Record<string, unknown>;
    for (const track of SEQUENCER_TRACKS) {
      const holder = seats[track];
      if (holder !== null && (typeof holder !== "string" || holder.length === 0 || holder.length > 128)) {
        issue("INVALID_TYPE", `sequencer.seats.${track}`, "expected null or a user id");
      }
    }
    for (const key of Object.keys(seats)) {
      if (!(SEQUENCER_TRACKS as readonly string[]).includes(key)) {
        issue("OUT_OF_RANGE", `sequencer.seats.${key}`, "unknown track");
      }
    }
  }

  return finish();
}
