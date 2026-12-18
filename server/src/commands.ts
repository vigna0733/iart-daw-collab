import {
  PROTOCOL_VERSION as v, commitTrack, createPlaybackSnapshot, createTrack, createTrackDraft,
  findTrack, snapshotEndTick, ticksPerBar, validateProject, validateTrack, validateTrackContent, validateTrackDraft,
  type ClientMessage, type ServerMessage, type Track, type ValidationResult,
} from "@iart/shared";
import { label, record, RequestError, requireInput, type Room, type Session } from "./rooms.js";

type Command = Exclude<ClientMessage, { type: "session:join" | "ping" | "presence:update" | "live:control" | "jam:join" | "jam:leave" | "jam:track" | "jam:global" | "jam:randomize" }>;
type Reply = { event: ServerMessage; broadcast: boolean };

function validate(result: ValidationResult) {
  if (result.ok) return;
  const issue = result.errors[0];
  throw new RequestError("VALIDATION_FAILED", issue ? `${issue.path}: ${issue.message}` : "Invalid project data");
}

function editor(session: Session) {
  if (session.role !== "editor") throw new RequestError("FORBIDDEN", "Editor access is required");
}

function ownedTrack(room: Room, session: Session, trackId: string) {
  editor(session);
  const track = findTrack(room.project, trackId);
  if (!track) throw new RequestError("NOT_FOUND", "Track not found");
  if (track.ownerId !== session.user.id) throw new RequestError("FORBIDDEN", "Track belongs to another member");
  return track;
}

function saveTrack(room: Room, track: Track, now: number) {
  room.project = { ...room.project, updatedAt: now, tracks: room.project.tracks.map((item) => item.id === track.id ? track : item) };
}

