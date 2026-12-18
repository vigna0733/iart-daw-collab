/**
 * Core project document model.
 *
 * Conventions:
 * - All musical positions are integer **ticks** (see `PPQ`).
 * - `Clip.start` is absolute (project timeline).
 * - `Note.start` is relative to the start of its clip.
 * - `Track.content` always holds the **committed** content. Drafts live in
 *   `TrackDraft` and never participate in playback.
 * - `Track.revision === 0` means the track has never been committed.
 */

import type { MusicalKey } from "./scale.js";
import { cloneRhythm, type ProjectRhythm } from "./rhythm.js";

/** Schema version of the serialized document. Bump on breaking changes. */
export const SCHEMA_VERSION = 1;

/** Ticks per quarter note. 960 divides cleanly down to 1/32 notes. */
export const PPQ = 960;

export type Id = string;
export type ProjectId = Id;
export type TrackId = Id;
export type ClipId = Id;
export type NoteId = Id;
export type UserId = Id;
export type SnapshotId = Id;
/** Integer musical position. Convert to seconds only at the audio boundary. */
export type Tick = number;

/** Note-value denominator: 1 = whole note, 4 = quarter, 16 = sixteenth. */
export type GridDivision = 1 | 2 | 4 | 8 | 16 | 32;

export interface TimeSignature {
  numerator: number;
  denominator: GridDivision;
}

/** Linear gain in [0, 1] and pan in [-1, 1]. */
export interface MixerState {
  volume: number;
  pan: number;
  muted: boolean;
  soloed: boolean;
}

export interface ChorusEffect {
  /** 0 = dry, 1 = full wet. */
  mix: number;
}

export interface DelayEffect {
  /** Delay time in seconds. */
  time: number;
  /** Feedback amount in [0, 0.9]. */
  feedback: number;
  /** 0 = dry, 1 = full wet. */
  mix: number;
}

export interface ReverbEffect {
  /** 0 = dry, 1 = full wet. */
  mix: number;
}

export interface TrackEffects {
  chorus: ChorusEffect;
  delay: DelayEffect;
  reverb: ReverbEffect;
}

export interface TrackEffectsInput {
  chorus?: Partial<ChorusEffect>;
  delay?: Partial<DelayEffect>;
  reverb?: Partial<ReverbEffect>;
}

export function createTrackEffects(
  input: TrackEffectsInput = {}
): TrackEffects {
  return {
    chorus: { mix: input.chorus?.mix ?? 0 },
    delay: {
      time: input.delay?.time ?? 0.28,
      feedback: input.delay?.feedback ?? 0.25,
      mix: input.delay?.mix ?? 0
    },
    reverb: { mix: input.reverb?.mix ?? 0 }
  };
}

export function cloneTrackEffects(effects: TrackEffects): TrackEffects {
  return {
    chorus: { ...effects.chorus },
    delay: { ...effects.delay },
    reverb: { ...effects.reverb }
  };
}

export type InstrumentKind = "synth" | "sampler";

export interface InstrumentRef {
  kind: InstrumentKind;
  /** Preset id inside the built-in library, e.g. "basic-saw". */
  preset: string;
}

export interface Note {
  id: NoteId;
  /** MIDI note number 0-127. */
  pitch: number;
  /** Start in ticks, relative to the clip. */
  start: number;
  /** Length in ticks. Must be a multiple of the project grid. */
  duration: number;
  /** MIDI velocity 0-127. */
  velocity: number;
}

/** One sampled point of a hand-drawn stroke, in clip-local coordinates. */
export interface ClipStrokePoint {
  /** Ticks inside the clip; fractional so the line can follow the pointer. */
  tick: number;
  /** MIDI pitch; fractional for smooth melody lines, integers for drums. */
  pitch: number;
}

/** The eraser deletes strokes instead of storing one, so it is not listed. */
export type ClipStrokeTool = "free" | "line" | "steps" | "dots";

/**
 * A hand-drawn gesture.
 *
 * Notes remain the single source of playback truth; `strokes` only preserves
 * the author's hand so read-only views (and chords, which are several gestures)
 * render as separate lines instead of one reconstructed zig-zag. Optional:
 * clips written before v2.5, or by the piano roll, simply have no strokes and
 * the board falls back to deriving a line from the notes.
 */
export interface ClipStroke {
  id: Id;
  tool: ClipStrokeTool;
  points: ClipStrokePoint[];
}

export const MAX_CLIP_STROKES = 64;
export const MAX_STROKE_POINTS = 512;

export function cloneStrokes(
  strokes: readonly ClipStroke[]
): ClipStroke[] {
  return strokes.map((stroke) => ({
    id: stroke.id,
    tool: stroke.tool,
    points: stroke.points.map((point) => ({
      tick: point.tick,
      pitch: point.pitch
    }))
  }));
}

export interface Clip {
  id: ClipId;
  name: string;
  /** Start in ticks, relative to the project timeline. */
  start: number;
  /** Length in ticks. Must be a multiple of the project grid. */
  duration: number;
  notes: Note[];
  /** Optional hand-drawn gestures; rendering hint only (v2.5). */
  strokes?: ClipStroke[];
  /** Optional UI hint, e.g. "#4f8cff". */
  color?: string;
}

