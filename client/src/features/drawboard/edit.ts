import { createId, createNote, validateClip } from "@iart/shared";
import type { Clip, Note, ValidationIssue } from "@iart/shared";
import { gridUnit } from "../pianoroll/grid";
import { clipStepCount, mergeRuns } from "./cells";
import { FIXED_VELOCITY } from "./strokes";
import type { Cell, DrawResult, StrokeOptions } from "./types";

/** Writes a stroke into a clip: merge runs, trim overlaps, validate. */
/* ------------------------------------------------------------- applyStroke */

interface TickRange {
  start: number;
  end: number;
}

/**
 * One cut per cell: `[step * unit, (step + 1) * unit)`. Cuts are expressed in
 * ticks rather than step indices so a coarse density (1/4) can still trim notes
 * that were written at a finer grid (1/16) without moving their boundaries.
 */
function cutRangesByPitch(
  cells: readonly Cell[],
  unit: number
): Map<number, TickRange[]> {
  const ranges = new Map<number, TickRange[]>();
  for (const cell of cells) {
    const range = { start: cell.step * unit, end: (cell.step + 1) * unit };
    const list = ranges.get(cell.pitch);
    if (list) {
      list.push(range);
    } else {
      ranges.set(cell.pitch, [range]);
    }
  }
  return ranges;
}

function intersects(range: TickRange, cuts: readonly TickRange[]): boolean {
  return cuts.some((cut) => cut.start < range.end && cut.end > range.start);
}

/** Rebuilds `note` with the cut ranges removed; empty remnants disappear. */
function trimNote(note: Note, cuts: readonly TickRange[] | undefined): Note[] {
  if (!cuts || cuts.length === 0) {
    return [note];
  }
  let pieces: TickRange[] = [
    { start: note.start, end: note.start + note.duration }
  ];
  for (const cut of cuts) {
    const next: TickRange[] = [];
    for (const piece of pieces) {
      if (cut.end <= piece.start || cut.start >= piece.end) {
        next.push(piece);
        continue;
      }
      if (cut.start > piece.start) {
        next.push({ start: piece.start, end: cut.start });
      }
      if (cut.end < piece.end) {
        next.push({ start: cut.end, end: piece.end });
      }
    }
    pieces = next;
    if (pieces.length === 0) {
      break;
    }
  }
  return pieces.map((piece, index) =>
    index === 0 && piece.start === note.start && piece.end === note.start + note.duration
      ? note
      : createNote({
          // The first surviving piece keeps the original id so the piano roll and
          // the collaboration view do not see a needless delete+insert.
          id: index === 0 ? note.id : createId("note"),
          pitch: note.pitch,
          start: piece.start,
          duration: piece.end - piece.start,
          velocity: note.velocity
        })
  );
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
 *   middle. Cuts happen at cell boundaries in ticks, so a coarse density trims
 *   finer notes without inheriting their grid.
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

  const cuts = cutRangesByPitch(bounded, unit);
  let nextNotes: Note[];

  if (options.tool === "erase") {
    let removedAny = false;
    nextNotes = clip.notes.filter((note) => {
      const ranges = cuts.get(note.pitch);
      if (!ranges) {
        return true;
      }
      if (intersects({ start: note.start, end: note.start + note.duration }, ranges)) {
        removedAny = true;
        return false;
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
      survivors.push(...trimNote(note, cuts.get(note.pitch)));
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
    grid: options.projectGrid ?? options.viewport.grid,
    clipDuration: clip.duration
  });
  if (result.ok) {
    return { ok: true, clip: next };
  }
  return { ok: false, clip, errors: result.errors };
}
