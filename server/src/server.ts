import { createServer } from "node:http";
import { performance } from "node:perf_hooks";
import { WebSocket, WebSocketServer } from "ws";
import {
  PROTOCOL_VERSION as v, advanceSequencerBar, findTrack, isClientMessage, jamBarSeconds,
  type ClientLiveControlMessage, type ClientMessage, type PresenceState, type ServerMessage,
} from "@iart/shared";
import { runCommand } from "./commands.js";
import { isJamMessage, releaseJamSeats, runJamCommand } from "./jam.js";
import { handleHttp } from "./http.js";
import { credential, record, RequestError, requireInput, type Room, type Session } from "./rooms.js";

interface Peer {
  socket: WebSocket;
  sourceId: string;
  room: Room;
  session: Session;
  presence: PresenceState;
  frame?: { snapshotId: string; seq: number; forwardedAt: number };
}

const MAX_BUFFERED_BYTES = 1024 * 1024;

function send(socket: WebSocket, serialized: string, ephemeral = false) {
  if (socket.readyState !== WebSocket.OPEN) return;
  if (socket.bufferedAmount > MAX_BUFFERED_BYTES) {
    if (!ephemeral) socket.close(1013, "Reconnect to resynchronize");
    return;
  }
  socket.send(serialized);
}

function gain(value: unknown, min: number) {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= 1;
}

