/**
 * WebSocket protocol between browser clients and the authoritative server.
 *
 * Two lanes:
 * - Document lane: drafts, commits, project settings. Persisted, ordered.
 * - Performance lane: `play:*` and `live:control`. Ephemeral, best-effort,
 *   never written to project history.
 */

import type {
  GridDivision,
  InstrumentRef,
  MixerState,
  PlaybackSnapshot,
  Project,
  SnapshotId,
  Tick,
  TimeSignature,
  TrackContent,
  TrackDraft,
  TrackEffects,
  Track,
  TrackId,
  UserId
} from "./model.js";
import type { MusicalKey } from "./scale.js";
import type { ProjectRhythm } from "./rhythm.js";
import type {
  SequencerGlobalPatch,
  SequencerRandomizeScope,
  SequencerState,
  SequencerTrackId,
  SequencerTrackPatch
} from "./sequencer.js";

export const PROTOCOL_VERSION = 1;

export type SessionRole = "editor" | "performer" | "viewer";

export interface UserProfile {
  id: UserId;
  name: string;
  color?: string;
}

export interface PresenceState {
  user: UserProfile;
  role: SessionRole;
  lastSeen: number;
  selectedTrackId?: TrackId;
  cursorTick?: Tick;
}

export interface SessionJoinMessage {
  v: typeof PROTOCOL_VERSION;
  type: "session:join";
  projectId: string;
  token: string;
}

/**
 * One client's own playback round (v2.9). Rounds are keyed by session token on
 * the server: `play:request` returns the snapshot only to its requester, and
 * pause/resume/stop never touch another member's round. `session:joined`
 * carries the joining session's own round (or null).
 */
export interface RoomPlayback {
  snapshot: PlaybackSnapshot;
  state: "playing" | "paused";
  positionTick: Tick;
}

/** Only the project owner should be allowed to change tempo/grid/key. */
export interface ProjectUpdateMessage {
  v: typeof PROTOCOL_VERSION;
  type: "project:update";
  bpm?: number;
  timeSignature?: TimeSignature;
  grid?: GridDivision;
  /** `null` clears the key (free semitones); omitted keeps the current one. */
  key?: MusicalKey | null;
  /** `null` clears the rhythm (no auto beat); omitted keeps the current one. */
  rhythm?: ProjectRhythm | null;
  /** `null` clears the loop length (play once); omitted keeps the current one. */
  loopBars?: 4 | 8 | null;
  requestId?: string;
}

export interface TrackAddMessage {
  v: typeof PROTOCOL_VERSION;
  type: "track:add";
  name: string;
  requestId?: string;
}

export interface TrackRemoveMessage {
  v: typeof PROTOCOL_VERSION;
  type: "track:remove";
  trackId: TrackId;
  requestId?: string;
}

export interface TrackMixMessage {
  v: typeof PROTOCOL_VERSION;
  type: "track:mix";
  trackId: TrackId;
  mixer: Partial<MixerState>;
  requestId?: string;
}

export interface TrackDraftMessage {
  v: typeof PROTOCOL_VERSION;
  type: "track:draft";
  trackId: TrackId;
  baseRevision: number;
  content: TrackContent;
  requestId?: string;
}

export interface TrackCommitMessage {
  v: typeof PROTOCOL_VERSION;
  type: "track:commit";
  trackId: TrackId;
  baseRevision: number;
  content: TrackContent;
  /** Optional instrument change committed together with the content. */
  instrument?: InstrumentRef;
  /** Optional effects change committed together with the content. */
  effects?: TrackEffects;
  requestId?: string;
}

export interface PlayRequestMessage {
  v: typeof PROTOCOL_VERSION;
  type: "play:request";
  startTick?: Tick;
  requestId?: string;
}

export interface PlayStopMessage {
  v: typeof PROTOCOL_VERSION;
  type: "play:stop";
  snapshotId: SnapshotId;
  requestId?: string;
}

export interface PlayTransportMessage {
  v: typeof PROTOCOL_VERSION;
  type: "play:pause" | "play:resume";
  snapshotId: SnapshotId;
  positionTick: Tick;
  requestId?: string;
}

/**
 * High-frequency sensor frame. `seq` is monotonic per sender; receivers drop
 * out-of-order frames. Fields are optional so pan/volume can be extended.
 */
