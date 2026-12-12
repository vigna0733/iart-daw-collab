import { createId, createNote, scalePitchSet, snapToScale, validateClip } from "@iart/shared";
import type {
  Clip,
  ClipStroke,
  GridDivision,
  InstrumentRef,
  MusicalKey,
  Note,
  ValidationIssue
} from "@iart/shared";
import { MAX_CLIP_STROKES, MAX_STROKE_POINTS } from "@iart/shared";
import {
  gridUnit,
  xToTick,
  yToPitch,
  yToPitchExact,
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
  /** Drum tracks map the vertical axis to kick/snare/hat instead of pitch. */
  drum?: boolean;
  /**
   * Project grid used for validation. The viewport grid is the *drawing*
   * density and can be coarser than the project; notes written earlier at a
   * finer grid must still validate against the project.
   */
  projectGrid?: GridDivision;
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

/* ---------------------------------------------------------- stroke memory */

const MIN_STROKE_SPACING_PX = 2;

/**
 * Samples a gesture into clip-local stroke data (v2.5). Points follow the hand
 * (fractional tick/pitch) while the notes they wrote stay grid aligned; `line`
 * keeps only the endpoints, `dots` one point, and drum strokes store the pad.
 */
export function strokeFromPoints(
  points: readonly StrokePoint[],
  options: {
    viewport: PianoRollViewport;
    tool: DrawTool;
    drum?: boolean;
    clipDuration: number;
  }
): ClipStroke {
  const { viewport, tool, drum = false, clipDuration } = options;
  const strokeTool = tool === "erase" ? "free" : tool;
  const first = points[0];
  if (!first) {
    return { id: createId("stroke"), tool: strokeTool, points: [] };
  }
  const last = points[points.length - 1] ?? first;
  const source = tool === "line" ? [first, last] : tool === "dots" ? [first] : points;

  const kept: StrokePoint[] = [];
  for (const point of source) {
    const previous = kept[kept.length - 1];
    if (
      !previous ||
      Math.hypot(point.x - previous.x, point.y - previous.y) >= MIN_STROKE_SPACING_PX
    ) {
      kept.push(point);
    }
  }
  if (kept.length === 0) {
    kept.push(first);
  }
  if (tool !== "line" && tool !== "dots" && kept[kept.length - 1] !== last) {
    kept.push(last);
  }

  const stride = Math.max(1, Math.ceil(kept.length / MAX_STROKE_POINTS));
  const sampled = stride > 1 ? kept.filter((_, index) => index % stride === 0) : kept;
  const tail = kept[kept.length - 1];
  if (tail && sampled[sampled.length - 1] !== tail) {
    sampled.push(tail);
  }

  return {
    id: createId("stroke"),
    tool: strokeTool,
    points: sampled.map((point) => ({
      tick: Math.max(0, Math.min(clipDuration, xToTick(point.x, viewport))),
      pitch: drum
        ? drumPitchForY(point.y, viewport.height)
        : yToPitchExact(point.y, viewport)
    }))
  };
}

/** Appends a gesture, keeping at most `MAX_CLIP_STROKES` (oldest dropped). */
export function appendStroke(
  strokes: readonly ClipStroke[],
  stroke: ClipStroke
): ClipStroke[] {
  const next = [...strokes, stroke];
  return next.length > MAX_CLIP_STROKES
    ? next.slice(next.length - MAX_CLIP_STROKES)
    : next;
}

/** Removes any gesture that passes through one of the erased cells. */
export function removeStrokesAt(
  strokes: readonly ClipStroke[],
  cells: readonly Cell[],
  unit: number
): ClipStroke[] {
  const covered = new Set<string>();
  for (const cell of cells) {
    covered.add(`${cell.pitch}:${cell.step}`);
  }
  return strokes.filter(
    (stroke) =>
      !stroke.points.some((point) => {
        const step = Math.floor(point.tick / unit + 1e-9);
        return covered.has(`${Math.round(point.pitch)}:${step}`);
      })
  );
}

/** True when a run's cells are already drawn by one of the saved gestures. */
export function strokeCoversRun(
  stroke: ClipStroke,
  run: NoteRun,
  unit: number
): boolean {
  const start = run.startStep * unit;
  const end = (run.startStep + run.lengthSteps) * unit;
  return stroke.points.some(
    (point) =>
      Math.round(point.pitch) === run.pitch &&
      point.tick >= start &&
      point.tick < end
  );
}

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

/* --------------------------------------------------------------- density */

/** Notes per beat: the board's horizontal resolution (site convention). */
export const DENSITIES = [1, 2, 4] as const;
export type Density = (typeof DENSITIES)[number];

/** Grid division that yields exactly `density` notes per beat. */
export function gridForDensity(density: Density): GridDivision {
  return (density * 4) as GridDivision;
}

/** Densities that never go finer than the project grid (validation safety). */
export function availableDensities(projectGrid: GridDivision): Density[] {
  const allowed = DENSITIES.filter((density) => density * 4 <= projectGrid);
  return allowed.length > 0 ? [...allowed] : [DENSITIES[0]];
}

/* ----------------------------------------------------------------- drums */

export interface DrumZone {
  id: "hat" | "snare" | "kick";
  label: string;
  /** GM drum key; the sampler maps it onto the CC0 kit. */
  pitch: number;
}

/** Top → bottom, same layout as the reference board. */
export const DRUM_ZONES: readonly DrumZone[] = [
  { id: "hat", label: "踩镲", pitch: 42 },
  { id: "snare", label: "军鼓", pitch: 38 },
  { id: "kick", label: "底鼓", pitch: 36 }
];

/** A drum track gets zone editing instead of pitch editing. */
export function isDrumTrack(instrument?: InstrumentRef | null): boolean {
  return !!instrument && instrument.kind === "sampler" && /drum|perc/i.test(instrument.preset);
}

/** Vertical position inside the canvas → the drum zone's GM key. */
export function drumPitchForY(y: number, height: number): number {
  const fallback = DRUM_ZONES[0]?.pitch ?? 42;
  if (!Number.isFinite(y) || !Number.isFinite(height) || height <= 0) {
    return fallback;
  }
  const ratio = Math.max(0, Math.min(0.999, y / height));
  const zone = DRUM_ZONES[Math.floor(ratio * DRUM_ZONES.length)];
  return zone?.pitch ?? fallback;
}

/** Which band a stored note belongs to (unknown pitches snap by range). */
export function drumZoneForPitch(pitch: number): DrumZone {
  if (pitch >= 40) {
    return DRUM_ZONES[0] ?? { id: "hat", label: "踩镲", pitch: 42 };
  }
  if (pitch >= 37) {
    return DRUM_ZONES[1] ?? { id: "snare", label: "军鼓", pitch: 38 };
  }
  return DRUM_ZONES[2] ?? { id: "kick", label: "底鼓", pitch: 36 };
}

/** Index of the band for a pitch: 0 = top (hat), 2 = bottom (kick). */
export function drumZoneIndex(pitch: number): number {
  const zone = drumZoneForPitch(pitch);
  const index = DRUM_ZONES.findIndex((candidate) => candidate.id === zone.id);
  return index < 0 ? 0 : index;
}

/* -------------------------------------------------------------- surprise */

export interface RandomPatternOptions {
  clip: Clip;
  viewport: PianoRollViewport;
  key?: MusicalKey | null;
  drum?: boolean;
  /** Injectable RNG so the generator is testable. */
  random?: () => number;
}

/**
 * "Surprise me": a playable sketch inside the current key (or the drum zones).
 * Notes always land on grid multiples inside the clip, so the result can be
 * validated by `validateClip` and undone as one step.
 */
export function randomPattern(options: RandomPatternOptions): Note[] {
  const { clip, viewport, key, drum = false } = options;
  const random = options.random ?? Math.random;
  const unit = gridUnit(viewport);
  const steps = clipStepCount(clip.duration, unit);
  if (steps <= 0) {
    return [];
  }

  if (drum) {
    const notes: Note[] = [];
    for (let step = 0; step < steps; step += 1) {
      if (random() < 0.55) {
        continue;
      }
      const roll = random();
      const zone = roll < 0.45 ? DRUM_ZONES[2] : roll < 0.8 ? DRUM_ZONES[1] : DRUM_ZONES[0];
      notes.push(
        createNote({
          pitch: zone?.pitch ?? 36,
          start: step * unit,
          duration: unit,
          velocity: 84 + Math.round(random() * 20)
        })
      );
    }
    return notes;
  }

  const pitches: number[] = [];
  if (key) {
    const legal = scalePitchSet(key);
    for (let pitch = 48; pitch <= 79; pitch += 1) {
      if (legal.has(pitch)) {
        pitches.push(pitch);
      }
    }
  } else {
    for (let pitch = 48; pitch <= 76; pitch += 12) {
      pitches.push(pitch, pitch + 2, pitch + 4, pitch + 7, pitch + 9);
    }
  }
  if (pitches.length === 0) {
    return [];
  }

  const notes: Note[] = [];
  let index = Math.floor(pitches.length / 2);
  let step = 0;
  while (step < steps) {
    if (random() < 0.18) {
      step += 1;
      continue;
    }
    const length = Math.min(steps - step, random() < 0.65 ? 1 : 2);
    const pitch = pitches[Math.max(0, Math.min(pitches.length - 1, index))] ?? 60;
    notes.push(
      createNote({
        pitch,
        start: step * unit,
        duration: length * unit,
        velocity: 78 + Math.round(random() * 30)
      })
    );
    index += Math.round(random() * 4 - 2);
    step += length;
  }
  return notes;
}
