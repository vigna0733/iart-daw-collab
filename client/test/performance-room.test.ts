import { expect, it, vi } from "vitest";
import { createProject, createTrack, commitTrack, createPlaybackSnapshot, PROTOCOL_VERSION as v } from "@iart/shared";
import { WebSocketRoomGateway } from "../src/features/arrangement/websocket-room";

it("sends live frames only for owned tracks in the currently playing round", () => {
  const user = { id: "owner", name: "Player" };
  const tracks = ["owner", "other"].map(ownerId => {
    const track = createTrack({ name: ownerId, ownerId, id: ownerId });
    return commitTrack(track, track.content, ownerId);
  });
  const project = createProject({ name: "Room", tracks });
  const snapshot = createPlaybackSnapshot(project, user.id);
  const sent: string[] = [];
  class Socket extends EventTarget {
    static OPEN = 1;
    readyState = 1;
    bufferedAmount = 0;
    send(data: string) { sent.push(data); }
    close() {}
    receive(message: object) {
      this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify({ v, ...message }) }));
    }
  }
  const socket = new Socket();
  vi.stubGlobal("window", { location: { href: "https://localhost/" }, setTimeout, clearTimeout });
  vi.stubGlobal("WebSocket", class extends Socket { constructor() { super(); return socket; } });
  const room = new WebSocketRoomGateway({ projectId: project.id, user, role: "editor", token: "test" });
  const mix = { volume: 0.5, pan: -0.1 };
  try {
    room.open();
    socket.receive({ type: "session:joined", project, members: [], drafts: [], playback: null });
    room.sendLive(snapshot.id, user.id, mix);
    socket.receive({ type: "play:snapshot", snapshot });
    room.sendLive("old", user.id, mix);
    room.sendLive(snapshot.id, "other", mix);
    room.sendLive(snapshot.id, user.id, mix);
    room.sendLive(snapshot.id, user.id, mix);
    socket.receive({ type: "play:state", snapshotId: snapshot.id, state: "paused", positionTick: 0 });
    room.sendLive(snapshot.id, user.id, mix);
    expect(sent.map(data => JSON.parse(data))).toMatchObject([1, 2].map(seq => ({
      v, type: "live:control", seq, snapshotId: snapshot.id, trackId: user.id, ...mix
    })));
  } finally {
    room.close();
    vi.unstubAllGlobals();
  }
});