export interface TrackContent {
  clips: Clip[];
}

export interface Track {
  id: TrackId;
  name: string;
  ownerId: UserId;
  instrument: InstrumentRef;
  mixer: MixerState;
  effects: TrackEffects;
  /** Committed content only; drafts are kept separately. */
  content: TrackContent;
  /** Starts at 0 (never committed) and increments on every commit. */
  revision: number;
  committedAt: number | null;
  committedBy: UserId | null;
}

/**
 * Editable, uncommitted state owned by a single user.
 * `baseRevision` is the revision the draft was derived from; the server
 * rejects a commit whose base no longer matches.
 */
export interface TrackDraft {
  trackId: TrackId;
  ownerId: UserId;
  baseRevision: number;
  content: TrackContent;
  updatedAt: number;
}

export interface Project {
  schemaVersion: number;
  id: ProjectId;
  name: string;
  bpm: number;
  timeSignature: TimeSignature;
  /** Minimum editable unit. Note lengths must be multiples of it. */
  grid: GridDivision;
  ppq: number;
  /**
   * Optional musical key of the whole project. The draw board snaps new notes
   * into it so untrained users can sketch something that fits; absent means
   * free semitones (v1 behaviour).
   */
  key?: MusicalKey;
  /**
   * Optional synthesised drum groove (v2.15). Absent means no auto beat; the
   * owner can change or clear it via `project:update`.
   */
  rhythm?: ProjectRhythm;
  /**
   * Optional loop length in bars (v2.15): while set, playback repeats the
   * first 4 or 8 bars until stopped. Absent = play once through the end.
   */
  loopBars?: 4 | 8;
  tracks: Track[];
  createdAt: number;
  updatedAt: number;
}

/** Immutable reference to a single committed track revision. */
export interface TrackSnapshot {
  trackId: TrackId;
  name: string;
  revision: number;
  instrument: InstrumentRef;
  mixer: MixerState;
  effects: TrackEffects;
  content: TrackContent;
}

/**
 * Immutable playback plan captured at the moment a play request is accepted.
 * Tracks without a committed revision are absent by construction.
 */
export interface PlaybackSnapshot {
  schemaVersion: number;
  id: SnapshotId;
  projectId: ProjectId;
  requestedBy: UserId;
  createdAt: number;
  startTick: number;
  bpm: number;
  timeSignature: TimeSignature;
  grid: GridDivision;
  ppq: number;
  /** Copy of `Project.rhythm` at request time (v2.15); absent = no auto beat. */
  rhythm?: ProjectRhythm;
  /** Copy of `Project.loopBars` at request time (v2.15); absent = no loop. */
  loopBars?: 4 | 8;
  tracks: TrackSnapshot[];
}

let fallbackCounter = 0;

