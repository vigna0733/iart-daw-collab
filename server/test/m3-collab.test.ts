import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import {
  createClip,
  createNote,
  type ClientMessage,
  type ServerMessage
} from "@iart/shared";
import { createCollaborationServer } from "../src/server.js";

/**
 * M3 collaboration regression (docs/requirements.md):
 * two browsers on one room — commit → read-only → snapshot playback.
 *
 * The browser part (audio, pointer, canvas) cannot run here, so these cases pin
 * the wire behaviour the UI depends on: which notes and strokes travel, what a
 * read-only member sees, which tracks enter a snapshot, stale-base rejection and
 * reconnect recovery.
 */

type Credential = {
  projectId: string;
  token: string;
  user: { id: string };
  editorInvite: string;
  viewerInvite: string;
};
type EventOf<K> = Extract<ServerMessage, { type: K }>;

let app: ReturnType<typeof createCollaborationServer>;
let url: string;
const sockets: WebSocket[] = [];

beforeEach(async () => {
  app = createCollaborationServer();
  app.http.listen(0, "127.0.0.1");
  await once(app.http, "listening");
  url = `http://127.0.0.1:${(app.http.address() as AddressInfo).port}`;
});

afterEach(async () => {
  for (const socket of sockets.splice(0)) socket.terminate();
  await app.close();
});

async function post(path: string, body?: object, token?: string): Promise<Credential> {
  const response = await fetch(url + path, {
    method: "POST",
    body: body && JSON.stringify(body),
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {})
    }
  });
  expect(response.status).toBe(201);
  return (await response.json()) as Credential;
}

async function connect() {
  const socket = new WebSocket(url.replace("http:", "ws:") + "/ws");
  sockets.push(socket);
  const inbox: ServerMessage[] = [];
  socket.on("message", (data) => inbox.push(JSON.parse(data.toString()) as ServerMessage));
  await once(socket, "open");

  async function receive<K extends ServerMessage["type"]>(
    type: K,
    predicate: (event: EventOf<K>) => boolean = () => true
  ) {
    let index = -1;
    await vi.waitFor(() => {
      index = inbox.findIndex(
        (event) => event.type === type && predicate(event as EventOf<K>)
      );
      expect(index, `Waiting for ${type}`).toBeGreaterThanOrEqual(0);
    }, { timeout: 1500, interval: 5 });
    return inbox.splice(index, 1)[0] as EventOf<K>;
  }

  function send(message: ClientMessage) {
    socket.send(JSON.stringify(message));
  }

  async function barrier() {
    send({ v: 1, type: "ping", ts: Date.now() });
    await receive("pong");
  }

  return { socket, inbox, send, receive, barrier };
}

type Client = Awaited<ReturnType<typeof connect>>;

async function join(credential: Credential) {
  const client = await connect();
  client.send({
    v: 1,
    type: "session:join",
    projectId: credential.projectId,
    token: credential.token
  });
  return { ...client, state: await client.receive("session:joined") };
}

async function setup() {
  const ownerTicket = await post("/rooms", { name: "M3 room", userName: "Owner" });
  const path = `/rooms/${ownerTicket.projectId}`;
  const editorTicket = await post(`${path}/join`, {
    invite: ownerTicket.editorInvite,
    userName: "Editor"
  });
  const viewerTicket = await post(`${path}/join`, {
    invite: ownerTicket.viewerInvite,
    userName: "Viewer"
  });
  const owner = await join(ownerTicket);
  const editor = await join(editorTicket);
  const viewer = await join(viewerTicket);
  return { owner, editor, viewer, path, ownerTicket, editorTicket, viewerTicket };
}

async function addTrack(client: Client, name: string, requestId: string) {
  client.send({ v: 1, type: "track:add", name, requestId });
  return (await client.receive("track:added", (event) => event.requestId === requestId)).track.id;
}

