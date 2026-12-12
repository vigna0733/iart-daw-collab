/**
 * Public surface of the draw board's pure layer.
 *
 * The implementation is split by concern so each file stays readable:
 * - `types`    shapes shared by every module
 * - `cells`    pointer → cells, cells ↔ notes, stroke chains
 * - `strokes`  velocity + the stored gesture data (v2.5)
 * - `edit`     applyStroke: merge runs, trim overlaps, validate
 * - `density`  horizontal resolution in notes per beat
 * - `drums`    kick / snare / hat bands
 * - `random`   the surprise generator
 *
 * Everything here is DOM free and covered by `client/test/drawboard.test.ts`.
 */

export * from "./types";
export * from "./cells";
export * from "./strokes";
export * from "./edit";
export * from "./density";
export * from "./drums";
export * from "./random";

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