export function createCollaborationServer() {
  const rooms = new Map<string, Room>();
  const peers = new Map<WebSocket, Peer>();
  const alive = new Set<WebSocket>();
  const http = createServer((req, res) => { void handleHttp(rooms, req, res); });
  const ws = new WebSocketServer({ server: http, path: "/ws", maxPayload: 512 * 1024 });

  function members(room: Room) {
    return [...peers.values()].filter((peer) => peer.room === room).map((peer) => peer.presence);
  }

  function broadcast(room: Room, event: ServerMessage, except?: WebSocket) {
    const serialized = JSON.stringify(event);
    for (const peer of peers.values()) {
      if (peer.room === room && peer.socket !== except) send(peer.socket, serialized, event.type === "live:control");
    }
  }

  /**
   * v3: one authoritative bar clock per live jam room. Unclaimed lanes drift
   * on bar boundaries; the timer only exists while someone is in the room.
   */
  const jamTimers = new Map<Room, NodeJS.Timeout>();
  function stopJamTimer(room: Room) {
    const timer = jamTimers.get(room);
    if (timer) {
      clearTimeout(timer);
      jamTimers.delete(room);
    }
  }
  function roomHasPeers(room: Room) {
    for (const peer of peers.values()) {
      if (peer.room === room) return true;
    }
    return false;
  }
  function scheduleJamTimer(room: Room, reset = true) {
    if (room.kind !== "jam" || !room.sequencer || !roomHasPeers(room)) {
      stopJamTimer(room);
      return;
    }
    if (!reset && jamTimers.has(room)) return;
    stopJamTimer(room);
    const delay = Math.max(200, jamBarSeconds(room.sequencer.bpm) * 1000);
    const timer = setTimeout(() => {
      jamTimers.delete(room);
      if (room.kind !== "jam" || !room.sequencer || !roomHasPeers(room)) return;
      const { state } = advanceSequencerBar(room.sequencer, Math.random);
      room.sequencer = state;
      // Broadcast every bar (bar counter + drift countdown stay in sync even
      // when no pattern changed on this bar).
      broadcast(room, { v, type: "jam:state", state });
      scheduleJamTimer(room);
    }, delay);
    timer.unref?.();
    jamTimers.set(room, timer);
  }

  function live(peer: Peer, message: ClientLiveControlMessage) {
    const { room, session } = peer;
    // Per-session playback (v2.9): a sensor frame targets whichever session is
    // playing the snapshot it names; other rounds are untouched.
    const active = [...room.playbacks.values()].find(
      (round) => round.state === "playing" && round.snapshot.id === message.snapshotId
    );
    if (!active || active.snapshot.id !== message.snapshotId) return;
    const track = findTrack(room.project, message.trackId);
    if (session.role === "viewer" || track?.ownerId !== session.user.id) throw new RequestError("FORBIDDEN", "Track control is not granted");
    if (!active.snapshot.tracks.some((item) => item.trackId === track.id)) return;
    requireInput(Number.isSafeInteger(message.seq) && message.seq >= 0, "Invalid frame sequence");
    const { pan, volume } = message;
    requireInput((pan !== undefined || volume !== undefined) && (pan === undefined || gain(pan, -1)) && (volume === undefined || gain(volume, 0)), "Invalid live mix values");
    const previous = peer.frame?.snapshotId === active.snapshot.id ? peer.frame : undefined;
    if (previous && message.seq <= previous.seq) return;
    const now = performance.now();
    const forwardedAt = previous?.forwardedAt ?? -Infinity;
    if (now - forwardedAt < 25) {
      peer.frame = { snapshotId: active.snapshot.id, seq: message.seq, forwardedAt };
      return;
    }
    peer.frame = { snapshotId: active.snapshot.id, seq: message.seq, forwardedAt: now };
    broadcast(room, { v, type: "live:control", trackId: track.id, snapshotId: active.snapshot.id, sourceId: peer.sourceId,
      userId: session.user.id, seq: message.seq, pan, volume, serverTime: Date.now() });
  }

  function dispatch(socket: WebSocket, message: ClientMessage) {
    const output = (event: ServerMessage) => send(socket, JSON.stringify(event));
    if (message.type === "session:join") {
      requireInput(!peers.has(socket), "Connection already joined a room");
      const room = rooms.get(message.projectId);
      const session = room?.sessions.get(message.token);
      if (!room || !session) throw new RequestError("UNAUTHORIZED", "Invalid room credentials");
      const presence = { user: session.user, role: session.role, lastSeen: Date.now() };
      peers.set(socket, { socket, sourceId: credential(), room, session, presence });
      output({ v, type: "session:joined", self: session.user, role: session.role, ownerId: room.ownerId, project: room.project,
        drafts: session.role === "editor" ? [...room.drafts.values()].filter((draft) => draft.ownerId === session.user.id) : [],
        playback: room.playbacks.get(session.token) ?? null, members: members(room), serverTime: Date.now(),
        roomKind: room.kind, sequencer: room.sequencer ?? null });
      broadcast(room, { v, type: "presence:state", members: members(room) }, socket);
      scheduleJamTimer(room, false);
      return;
    }
    const peer = peers.get(socket);
    if (!peer) throw new RequestError("UNAUTHORIZED", "Join a room first");
    const { room, session } = peer;
    peer.presence.lastSeen = Date.now();
    if (message.type === "ping") {
      requireInput(Number.isFinite(message.ts), "Invalid ping timestamp");
      output({ v, type: "pong", ts: message.ts, serverTime: Date.now() });
      return;
    }
    if (message.type === "presence:update") {
      requireInput(message.selectedTrackId === undefined || !!findTrack(room.project, message.selectedTrackId), "Unknown selected track");
      requireInput(message.cursorTick === undefined || (Number.isSafeInteger(message.cursorTick) && message.cursorTick >= 0), "Invalid cursorTick");
      peer.presence.selectedTrackId = message.selectedTrackId;
      peer.presence.cursorTick = message.cursorTick;
      broadcast(room, { v, type: "presence:state", members: members(room) });
      return;
    }
    if (message.type === "live:control") return live(peer, message);

    const id = message.requestId;
    requireInput(id === undefined || (typeof id === "string" && id.length > 0 && id.length <= 128), "Invalid requestId");
    const previous = id ? session.replies.get(id) : undefined;
    if (previous) {
      requireInput(previous.type === message.type, "Request ID was used for another operation");
      return output(previous.event);
    }
    const result = isJamMessage(message)
      ? runJamCommand(room, session, message)
      : runCommand(room, session, message);
    if (id) {
      session.replies.set(id, { type: message.type, event: result.event });
      // Keep recent replies for reconnect retries without retaining unbounded history.
      const first = session.replies.keys().next().value;
      if (session.replies.size > 32 && first !== undefined) session.replies.delete(first);
    }
    output(result.event);
    if (result.broadcast) {
      // A request ID only belongs to the connection that initiated the operation.
      const event = "requestId" in result.event ? { ...result.event, requestId: undefined } : result.event;
      broadcast(room, event, socket);
    }
    if (room.kind === "jam") {
      const bpmChanged = message.type === "jam:global"
        && record(message.patch)
        && message.patch.bpm !== undefined;
      scheduleJamTimer(room, bpmChanged);
    }
  }

  ws.on("connection", (socket) => {
    alive.add(socket);
    const deadline = setTimeout(() => { if (!peers.has(socket)) socket.close(1008, "Room join timed out"); }, 10_000);
    socket.on("error", () => socket.terminate());
    socket.on("pong", () => { alive.add(socket); });
    socket.on("message", (data, binary) => {
      let value: unknown;
      try {
        requireInput(!binary, "Expected a JSON text message");
        try { value = JSON.parse(data.toString()); } catch { throw new RequestError("VALIDATION_FAILED", "Invalid JSON"); }
        requireInput(isClientMessage(value), "Unknown message type or protocol version");
        dispatch(socket, value);
      } catch (error) {
        const event: ServerMessage = {
          v, type: "error", code: error instanceof RequestError ? error.code : "INTERNAL",
          message: error instanceof RequestError ? error.message : "Room operation failed",
          requestType: isClientMessage(value) ? value.type : undefined,
          requestId: record(value) && typeof value.requestId === "string" && value.requestId.length <= 128 ? value.requestId : undefined,
          trackId: record(value) && typeof value.trackId === "string" && value.trackId.length <= 128 ? value.trackId : undefined,
        };
        send(socket, JSON.stringify(event));
      }
    });
    socket.on("close", () => {
      clearTimeout(deadline);
      alive.delete(socket);
      const peer = peers.get(socket);
      peers.delete(socket);
      if (peer) {
        if (peer.room.kind === "jam" && releaseJamSeats(peer.room, peer.session.user.id) && peer.room.sequencer) {
          broadcast(peer.room, { v, type: "jam:state", state: peer.room.sequencer });
        }
        broadcast(peer.room, { v, type: "presence:state", members: members(peer.room) });
        if (!roomHasPeers(peer.room)) stopJamTimer(peer.room);
      }
    });
  });

  const heartbeat = setInterval(() => {
    for (const socket of ws.clients) {
      if (socket.readyState !== WebSocket.OPEN) continue;
      if (!alive.delete(socket)) socket.terminate();
      else socket.ping();
    }
  }, 30_000);
  heartbeat.unref();

  return {
    http,
    async close() {
      clearInterval(heartbeat);
      for (const timer of jamTimers.values()) clearTimeout(timer);
      jamTimers.clear();
      const closed = new Promise<void>((resolve) => ws.close(() => resolve()));
      for (const socket of ws.clients) socket.terminate();
      await closed;
      if (http.listening) await new Promise<void>((resolve, reject) => http.close((error) => error ? reject(error) : resolve()));
    },
  };
}