/** One clip with notes plus a stored stroke, i.e. what the draw board writes. */
function drawClip(pitch: number, start = 0) {
  return {
    clips: [
      createClip({
        name: "Sketch",
        start: 0,
        duration: 3840,
        notes: [createNote({ pitch, start, duration: 480 })],
        strokes: [
          {
            id: "stroke-1",
            tool: "free" as const,
            points: [
              { tick: 0, pitch: 59.5 },
              { tick: 480, pitch: pitch + 0.5 }
            ]
          }
        ]
      })
    ]
  };
}

it("lets read-only members start and control their own playback", async () => {
  const { owner, viewer } = await setup();
  const lead = await addTrack(owner, "Lead", "lead");
  owner.send({ v: 1, type: "track:commit", trackId: lead, baseRevision: 0, content: drawClip(60) });
  await owner.receive("track:committed", (event) => event.trackId === lead);

  viewer.send({ v: 1, type: "play:request", startTick: 0, requestId: "v-play" });
  const { snapshot } = await viewer.receive("play:snapshot", (event) => event.requestId === "v-play");
  expect(snapshot.tracks[0]?.trackId).toBe(lead);

  // Listening does not grant sensor control or editing.
  viewer.send({ v: 1, type: "live:control", trackId: lead, snapshotId: snapshot.id, seq: 1, pan: 0.2 });
  expect((await viewer.receive("error")).code).toBe("FORBIDDEN");
  viewer.send({ v: 1, type: "track:add", name: "Blocked", requestId: "ro" });
  expect((await viewer.receive("error")).code).toBe("FORBIDDEN");

  viewer.send({ v: 1, type: "play:pause", snapshotId: snapshot.id, positionTick: 240 });
  expect((await viewer.receive("play:state")).state).toBe("paused");
  viewer.send({ v: 1, type: "play:resume", snapshotId: snapshot.id, positionTick: 240 });
  expect((await viewer.receive("play:state")).state).toBe("playing");
  viewer.send({ v: 1, type: "play:stop", snapshotId: snapshot.id });
  await viewer.receive("play:stopped");
});

it("gives new rooms a consonant default key that the owner can change", async () => {
  const { owner, viewer } = await setup();
  expect(owner.state.project.key).toEqual({ root: 0, mode: "pentatonic" });
  expect(viewer.state.project.key).toEqual({ root: 0, mode: "pentatonic" });

  owner.send({ v: 1, type: "project:update", key: { root: 2, mode: "dorian" } });
  expect((await viewer.receive("project:updated")).key).toEqual({ root: 2, mode: "dorian" });

  owner.send({ v: 1, type: "project:update", key: null });
  expect((await viewer.receive("project:updated")).key ?? null).toBeNull();
});

it("gives new rooms a light pop beat and lets the owner change rhythm and loop", async () => {
  const { owner, viewer } = await setup();
  expect(owner.state.project.rhythm).toEqual({ style: "pop", busy: false, fills: true, swing: 0 });
  expect(owner.state.project.loopBars).toBeUndefined();

  owner.send({
    v: 1,
    type: "project:update",
    rhythm: { style: "lofi", busy: true, fills: false, swing: 0.35 },
    loopBars: 8
  });
  const updated = await viewer.receive("project:updated");
  expect(updated.rhythm).toEqual({ style: "lofi", busy: true, fills: false, swing: 0.35 });
  expect(updated.loopBars).toBe(8);

  // Invalid rhythm / loop values are rejected and change nothing.
  owner.send({ v: 1, type: "project:update", rhythm: { style: "pop", busy: false, fills: false, swing: 0.9 } as never });
  expect((await owner.receive("error")).code).toBe("VALIDATION_FAILED");
  owner.send({ v: 1, type: "project:update", loopBars: 6 as never });
  expect((await owner.receive("error")).code).toBe("VALIDATION_FAILED");

  owner.send({ v: 1, type: "project:update", rhythm: null, loopBars: null });
  const cleared = await viewer.receive("project:updated");
  expect(cleared.rhythm ?? null).toBeNull();
  expect(cleared.loopBars ?? null).toBeNull();
});

