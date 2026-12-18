import type { ScaleMode } from "@iart/shared";

/**
 * A small, original phrase library for the draw board's "随机" generator (v2.17).
 *
 * Cells are seed phrases, not full songs: the generator filters them by style
 * and the project's mode, fits them into the instrument's range, repeats and
 * varies them across the clip, and closes the last phrase on a cadence degree.
 *
 * Encoding: `at`/`len` are in 16th steps from the cell start (4 steps = one
 * beat, 16 = one 4/4 bar); `degree` is an index into the mode's own scale
 * (0 = tonic, 1 = 2nd, ...), so the same cell transposes to any root/mode that
 * it declares in `modes`. Cells are written for 4/4; other meters fall back to
 * the algorithmic generator.
 */

export type PhraseStyle = "melody" | "jazz" | "blues";

export interface PhraseEvent {
  at: number;
  len: number;
  degree: number;
  /** Optional velocity nudge (accent / softer pickup). */
  velocity?: number;
}

export interface PhraseCell {
  id: string;
  style: PhraseStyle;
  /** Modes this cell is idiomatic for; degree semantics depend on scale length. */
  modes: readonly ScaleMode[];
  bars: 1 | 2;
  events: readonly PhraseEvent[];
}

const SEVEN = ["major", "minor", "dorian", "phrygian", "lydian", "mixolydian"] as const;
const JAZZ = ["major", "minor", "dorian", "mixolydian", "lydian", "phrygian"] as const;
const PENTA = ["pentatonic"] as const;
const BLUES = ["blues"] as const;

function ev(at: number, len: number, degree: number, velocity?: number): PhraseEvent {
  return velocity === undefined ? { at, len, degree } : { at, len, degree, velocity };
}

function cell(
  id: string,
  style: PhraseStyle,
  modes: readonly ScaleMode[],
  bars: 1 | 2,
  events: readonly PhraseEvent[]
): PhraseCell {
  return { id, style, modes, bars, events };
}

