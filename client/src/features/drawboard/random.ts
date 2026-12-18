import {
  BEAT_PART_PITCH,
  BEAT_STYLES,
  SCALE_INTERVALS,
  beatHits,
  createNote,
  snapTick,
  ticksPerBar,
  ticksPerBeat,
  type BeatStyle,
  type Clip,
  type InstrumentRef,
  type MusicalKey,
  type Note,
  type ProjectRhythm,
  type ScaleMode,
  type TimeSignature
} from "@iart/shared";
import { gridUnit, type PianoRollViewport } from "../pianoroll/grid";
import { clipStepCount } from "./cells";
import { isDrumTrack } from "./drums";
import type { BarHarmony } from "./harmony";
import { phraseCellsFor, type PhraseCell } from "./phrases";

/** "Surprise me" v2.17: instrument-, mode- and phrase-aware random sketches. */
/* -------------------------------------------------------------- surprise */

export type RandomStyle = "melody" | "bass" | "arp" | "pad" | "jazz" | "blues" | "groove";
export type RandomDensity = "sparse" | "medium" | "dense";

/** Style picker entries for melodic tracks (drum tracks only get "groove"). */
export const RANDOM_STYLES: readonly { id: RandomStyle; label: string }[] = [
  { id: "melody", label: "旋律" },
  { id: "bass", label: "贝斯线" },
  { id: "arp", label: "分解和弦" },
  { id: "pad", label: "长音铺底" },
  { id: "jazz", label: "爵士乐句" },
  { id: "blues", label: "布鲁斯乐句" }
];

export const RANDOM_DENSITIES: readonly { id: RandomDensity; label: string }[] = [
  { id: "sparse", label: "稀疏" },
  { id: "medium", label: "适中" },
  { id: "dense", label: "密集" }
];

const DRUM_STYLE_OPTION: { id: RandomStyle; label: string } = { id: "groove", label: "鼓点" };

/** What the style picker offers for a track kind. */
export function randomStyleOptions(drum: boolean): readonly { id: RandomStyle; label: string }[] {
  return drum ? [DRUM_STYLE_OPTION] : RANDOM_STYLES;
}

export function defaultRandomStyle(
  drum: boolean,
  instrument?: InstrumentRef | null
): RandomStyle {
  if (drum) {
    return "groove";
  }
  const preset = (instrument?.preset ?? "").toLowerCase();
  if (/bass/.test(preset)) {
    return "bass";
  }
  if (/pad|string|choir/.test(preset)) {
    return "pad";
  }
  return "melody";
}

export interface RandomPatternOptions {
  clip: Clip;
  viewport: PianoRollViewport;
  key?: MusicalKey | null;
  drum?: boolean;
  /** Owning track's sound; drives register, idiom and the drum kit. */
  instrument?: InstrumentRef | null;
  /** Project rhythm (v2.15/v2.17): drum groove source + swing-aware styles. */
  rhythm?: ProjectRhythm | null;
  /** Per-bar chord context inferred from the other tracks (v2.18). */
  harmony?: readonly BarHarmony[] | null;
  /** Explicit style from the toolbar; defaults to melody (or groove on drums). */
  style?: RandomStyle;
  density?: RandomDensity;
  /** Injectable RNG so the generator is testable. */
  random?: () => number;
}

interface InstrumentProfile {
  range: [number, number];
  center: number;
}

interface ModeProfile {
  /** Chord/stable degrees for strong beats. */
  stable: readonly number[];
  /** Characteristic degrees (Dorian 6th, Lydian #4, blues b3/b5/b7, ...). */
  colour: readonly number[];
  /** Degrees a phrase may end on. */
  cadence: readonly number[];
  /** Chord tones (root/third/fifth, or the closest equivalents). */
  chord: readonly number[];
}

const PENTATONIC_INTERVALS = SCALE_INTERVALS.pentatonic;

const PENTATONIC_PROFILE: ModeProfile = {
  stable: [0, 2, 3],
  colour: [],
  cadence: [0, 3, 2],
  chord: [0, 2, 3]
};

const MODE_PROFILES: Record<ScaleMode, ModeProfile> = {
  major: { stable: [0, 2, 4, 5], colour: [5, 6], cadence: [0, 4, 2], chord: [0, 2, 4] },
  minor: { stable: [0, 2, 4, 5], colour: [5, 6], cadence: [0, 4, 2], chord: [0, 2, 4] },
  pentatonic: PENTATONIC_PROFILE,
  blues: { stable: [0, 4, 1], colour: [1, 3, 5], cadence: [0, 4, 1], chord: [0, 1, 4] },
  dorian: { stable: [0, 2, 4, 5], colour: [5], cadence: [0, 4, 5, 2], chord: [0, 2, 4] },
  phrygian: { stable: [0, 2, 4], colour: [1], cadence: [0, 4, 2], chord: [0, 2, 4] },
  lydian: { stable: [0, 2, 4, 5], colour: [3], cadence: [0, 4, 2], chord: [0, 2, 4] },
  mixolydian: { stable: [0, 2, 4, 5], colour: [6], cadence: [0, 4, 2], chord: [0, 2, 4] },
  locrian: { stable: [0, 2, 6], colour: [1, 4], cadence: [0, 2], chord: [0, 2, 4] }
};