/** Generates a prefixed id. Uses `crypto.randomUUID` when available. */
export function createId(prefix: string): Id {
  const cryptoApi = (globalThis as { crypto?: { randomUUID?: () => string } })
    .crypto;
  if (typeof cryptoApi?.randomUUID === "function") {
    return `${prefix}_${cryptoApi.randomUUID()}`;
  }
  fallbackCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${fallbackCounter.toString(36)}`;
}

export function createEmptyContent(): TrackContent {
  return { clips: [] };
}

export interface CreateNoteInput {
  pitch: number;
  start: number;
  duration: number;
  velocity?: number;
  id?: NoteId;
}

export function createNote(input: CreateNoteInput): Note {
  return {
    id: input.id ?? createId("note"),
    pitch: input.pitch,
    start: input.start,
    duration: input.duration,
    velocity: input.velocity ?? 100
  };
}

export interface CreateClipInput {
  name: string;
  start: number;
  duration: number;
  notes?: Note[];
  strokes?: ClipStroke[];
  color?: string;
  id?: ClipId;
}

export function createClip(input: CreateClipInput): Clip {
  const clip: Clip = {
    id: input.id ?? createId("clip"),
    name: input.name,
    start: input.start,
    duration: input.duration,
    notes: input.notes ?? []
  };
  if (input.strokes && input.strokes.length > 0) {
    clip.strokes = cloneStrokes(input.strokes);
  }
  if (input.color !== undefined) {
    clip.color = input.color;
  }
  return clip;
}

export interface CreateTrackInput {
  name: string;
  ownerId: UserId;
  id?: TrackId;
  instrument?: InstrumentRef;
  mixer?: Partial<MixerState>;
  effects?: TrackEffectsInput;
  content?: TrackContent;
}

export function createTrack(input: CreateTrackInput): Track {
  return {
    id: input.id ?? createId("track"),
    name: input.name,
    ownerId: input.ownerId,
    instrument: input.instrument ?? { kind: "synth", preset: "basic-saw" },
    mixer: {
      volume: input.mixer?.volume ?? 0.8,
      pan: input.mixer?.pan ?? 0,
      muted: input.mixer?.muted ?? false,
      soloed: input.mixer?.soloed ?? false
    },
    effects: createTrackEffects(input.effects),
    content: input.content ?? createEmptyContent(),
    revision: 0,
    committedAt: null,
    committedBy: null
  };
}

export interface CreateProjectInput {
  name: string;
  id?: ProjectId;
  bpm?: number;
  timeSignature?: TimeSignature;
  grid?: GridDivision;
  ppq?: number;
  key?: MusicalKey;
  rhythm?: ProjectRhythm;
  loopBars?: 4 | 8;
  tracks?: Track[];
  now?: number;
}

export function createProject(input: CreateProjectInput): Project {
  const now = input.now ?? Date.now();
  const project: Project = {
    schemaVersion: SCHEMA_VERSION,
    id: input.id ?? createId("project"),
    name: input.name,
    bpm: input.bpm ?? 120,
    timeSignature: input.timeSignature ?? { numerator: 4, denominator: 4 },
    grid: input.grid ?? 16,
    ppq: input.ppq ?? PPQ,
    tracks: input.tracks ?? [],
    createdAt: now,
    updatedAt: now
  };
  if (input.key) {
    project.key = { root: input.key.root, mode: input.key.mode };
  }
  if (input.rhythm) {
    project.rhythm = cloneRhythm(input.rhythm);
  }
  if (input.loopBars !== undefined) {
    project.loopBars = input.loopBars;
  }
  return project;
}

/** Deep copy of committed content, so snapshots cannot be mutated by editors. */
export function cloneContent(content: TrackContent): TrackContent {
  return {
    clips: content.clips.map((clip) => {
      const next: Clip = {
        ...clip,
        notes: clip.notes.map((note) => ({ ...note }))
      };
      if (clip.strokes) {
        next.strokes = cloneStrokes(clip.strokes);
      }
      return next;
    })
  };
}

export function findTrack(
  project: Project,
  trackId: TrackId
): Track | undefined {
  return project.tracks.find((track) => track.id === trackId);
}

export function isCommitted(track: Track): boolean {
  return track.revision > 0;
}

/** Last tick occupied by any committed clip; 0 for an empty project. */
export function projectEndTick(project: Project): number {
  let end = 0;
  for (const track of project.tracks) {
    for (const clip of track.content.clips) {
      end = Math.max(end, clip.start + clip.duration);
    }
  }
  return end;
}

/**
 * Produces the next committed track state. The caller is responsible for
 * validating `content` and checking `track.revision` against the client's
 * `baseRevision` first.
 *
 * `instrument` and `effects` default to the current ones; pass new values to
 * commit an instrument/effect change together with the content.
 */
export function commitTrack(
  track: Track,
  content: TrackContent,
  committedBy: UserId,
  now: number = Date.now(),
  instrument: InstrumentRef = track.instrument,
  effects: TrackEffects = track.effects
): Track {
  return {
    ...track,
    instrument: { ...instrument },
    effects: {
      chorus: { ...effects.chorus },
      delay: { ...effects.delay },
      reverb: { ...effects.reverb }
    },
    content: cloneContent(content),
    revision: track.revision + 1,
    committedAt: now,
    committedBy
  };
}

/**
 * Captures an editable draft derived from the current committed revision.
 * The draft is a deep copy so edits cannot leak into playback state.
 */
export function createTrackDraft(
  track: Track,
  content: TrackContent = track.content,
  updatedAt: number = Date.now()
): TrackDraft {
  return {
    trackId: track.id,
    ownerId: track.ownerId,
    baseRevision: track.revision,
    content: cloneContent(content),
    updatedAt
  };
}

/**
 * Captures the currently committed state of every track.
 * Never-committed tracks are excluded, which is exactly the "unsubmitted
 * tracks are not played" requirement.
 */
export function createPlaybackSnapshot(
  project: Project,
  requestedBy: UserId,
  startTick = 0,
  now: number = Date.now()
): PlaybackSnapshot {
  if (!Number.isInteger(startTick) || startTick < 0) {
    throw new RangeError("startTick must be a non-negative integer");
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    id: createId("snap"),
    projectId: project.id,
    requestedBy,
    createdAt: now,
    startTick,
    bpm: project.bpm,
    timeSignature: { ...project.timeSignature },
    grid: project.grid,
    ppq: project.ppq,
    ...(project.rhythm ? { rhythm: cloneRhythm(project.rhythm) } : {}),
    ...(project.loopBars ? { loopBars: project.loopBars } : {}),
    tracks: project.tracks
      .filter(isCommitted)
      .map((track) => ({
        trackId: track.id,
        name: track.name,
        revision: track.revision,
        instrument: { ...track.instrument },
        mixer: { ...track.mixer },
        effects: {
          chorus: { ...track.effects.chorus },
          delay: { ...track.effects.delay },
          reverb: { ...track.effects.reverb }
        },
        content: cloneContent(track.content)
      }))
  };
}

/** Last tick occupied by any clip in a playback snapshot. */
export function snapshotEndTick(snapshot: PlaybackSnapshot): number {
  let end = 0;
  for (const track of snapshot.tracks) {
    for (const clip of track.content.clips) {
      end = Math.max(end, clip.start + clip.duration);
    }
  }
  return end;
}
