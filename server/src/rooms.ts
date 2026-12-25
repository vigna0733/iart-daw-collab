import { randomBytes } from "node:crypto";
import { DEFAULT_JAM_PRESET_ID, createJamPresetState, createProject, createSequencerState, type JamPresetId, type Project, type RoomPlayback, type SequencerState, type ServerMessage, type SessionRole, type TrackDraft, type UserProfile } from "@iart/shared";

export type RoomKind = "daw" | "jam";
export type JamPresetChoice = JamPresetId | "random";

export interface Session {
  token: string;
  user: UserProfile;
  role: SessionRole;
  replies: Map<string, { type: string; event: ServerMessage }>;
}

export interface Room {
  ownerId: string;
  /** "daw" = v2 document workbench room, "jam" = v3 live sequencer room. */
  kind: RoomKind;
  /** Present only for "jam" rooms (authoritative live sequencer state). */
  sequencer?: SequencerState;
  project: Project;
  editorInvite: string;
  viewerInvite: string;
  sessions: Map<string, Session>;
  drafts: Map<string, TrackDraft>;
  /**
   * Playback rounds keyed by session token (v2.9): every client plays
   * independently, so one user pausing or stopping cannot touch another.
   */
  playbacks: Map<string, RoomPlayback>;
}

export function credential() {
  return randomBytes(24).toString("base64url");
}

export function createMember(name: string): UserProfile {
  return { id: credential(), name };
}

export function issueSession(room: Room, user: UserProfile, role: SessionRole) {
  const token = credential();
  room.sessions.set(token, { token, user, role, replies: new Map() });
  return { projectId: room.project.id, token, user, role };
}

export function createRoom(
  name: string,
  owner: UserProfile,
  kind: RoomKind = "daw",
  jamPreset: JamPresetChoice = DEFAULT_JAM_PRESET_ID
): Room {
  return {
    ownerId: owner.id,
    kind,
    // Zero-barrier default: a pentatonic key means the first thing anyone draws
    // sounds consonant, and a light pop beat accompanies the first committed
    // notes. The owner can change or clear both via project:update.
    project: createProject({
      id: credential(),
      name,
      key: { root: 0, mode: "pentatonic" },
      rhythm: { style: "pop", busy: false, fills: true, swing: 0 }
    }),
    // v3 live jam rooms are playable the moment they are created with an
    // authored preset (Velvet Dusk by default); `random` restores the old
    // fully generative room, and unclaimed lanes keep evolving by bar clock.
    sequencer:
      kind === "jam"
        ? jamPreset === "random"
          ? createSequencerState({ name, random: Math.random })
          : createJamPresetState(jamPreset, name)
        : undefined,
    editorInvite: credential(),
    viewerInvite: credential(),
    sessions: new Map(),
    drafts: new Map(),
    playbacks: new Map(),
  };
}

export class RequestError extends Error {
  constructor(readonly code: "UNAUTHORIZED" | "FORBIDDEN" | "NOT_FOUND" | "REVISION_CONFLICT" | "VALIDATION_FAILED", message: string) {
    super(message);
  }
}

export function requireInput(condition: unknown, message: string): asserts condition {
  if (!condition) throw new RequestError("VALIDATION_FAILED", message);
}

export function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function label(value: unknown, field: string) {
  requireInput(typeof value === "string" && value.trim().length > 0 && value.trim().length <= 80, `${field} must have 1–80 characters`);
  return value.trim();
}
