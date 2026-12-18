import type {
  PresenceState,
  SequencerGlobalPatch,
  SequencerRandomizeScope,
  SequencerState,
  SequencerTrackId,
  SequencerTrackPatch,
  SessionRole,
  UserProfile
} from "@iart/shared";

export interface JamConnectionState {
  status: "connecting" | "ready" | "reconnecting" | "failed";
  message?: string;
}

/**
 * Client-side facade over a jam room (v3). Both the local solo room and the
 * WebSocket room implement the same interface so the UI never knows whether it
 * is jamming alone or with a room.
 */
export interface JamRoom {
  /** Current member profile (id/name). */
  readonly self: UserProfile;
  readonly role: SessionRole;
  /** Room owner (host of the global controls: bpm/key/scale/drift/fx). */
  readonly ownerId: string;
  /** Latest sequencer state; stable reference until something changes. */
  getState(): SequencerState;
  /** Connection snapshot; stable reference until status/message changes. */
  getConnection(): JamConnectionState;
  /** Connected members (includes self; local room has just self). */
  getMembers(): PresenceState[];
  subscribe(listener: () => void): () => void;
  /** Begin room timers / WebSocket connection (idempotent). */
  open(): void;
  /** Stop timers / close the WebSocket (idempotent). */
  close(): void;
  /**
   * Optional transport gate for rooms that own an evolution clock (local
   * solo room): auto-drift only advances while the transport is playing,
   * like modal-16. Remote rooms keep their authoritative clock running and
   * need no implementation.
   */
  setPlaying?(playing: boolean): void;
  joinTrack(track: SequencerTrackId): Promise<void>;
  leaveTrack(track: SequencerTrackId): Promise<void>;
  updateTrack(track: SequencerTrackId, patch: SequencerTrackPatch): Promise<void>;
  updateGlobal(patch: SequencerGlobalPatch): Promise<void>;
  randomize(scope: SequencerRandomizeScope): Promise<void>;
}