export interface ClientLiveControlMessage {
  v: typeof PROTOCOL_VERSION;
  type: "live:control";
  trackId: TrackId;
  /** Required by room servers. Local demos may omit it. */
  snapshotId?: SnapshotId;
  seq: number;
  pan?: number;
  volume?: number;
  sentAt?: number;
}

export interface PresenceUpdateMessage {
  v: typeof PROTOCOL_VERSION;
  type: "presence:update";
  selectedTrackId?: TrackId;
  cursorTick?: Tick;
}

export interface PingMessage {
  v: typeof PROTOCOL_VERSION;
  type: "ping";
  ts: number;
}

/* ------------------------------------------------ v3 live jam sequencer */

export interface JamJoinMessage {
  v: typeof PROTOCOL_VERSION;
  type: "jam:join";
  track: SequencerTrackId;
  requestId?: string;
}

export interface JamLeaveMessage {
  v: typeof PROTOCOL_VERSION;
  type: "jam:leave";
  track: SequencerTrackId;
  requestId?: string;
}

export interface JamTrackMessage {
  v: typeof PROTOCOL_VERSION;
  type: "jam:track";
  track: SequencerTrackId;
  patch: SequencerTrackPatch;
  requestId?: string;
}

export interface JamGlobalMessage {
  v: typeof PROTOCOL_VERSION;
  type: "jam:global";
  patch: SequencerGlobalPatch;
  requestId?: string;
}

export interface JamRandomizeMessage {
  v: typeof PROTOCOL_VERSION;
  type: "jam:randomize";
  scope: SequencerRandomizeScope;
  requestId?: string;
}

export type ClientJamMessage =
  | JamJoinMessage
  | JamLeaveMessage
  | JamTrackMessage
  | JamGlobalMessage
  | JamRandomizeMessage;

export type ClientMessage =
  | SessionJoinMessage
  | ProjectUpdateMessage
  | TrackAddMessage
  | TrackRemoveMessage
  | TrackMixMessage
  | TrackDraftMessage
  | TrackCommitMessage
  | PlayRequestMessage
  | PlayStopMessage
  | PlayTransportMessage
  | ClientLiveControlMessage
  | PresenceUpdateMessage
  | PingMessage
  | ClientJamMessage;

export interface SessionJoinedMessage {
  v: typeof PROTOCOL_VERSION;
  type: "session:joined";
  self: UserProfile;
  role: SessionRole;
  ownerId: UserId;
  project: Project;
  drafts: TrackDraft[];
  playback: RoomPlayback | null;
  members: PresenceState[];
  serverTime: number;
  /** v3: room kind ("daw" default, "jam" live sequencer room). */
  roomKind?: "daw" | "jam";
  /** v3: authoritative sequencer state for jam rooms (null/absent for DAW rooms). */
  sequencer?: SequencerState | null;
}

export interface ProjectUpdatedMessage {
  v: typeof PROTOCOL_VERSION;
  type: "project:updated";
  bpm: number;
  timeSignature: TimeSignature;
  grid: GridDivision;
  /** `null` means the project has no key (free semitones). */
  key?: MusicalKey | null;
  /** `null` means no auto beat. */
  rhythm?: ProjectRhythm | null;
  /** `null` means no loop (play once through the end). */
  loopBars?: 4 | 8 | null;
  updatedBy: UserId;
  updatedAt: number;
  requestId?: string;
}

export interface TrackAddedMessage {
  v: typeof PROTOCOL_VERSION;
  type: "track:added";
  track: Track;
  requestId?: string;
}

export interface TrackRemovedMessage {
  v: typeof PROTOCOL_VERSION;
  type: "track:removed";
  trackId: TrackId;
  requestId?: string;
}

export interface TrackMixedMessage {
  v: typeof PROTOCOL_VERSION;
  type: "track:mixed";
  trackId: TrackId;
  mixer: MixerState;
  requestId?: string;
}

export interface TrackDraftSavedMessage {
  v: typeof PROTOCOL_VERSION;
  type: "track:draft:saved";
  draft: TrackDraft;
  requestId?: string;
}

