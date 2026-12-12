import { createId, createNote, snapToScale, validateClip } from "@iart/shared";
import type { Clip, MusicalKey, Note, ValidationIssue } from "@iart/shared";
import {
  gridUnit,
  xToTick,
  yToPitch,
  type PianoRollViewport
} from "../pianoroll/grid";

/**
 * Pure geometry and note semantics for the v2 draw board.
 *
 * Everything in this module is side-effect free and DOM free: pixels in, cells
 * and notes out. The view layer (`DrawBoard.ts`) owns rendering, pointer state
 * and undo; it must not grow a second coordinate system, so all pixel → tick /
 * pitch conversion stays in `features/pianoroll/grid.ts` and is called here.
 *
 * Terms (see docs/requirements.md §4):
 * - **cell**: `(step, pitch)`; `step` is the grid unit index inside the clip.
 * - **stroke**: one pointer down → move → up gesture.
 * - **run**: consecutive cells on the same pitch, i.e. one `Note` to write.
 */

export type DrawTool = "free" | "line" | "steps" | "dots" | "erase";

export interface Cell {
  step: number;
  pitch: number;
}

export interface StrokePoint {
  /** Canvas-local x in CSS pixels (note grid space, no ruler offset). */
  x: number;
  /** Canvas-local y in CSS pixels. */
  y: number;
  /** `event.timeStamp` in milliseconds; used for the velocity mapping. */
  t: number;
}

export interface NoteRun {
  pitch: number;
  startStep: number;
  lengthSteps: number;
}

export interface StrokeOptions {
  viewport: PianoRollViewport;
  tool: DrawTool;
  /** Velocity for the notes this stroke writes; defaults to `FIXED_VELOCITY`. */
  velocity?: number;
  /**
   * Project key to snap into. `null`/absent allows every semitone; the key
   * itself is a project setting (see `Project.key`), not an editor preference.
   */
  key?: MusicalKey | null;
}

export type DrawResult =
  | { ok: true; clip: Clip }
  | { ok: false; clip: Clip; errors: ValidationIssue[] };

/* -------------------------------------------------------------------- key */

// The scale model lives in `@iart/shared` so the server can validate it and
// every client agrees on it. Re-exported here for the editor's convenience.
export {
  PITCH_CLASS_NAMES,
  SCALE_INTERVALS,
  SCALE_LABELS,
  keyLabel,
  keyValue,
  parseKeyValue,
  scalePitchSet,
  snapToScale
} from "@iart/shared";
export type { MusicalKey, ScaleMode } from "@iart/shared";

/* --------------------------------------------------------------- velocity */

export const VELOCITY_MIN = 40;
export const VELOCITY_MAX = 120;
export const FIXED_VELOCITY = 100;
/** Pointer speed (px/ms) that reaches `VELOCITY_MAX`. */
export const VELOCITY_FULL_SPEED = 2;

/**
 * FR-5: fast strokes are loud, slow strokes are soft, always inside 40-120.
 * Fixed mode ignores the gesture and returns 100 for every note.
 */
export function velocityForStroke(
  speedPxPerMs: number,
  fixed: boolean
): number {
  if (fixed) {
    return FIXED_VELOCITY;
  }
  const safe = Number.isFinite(speedPxPerMs) ? Math.max(0, speedPxPerMs) : 0;
  const ratio = Math.min(1, safe / VELOCITY_FULL_SPEED);
  return Math.round(VELOCITY_MIN + (VELOCITY_MAX - VELOCITY_MIN) * ratio);
}

/** Mean pointer speed of a stroke, in CSS pixels per millisecond. */
export function strokeSpeed(points: readonly StrokePoint[]): number {
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) {
    return 0;
  }
  let distance = 0;
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const current = points[index];
    if (!previous || !current) {
      continue;
    }
    distance += Math.hypot(current.x - previous.x, current.y - previous.y);
  }
  const elapsed = last.t - first.t;
  if (!Number.isFinite(elapsed) || elapsed <= 0) {
    return 0;
  }
  return distance / elapsed;
}

/* ----------------------------------------------------------- cell mapping */

/** Total cells that fit in the clip; strokes are clipped to this. */
export function clipStepCount(clipDuration: number, unit: number): number {
  if (!Number.isFinite(clipDuration) || !Number.isFinite(unit) || unit <= 0) {
    return 0;
  }
  return Math.max(0, Math.floor(clipDuration / unit));
}

/**
 * Pointer position → cell. Only the floor of the snapped tick is used, so the
 * cell under the pointer is the one that lights up (FR-2).
 */
export function cellAt(
  viewport: PianoRollViewport,
  x: number,
  y: number,
  key?: MusicalKey | null
): Cell {
  const unit = gridUnit(viewport);
  const tick = xToTick(x, viewport);
  const step = Math.floor(tick / unit + 1e-9);
  return {
    step: Math.max(0, step),
    pitch: snapToScale(yToPitch(y, viewport), key)
  };
}