export function runCommand(room: Room, session: Session, message: Command): Reply {
  const now = Date.now();
  const { requestId } = message;
  const reply = (event: ServerMessage, broadcast = true): Reply => ({ event, broadcast });
  switch (message.type) {
    case "project:update": {
      editor(session);
      if (session.user.id !== room.ownerId) throw new RequestError("FORBIDDEN", "Only the room owner can change timing");
      const project = { ...room.project, updatedAt: now };
      if (message.bpm !== undefined) project.bpm = message.bpm;
      if (message.grid !== undefined) project.grid = message.grid;
      if (message.timeSignature !== undefined) project.timeSignature = message.timeSignature;
      if (message.key === null) delete project.key;
      else if (message.key !== undefined) project.key = message.key;
      if (message.rhythm === null) delete project.rhythm;
      else if (message.rhythm !== undefined) project.rhythm = { ...message.rhythm };
      if (message.loopBars === null) delete project.loopBars;
      else if (message.loopBars !== undefined) project.loopBars = message.loopBars;
      validate(validateProject(project));
      try { ticksPerBar(project.timeSignature, project.ppq); } catch { throw new RequestError("VALIDATION_FAILED", "PPQ cannot represent the time signature"); }
      for (const draft of room.drafts.values()) validate(validateTrackDraft(draft, project));
      room.project = project;
      return reply({ v, type: "project:updated", bpm: project.bpm, grid: project.grid, timeSignature: project.timeSignature, key: project.key ?? null, rhythm: project.rhythm ?? null, loopBars: project.loopBars ?? null, updatedAt: now, updatedBy: session.user.id, requestId });
    }
    case "track:add": {
      editor(session);
      requireInput(room.project.tracks.length < 64, "Room already has 64 tracks");
      const track = createTrack({ name: label(message.name, "name"), ownerId: session.user.id });
      room.project = { ...room.project, updatedAt: now, tracks: [...room.project.tracks, track] };
      return reply({ v, type: "track:added", track, requestId });
    }
    case "track:remove": {
      const track = ownedTrack(room, session, message.trackId);
      room.project = { ...room.project, updatedAt: now, tracks: room.project.tracks.filter((item) => item.id !== track.id) };
      room.drafts.delete(track.id);
      return reply({ v, type: "track:removed", trackId: track.id, requestId });
    }
    case "track:mix": {
      const track = ownedTrack(room, session, message.trackId);
      const patch = message.mixer;
      requireInput(record(patch) && Object.keys(patch).length > 0 && Object.keys(patch).every((key) => ["volume", "pan", "muted", "soloed"].includes(key)), "Invalid mixer patch");
      const next = { ...track, mixer: { ...track.mixer, ...patch } };
      validate(validateTrack(next, room.project));
      saveTrack(room, next, now);
      return reply({ v, type: "track:mixed", trackId: track.id, mixer: next.mixer, requestId });
    }
    case "track:draft":
    case "track:commit": {
      const track = ownedTrack(room, session, message.trackId);
      requireInput(Number.isSafeInteger(message.baseRevision) && message.baseRevision >= 0, "Invalid baseRevision");
      if (track.revision !== message.baseRevision) throw new RequestError("REVISION_CONFLICT", `Track is now at revision ${track.revision}`);
      validate(validateTrackContent(message.content, room.project));
      if (message.type === "track:draft") {
        const draft = createTrackDraft(track, message.content, now);
        room.drafts.set(track.id, draft);
        return reply({ v, type: "track:draft:saved", draft, requestId }, false);
      }
      const instrument = message.instrument === undefined ? track.instrument : message.instrument;
      const effects = message.effects === undefined ? track.effects : message.effects;
      validate(validateTrack({ ...track, instrument, effects }, room.project));
      const updated = commitTrack(track, message.content, session.user.id, now, instrument, effects);
      saveTrack(room, updated, now);
      room.drafts.delete(track.id);
      return reply({ v, type: "track:committed", trackId: track.id, baseRevision: track.revision, revision: updated.revision,
        content: updated.content, instrument: updated.instrument, effects: updated.effects, committedBy: session.user.id, committedAt: now, requestId });
    }
    case "play:request": {
      // Playback is listening, not editing: read-only members may play the
      // committed project too (v2.10). Only editing stays editor-only.
      const startTick = message.startTick === undefined ? 0 : message.startTick;
      requireInput(Number.isSafeInteger(startTick) && startTick >= 0, "Invalid startTick");
      const snapshot = createPlaybackSnapshot(room.project, session.user.id, startTick, now);
      requireInput(snapshot.tracks.some((track) => track.content.clips.some((clip) => clip.notes.length > 0)), "No committed notes to play");
      requireInput(startTick < snapshotEndTick(snapshot), "Playback start is outside the snapshot");
      // Per-session playback (v2.9): the snapshot and transport state belong to
      // the requesting client only and are never broadcast to other members.
      room.playbacks.set(session.token, { snapshot, state: "playing", positionTick: startTick });
      return reply({ v, type: "play:snapshot", snapshot, requestId, serverTime: now }, false);
    }
    case "play:pause":
    case "play:resume":
    case "play:stop": {
      const active = room.playbacks.get(session.token);
      if (!active || active.snapshot.id !== message.snapshotId) throw new RequestError("NOT_FOUND", "Playback round is no longer active");
      if (message.type === "play:stop") {
        room.playbacks.delete(session.token);
        return reply({ v, type: "play:stopped", snapshotId: active.snapshot.id, stoppedBy: session.user.id, serverTime: now, requestId }, false);
      }
      requireInput(Number.isSafeInteger(message.positionTick) && message.positionTick >= 0 && message.positionTick < snapshotEndTick(active.snapshot), "Invalid playback position");
      const state = message.type === "play:pause" ? "paused" : "playing";
      room.playbacks.set(session.token, { ...active, state, positionTick: message.positionTick });
      return reply({ v, type: "play:state", snapshotId: active.snapshot.id, state, positionTick: message.positionTick, serverTime: now, requestId }, false);
    }
  }
}
