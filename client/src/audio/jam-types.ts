import type { SequencerMelodicTrackId, SequencerState } from "@iart/shared";

export type JamStutterMode = "1x" | "2x";

/** AudioContext state as seen by the UI (Safari may report "interrupted"). */
export type JamAudioState = "off" | "running" | "suspended" | "interrupted" | "closed";

/** Local-only master FX overlay used by the sensor sidechain. */
export interface JamLiveFx {
  lofi?: number;
  wobble?: number;
  vinyl?: number;
}

/** One live overlay note produced by the sensor; never written to room state. */
export interface JamSensorNote {
  readonly track: SequencerMelodicTrackId;
  readonly note: number;
  /** 0..1 (converted to MIDI velocity by the engine). */
  readonly velocity: number;
  /** Length in 16th steps (defaults to 2 when omitted). */
  readonly durationSteps?: number;
}

/** Called by the engine's look-ahead scheduler at every step boundary. */
export type JamSensorNoteProvider = (step: number, bpm: number) => JamSensorNote | null;

/** Result of the diagnostics "试音" probe (simple oscillator, bypassing the graph). */
export interface JamAudioProbe {
  state: JamAudioState;
  sampleRate: number;
  baseLatency?: number;
  outputLatency?: number;
  graphReady: boolean;
}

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
  /** Current AudioContext state; "off" before the first unlock. */
  getAudioState?(): JamAudioState;
  /**
   * Local-only master FX override (sensor sidechain). Merged over the shared
   * `state.fx` while set; pass null to restore the shared values.
   */
  setLiveFx?(fx: JamLiveFx | null): void;
  /**
   * Registers a per-step live-note provider (sensor overlay). Notes triggered
   * this way are not stored in `SequencerState.patterns`.
   */
  setSensorNoteProvider?(provider: JamSensorNoteProvider | null): void;
  /**
   * Unlocks/resumes audio and plays a short 660 Hz test tone directly to the
   * output (bypassing instrument graphs/FX) while reporting context details.
   * Intended for mobile audio diagnostics ("试音" button).
   */
  probeAudio?(): Promise<JamAudioProbe>;
  dispose(): void;
}
