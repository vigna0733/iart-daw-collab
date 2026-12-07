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
  PlaybackSnapshot,
  Project,
  SnapshotId,
  Tick,
  TimeSignature,
  TrackContent,
  TrackEffects,
  TrackId,
  UserId
} from "./model.js";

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
  user: UserProfile;
  role: SessionRole;
}

/** Only the project owner should be allowed to change tempo/grid. */
export interface ProjectUpdateMessage {
  v: typeof PROTOCOL_VERSION;
  type: "project:update";
  bpm?: number;
  timeSignature?: TimeSignature;
  grid?: GridDivision;
}

export interface TrackDraftMessage {
  v: typeof PROTOCOL_VERSION;
  type: "track:draft";
  trackId: TrackId;
  baseRevision: number;
  content: TrackContent;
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

export type ClientMessage =
  | SessionJoinMessage
  | ProjectUpdateMessage
  | TrackDraftMessage
  | TrackCommitMessage
  | PlayRequestMessage
  | PlayStopMessage
  | ClientLiveControlMessage
  | PresenceUpdateMessage
  | PingMessage;

export interface SessionJoinedMessage {
  v: typeof PROTOCOL_VERSION;
  type: "session:joined";
  self: UserProfile;
  project: Project;
  members: PresenceState[];
  serverTime: number;
}

export interface ProjectUpdatedMessage {
  v: typeof PROTOCOL_VERSION;
  type: "project:updated";
  bpm: number;
  timeSignature: TimeSignature;
  grid: GridDivision;
  updatedBy: UserId;
  updatedAt: number;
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
}

export interface ServerLiveControlMessage {
  v: typeof PROTOCOL_VERSION;
  type: "live:control";
  trackId: TrackId;
  userId: UserId;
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
  | TrackCommittedMessage
  | PlaySnapshotMessage
  | PlayStoppedMessage
  | ServerLiveControlMessage
  | PresenceStateMessage
  | ErrorMessage
  | PongMessage;

const CLIENT_MESSAGE_TYPES: ReadonlySet<string> = new Set([
  "session:join",
  "project:update",
  "track:draft",
  "track:commit",
  "play:request",
  "play:stop",
  "live:control",
  "presence:update",
  "ping"
]);

const SERVER_MESSAGE_TYPES: ReadonlySet<string> = new Set([
  "session:joined",
  "project:updated",
  "track:committed",
  "play:snapshot",
  "play:stopped",
  "live:control",
  "presence:state",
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
