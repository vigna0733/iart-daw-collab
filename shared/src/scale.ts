/**
 * Musical key (scale) of a project.
 *
 * v2.1 promotes the key from an editor preference to a **project setting**: the
 * draw board snaps new notes into it, so someone who has never learned note
 * names can still draw something that fits the piece. It lives on `Project`
 * (optional) rather than on `Clip`, because every track must agree on the key.
 *
 * Rules:
 * - `root` is a pitch class 0-11 (0 = C, 5 = F).
 * - `mode` selects the interval set below.
 * - A project without `key` means "free semitones" (the v1 behaviour).
 */

export type ScaleMode =
  | "major"
  | "minor"
  | "pentatonic"
  | "blues"
  | "dorian"
  | "phrygian"
  | "lydian"
  | "mixolydian"
  | "locrian";

export interface MusicalKey {
  /** Pitch class 0-11 (0 = C). */
  root: number;
  mode: ScaleMode;
}

export const SCALE_MODES = [
  "major",
  "minor",
  "pentatonic",
  "blues",
  "dorian",
  "phrygian",
  "lydian",
  "mixolydian",
  "locrian"
] as const;

/**
 * Select groups: the four everyday presets first, then the five church modes
 * that are not already `major` (Ionian) and `minor` (Aeolian).
 */
export const SCALE_GROUPS: readonly { label: string; modes: readonly ScaleMode[] }[] = [
  { label: "常用", modes: ["major", "minor", "pentatonic", "blues"] },
  {
    label: "中古调式",
    modes: ["dorian", "phrygian", "lydian", "mixolydian", "locrian"]
  }
];

/** Semitone offsets inside one octave, starting at the root. */
export const SCALE_INTERVALS: Record<ScaleMode, readonly number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  pentatonic: [0, 2, 4, 7, 9],
  blues: [0, 3, 5, 6, 7, 10],
  // Church modes (Ionian = major, Aeolian = minor).
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  locrian: [0, 1, 3, 5, 6, 8, 10]
};

export const SCALE_LABELS: Record<ScaleMode, string> = {
  major: "大调",
  minor: "小调",
  pentatonic: "五声",
  blues: "布鲁斯",
  dorian: "多利亚",
  phrygian: "弗里吉亚",
  lydian: "利底亚",
  mixolydian: "混合利底亚",
  locrian: "洛克里亚"
};

export const PITCH_CLASS_NAMES = [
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

export function isScaleMode(value: unknown): value is ScaleMode {
  return typeof value === "string" && (SCALE_MODES as readonly string[]).includes(value);
}

export function isMusicalKey(value: unknown): value is MusicalKey {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as { root?: unknown; mode?: unknown };
  return (
    Number.isInteger(candidate.root) &&
    (candidate.root as number) >= 0 &&
    (candidate.root as number) <= 11 &&
    isScaleMode(candidate.mode)
  );
}

/** Every MIDI pitch (0-127) that belongs to the key. */
export function scalePitchSet(key: MusicalKey): Set<number> {
  const intervals = SCALE_INTERVALS[key.mode];
  const pitches = new Set<number>();
  for (let pitch = 0; pitch <= 127; pitch += 1) {
    const offset = (((pitch - key.root) % 12) + 12) % 12;
    if (intervals.includes(offset)) {
      pitches.add(pitch);
    }
  }
  return pitches;
}

/**
 * Closest pitch in the key, ties resolved downwards so a slow drag does not
 * jitter between two candidates. A missing key returns the pitch unchanged.
 */
export function snapToScale(
  pitch: number,
  key?: MusicalKey | null
): number {
  if (!key) {
    return pitch;
  }
  const intervals = SCALE_INTERVALS[key.mode];
  const legal = (value: number): boolean =>
    intervals.includes((((value - key.root) % 12) + 12) % 12);
  const bounded = Math.max(0, Math.min(127, Math.round(pitch)));
  if (legal(bounded)) {
    return bounded;
  }
  for (let distance = 1; distance <= 6; distance += 1) {
    const down = bounded - distance;
    if (down >= 0 && legal(down)) {
      return down;
    }
    const up = bounded + distance;
    if (up <= 127 && legal(up)) {
      return up;
    }
  }
  return bounded;
}

/** Human label, e.g. `{ root: 5, mode: "blues" }` → `F 布鲁斯`. */
export function keyLabel(key: MusicalKey): string {
  return `${PITCH_CLASS_NAMES[key.root] ?? "C"} ${SCALE_LABELS[key.mode]}`;
}

/** `{ root: 5, mode: "blues" }` → `"5:blues"` (for `<select>` values). */
export function keyValue(key: MusicalKey): string {
  return `${key.root}:${key.mode}`;
}

/** Parses a `"root:mode"` select value; empty or invalid input → `null`. */
export function parseKeyValue(value: string): MusicalKey | null {
  const [rawRoot, rawMode] = value.split(":");
  if (rawRoot === undefined || rawMode === undefined) {
    return null;
  }
  const root = Number(rawRoot);
  if (!Number.isInteger(root) || root < 0 || root > 11 || !isScaleMode(rawMode)) {
    return null;
  }
  return { root, mode: rawMode };
}
