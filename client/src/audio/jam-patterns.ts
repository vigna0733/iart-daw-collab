import {
  SEQUENCER_TRACKS,
  type SequencerPatterns,
  type SequencerState,
  type SequencerStep,
  type SequencerTrackId
} from "@iart/shared";

/** Deep content comparison for two 16-step sequences (active / vel / notes). */
export function sequencerStepsEqual(
  left: readonly SequencerStep[],
  right: readonly SequencerStep[]
): boolean {
  if (left.length !== right.length) {
    return false;
  }
  for (let index = 0; index < left.length; index += 1) {
    const a = left[index];
    const b = right[index];
    if (!a || !b) {
      return false;
    }
    if (a.active !== b.active || a.vel !== b.vel) {
      return false;
    }
    if (a.notes.length !== b.notes.length) {
      return false;
    }
    for (let note = 0; note < a.notes.length; note += 1) {
      if (a.notes[note] !== b.notes[note]) {
        return false;
      }
    }
  }
  return true;
}

/**
 * What the audio engine should do with one lane's pattern when a new shared
 * state arrives:
 *
 * - `"immediate"`: the lane is claimed by a member (or the host's explicit
 *   per-lane edit) — apply at once so hand edits feel responsive.
 * - `"deferred"`: an unclaimed/auto lane changed — wait for the next bar line.
 *   modal-16 evolves and RANDOMs only at bar boundaries, and its drift clock
 *   is tied to playback; applying auto changes mid-bar makes the same algorithm
 *   feel far more random than the reference.
 * - `"unchanged"`: live pattern already matches the incoming state.
 */
export type PatternSyncAction = "immediate" | "deferred" | "unchanged";

export type PatternSyncPlan = Record<SequencerTrackId, PatternSyncAction>;

/**
 * Classifies every lane's incoming pattern against the patterns currently
 * sounding in the engine. Unclaimed lanes are auto-generated ("jam" semantics:
 * `seats[track] === null`), so their changes are queued for the next bar;
 * seated lanes are member-controlled, so edits apply immediately.
 */
export function planSequencerPatternSync(
  livePatterns: SequencerPatterns,
  next: SequencerState
): PatternSyncPlan {
  const plan = {} as PatternSyncPlan;
  for (const track of SEQUENCER_TRACKS) {
    if (next.seats[track] !== null) {
      plan[track] = "immediate";
    } else {
      plan[track] = sequencerStepsEqual(livePatterns[track], next.patterns[track])
        ? "unchanged"
        : "deferred";
    }
  }
  return plan;
}