it("shares committed notes and strokes with read-only members", async () => {
  const { owner, viewer, ownerTicket, path } = await setup();
  const trackId = await addTrack(owner, "Lead", "lead");
  const content = drawClip(60);

  owner.send({ v: 1, type: "track:commit", trackId, baseRevision: 0, content, requestId: "c1" });
  const committed = await owner.receive("track:committed", (event) => event.requestId === "c1");
  expect(committed.revision).toBe(1);
  expect(committed.content.clips[0]?.strokes?.[0]?.points).toHaveLength(2);

  // The already-connected read-only member sees the same notes and strokes.
  const observed = await viewer.receive("track:committed", (event) => event.trackId === trackId);
  expect(observed.content.clips[0]?.notes[0]?.pitch).toBe(60);
  expect(observed.content.clips[0]?.strokes?.[0]?.points[1]).toEqual({
    tick: 480,
    pitch: 60.5
  });

  // A member joining later gets them in the session state.
  const lateTicket = await post(`${path}/join`, {
    invite: ownerTicket.viewerInvite,
    userName: "Late viewer"
  });
  const late = await join(lateTicket);
  const lateTrack = late.state.project.tracks.find((track) => track.id === trackId);
  expect(lateTrack?.revision).toBe(1);
  expect(lateTrack?.content.clips[0]?.strokes?.[0]?.id).toBe("stroke-1");
  expect(late.state.drafts).toEqual([]);
});

it("keeps drafts and uncommitted tracks out of the snapshot", async () => {
  const { owner, viewer, path, ownerTicket } = await setup();
  const lead = await addTrack(owner, "Lead", "lead");
  const draftOnly = await addTrack(owner, "Draft", "draft");

  owner.send({ v: 1, type: "track:commit", trackId: lead, baseRevision: 0, content: drawClip(64) });
  await owner.receive("track:committed", (event) => event.trackId === lead);
  owner.send({ v: 1, type: "track:draft", trackId: draftOnly, baseRevision: 0, content: drawClip(72) });
  await owner.receive("track:draft:saved", (event) => event.draft.trackId === draftOnly);

  owner.send({ v: 1, type: "play:request", startTick: 0, requestId: "play" });
  const { snapshot } = await owner.receive("play:snapshot", (event) => event.requestId === "play");
  expect(snapshot.tracks.map((track) => track.trackId)).toEqual([lead]);

  // The round is private to its requester (v2.9): the viewer hears nothing.
  await viewer.barrier();
  expect(viewer.inbox.some((event) => event.type === "play:snapshot")).toBe(false);

  // A member joining now knows the draft track exists, but not its content, and
  // cannot see somebody else's draft.
  const lateTicket = await post(`${path}/join`, {
    invite: ownerTicket.viewerInvite,
    userName: "Late viewer"
  });
  const late = await join(lateTicket);
  const seen = late.state.project.tracks.find((track) => track.id === draftOnly);
  expect(seen?.revision).toBe(0);
  expect(seen?.content.clips).toEqual([]);
  expect(late.state.drafts).toEqual([]);

  owner.send({ v: 1, type: "track:commit", trackId: draftOnly, baseRevision: 0, content: drawClip(72) });
  await owner.receive("track:committed", (event) => event.trackId === draftOnly);
  owner.send({ v: 1, type: "play:request", requestId: "play-2" });
  const next = await owner.receive("play:snapshot", (event) => event.requestId === "play-2");
  expect(next.snapshot.tracks.map((track) => track.trackId).sort()).toEqual([lead, draftOnly].sort());
});

it("rejects a stale base revision instead of overwriting silently", async () => {
  const { editor, viewer, path, ownerTicket } = await setup();
  const trackId = await addTrack(editor, "Bass", "bass");

  editor.send({ v: 1, type: "track:commit", trackId, baseRevision: 0, content: drawClip(40) });
  expect((await editor.receive("track:committed")).revision).toBe(1);
  const first = await viewer.receive("track:committed", (event) => event.trackId === trackId);
  expect(first.content.clips[0]?.notes[0]?.pitch).toBe(40);

  editor.send({ v: 1, type: "track:commit", trackId, baseRevision: 0, content: drawClip(41) });
  const error = await editor.receive("error");
  expect(error.code).toBe("REVISION_CONFLICT");

  // Nothing was overwritten: a fresh session still sees revision 1 with pitch 40.
  const lateTicket = await post(`${path}/join`, {
    invite: ownerTicket.viewerInvite,
    userName: "Late viewer"
  });
  const late = await join(lateTicket);
  const committed = late.state.project.tracks.find((track) => track.id === trackId);
  expect(committed?.revision).toBe(1);
  expect(committed?.content.clips[0]?.notes[0]?.pitch).toBe(40);
});

