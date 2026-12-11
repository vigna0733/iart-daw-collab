import type {
  InstrumentRef,
  PlaybackSnapshot,
  Tick,
  TrackEffects,
  TrackId
} from "@iart/shared";

/** Partial mixer update, e.g. from a sensor frame or mute/solo UI. */
export interface TrackMix {
  /** Linear gain in [0, 1]. */
  volume?: number;
  /** Stereo pan in [-1, 1]. */
  pan?: number;
  muted?: boolean;
  soloed?: boolean;
}

/**
 * Minimal instrument contract. The first version is implemented by
 * `PolySynth`; a sampler or a native bridge can implement the same interface.
 */
export interface InstrumentAdapter {
  /** Resolves when all samples/voices are ready to play. */
  readonly ready: Promise<void>;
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
  /** Creates/resumes the AudioContext from a user gesture. */
  unlock(): Promise<void>;
  /** Replaces the current playback plan and stops transport. */
  loadSnapshot(snapshot: PlaybackSnapshot): void;
  play(fromTick?: Tick): Promise<void>;
  pause(): void;
  stop(): void;
  seek(tick: Tick): void;
  /** Replaces one track's instrument, preserving mixer and transport. */
  setTrackInstrument(
    trackId: TrackId,
    instrument: InstrumentRef
  ): Promise<void>;
  /**
   * Auditions a single note through the track channel. `instrument` is used
   * when the channel does not exist yet, so a draft track (not in the playback
   * snapshot) auditions with its own sound; it never replaces a live channel.
   */
  previewNote(
    trackId: TrackId,
    pitch: number,
    velocity?: number,
    instrument?: InstrumentRef
  ): Promise<void>;
  /** Applies a smoothed volume/pan update; safe to call at sensor rate. */
  setTrackMix(trackId: TrackId, mix: TrackMix): void;
  setTrackMuted(trackId: TrackId, muted: boolean): void;
  setTrackSoloed(trackId: TrackId, soloed: boolean): void;
  /** Applies per-track insert effects. */
  setTrackEffects(trackId: TrackId, effects: TrackEffects): void;
  getPositionTick(): Tick;
  getSnapshot(): PlaybackSnapshot | null;
  isPlaying(): boolean;
  onPosition(listener: (tick: Tick) => void): () => void;
  onEnded(listener: () => void): () => void;
  dispose(): Promise<void>;
}
