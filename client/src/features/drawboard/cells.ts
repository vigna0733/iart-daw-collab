import { snapToScale } from "@iart/shared";
import type { MusicalKey, Note } from "@iart/shared";
import { gridUnit, xToTick, yToPitch, type PianoRollViewport } from "../pianoroll/grid";
import { drumPitchForY, drumZoneForPitch } from "./drums";
import type { Cell, NoteRun, StrokeOptions, StrokePoint } from "./types";

/** Pointer pixels ↔ grid cells, and cells ↔ notes. Pure, DOM free. */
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
  key?: MusicalKey | null,
  drum = false
): Cell {
  const unit = gridUnit(viewport);
  const tick = xToTick(x, viewport);
  const step = Math.floor(tick / unit + 1e-9);
  return {
    step: Math.max(0, step),
    pitch: drum
      ? drumPitchForY(y, viewport.height)
      : snapToScale(yToPitch(y, viewport), key)
  };
}

function pushCell(cells: Cell[], cell: Cell): void {
  const previous = cells[cells.length - 1];
  if (previous && previous.step === cell.step && previous.pitch === cell.pitch) {
    return;
  }
  cells.push(cell);
}

/**
 * One stroke is one voice (same rule as the reference board): every step keeps a
 * single note, whose pitch is the stroke's average height inside that step. A
 * near-vertical segment therefore becomes one pitch jump instead of a chord.
 * Drum strokes resolve the average to the nearest pad instead of a semitone.
 */
function collapseByStep(
  cells: readonly Cell[],
  key: MusicalKey | null | undefined,
  drum: boolean
): Cell[] {
  const order: number[] = [];
  const sums = new Map<number, { total: number; count: number }>();
  for (const cell of cells) {
    const entry = sums.get(cell.step);
    if (entry) {
      entry.total += cell.pitch;
      entry.count += 1;
    } else {
      sums.set(cell.step, { total: cell.pitch, count: 1 });
      order.push(cell.step);
    }
  }
  return order.map((step) => {
    const entry = sums.get(step);
    const average = entry ? Math.round(entry.total / entry.count) : 0;
    return {
      step,
      pitch: drum ? drumZoneForPitch(average).pitch : snapToScale(average, key)
    };
  });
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
 *
 * Except for `erase`, the result is monophonic per step (see `collapseByStep`):
 * a stroke never writes two notes at the same time, no matter how vertical it is.
 */
export function cellsFromStroke(
  points: readonly StrokePoint[],
  options: StrokeOptions
): Cell[] {
  const first = points[0];
  if (!first) {
    return [];
  }
  const { viewport, tool, key, drum = false } = options;
  const firstCell = cellAt(viewport, first.x, first.y, key, drum);

  if (tool === "dots") {
    return [firstCell];
  }

  const last = points[points.length - 1] ?? first;

  if (tool === "line") {
    const lastCell = cellAt(viewport, last.x, last.y, key, drum);
    const cells: Cell[] = [];
    for (const cell of rasterize(firstCell, lastCell)) {
      pushCell(cells, cell);
    }
    return collapseByStep(cells, key, drum);
  }

  if (tool === "steps") {
    const cells: Cell[] = [];
    for (const point of points) {
      pushCell(cells, cellAt(viewport, point.x, point.y, key, drum));
    }
    return collapseByStep(cells, key, drum);
  }

  // free / erase: rasterize every segment so fast pointer moves leave no gaps.
  const cells: Cell[] = [firstCell];
  for (let index = 1; index < points.length; index += 1) {
    const point = points[index];
    if (!point) {
      continue;
    }
    const cell = cellAt(viewport, point.x, point.y, key, drum);
    for (const step of rasterize(cells[cells.length - 1] ?? firstCell, cell)) {
      pushCell(cells, step);
    }
  }
  // Erasing keeps the dense path (it may need to clear several rows), drawing
  // collapses to one voice per step.
  return tool === "erase" ? cells : collapseByStep(cells, key, drum);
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

/* ------------------------------------------------------------ stroke chains */

/**
 * A rendered stroke is reconstructed from notes, so the renderer has to guess
 * which runs were drawn together. Rule: keep extending a chain only while the
 * next run starts exactly where the current one ends **and** it is the only
 * candidate. Chords start several runs at the same step, so chains stop there
 * and the notes are drawn as separate parallel lines instead of one zig-zag.
 */
export function chainRuns(runs: readonly NoteRun[]): NoteRun[][] {
  const byStart = new Map<number, NoteRun[]>();
  for (const run of runs) {
    const list = byStart.get(run.startStep);
    if (list) {
      list.push(run);
    } else {
      byStart.set(run.startStep, [run]);
    }
  }

  const used = new Set<NoteRun>();
  const chains: NoteRun[][] = [];
  for (const run of runs) {
    if (used.has(run)) {
      continue;
    }
    used.add(run);
    const chain: NoteRun[] = [run];
    let end = run.startStep + run.lengthSteps;
    for (;;) {
      const candidates = (byStart.get(end) ?? []).filter(
        (candidate) => !used.has(candidate)
      );
      const next = candidates.length === 1 ? candidates[0] : undefined;
      if (!next) {
        break;
      }
      used.add(next);
      chain.push(next);
      end = next.startStep + next.lengthSteps;
    }
    chains.push(chain);
  }
  return chains;
}

/** Notes → runs → chains; the stroke renderer draws one path per chain. */
export function strokeChains(notes: readonly Note[], unit: number): NoteRun[][] {
  return chainRuns(mergeRuns(cellsFromNotes(notes, unit)));
}