interface Material {
  root: number;
  mode: ScaleMode | null;
  intervals: readonly number[];
  profile: ModeProfile;
  baseMidi: number;
  range: [number, number];
}

interface GenContext {
  clip: Clip;
  unit: number;
  ppq: number;
  barTicks: number;
  beatTicks: number;
  barSteps: number;
  beatSteps: number;
  totalSteps: number;
  random: () => number;
  density: RandomDensity;
  rhythm: ProjectRhythm | null;
  harmony: readonly BarHarmony[] | null;
}

interface RhythmEvent {
  at: number;
  len: number;
}

/** Original contour-step weights: mostly steps, a few leaps that resolve next. */
const CONTOUR: readonly (readonly [number, number])[] = [
  [0, 0.12],
  [1, 0.27],
  [-1, 0.27],
  [2, 0.12],
  [-2, 0.12],
  [3, 0.05],
  [-3, 0.05]
];

const JAZZ_CONTOUR: readonly (readonly [number, number])[] = [
  [0, 0.1],
  [1, 0.22],
  [-1, 0.22],
  [2, 0.16],
  [-2, 0.16],
  [3, 0.07],
  [-3, 0.07]
];

type BeatFraction = readonly [number, number];
type BeatOption = readonly BeatFraction[];

/** Per-beat rhythm cells (fractions of one beat); rests are empty options. */
const BEAT_PATTERNS: Record<RandomDensity, readonly BeatOption[]> = {
  sparse: [[], [], [[0, 1]], [[0, 0.5]], [[0.5, 0.5]]],
  medium: [
    [],
    [[0, 0.5]],
    [[0, 1]],
    [[0.5, 0.5]],
    [[0, 0.25], [0.5, 0.5]],
    [[0, 0.5], [0.5, 0.25]],
    [[0, 0.25], [0.75, 0.25]]
  ],
  dense: [
    [[0, 0.25], [0.5, 0.25]],
    [[0, 0.25], [0.25, 0.25], [0.5, 0.5]],
    [[0, 0.5], [0.5, 0.25]],
    [[0, 0.25], [0.75, 0.25]],
    [[0, 0.25], [0.25, 0.25], [0.5, 0.25], [0.75, 0.25]],
    [[0, 0.5]]
  ]
};

function pick<T>(list: readonly T[], random: () => number): T {
  const index = Math.min(list.length - 1, Math.max(0, Math.floor(random() * list.length)));
  return list[index] as T;
}

function chance(probability: number, random: () => number): boolean {
  return random() < probability;
}

function pickWeighted<T>(entries: readonly (readonly [T, number])[], random: () => number): T {
  let roll = random();
  for (const [value, weight] of entries) {
    roll -= weight;
    if (roll <= 0) {
      return value;
    }
  }
  return entries[entries.length - 1]![0];
}

function clampVelocity(value: number): number {
  return Math.min(120, Math.max(30, Math.round(value)));
}

/** Register and centre of each synthesised/sampler preset (unknown → middle). */
function instrumentProfile(instrument?: InstrumentRef | null): InstrumentProfile {
  const preset = (instrument?.preset ?? "").toLowerCase();
  if (/drum|perc/.test(preset)) {
    return { range: [36, 54], center: 42 };
  }
  if (/bass/.test(preset)) {
    return { range: [33, 55], center: 43 };
  }
  if (/vibes/.test(preset)) {
    return { range: [60, 86], center: 72 };
  }
  if (/kalimba/.test(preset)) {
    return { range: [60, 86], center: 74 };
  }
  if (/bells/.test(preset)) {
    return { range: [64, 92], center: 78 };
  }
  if (/chime/.test(preset)) {
    return { range: [72, 96], center: 84 };
  }
  if (/mellotron/.test(preset)) {
    return { range: [60, 84], center: 72 };
  }
  if (/rhodes|wurly/.test(preset)) {
    return { range: [52, 84], center: 66 };
  }
  if (/guitar|pluck/.test(preset)) {
    return { range: [50, 76], center: 62 };
  }
  if (/string|pad|choir/.test(preset)) {
    return { range: [48, 72], center: 60 };
  }
  if (/flute|triangle|sine/.test(preset)) {
    return { range: [60, 86], center: 72 };
  }
  if (/trumpet|saw|square|synth/.test(preset)) {
    return { range: [55, 79], center: 66 };
  }
  if (/marimba/.test(preset)) {
    return { range: [60, 86], center: 72 };
  }
  if (/bell/.test(preset)) {
    return { range: [72, 96], center: 84 };
  }
  if (/piano/.test(preset)) {
    return { range: [52, 84], center: 66 };
  }
  return { range: [48, 79], center: 64 };
}