export interface TrackCommittedMessage {
  v: typeof PROTOCOL_VERSION;
  type: "track:committed";
  trackId: TrackId;
  revision: number;
  baseRevision: number;
  content: TrackContent;
  instrument: InstrumentRef;
  effects: TrackEffects;
  committedBy: UserId;
  committedAt: number;
  requestId?: string;
}

export interface PlaySnapshotMessage {
  v: typeof PROTOCOL_VERSION;
  type: "play:snapshot";
  requestId?: string;
  snapshot: PlaybackSnapshot;
  serverTime: number;
}

export interface PlayStoppedMessage {
  v: typeof PROTOCOL_VERSION;
  type: "play:stopped";
  snapshotId: SnapshotId;
  stoppedBy: UserId;
  serverTime: number;
  requestId?: string;
}

export interface PlayStateMessage {
  v: typeof PROTOCOL_VERSION;
  type: "play:state";
  snapshotId: SnapshotId;
  state: RoomPlayback["state"];
  positionTick: Tick;
  serverTime: number;
  requestId?: string;
}

export interface ServerLiveControlMessage {
  v: typeof PROTOCOL_VERSION;
  type: "live:control";
  trackId: TrackId;
  userId: UserId;
  snapshotId?: SnapshotId;
  sourceId?: string;
  seq: number;
  pan?: number;
  volume?: number;
  sentAt?: number;
  serverTime: number;
}

export interface PresenceStateMessage {
  v: typeof PROTOCOL_VERSION;
  type: "presence:state";
  members: PresenceState[];
}

export interface JamStateMessage {
  v: typeof PROTOCOL_VERSION;
  type: "jam:state";
  state: SequencerState;
  requestId?: string;
}

export type ProtocolErrorCode =
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "REVISION_CONFLICT"
  | "VALIDATION_FAILED"
  | "RATE_LIMITED"
  | "INTERNAL";

export interface ErrorMessage {
  v: typeof PROTOCOL_VERSION;
  type: "error";
  code: ProtocolErrorCode;
  message: string;
  requestType?: ClientMessage["type"];
  requestId?: string;
  trackId?: TrackId;
}

export interface PongMessage {
  v: typeof PROTOCOL_VERSION;
  type: "pong";
  ts: number;
  serverTime: number;
}

export type ServerMessage =
  | SessionJoinedMessage
  | ProjectUpdatedMessage
  | TrackAddedMessage
  | TrackRemovedMessage
  | TrackMixedMessage
  | TrackDraftSavedMessage
  | TrackCommittedMessage
  | PlaySnapshotMessage
  | PlayStoppedMessage
  | PlayStateMessage
  | ServerLiveControlMessage
  | PresenceStateMessage
  | JamStateMessage
  | ErrorMessage
  | PongMessage;

const CLIENT_MESSAGE_TYPES: ReadonlySet<string> = new Set([
  "session:join",
  "project:update",
  "track:add",
  "track:remove",
  "track:mix",
  "track:draft",
  "track:commit",
  "play:request",
  "play:stop",
  "play:pause",
  "play:resume",
  "live:control",
  "presence:update",
  "ping",
  "jam:join",
  "jam:leave",
  "jam:track",
  "jam:global",
  "jam:randomize"
]);

const SERVER_MESSAGE_TYPES: ReadonlySet<string> = new Set([
  "session:joined",
  "project:updated",
  "track:added",
  "track:removed",
  "track:mixed",
  "track:draft:saved",
  "track:committed",
  "play:snapshot",
  "play:stopped",
  "play:state",
  "live:control",
  "presence:state",
  "jam:state",
  "error",
  "pong"
]);

function hasType(
  value: unknown,
  version: number,
  types: ReadonlySet<string>
): value is { v: number; type: string } {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as { v?: unknown; type?: unknown };
  return (
    candidate.v === version &&
    typeof candidate.type === "string" &&
    types.has(candidate.type)
  );
}

/** Structural guard only; handlers must still validate payload fields. */
export function isClientMessage(value: unknown): value is ClientMessage {
  return hasType(value, PROTOCOL_VERSION, CLIENT_MESSAGE_TYPES);
}

export function isServerMessage(value: unknown): value is ServerMessage {
  return hasType(value, PROTOCOL_VERSION, SERVER_MESSAGE_TYPES);
}

export function isLiveControlMessage(
  message: ClientMessage
): message is ClientLiveControlMessage {
  return message.type === "live:control";
}