it("keeps each member's playback independent", async () => {
  const { owner, editor, viewer, ownerTicket, editorTicket } = await setup();
  const lead = await addTrack(owner, "Lead", "lead");
  owner.send({ v: 1, type: "track:commit", trackId: lead, baseRevision: 0, content: drawClip(64) });
  await owner.receive("track:committed", (event) => event.trackId === lead);

  // Both editors start their own round; neither is blocked by the other.
  owner.send({ v: 1, type: "play:request", startTick: 0, requestId: "o-play" });
  const ownerRound = await owner.receive("play:snapshot", (event) => event.requestId === "o-play");
  editor.send({ v: 1, type: "play:request", startTick: 0, requestId: "e-play" });
  const editorRound = await editor.receive("play:snapshot", (event) => event.requestId === "e-play");
  expect(editorRound.snapshot.id).not.toBe(ownerRound.snapshot.id);

  // Owner pauses and stops; the editor's round and the viewer see nothing.
  owner.send({ v: 1, type: "play:pause", snapshotId: ownerRound.snapshot.id, positionTick: 240 });
  expect((await owner.receive("play:state")).state).toBe("paused");
  owner.send({ v: 1, type: "play:stop", snapshotId: ownerRound.snapshot.id });
  await owner.receive("play:stopped");
  await editor.barrier();
  await viewer.barrier();
  expect(editor.inbox.some((event) => event.type === "play:state" || event.type === "play:stopped")).toBe(false);
  expect(viewer.inbox.some((event) => event.type.startsWith("play:"))).toBe(false);

  // The editor's own round is still alive and controllable.
  editor.send({ v: 1, type: "play:pause", snapshotId: editorRound.snapshot.id, positionTick: 240 });
  expect((await editor.receive("play:state")).state).toBe("paused");

  // Reconnect restores only the caller's own round.
  const editorAgain = await join(editorTicket);
  expect(editorAgain.state.playback).toMatchObject({ snapshot: { id: editorRound.snapshot.id } });
  const ownerAgain = await join(ownerTicket);
  expect(ownerAgain.state.playback).toBeNull();
});

it("restores project, own draft and the playing round after a reconnect", async () => {
  const { owner, editorTicket, ownerTicket } = await setup();
  const trackId = await addTrack(owner, "Lead", "lead");
  const draftTrack = await addTrack(owner, "Draft", "draft");

  owner.send({ v: 1, type: "track:commit", trackId, baseRevision: 0, content: drawClip(60) });
  await owner.receive("track:committed", (event) => event.trackId === trackId);
  owner.send({ v: 1, type: "track:draft", trackId: draftTrack, baseRevision: 0, content: drawClip(67) });
  await owner.receive("track:draft:saved");
  owner.send({ v: 1, type: "play:request", startTick: 0, requestId: "play" });
  const { snapshot } = await owner.receive("play:snapshot", (event) => event.requestId === "play");

  owner.socket.close();
  await once(owner.socket, "close");

  const restored = await join(ownerTicket);
  expect(restored.state.project.tracks.find((track) => track.id === trackId)?.revision).toBe(1);
  expect(restored.state.drafts.map((draft) => draft.trackId)).toEqual([draftTrack]);
  expect(restored.state.playback).toMatchObject({
    state: "playing",
    positionTick: snapshot.startTick,
    snapshot: { id: snapshot.id }
  });

  // An unrelated editor keeps working after the owner's reconnect.
  const editor = await join(editorTicket);
  expect(editor.state.role).toBe("editor");
});