function pushCell(cells: Cell[], cell: Cell): void {
  const previous = cells[cells.length - 1];
  if (previous && previous.step === cell.step && previous.pitch === cell.pitch) {
    return;
  }
  cells.push(cell);
}

/** Inclusive cell walk between two cells; `line` and `free` share this. */
function rasterize(from: Cell, to: Cell): Cell[] {
  const deltaStep = to.step - from.step;
  if (deltaStep === 0) {
    // One step can only hold one cell; a vertical move inside a step lands on
    // the destination row rather than inventing a chord.
    return [{ step: from.step, pitch: to.pitch }];
  }
  const direction = Math.sign(deltaStep);
  const count = Math.abs(deltaStep);
  const cells: Cell[] = [];
  for (let index = 0; index <= count; index += 1) {
    const pitch = Math.round(
      from.pitch + ((to.pitch - from.pitch) * index) / count
    );
    cells.push({ step: from.step + index * direction, pitch });
  }
  return cells;
}

/**
 * Pointer trajectory → cells, per tool (FR-3):
 * - `free` / `erase`: every cell the path crosses (dense, gaps filled);
 * - `line`: straight interpolation between down and up;
 * - `steps`: only the cells the pointer actually enters (no gap filling);
 * - `dots`: a single cell.
 */
export function cellsFromStroke(
  points: readonly StrokePoint[],
  options: StrokeOptions
): Cell[] {
  const first = points[0];
  if (!first) {
    return [];
  }
  const { viewport, tool, key } = options;
  const firstCell = cellAt(viewport, first.x, first.y, key);

  if (tool === "dots") {
    return [firstCell];
  }

  const last = points[points.length - 1] ?? first;

  if (tool === "line") {
    const lastCell = cellAt(viewport, last.x, last.y, key);
    const cells: Cell[] = [];
    for (const cell of rasterize(firstCell, lastCell)) {
      pushCell(cells, cell);
    }
    return cells;
  }

  if (tool === "steps") {
    const cells: Cell[] = [];
    for (const point of points) {
      pushCell(cells, cellAt(viewport, point.x, point.y, key));
    }
    return cells;
  }

  // free / erase: rasterize every segment so fast pointer moves leave no gaps.
  const cells: Cell[] = [firstCell];
  for (let index = 1; index < points.length; index += 1) {
    const point = points[index];
    if (!point) {
      continue;
    }
    const cell = cellAt(viewport, point.x, point.y, key);
    for (const step of rasterize(cells[cells.length - 1] ?? firstCell, cell)) {
      pushCell(cells, step);
    }
  }
  return cells;
}

/* ------------------------------------------------------- cells ↔ notes */

/** Expands notes back into cells so the read-only view draws the same shape. */
export function cellsFromNotes(
  notes: readonly Note[],
  unit: number
): Cell[] {
  if (!Number.isFinite(unit) || unit <= 0) {
    return [];
  }
  const cells: Cell[] = [];
  for (const note of notes) {
    const startStep = Math.round(note.start / unit);
    const lengthSteps = Math.max(1, Math.round(note.duration / unit));
    for (let offset = 0; offset < lengthSteps; offset += 1) {
      cells.push({ step: startStep + offset, pitch: note.pitch });
    }
  }
  return cells;
}

/** Groups cells into maximal runs: one run = one note. */
export function mergeRuns(cells: readonly Cell[]): NoteRun[] {
  const byPitch = new Map<number, number[]>();
  for (const cell of cells) {
    const steps = byPitch.get(cell.pitch);
    if (steps) {
      steps.push(cell.step);
    } else {
      byPitch.set(cell.pitch, [cell.step]);
    }
  }

  const runs: NoteRun[] = [];
  for (const [pitch, rawSteps] of byPitch) {
    const steps = [...new Set(rawSteps)].sort((left, right) => left - right);
    const firstStep = steps[0];
    if (firstStep === undefined) {
      continue;
    }
    let start = firstStep;
    let previous = firstStep;
    let length = 1;
    for (let index = 1; index < steps.length; index += 1) {
      const step = steps[index];
      if (step === undefined) {
        continue;
      }
      if (step === previous + 1) {
        length += 1;
        previous = step;
        continue;
      }
      runs.push({ pitch, startStep: start, lengthSteps: length });
      start = step;
      previous = step;
      length = 1;
    }
    runs.push({ pitch, startStep: start, lengthSteps: length });
  }

  runs.sort((left, right) =>
    left.startStep === right.startStep
      ? left.pitch - right.pitch
      : left.startStep - right.startStep
  );
  return runs;
}

/* ------------------------------------------------------------- applyStroke */

