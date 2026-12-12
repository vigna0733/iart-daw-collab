import { createId, MAX_CLIP_STROKES, MAX_STROKE_POINTS } from "@iart/shared";
import type { ClipStroke } from "@iart/shared";
import { xToTick, yToPitchExact, type PianoRollViewport } from "../pianoroll/grid";
import { drumPitchForY } from "./drums";
import type { Cell, DrawTool, NoteRun, StrokePoint } from "./types";

/** Gesture velocity plus the stored stroke (v2.5) that keeps the author's hand. */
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
