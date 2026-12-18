import type { Clip, InstrumentRef, MixerState, MusicalKey, PlaybackSnapshot, Project, ProjectRhythm, RoomPlayback, ServerLiveControlMessage, Tick, Track, TrackDraft, TrackEffects } from '@iart/shared';
import type { ComponentType } from 'react';
import type { BarHarmony } from '../drawboard/harmony';

export type TrackColor = 'amber' | 'teal' | 'lilac' | 'rose';
export type Timing = Pick<Project, 'bpm' | 'timeSignature' | 'grid' | 'ppq'> & {
  /** `null` (or absent) = free semitones; see `Project.key`. */
  key?: MusicalKey | null;
  /** `null` (or absent) = no auto beat; see `Project.rhythm`. */
  rhythm?: ProjectRhythm | null;
  /** `null` (or absent) = no loop; see `Project.loopBars`. */
  loopBars?: 4 | 8 | null;
};
export type TrackMix = Pick<MixerState, 'volume' | 'pan' | 'muted' | 'soloed'>;
/** Local track settings: channel strip mixer plus the track's sound and inserts. */
export type TrackSettingsPatch = Partial<MixerState> & Partial<Pick<Track, 'instrument' | 'effects'>>;

export interface ArrangementTrack extends Track {
  ownerName: string;
  canEdit: boolean;
  color: TrackColor;
  draft?: TrackDraft;
  hasSoundDraft?: boolean;
  canMix?: boolean;
}

export interface ArrangementProject extends Omit<Project, 'tracks'> {
  memberName: string;
  sessionLabel?: string;
  canEditTiming: boolean;
  canAddTracks?: boolean;
  bars: number;
  tracks: readonly ArrangementTrack[];
}

export interface RoomGateway {
  playback?: {
    selfId(): string;
    getState(): RoomPlayback | null;
    transition(action: 'pause' | 'resume' | 'stop', snapshotId: string, tick: Tick): Promise<void>;
    subscribeLive(listener: (message: ServerLiveControlMessage) => void): () => void;
  };
  getProject(): ArrangementProject;
  subscribe(listener: () => void): () => void;
  setTiming(timing: Timing): Promise<void>;
  addTrack(): Promise<string>;
  removeTrack(trackId: string): Promise<void>;
  updateTrackSettings(trackId: string, patch: TrackSettingsPatch): Promise<void>;
  saveClip(trackId: string, clip: Clip): Promise<void>;
  removeClip(trackId: string, clipId: string): Promise<void>;
  commitTrack(trackId: string): Promise<Track>;
  requestPlayback(startTick: Tick): Promise<PlaybackSnapshot>;
}

export type PlaybackPosition = { tick: number; state: 'playing' | 'paused' | 'stopped' };

export interface AudioEnginePort {
  unlock(): Promise<void>;
  loadSnapshot(snapshot: PlaybackSnapshot): void;
  play(fromTick: number): Promise<void>;
  pause(): void;
  stop(): void;
  seek(tick: number): void;
  onPosition(listener: (position: PlaybackPosition) => void): () => void;
  setTrackMix(trackId: string, mix: TrackMix): void;
  setTrackInstrument(trackId: string, instrument: InstrumentRef): Promise<void>;
  setTrackEffects(trackId: string, effects: TrackEffects): void;
  previewNote(trackId: string, pitch: number, velocity: number, instrument?: InstrumentRef): Promise<void>;
}

interface PianoRollBaseProps {
  clip: Clip;
  timing: Timing;
  color: TrackColor;
  onPreview(pitch: number, velocity: number): void;
  /** Sound of the owning track; the draw board uses it for drum-zone mode. */
  instrument?: InstrumentRef;
  /** Per-bar chord context inferred from the other tracks (v2.18). */
  harmony?: readonly BarHarmony[];
  /**
   * Audition transport for the editor. The editor draws the playhead and the
   * sweep/flash feedback from this, and renders the play/pause/stop buttons.
   */
  transport?: EditorTransport;
}

/** Editor-scoped audition of the current clip (not the room snapshot). */
export interface EditorTransport {
  /** Clip-local tick of the audition playhead. */
  tick: Tick;
  playing: boolean;
  canPlay: boolean;
  onPlay(): void;
  onPause(): void;
  onStop(): void;
}

export type PianoRollProps = PianoRollBaseProps & (
  | { mode: 'edit'; onChange(clip: Clip): void }
  | { mode: 'readonly' }
);

export interface ArrangementPageProps {
  room: RoomGateway;
  audio: AudioEnginePort;
  PianoRoll: ComponentType<PianoRollProps>;
}
