import {
  PROTOCOL_VERSION as v,
  isSequencerTrackId,
  patchSequencerGlobal,
  patchSequencerTrack,
  randomizeSequencer,
  validateSequencerState,
  type ClientJamMessage,
  type ClientMessage,
  type SequencerRandomizeScope,
  type SequencerState,
  type SequencerTrackId,
  type ServerMessage
} from "@iart/shared";
import { record, RequestError, requireInput, type Room, type Session } from "./rooms.js";

const JAM_MESSAGE_TYPES = new Set<ClientMessage["type"]>([
  "jam:join",
  "jam:leave",
  "jam:track",
  "jam:global",
  "jam:randomize"
]);

export function isJamMessage(message: ClientMessage): message is ClientJamMessage {
  return JAM_MESSAGE_TYPES.has(message.type);
}

export interface JamReply {
  event: ServerMessage;
  broadcast: boolean;
}

function stateOf(room: Room): SequencerState {
  if (room.kind !== "jam" || !room.sequencer) {
    throw new RequestError("NOT_FOUND", "Room is not a live jam room");
  }
  return room.sequencer;
}

function validateState(state: SequencerState) {
  const result = validateSequencerState(state);
  if (!result.ok) {
    const issue = result.errors[0];
    throw new RequestError(
      "VALIDATION_FAILED",
      issue ? `${issue.path}: ${issue.message}` : "Invalid sequencer state"
    );
  }
}

function validTrack(track: unknown): SequencerTrackId {
  requireInput(isSequencerTrackId(track), "Unknown sequencer track");
  return track;
}

/** A viewer is audience-only; editors and performers may perform. */
function performer(session: Session) {
  if (session.role === "viewer") {
    throw new RequestError("FORBIDDEN", "只读成员只能收听，不能操控轨道");
  }
}

function host(room: Room, session: Session) {
  performer(session);
  if (session.user.id !== room.ownerId) {
    throw new RequestError("FORBIDDEN", "只有房主可以调整全局设置");
  }
}

/** Releases every lane seat held by a user (on leave/disconnect). */
export function releaseJamSeats(room: Room, userId: string): boolean {
  const state = room.sequencer;
  if (!state) {
    return false;
  }
  const seats = { ...state.seats };
  let changed = false;
  for (const track of Object.keys(seats) as SequencerTrackId[]) {
    if (seats[track] === userId) {
      seats[track] = null;
      changed = true;
    }
  }
  if (!changed) {
    return false;
  }
  room.sequencer = { ...state, revision: state.revision + 1, seats };
  return true;
}

export function runJamCommand(
  room: Room,
  session: Session,
  message: ClientJamMessage
): JamReply {
  const state = stateOf(room);
  const nowState = (next: SequencerState): ServerMessage => {
    validateState(next);
    room.sequencer = next;
    return { v, type: "jam:state", state: next, requestId: message.requestId };
  };
  const reply = (next: SequencerState, broadcast = true): JamReply => ({
    event: nowState(next),
    broadcast
  });

  switch (message.type) {
    case "jam:join": {
      performer(session);
      const track = validTrack(message.track);
      const current = state.seats[track];
      if (current && current !== session.user.id) {
        throw new RequestError("FORBIDDEN", "该轨正由其他成员操控");
      }
      if (current === session.user.id) {
        return reply(state);
      }
      return reply({
        ...state,
        revision: state.revision + 1,
        seats: { ...state.seats, [track]: session.user.id }
      });
    }
    case "jam:leave": {
      const track = validTrack(message.track);
      if (state.seats[track] !== session.user.id) {
        throw new RequestError("FORBIDDEN", "当前未操控该轨");
      }
      return reply({
        ...state,
        revision: state.revision + 1,
        seats: { ...state.seats, [track]: null }
      });
    }
    case "jam:track": {
      performer(session);
      const track = validTrack(message.track);
      requireInput(record(message.patch), "Invalid track patch");
      const keys = Object.keys(message.patch);
      requireInput(keys.length > 0, "Empty track patch");
      const isHost = session.user.id === room.ownerId;
      if (state.seats[track] !== session.user.id) {
        // The host can silence any lane from the console, but editing a lane's
        // sound/pattern requires joining it (the seat is the lock).
        const muteOnly = keys.every((key) => key === "muted");
        if (!(isHost && muteOnly)) {
          throw new RequestError("FORBIDDEN", "请先加入此轨再操控");
        }
      }
      let next: SequencerState;
      try {
        next = patchSequencerTrack(state, track, message.patch);
      } catch (error) {
        throw new RequestError(
          "VALIDATION_FAILED",
          error instanceof Error ? error.message : "Invalid track patch"
        );
      }
      return reply(next);
    }
    case "jam:global": {
      host(room, session);
      requireInput(record(message.patch), "Invalid global patch");
      requireInput(Object.keys(message.patch).length > 0, "Empty global patch");
      let next: SequencerState;
      try {
        next = patchSequencerGlobal(state, message.patch, Math.random);
      } catch (error) {
        throw new RequestError(
          "VALIDATION_FAILED",
          error instanceof Error ? error.message : "Invalid global patch"
        );
      }
      return reply(next);
    }
    case "jam:randomize": {
      const scope = message.scope as SequencerRandomizeScope;
      requireInput(
        scope === "auto" || scope === "all" || isSequencerTrackId(scope),
        "Invalid randomize scope"
      );
      if (scope === "auto" || scope === "all") {
        host(room, session);
      } else {
        performer(session);
        const isHost = session.user.id === room.ownerId;
        const holder = state.seats[scope];
        if (holder !== null && holder !== session.user.id && !isHost) {
          throw new RequestError("FORBIDDEN", "请先加入此轨再操控");
        }
      }
      const next = randomizeSequencer(state, Math.random, scope);
      return reply(next);
    }
  }
}
