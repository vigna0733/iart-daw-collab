import type { Clip, GridDivision, MusicalKey, ValidationIssue } from "@iart/shared";
import type { PianoRollViewport } from "../pianoroll/grid";

/**
 * Shared shapes for the draw board.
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
