import { createNote, validateClip } from "@iart/shared";
import type {
  Clip,
  GridDivision,
  Note,
  ValidationIssue
} from "@iart/shared";

/**
 * Immutable editing commands for a single clip.
 *
 * Every command returns a brand-new `Clip`; it never mutates its input. Every
 * write is validated with `validateClip` (which uses `validateNote` under the
 * hood), so an invalid note length or a note hanging past the clip boundary is
 * rejected instead of entering the document.
 */
export interface EditContext {
  ppq: number;
  grid: GridDivision;
}

export type EditResult =
  | { ok: true; clip: Clip }
  | { ok: false; clip: Clip; errors: ValidationIssue[] };

/** Validates a candidate clip without changing it. */
export function validateEditedClip(clip: Clip, context: EditContext): EditResult {
  const result = validateClip(clip, {
    ppq: context.ppq,
    grid: context.grid,
    clipDuration: clip.duration
  });
  if (result.ok) {
    return { ok: true, clip };
  }
  return { ok: false, clip, errors: result.errors };
}

export interface AddNoteInput {
  pitch: number;
  start: number;
  duration: number;
  velocity?: number;
}

export function addNote(
  clip: Clip,
  input: AddNoteInput,
  context: EditContext
): EditResult {
  const note = createNote(input);
  return validateEditedClip({ ...clip, notes: [...clip.notes, note] }, context);
}

export type NotePatch = Partial<
  Pick<Note, "start" | "pitch" | "duration" | "velocity">
>;

export function updateNote(
  clip: Clip,
  noteId: string,
  patch: NotePatch,
  context: EditContext
): EditResult {
  const next: Clip = {
    ...clip,
    notes: clip.notes.map((note) =>
      note.id === noteId ? { ...note, ...patch } : note
    )
  };
  return validateEditedClip(next, context);
}

export function moveNote(
  clip: Clip,
  noteId: string,
  start: number,
  context: EditContext
): EditResult {
  return updateNote(clip, noteId, { start }, context);
}

export function resizeNote(
  clip: Clip,
  noteId: string,
  duration: number,
  context: EditContext
): EditResult {
  return updateNote(clip, noteId, { duration }, context);
}

export function setVelocity(
  clip: Clip,
  noteId: string,
  velocity: number,
  context: EditContext
): EditResult {
  return updateNote(clip, noteId, { velocity }, context);
}

/**
 * Removing a note can never invalidate the clip, so this one returns the new
 * clip directly instead of an `EditResult`.
 */
export function deleteNote(clip: Clip, noteId: string): Clip {
  return { ...clip, notes: clip.notes.filter((note) => note.id !== noteId) };
}

export function findNote(clip: Clip, noteId: string): Note | undefined {
  return clip.notes.find((note) => note.id === noteId);
}