function materialFor(key: MusicalKey | null | undefined, instrument?: InstrumentRef | null): Material {
  const profile = instrumentProfile(instrument);
  const mode = key?.mode ?? null;
  const intervals = mode ? SCALE_INTERVALS[mode] : PENTATONIC_INTERVALS;
  const root = key?.root ?? 0;
  // Tonic pitch nearest the instrument centre (root + 12 * n).
  const baseMidi = root + 12 * Math.round((profile.center - root) / 12);
  return {
    root,
    mode,
    intervals,
    profile: mode ? MODE_PROFILES[mode] : PENTATONIC_PROFILE,
    baseMidi,
    range: profile.range
  };
}

/** Absolute scale-degree index → MIDI pitch (degree 0 = tonic nearest centre). */
function degreePitch(material: Material, degree: number): number {
  const count = material.intervals.length;
  const octave = Math.floor(degree / count);
  const index = ((degree % count) + count) % count;
  return material.baseMidi + 12 * octave + (material.intervals[index] ?? 0);
}

/** Shifts by whole octaves until the pitch sits inside the instrument range. */
function fitDegree(material: Material, degree: number): number {
  const count = material.intervals.length;
  let next = degree;
  let pitch = degreePitch(material, next);
  let guard = 0;
  while (pitch < material.range[0] && guard < 8) {
    next += count;
    pitch = degreePitch(material, next);
    guard += 1;
  }
  guard = 0;
  while (pitch > material.range[1] && guard < 8) {
    next -= count;
    pitch = degreePitch(material, next);
    guard += 1;
  }
  return next;
}

