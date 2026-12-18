import type { SequencerState } from "@iart/shared";

export type JamStutterMode = "1x" | "2x";

/**
 * Audio engine for the v3 live jam sequencer. It loops a 16-step
 * `SequencerState` with the modal-16 timbres and effects and exposes a small
 * transport surface to the UI. Implemented by `createJamEngine()` in
 * `./jam.js`.
 */
export interface JamEngine {
  /** Create/resume the AudioContext (must be called from a user gesture). */
  unlock(): Promise<void>;
  /** Unlock if needed and start the 16-step loop immediately. */
  play(): Promise<void>;
  /** Stop triggering new steps (tails/release are cut). */
  stop(): void;
  isPlaying(): boolean;
  /** Push the latest authoritative/optimistic room state. */
  setState(state: SequencerState): void;
  /** Momentary stutter (1× = repeat one step, 2× = double-time repeat). */
  setStutter(mode: JamStutterMode | null): void;
  /** Step highlight callback (0–15) for the UI playhead. */
  setStepListener(listener: ((step: number) => void) | null): void;
  dispose(): void;
}