function groupsByPitch(cells: readonly Cell[]): Map<number, Set<number>> {
  const groups = new Map<number, Set<number>>();
  for (const cell of cells) {
    const steps = groups.get(cell.pitch);
    if (steps) {
      steps.add(cell.step);
    } else {
      groups.set(cell.pitch, new Set([cell.step]));
    }
  }
  return groups;
}

/** Rebuilds `note` with the stroke cells cut out; `< 1 unit` remnants vanish. */
function trimNote(
  note: Note,
  removed: Set<number> | undefined,
  unit: number
): Note[] {
  const startStep = Math.round(note.start / unit);
  const lengthSteps = Math.round(note.duration / unit);
  if (!removed || removed.size === 0) {
    return [note];
  }

  const pieces: Note[] = [];
  let runStart: number | null = null;
  let runLength = 0;

  const flush = (): void => {
    if (runStart === null || runLength === 0) {
      return;
    }
    const start = runStart * unit;
    const duration = runLength * unit;
    if (pieces.length === 0 && start === note.start && duration === note.duration) {
      pieces.push(note);
      return;
    }
    pieces.push(
      createNote({
        // The first surviving piece keeps the original id so the piano roll and
        // the collaboration view do not see a needless delete+insert.
        id: pieces.length === 0 ? note.id : createId("note"),
        pitch: note.pitch,
        start,
        duration,
        velocity: note.velocity
      })
    );
  };

  for (let offset = 0; offset < lengthSteps; offset += 1) {
    const step = startStep + offset;
    if (removed.has(step)) {
      flush();
      runStart = null;
      runLength = 0;
      continue;
    }
    if (runStart === null) {
      runStart = step;
    }
    runLength += 1;
  }
  flush();
  return pieces;
}

function sortNotes(notes: readonly Note[]): Note[] {
  return [...notes].sort((left, right) => {
    if (left.start !== right.start) {
      return left.start - right.start;
    }
    if (left.pitch !== right.pitch) {
      return left.pitch - right.pitch;
    }
    return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
  });
}

/**
 * Applies a stroke to a clip (FR-3/FR-4):
 * - `erase` removes every note that shares a cell with the stroke, whole;
 * - every other tool writes one note per run and trims the overlapped part out
 *   of existing notes, splitting them into two when the overlap is in the
 *   middle and dropping remnants shorter than one grid unit.
 *
 * The result is always validated with `validateClip`, so an out-of-bounds or
 * unaligned write is rejected instead of entering the document.
 */
export function applyStroke(
  clip: Clip,
  cells: readonly Cell[],
  options: StrokeOptions
): DrawResult {
  const unit = gridUnit(options.viewport);
  const maxStep = clipStepCount(clip.duration, unit);

  const bounded: Cell[] = [];
  for (const cell of cells) {
    if (!Number.isFinite(cell.step) || !Number.isFinite(cell.pitch)) {
      continue;
    }
    const step = Math.floor(cell.step);
    if (step < 0 || step >= maxStep) {
      continue;
    }
    bounded.push({
      step,
      pitch: Math.max(0, Math.min(127, Math.round(cell.pitch)))
    });
  }
  if (bounded.length === 0) {
    return { ok: true, clip };
  }

  const groups = groupsByPitch(bounded);
  let nextNotes: Note[];

  if (options.tool === "erase") {
    let removedAny = false;
    nextNotes = clip.notes.filter((note) => {
      const removed = groups.get(note.pitch);
      if (!removed) {
        return true;
      }
      const startStep = Math.round(note.start / unit);
      const lengthSteps = Math.max(1, Math.round(note.duration / unit));
      for (let offset = 0; offset < lengthSteps; offset += 1) {
        if (removed.has(startStep + offset)) {
          removedAny = true;
          return false;
        }
      }
      return true;
    });
    if (!removedAny) {
      // Erasing empty space must not count as an edit (no undo step, no save).
      return { ok: true, clip };
    }
  } else {
    const survivors: Note[] = [];
    for (const note of clip.notes) {
      survivors.push(...trimNote(note, groups.get(note.pitch), unit));
    }
    const velocity = options.velocity ?? FIXED_VELOCITY;
    const written: Note[] = [];
    for (const run of mergeRuns(bounded)) {
      written.push(
        createNote({
          pitch: run.pitch,
          start: run.startStep * unit,
          duration: run.lengthSteps * unit,
          velocity
        })
      );
    }
    nextNotes = [...survivors, ...written];
  }

  const next: Clip = { ...clip, notes: sortNotes(nextNotes) };
  const result = validateClip(next, {
    ppq: options.viewport.ppq,
    grid: options.viewport.grid,
    clipDuration: clip.duration
  });
  if (result.ok) {
    return { ok: true, clip: next };
  }
  return { ok: false, clip, errors: result.errors };
}
