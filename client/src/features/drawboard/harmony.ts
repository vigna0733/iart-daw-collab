import {
  SCALE_INTERVALS,
  ticksPerBar,
  type Clip,
  type InstrumentRef,
  type MusicalKey,
  type ScaleMode,
  type TimeSignature,
  type Track
} from "@iart/shared";
import { isDrumTrack } from "./drums";

/**
 * Bar-by-bar harmonic context for the random generator (v2.18).
 *
 * The generator cannot see the rest of the arrangement, so the workbench
 * infers a chord for every bar of the edited clip from the other committed
 * tracks (the bass/lowest note gives the root; the project mode turns that root
 * into its diatonic seventh chord). The result constrains strong beats and
 * long notes to chord tones / safe tensions and keeps avoid tones (C over G7,
 * F over Em7/Am7, ...) out of generated lines.
 *
 * Chord inference is only enabled for seven-note modes; pentatonic/blues keep
 * the simpler scale-based rules.
 */

export interface BarHarmony {
  /** Chord root pitch class (0-11). */
  rootPc: number;
  /** Chord tones in order: root, third, fifth, seventh (when the mode has them). */
  chordPcs: readonly number[];
  /** Pitch classes safe on strong beats and long notes (chord tones + tensions). */
  strongPcs: readonly number[];
  /** Pitch classes to keep out of strong beats / long notes. */
  avoidPcs: readonly number[];
  /** All pitch classes of the project mode. */
  scalePcs: readonly number[];
}

export interface HarmonyOptions {
  key?: MusicalKey | null;
  timeSignature: TimeSignature;
  ppq: number;
}

/** Default per-bar root progressions (scale-degree index) when no other tracks play. */
export const DEFAULT_PROGRESSIONS: Partial<Record<ScaleMode, readonly number[]>> = {
  major: [0, 4, 5, 3],
  minor: [0, 5, 2, 6],
  dorian: [0, 3, 4, 0],
  phrygian: [0, 1, 0, 6],
  lydian: [0, 1, 4, 0],
  mixolydian: [0, 6, 3, 0],
  locrian: [0, 1, 4, 0]
};

const SEVEN_NOTE_MODES = new Set<ScaleMode>([
  "major",
  "minor",
  "dorian",
  "phrygian",
  "lydian",
  "mixolydian",
  "locrian"
]);

type HarmonyTrack = Pick<Track, "id" | "instrument" | "content">;

interface WeightedNote {
  pitch: number;
  overlap: number;
}

function modulo12(value: number): number {
  return ((value % 12) + 12) % 12;
}

function buildHarmony(
  rootPc: number,
  scalePcs: readonly number[],
  mode: ScaleMode
): BarHarmony {
  const rel = [...new Set(scalePcs.map((pc) => modulo12(pc - rootPc)))].sort((a, b) => a - b);
  const has = (interval: number) => rel.includes(interval);
  const third = has(4) ? 4 : has(3) ? 3 : null;
  const fifth = has(7) ? 7 : has(6) ? 6 : has(8) ? 8 : null;
  const seventh = has(11) ? 11 : has(10) ? 10 : null;
  const chordRel = [0, third, fifth, seventh].filter(
    (value): value is number => value !== null
  );
  const chordPcs = chordRel.map((interval) => modulo12(rootPc + interval));

  // modal-16-style modal chords: 7th chords built from the mode itself.
  void mode;

  let avoidRel: number[];
  if (third === 4) {
    avoidRel = [1, 5]; // b2 and the 11th/4th over a major third
  } else if (third === 3) {
    avoidRel = [1, 8]; // b2 and b6 over a minor third
  } else {
    avoidRel = [1, 6];
  }
  const tensionRel = [2, 9].filter(has);
  if (third === 3 && has(5)) {
    tensionRel.push(5); // 11th is fine on minor chords
  }
  const strongRel = [...new Set([...chordRel, ...tensionRel])];
  const avoidPcs = avoidRel
    .filter((interval) => has(interval) && !chordRel.includes(interval))
    .map((interval) => modulo12(rootPc + interval));

  return {
    rootPc,
    chordPcs,
    strongPcs: strongRel.map((interval) => modulo12(rootPc + interval)),
    avoidPcs,
    scalePcs: [...scalePcs]
  };
}

/**
 * Infers one chord per bar of `clip` (relative to the clip start) from the
 * other non-drum tracks' committed clips. Falls back to a diatonic default
 * progression when nothing else plays, and returns [] when harmony rules do
 * not apply (no key or a five/six-note mode).
 */
export function inferBarHarmony(
  tracks: readonly HarmonyTrack[],
  excludeTrackId: string | undefined,
  clip: Pick<Clip, "start" | "duration">,
  options: HarmonyOptions
): BarHarmony[] {
  const key = options.key ?? null;
  if (!key || !SEVEN_NOTE_MODES.has(key.mode)) {
    return [];
  }
  let barTicks: number;
  try {
    barTicks = ticksPerBar(options.timeSignature, options.ppq);
  } catch {
    return [];
  }
  if (!(barTicks > 0)) {
    return [];
  }
  const bars = Math.max(1, Math.ceil(clip.duration / barTicks));
  const intervals = SCALE_INTERVALS[key.mode];
  const scalePcs = intervals.map((interval) => modulo12(key.root + interval));
  const progression = DEFAULT_PROGRESSIONS[key.mode] ?? [0];

  const barNotes: WeightedNote[][] = Array.from({ length: bars }, () => []);
  for (const track of tracks) {
    if (track.id === excludeTrackId || isDrumTrack(track.instrument as InstrumentRef)) {
      continue;
    }
    for (const otherClip of track.content.clips) {
      for (const note of otherClip.notes) {
        const absoluteStart = otherClip.start + note.start;
        const absoluteEnd = absoluteStart + note.duration;
        const localStart = absoluteStart - clip.start;
        const localEnd = absoluteEnd - clip.start;
        if (localEnd <= 0 || localStart >= clip.duration) {
          continue;
        }
        for (let bar = 0; bar < bars; bar += 1) {
          const windowStart = bar * barTicks;
          const overlap =
            Math.min(localEnd, windowStart + barTicks) - Math.max(localStart, windowStart);
          if (overlap > 0) {
            barNotes[bar]!.push({ pitch: note.pitch, overlap });
          }
        }
      }
    }
  }

  const defaultRootPc = (bar: number): number => {
    const degree = progression[bar % progression.length] ?? 0;
    const interval = intervals[degree % intervals.length] ?? 0;
    return modulo12(key.root + interval);
  };

  return Array.from({ length: bars }, (_, bar) => {
    const notes = barNotes[bar]!;
    if (notes.length === 0) {
      return buildHarmony(defaultRootPc(bar), scalePcs, key.mode);
    }
    // The lowest pitch present in the bar (usually the bass) gives the root.
    let lowest = notes[0]!;
    for (const candidate of notes) {
      if (
        candidate.pitch < lowest.pitch ||
        (candidate.pitch === lowest.pitch && candidate.overlap > lowest.overlap)
      ) {
        lowest = candidate;
      }
    }
    let rootPc = modulo12(lowest.pitch);
    if (!scalePcs.includes(rootPc)) {
      rootPc = defaultRootPc(bar);
    }
    return buildHarmony(rootPc, scalePcs, key.mode);
  });
}

/** Test / documentation helper: pitch classes of one mode relative to its root. */
export function modePitchClasses(key: MusicalKey): number[] {
  return SCALE_INTERVALS[key.mode].map((interval) => modulo12(key.root + interval));
}