/** Nearest octave-equivalent of `degree` to a target pitch, staying in range. */
function degreeForPitch(material: Material, degree: number, targetPitch: number): number {
  const count = material.intervals.length;
  let best = fitDegree(material, degree);
  let bestDistance = Math.abs(degreePitch(material, best) - targetPitch);
  for (const shift of [-2 * count, -count, 0, count, 2 * count]) {
    const candidate = fitDegree(material, degree + shift);
    const pitch = degreePitch(material, candidate);
    if (pitch < material.range[0] || pitch > material.range[1]) {
      continue;
    }
    const distance = Math.abs(pitch - targetPitch);
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return best;
}

function nearestDegreeIn(material: Material, degree: number, choices: readonly number[]): number {
  if (choices.length === 0) {
    return degree;
  }
  const count = material.intervals.length;
  let best = degree;
  let bestDistance = Infinity;
  for (const choice of choices) {
    for (const octave of [-2, -1, 0, 1, 2]) {
      const candidate = choice + octave * count;
      const distance = Math.abs(candidate - degree);
      if (distance < bestDistance) {
        best = candidate;
        bestDistance = distance;
      }
    }
  }
  return best;
}

function degreeNearestPitch(material: Material, pitch: number): number {
  const count = material.intervals.length;
  let best = 0;
  let bestDistance = Infinity;
  for (let degree = -count; degree <= 2 * count; degree += 1) {
    const distance = Math.abs(degreePitch(material, degree) - pitch);
    if (distance < bestDistance) {
      best = degree;
      bestDistance = distance;
    }
  }
  return best;
}

function makeContext(options: RandomPatternOptions, random: () => number): GenContext | null {
  const unit = gridUnit(options.viewport);
  if (!(unit > 0)) {
    return null;
  }
  const totalSteps = clipStepCount(options.clip.duration, unit);
  if (totalSteps <= 0) {
    return null;
  }
  const ppq = options.viewport.ppq;
  const timeSignature: TimeSignature = options.viewport.timeSignature;
  let barTicks: number;
  let beatTicks: number;
  try {
    barTicks = ticksPerBar(timeSignature, ppq);
    beatTicks = ticksPerBeat(timeSignature, ppq);
  } catch {
    return null;
  }
  if (!(barTicks > 0) || !(beatTicks > 0)) {
    return null;
  }
  return {
    clip: options.clip,
    unit,
    ppq,
    barTicks,
    beatTicks,
    barSteps: Math.max(1, Math.round(barTicks / unit)),
    beatSteps: Math.max(1, Math.round(beatTicks / unit)),
    totalSteps,
    random,
    density: options.density ?? "medium",
    rhythm: options.rhythm ?? null,
    harmony: options.harmony && options.harmony.length > 0 ? options.harmony : null
  };
}

/** Harmony for one clip-local bar; null when the mode is too sparse to constrain. */
function barChord(
  ctx: GenContext,
  material: Material,
  bar: number
): BarHarmony | null {
  if (!ctx.harmony || material.mode === null || material.intervals.length !== 7) {
    return null;
  }
  return ctx.harmony[bar] ?? ctx.harmony[ctx.harmony.length - 1] ?? null;
}

/** Moves a degree to the nearest octave/step whose pitch class is allowed. */
function retargetDegree(
  material: Material,
  degree: number,
  allowedPcs: readonly number[] | null | undefined
): number {
  if (!allowedPcs || allowedPcs.length === 0) {
    return degree;
  }
  const allowed = new Set(allowedPcs);
  for (let distance = 0; distance <= 14; distance += 1) {
    const candidates = distance === 0 ? [degree] : [degree + distance, degree - distance];
    for (const candidate of candidates) {
      const pc = ((degreePitch(material, fitDegree(material, candidate)) % 12) + 12) % 12;
      if (allowed.has(pc)) {
        return candidate;
      }
    }
  }
  return degree;
}

/** Nearest degree to `near` with the given pitch class, fitted to the range. */
function degreeForPc(material: Material, pc: number, near: number): number {
  const target = ((pc % 12) + 12) % 12;
  for (let distance = 0; distance <= 14; distance += 1) {
    const candidates = distance === 0 ? [near] : [near + distance, near - distance];
    for (const candidate of candidates) {
      const candidatePc =
        ((degreePitch(material, fitDegree(material, candidate)) % 12) + 12) % 12;
      if (candidatePc === target) {
        return fitDegree(material, candidate);
      }
    }
  }
  return fitDegree(material, near);
}

/**
 * Re-harmonises a scale degree for the current bar: chord tones / safe
 * tensions on strong positions or long notes, scale notes without avoid tones
 * on passing positions.
 */
function shapeDegreeForBar(
  ctx: GenContext,
  material: Material,
  bar: number,
  degree: number,
  strong: boolean,
  cadence = false
): number {
  const chord = barChord(ctx, material, bar);
  if (!chord) {
    return degree;
  }
  if (cadence) {
    // Close on a chord tone (root / third / fifth), never on a tension or 7th.
    return retargetDegree(material, degree, chord.chordPcs.slice(0, 3));
  }
  if (strong) {
    return retargetDegree(material, degree, chord.strongPcs);
  }
  const safe = chord.scalePcs.filter((pc) => !chord.avoidPcs.includes(pc));
  return retargetDegree(material, degree, safe.length > 0 ? safe : chord.scalePcs);
}

function emit(
  notes: Note[],
  ctx: GenContext,
  material: Material,
  startStep: number,
  lenSteps: number,
  degree: number,
  velocity: number
): void {
  if (!Number.isFinite(startStep) || startStep < 0 || startStep >= ctx.totalSteps) {
    return;
  }
  const length = Math.min(Math.round(lenSteps), ctx.totalSteps - Math.round(startStep));
  if (length <= 0) {
    return;
  }
  const pitch = Math.min(127, Math.max(0, degreePitch(material, fitDegree(material, degree))));
  notes.push(
    createNote({
      pitch,
      start: Math.round(startStep) * ctx.unit,
      duration: length * ctx.unit,
      velocity: clampVelocity(velocity + Math.round((ctx.random() - 0.5) * 6))
    })
  );
}

/* ------------------------------------------------------------------ melody */

function beatEvents(
  beat: number,
  beatSteps: number,
  barSteps: number,
  fractions: BeatOption
): RhythmEvent[] {
  const result: RhythmEvent[] = [];
  const beatStart = beat * beatSteps;
  for (const [at, len] of fractions) {
    const start = beatStart + Math.round(at * beatSteps);
    let length = Math.max(1, Math.round(len * beatSteps));
    if (start >= barSteps) {
      break;
    }
    length = Math.min(length, barSteps - start);
    if (length <= 0) {
      continue;
    }
    const previous = result[result.length - 1];
    if (previous && start < previous.at + previous.len) {
      // Quantisation collision on coarse grids: extend/merge into the previous note.
      previous.len = Math.max(previous.len, start + length - previous.at);
      continue;
    }
    result.push({ at: start, len: length });
  }
  return result;
}

function makeBarRhythm(ctx: GenContext): RhythmEvent[] {
  const events: RhythmEvent[] = [];
  const beats = Math.max(1, Math.floor(ctx.barSteps / ctx.beatSteps));
  const patterns = BEAT_PATTERNS[ctx.density];
  for (let beat = 0; beat < beats; beat += 1) {
    const pool = beat === 0 ? patterns.filter((pattern) => pattern.length > 0) : patterns;
    const fractions = pick(pool, ctx.random);
    events.push(...beatEvents(beat, ctx.beatSteps, ctx.barSteps, fractions));
  }
  const leftover = ctx.barSteps - beats * ctx.beatSteps;
  if (leftover > 0 && chance(0.6, ctx.random)) {
    events.push({ at: beats * ctx.beatSteps, len: leftover });
  }
  if (events.length === 0) {
    events.push({ at: 0, len: Math.min(ctx.barSteps, Math.max(1, 2 * ctx.beatSteps)) });
  }
  return events;
}

function makeMotifDegrees(
  ctx: GenContext,
  material: Material,
  style: RandomStyle,
  rhythmEvents: readonly RhythmEvent[],
  startDegree: number,
  random: () => number
): number[] {
  const degrees: number[] = [];
  const colourChance = style === "jazz" ? 0.32 : style === "blues" ? 0.3 : 0.15;
  const low = startDegree - 4;
  const high = startDegree + 4;
  let degree = startDegree;
  let previousDelta = 0;
  rhythmEvents.forEach((event, index) => {
    if (index > 0) {
      let delta: number;
      if (Math.abs(previousDelta) >= 2 && chance(0.75, random)) {
        // Resolve a leap in the opposite direction.
        delta = -Math.sign(previousDelta) * (chance(0.5, random) ? 1 : 2);
      } else {
        delta = pickWeighted(style === "jazz" ? JAZZ_CONTOUR : CONTOUR, random);
      }
      degree += delta;
      if (degree < low) degree = low;
      if (degree > high) degree = high;
      previousDelta = delta;
    }
    let value = degree;
    const strong = event.at % ctx.beatSteps === 0 || event.len >= Math.max(1, Math.round(ctx.beatSteps * 0.5));
    if (strong) {
      const roll = random();
      if (roll < colourChance && material.profile.colour.length > 0) {
        value = nearestDegreeIn(material, degree, material.profile.colour);
      } else if (roll < colourChance + 0.35) {
        value = nearestDegreeIn(material, degree, material.profile.stable);
      }
    }
    degrees.push(value);
  });
  return degrees;
}

function melodyPattern(ctx: GenContext, material: Material, style: RandomStyle): Note[] {
  const notes: Note[] = [];
  const totalSteps = ctx.totalSteps;
  const barSteps = ctx.barSteps;
  const beatSteps = ctx.beatSteps;
  const totalBars = Math.max(1, Math.ceil(totalSteps / barSteps));
  const rhythmEvents = makeBarRhythm(ctx);
  const startDegree = pick(material.profile.chord, ctx.random);
  const motifDegrees = makeMotifDegrees(ctx, material, style, rhythmEvents, startDegree, ctx.random);
  const cadenceSteps = Math.max(1, Math.min(barSteps, 2 * beatSteps));
  const variation = chance(0.5, ctx.random) ? 1 : -1;
  for (let bar = 0; bar < totalBars; bar += 1) {
    const barStart = bar * barSteps;
    if (barStart >= totalSteps) {
      break;
    }
    const availableSteps = Math.min(barSteps, totalSteps - barStart);
    const isFinal = bar === totalBars - 1;
    const role = isFinal ? "cadence" : bar % 2 === 1 ? "answer" : bar === 0 ? "motif" : "variation";
    if (role === "cadence") {
      const cadenceStart = Math.max(0, availableSteps - cadenceSteps);
      let lastDegree = motifDegrees[0] ?? 0;
      rhythmEvents.forEach((event, index) => {
        if (event.at >= cadenceStart) {
          return;
        }
        lastDegree = motifDegrees[index] ?? lastDegree;
        const strong = event.at % beatSteps === 0 || event.len >= beatSteps;
        const degree = shapeDegreeForBar(ctx, material, bar, lastDegree, strong);
        emit(notes, ctx, material, barStart + event.at, Math.min(event.len, cadenceStart - event.at), degree, 84 + (event.at === 0 ? 4 : 0));
      });
      const cadence = shapeDegreeForBar(
        ctx,
        material,
        bar,
        nearestDegreeIn(material, lastDegree, material.profile.cadence),
        true,
        true
      );
      emit(notes, ctx, material, barStart + cadenceStart, cadenceSteps, cadence, 78);
      continue;
    }
    rhythmEvents.forEach((event, index) => {
      let degree = (motifDegrees[index] ?? 0) + (role === "variation" ? variation : 0);
      if (role === "answer" && index === rhythmEvents.length - 1) {
        degree = nearestDegreeIn(material, degree, material.profile.cadence);
      }
      const strong = event.at % beatSteps === 0 || event.len >= beatSteps;
      const isFinalNote = role === "answer" && index === rhythmEvents.length - 1;
      degree = shapeDegreeForBar(ctx, material, bar, degree, strong, isFinalNote);
      const accent = event.at === 0 ? 5 : event.at % beatSteps === 0 ? 2 : -2;
      emit(notes, ctx, material, barStart + event.at, event.len, degree, 83 + accent);
    });
  }
  if (notes.length === 0) {
    const fallback = shapeDegreeForBar(ctx, material, 0, 0, true);
    emit(notes, ctx, material, 0, Math.min(totalSteps, cadenceSteps), fallback, 82);
  }
  return notes;
}

/* -------------------------------------------------------------------- bass */

function bassPattern(ctx: GenContext, material: Material): Note[] {
  const notes: Note[] = [];
  const chordDegrees = material.profile.chord;
  const fallbackRoot = 0;
  const fallbackFifth = chordDegrees[Math.min(2, chordDegrees.length - 1)] ?? 4;
  const fallbackThird = chordDegrees[1] ?? fallbackFifth;
  const totalBars = Math.max(1, Math.ceil(ctx.totalSteps / ctx.barSteps));
  for (let bar = 0; bar < totalBars; bar += 1) {
    const barStart = bar * ctx.barSteps;
    if (barStart >= ctx.totalSteps) {
      break;
    }
    const available = Math.min(ctx.barSteps, ctx.totalSteps - barStart);
    const finalBar = bar === totalBars - 1;
    const beats = Math.max(1, Math.floor(available / ctx.beatSteps));
    const barHarmony = barChord(ctx, material, bar);
    let root = fallbackRoot;
    let fifth = fallbackFifth;
    let third = fallbackThird;
    if (barHarmony) {
      root = degreeForPc(material, barHarmony.rootPc, 0);
      const thirdPc = barHarmony.chordPcs[1];
      const fifthPc = barHarmony.chordPcs[2] ?? thirdPc;
      third = thirdPc !== undefined ? degreeForPc(material, thirdPc, root + 2) : fifth;
      fifth = fifthPc !== undefined ? degreeForPc(material, fifthPc, root + 4) : root;
    }
    if (ctx.density === "sparse") {
      const half = Math.min(available, 2 * ctx.beatSteps);
      emit(notes, ctx, material, barStart, half, root, 88);
      if (available > 2 * ctx.beatSteps) {
        emit(notes, ctx, material, barStart + 2 * ctx.beatSteps, available - 2 * ctx.beatSteps, finalBar ? root : fifth, 84);
      }
      continue;
    }
    if (ctx.density === "medium") {
      for (let beat = 0; beat < beats; beat += 1) {
        if (beat > 0 && beat < beats - 1 && chance(0.12, ctx.random)) {
          continue;
        }
        const degree =
          finalBar && beat === beats - 1 ? root : beat === 0 ? root : beat % 2 === 1 ? fifth : third;
        emit(notes, ctx, material, barStart + beat * ctx.beatSteps, ctx.beatSteps, degree, beat === 0 ? 90 : 84);
      }
      continue;
    }
    // Dense: an eighth-note (or quarter-note on coarse grids) walk through chord tones.
    const step = Math.max(1, Math.round(ctx.beatSteps / 2));
    const walk = [root, fifth, third, fifth, root, fifth, third, fifth];
    let index = 0;
    for (let at = 0; at + step <= available; at += step) {
      const isLast = finalBar && at + step >= available;
      const degree = isLast ? root : (walk[index % walk.length] ?? root);
      emit(notes, ctx, material, barStart + at, step, degree, index % 2 === 0 ? 88 : 82);
      index += 1;
    }
  }
  return notes;
}

/* --------------------------------------------------------------------- arp */

function arpShape(material: Material, chord: BarHarmony | null): number[] {
  const count = material.intervals.length;
  const chordDegrees = material.profile.chord;
  if (!chord) {
    return [...chordDegrees, count, ...chordDegrees.slice(1).reverse()];
  }
  const rootDeg = degreeForPc(material, chord.rootPc, 0);
  const tones: number[] = [];
  chord.chordPcs.forEach((pc, index) => {
    tones.push(degreeForPc(material, pc, rootDeg + index * 2));
  });
  return [...tones, rootDeg + count, ...tones.slice(1).reverse()];
}

function arpPattern(ctx: GenContext, material: Material): Note[] {
  const notes: Note[] = [];
  const attack =
    ctx.density === "dense"
      ? Math.max(1, Math.round(ctx.beatSteps / 4))
      : ctx.density === "medium"
        ? Math.max(1, Math.round(ctx.beatSteps / 2))
        : ctx.beatSteps;
  const totalBars = Math.max(1, Math.ceil(ctx.totalSteps / ctx.barSteps));
  for (let bar = 0; bar < totalBars; bar += 1) {
    const barStart = bar * ctx.barSteps;
    if (barStart >= ctx.totalSteps) {
      break;
    }
    const available = Math.min(ctx.barSteps, ctx.totalSteps - barStart);
    const chord = barChord(ctx, material, bar);
    const shape = arpShape(material, chord);
    const lastStart = Math.max(0, available - attack);
    let index = 0;
    for (let at = 0; at < lastStart; at += attack) {
      const degree = shape[index % shape.length] ?? 0;
      emit(
        notes,
        ctx,
        material,
        barStart + at,
        attack,
        degree,
        at === 0 ? 86 : at % ctx.beatSteps === 0 ? 82 : 78
      );
      index += 1;
    }
    const cadence = chord ? degreeForPc(material, chord.rootPc, 0) : 0;
    emit(notes, ctx, material, barStart + lastStart, Math.min(attack, available - lastStart), cadence, 84);
  }
  return notes;
}

/* --------------------------------------------------------------------- pad */

/**
 * Pad: sparse 2–3 note chord voicings per bar, like modal-16's chord layer
 * (root + third + fifth from the current chord's register, long haloes).
 */
function padPattern(ctx: GenContext, material: Material): Note[] {
  const notes: Note[] = [];
  const totalBars = Math.max(1, Math.ceil(ctx.totalSteps / ctx.barSteps));
  for (let bar = 0; bar < totalBars; bar += 1) {
    const barStart = bar * ctx.barSteps;
    if (barStart >= ctx.totalSteps) {
      break;
    }
    const available = Math.min(ctx.barSteps, ctx.totalSteps - barStart);
    const chord = barChord(ctx, material, bar);
    let rootDeg = 0;
    let thirdDeg: number | null = material.profile.chord[1] ?? null;
    let fifthDeg: number | null = material.profile.chord[2] ?? null;
    if (chord) {
      rootDeg = degreeForPc(material, chord.rootPc, 0);
      thirdDeg = chord.chordPcs[1] !== undefined ? degreeForPc(material, chord.chordPcs[1], rootDeg + 2) : null;
      fifthDeg = chord.chordPcs[2] !== undefined ? degreeForPc(material, chord.chordPcs[2], rootDeg + 4) : null;
    }
    const voicing = [rootDeg, thirdDeg, fifthDeg].filter((value): value is number => value !== null);
    const hitSteps =
      ctx.density === "sparse"
        ? [0]
        : ctx.density === "medium"
          ? [0, Math.max(1, Math.round(available / 2))]
          : [
              ...new Set(
                [0, 1, 2, 3]
                  .map((beat) => beat * ctx.beatSteps)
                  .filter((step) => step < available)
              )
            ];
    const chordLength = Math.min(available, 2 * ctx.beatSteps);
    for (const at of hitSteps) {
      const length = Math.min(ctx.density === "sparse" ? available : chordLength, available - at);
      if (length <= 0) {
        continue;
      }
      for (const degree of voicing) {
        emit(notes, ctx, material, barStart + at, length, degree, 66);
      }
    }
  }
  return notes;
}

/* ------------------------------------------------------------ phrase library */

function libraryPattern(ctx: GenContext, material: Material, style: RandomStyle): Note[] | null {
  if (style !== "melody" && style !== "jazz" && style !== "blues") {
    return null;
  }
  const cells: readonly PhraseCell[] = phraseCellsFor(style, material.mode);
  if (cells.length === 0) {
    return null;
  }
  const sixteenth = ctx.ppq / 4;
  if (!(sixteenth > 0) || Math.abs(ctx.barTicks / sixteenth - 16) > 1e-6) {
    // Cells are written for 4/4 (16 sixteenths per bar); other meters use the algorithm.
    return null;
  }
  const totalBars = Math.max(1, Math.ceil(ctx.clip.duration / ctx.barTicks));
  const notes: Note[] = [];
  const seen = new Set<string>();
  let bar = 0;
  let lastId = "";
  while (bar < totalBars) {
    const remaining = totalBars - bar;
    let pool = cells.filter((candidate) => candidate.bars <= remaining && candidate.id !== lastId);
    if (pool.length === 0) {
      pool = cells.filter((candidate) => candidate.bars <= remaining);
    }
    if (pool.length === 0) {
      return null;
    }
    const chosen = pick(pool, ctx.random);
    lastId = chosen.id;
    for (const event of chosen.events) {
      const rawStart = (bar * 16 + event.at) * sixteenth;
      const startTick = snapTick(rawStart, ctx.unit, "nearest");
      let lengthTick = Math.max(ctx.unit, snapTick(event.len * sixteenth, ctx.unit, "nearest"));
      if (startTick >= ctx.clip.duration) {
        continue;
      }
      if (startTick + lengthTick > ctx.clip.duration) {
        lengthTick = Math.floor((ctx.clip.duration - startTick) / ctx.unit) * ctx.unit;
      }
      if (lengthTick < ctx.unit) {
        continue;
      }
      const eventBar = bar + Math.floor(event.at / 16);
      const withinBar = event.at % 16;
      const strong = withinBar % 4 === 0 || event.len >= 4;
      const degree = shapeDegreeForBar(ctx, material, eventBar, event.degree, strong);
      const pitch = Math.min(127, Math.max(0, degreePitch(material, fitDegree(material, degree))));
      const dedupe = `${startTick}:${pitch}`;
      if (seen.has(dedupe)) {
        continue;
      }
      seen.add(dedupe);
      const accent = withinBar === 0 ? 5 : withinBar % 4 === 0 ? 2 : -2;
      emit(
        notes,
        ctx,
        material,
        Math.round(startTick / ctx.unit),
        Math.round(lengthTick / ctx.unit),
        degree,
        84 + accent + (event.velocity ?? 0)
      );
    }
    bar += chosen.bars;
  }
  if (notes.length === 0) {
    return null;
  }
  // Close the last note of the last phrase on a cadence degree (chord root /
  // third / fifth when harmony is known).
  const last = notes[notes.length - 1]!;
  const lastBar = Math.min(totalBars - 1, Math.max(0, Math.floor(last.start / ctx.barTicks)));
  const lastChord = barChord(ctx, material, lastBar);
  const cadenceDegree = lastChord
    ? retargetDegree(material, degreeNearestPitch(material, last.pitch), lastChord.chordPcs.slice(0, 3))
    : nearestDegreeIn(material, degreeNearestPitch(material, last.pitch), material.profile.cadence);
  notes[notes.length - 1] = {
    ...last,
    pitch: Math.min(127, Math.max(0, degreePitch(material, fitDegree(material, cadenceDegree))))
  };
  return notes;
}

/* ------------------------------------------------------------------- groove */

const GROOVE_STYLES: readonly BeatStyle[] = BEAT_STYLES.filter(
  (style): style is { id: BeatStyle; label: string } => style.id !== "none"
).map((style) => style.id);

function groovePattern(options: RandomPatternOptions, random: () => number): Note[] {
  const ctx = makeContext({ ...options, random }, random);
  if (!ctx) {
    return [];
  }
  const rhythm = ctx.rhythm;
  const style: BeatStyle =
    rhythm && rhythm.style !== "none" ? rhythm.style : pick(GROOVE_STYLES, ctx.random);
  const busy =
    ctx.density === "dense" ? true : ctx.density === "sparse" ? false : (rhythm?.busy ?? false);
  const fills =
    ctx.density === "dense" ? true : ctx.density === "sparse" ? false : (rhythm?.fills ?? true);
  const stepTicks = ctx.barTicks / 16;
  const notes: Note[] = [];
  const seen = new Set<string>();
  const totalBars = Math.max(1, Math.ceil(ctx.clip.duration / ctx.barTicks));
  for (let bar = 0; bar < totalBars; bar += 1) {
    for (let step = 0; step < 16; step += 1) {
      const hits = beatHits(style, busy, fills, bar, step);
      if (hits.length === 0) {
        continue;
      }
      const startTick = snapTick(bar * ctx.barTicks + step * stepTicks, ctx.unit, "nearest");
      if (startTick < 0 || startTick + ctx.unit > ctx.clip.duration) {
        continue;
      }
      for (const part of hits) {
        const pitch = BEAT_PART_PITCH[part];
        const dedupe = `${startTick}:${pitch}`;
        if (seen.has(dedupe)) {
          continue;
        }
        seen.add(dedupe);
        const velocity = part === "hat" && step % 4 !== 0 ? 74 : 94;
        notes.push(
          createNote({
            pitch,
            start: startTick,
            duration: ctx.unit,
            velocity: clampVelocity(velocity + Math.round((ctx.random() - 0.5) * 10))
          })
        );
      }
    }
  }
  return notes;
}

/**
 * Generates a playable sketch for the clip:
 * - non-drum tracks: pick a style (`melody`/`bass`/`arp`/`pad`/`jazz`/`blues`)
 *   and density; notes use the instrument's register, the project's mode
 *   (stable/colour/cadence degrees), a bar-level phrase grammar and the
 *   original phrase cells when the mode has matching cells;
 * - when `harmony` is given (v2.18), strong beats / long notes are re-targeted
 *   to the current bar's chord tones / tensions and avoid tones stay out, bass
 *   follows the chord root, arps spell the chord and pad plays voicings;
 * - drum tracks: a groove built from the shared `BEAT_STYLES` table.
 *
 * Notes always land on grid multiples inside the clip, so the result can be
 * validated by `validateClip` and undone as one step.
 */
export function randomPattern(options: RandomPatternOptions): Note[] {
  const random = options.random ?? Math.random;
  const drum = options.drum ?? isDrumTrack(options.instrument ?? null);
  if (drum) {
    return groovePattern(options, random).sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  }
  const ctx = makeContext(options, random);
  if (!ctx) {
    return [];
  }
  const style: RandomStyle =
    options.style && options.style !== "groove"
      ? options.style
      : defaultRandomStyle(false, options.instrument);
  const material = materialFor(options.key ?? null, options.instrument);
  let notes: Note[];
  if (style === "bass") {
    notes = bassPattern(ctx, material);
  } else if (style === "arp") {
    notes = arpPattern(ctx, material);
  } else if (style === "pad") {
    notes = padPattern(ctx, material);
  } else {
    notes = libraryPattern(ctx, material, style) ?? melodyPattern(ctx, material, style);
  }
  return notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch || a.duration - b.duration);
}