export const PHRASE_CELLS: readonly PhraseCell[] = [
  // --- melody: one bar -----------------------------------------------------
  cell("melody-arch", "melody", SEVEN, 1, [
    ev(0, 4, 0),
    ev(4, 2, 2),
    ev(6, 2, 4),
    ev(8, 4, 2),
    ev(12, 4, 0)
  ]),
  cell("melody-syncopated", "melody", SEVEN, 1, [
    ev(0, 2, 0),
    ev(2, 2, 2),
    ev(4, 4, 4),
    ev(10, 2, 3),
    ev(12, 2, 2),
    ev(14, 2, 0)
  ]),
  cell("melody-stepwise", "melody", SEVEN, 1, [
    ev(0, 4, 0),
    ev(4, 4, 1),
    ev(8, 4, 2),
    ev(12, 4, 4)
  ]),
  cell("melody-run", "melody", SEVEN, 1, [
    ev(0, 2, 0),
    ev(2, 2, 2),
    ev(4, 2, 4),
    ev(6, 2, 2),
    ev(8, 4, 1),
    ev(12, 4, 0)
  ]),
  // --- melody: two bars ----------------------------------------------------
  cell("melody-answer", "melody", SEVEN, 2, [
    ev(0, 4, 0),
    ev(4, 2, 2),
    ev(6, 2, 4),
    ev(8, 4, 3),
    ev(12, 4, 4),
    ev(16, 4, 4),
    ev(20, 2, 2),
    ev(22, 2, 1),
    ev(24, 4, 2),
    ev(28, 4, 0)
  ]),
  cell("melody-hook", "melody", SEVEN, 2, [
    ev(0, 2, 4),
    ev(2, 2, 4),
    ev(4, 4, 2),
    ev(8, 2, 4),
    ev(10, 2, 3),
    ev(12, 4, 0),
    ev(16, 4, 0),
    ev(20, 2, 2),
    ev(22, 2, 4),
    ev(24, 4, 2),
    ev(28, 4, 0)
  ]),
  cell("melody-arc-2", "melody", SEVEN, 2, [
    ev(0, 4, 0),
    ev(4, 4, 2),
    ev(8, 4, 4),
    ev(12, 2, 5),
    ev(14, 2, 4),
    ev(16, 4, 2),
    ev(20, 2, 1),
    ev(22, 2, 2),
    ev(24, 4, 4),
    ev(28, 4, 0)
  ]),
  // --- melody: pentatonic (five degrees) -----------------------------------
  cell("melody-penta-arch", "melody", PENTA, 1, [
    ev(0, 4, 0),
    ev(4, 2, 1),
    ev(6, 2, 2),
    ev(8, 4, 3),
    ev(12, 4, 0)
  ]),
  cell("melody-penta-call", "melody", PENTA, 2, [
    ev(0, 4, 2),
    ev(4, 2, 3),
    ev(6, 2, 2),
    ev(8, 4, 1),
    ev(12, 4, 0),
    ev(16, 2, 0),
    ev(18, 2, 1),
    ev(20, 4, 2),
    ev(24, 4, 3),
    ev(28, 4, 0)
  ]),
  cell("melody-penta-turn", "melody", PENTA, 1, [
    ev(0, 2, 0),
    ev(2, 2, 1),
    ev(4, 4, 2),
    ev(8, 2, 1),
    ev(10, 2, 0),
    ev(12, 4, 3)
  ]),
  // --- jazz (seven degrees; end-of-cell notes are closed by the generator) --
  cell("jazz-arpeggio", "jazz", JAZZ, 1, [
    ev(0, 4, 4),
    ev(4, 4, 2),
    ev(8, 4, 4),
    ev(12, 2, 6),
    ev(14, 2, 4)
  ]),
  cell("jazz-turn", "jazz", JAZZ, 1, [
    ev(0, 2, 0),
    ev(2, 2, 2),
    ev(4, 2, 4),
    ev(6, 2, 5),
    ev(8, 4, 4),
    ev(12, 2, 2),
    ev(14, 2, 0)
  ]),
  cell("jazz-syncopation", "jazz", JAZZ, 1, [
    ev(0, 2, 4),
    ev(2, 2, 4),
    ev(6, 2, 2),
    ev(8, 4, 4),
    ev(12, 2, 2),
    ev(14, 2, 4)
  ]),
  cell("jazz-sparse", "jazz", JAZZ, 1, [
    ev(0, 4, 2),
    ev(6, 2, 4),
    ev(8, 4, 2),
    ev(12, 4, 0)
  ]),
  cell("jazz-line-2bar", "jazz", JAZZ, 2, [
    ev(0, 4, 0),
    ev(4, 2, 1),
    ev(6, 2, 2),
    ev(8, 2, 3),
    ev(10, 2, 4),
    ev(12, 4, 6),
    ev(16, 4, 5),
    ev(20, 2, 4),
    ev(22, 2, 2),
    ev(24, 4, 4),
    ev(28, 4, 0)
  ]),
  cell("jazz-fall", "jazz", JAZZ, 2, [
    ev(0, 4, 6),
    ev(4, 2, 5),
    ev(6, 2, 4),
    ev(8, 4, 2),
    ev(12, 4, 4),
    ev(16, 2, 6),
    ev(18, 2, 4),
    ev(20, 4, 2),
    ev(24, 4, 1),
    ev(28, 4, 0)
  ]),
  cell("jazz-2bar-b", "jazz", JAZZ, 2, [
    ev(0, 4, 2),
    ev(4, 2, 4),
    ev(6, 2, 6),
    ev(8, 4, 4),
    ev(12, 2, 2),
    ev(14, 2, 1),
    ev(16, 4, 2),
    ev(20, 2, 4),
    ev(22, 2, 5),
    ev(24, 4, 4),
    ev(28, 4, 0)
  ]),
  // --- blues (six degrees: 1, b3, 4, b5, 5, b7) ---------------------------
  cell("blues-call", "blues", BLUES, 1, [
    ev(0, 4, 0),
    ev(4, 2, 1),
    ev(6, 2, 0),
    ev(8, 2, 3),
    ev(10, 2, 4),
    ev(12, 4, 1)
  ]),
  cell("blues-turn", "blues", BLUES, 1, [
    ev(0, 2, 0),
    ev(2, 2, 1),
    ev(4, 2, 2),
    ev(6, 2, 3),
    ev(8, 4, 4),
    ev(12, 2, 5),
    ev(14, 2, 4)
  ]),
  cell("blues-sync", "blues", BLUES, 1, [
    ev(0, 2, 0),
    ev(2, 2, 0),
    ev(6, 2, 1),
    ev(8, 4, 4),
    ev(12, 2, 3),
    ev(14, 2, 1)
  ]),
  cell("blues-answer", "blues", BLUES, 2, [
    ev(0, 4, 0),
    ev(4, 4, 1),
    ev(8, 2, 2),
    ev(10, 2, 1),
    ev(12, 4, 0),
    ev(16, 2, 4),
    ev(18, 2, 3),
    ev(20, 2, 1),
    ev(22, 2, 0),
    ev(24, 4, 1),
    ev(28, 4, 0)
  ]),
  cell("blues-descend", "blues", BLUES, 2, [
    ev(0, 4, 5),
    ev(4, 2, 4),
    ev(6, 2, 3),
    ev(8, 4, 1),
    ev(12, 4, 0),
    ev(16, 4, 4),
    ev(20, 2, 3),
    ev(22, 2, 1),
    ev(24, 4, 0),
    ev(28, 4, 1)
  ]),
  cell("blues-riff", "blues", BLUES, 2, [
    ev(0, 2, 0),
    ev(2, 2, 1),
    ev(4, 4, 0),
    ev(8, 2, 4),
    ev(10, 2, 3),
    ev(12, 4, 1),
    ev(16, 2, 0),
    ev(18, 2, 1),
    ev(20, 4, 2),
    ev(24, 4, 4),
    ev(28, 4, 0)
  ])
];

/** Cells of one style that are idiomatic in the given mode. */
export function phraseCellsFor(style: PhraseStyle, mode: ScaleMode | null): readonly PhraseCell[] {
  if (!mode) {
    return [];
  }
  return PHRASE_CELLS.filter((cell) => cell.style === style && cell.modes.includes(mode));
}
