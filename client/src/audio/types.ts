import type { PlaybackSnapshot, Tick, TrackId } from "@iart/shared";

/** Partial mixer update, e.g. from a sensor frame. */
export interface TrackMix {
  /** Linear gain in [0, 1]. */
  volume?: number;
  /** Stereo pan in [-1, 1]. */
  pan?: number;
}

/**
 * Minimal instrument contract. The first version is implemented by
 * `PolySynth`; a sampler or a native bridge can implement the same interface.
 */
export interface InstrumentAdapter {
  noteOn(
    pitch: number,
    velocity: number,
    when: number,
    durationSeconds?: number
  ): void;
  noteOff(pitch: number, when: number): void;
  allNotesOff(when: number): void;
  dispose(): void;
}

export interface AudioEngineOptions {
  /** How far ahead notes are scheduled, in seconds. */
  lookaheadSeconds?: number;
  /** Delay before the first note when starting playback, in seconds. */
  startDelaySeconds?: number;
  /** Position callback / scheduler tick interval, in milliseconds. */
  tickIntervalMs?: number;
  maxVoicesPerTrack?: number;
}

export interface AudioEngine {
  /** Resumes Web Audio from a user gesture before an asynchronous room request. */
  unlock(): Promise<void>;
  /** Replaces the current playback plan and stops transport. */
  loadSnapshot(snapshot: PlaybackSnapshot): void;
  play(fromTick?: Tick): Promise<void>;
  pause(): void;
  stop(): void;
  seek(tick: Tick): void;
  previewNote(trackId: TrackId, pitch: number, velocity?: number): Promise<void>;
  /** Applies a smoothed volume/pan update; safe to call at sensor rate. */
  setTrackMix(trackId: TrackId, mix: TrackMix): void;
  getPositionTick(): Tick;
  getSnapshot(): PlaybackSnapshot | null;
  isPlaying(): boolean;
  onPosition(listener: (tick: Tick) => void): () => void;
  onEnded(listener: () => void): () => void;
  dispose(): Promise<void>;
}
