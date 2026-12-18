import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { createClip, createNote, createTrackEffects, type ClientMessage, type ServerMessage } from "@iart/shared";
import { createCollaborationServer } from "../src/server.js";

type Credential = { projectId: string; token: string; user: { id: string }; editorInvite: string; viewerInvite: string };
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
    method: "POST", body: body && JSON.stringify(body),
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
  });
  expect(response.status).toBe(201);
  return await response.json() as Credential;
}

async function connect() {
  const socket = new WebSocket(url.replace("http:", "ws:") + "/ws");
  sockets.push(socket);
  const inbox: ServerMessage[] = [];
  socket.on("message", (data) => inbox.push(JSON.parse(data.toString()) as ServerMessage));
  await once(socket, "open");
  async function receive<K extends ServerMessage["type"]>(type: K, predicate: (event: EventOf<K>) => boolean = () => true) {
    let index = -1;
    await vi.waitFor(() => {
      index = inbox.findIndex((event) => event.type === type && predicate(event as EventOf<K>));
      expect(index, `Waiting for ${type}`).toBeGreaterThanOrEqual(0);
    }, { timeout: 1500, interval: 5 });
    return inbox.splice(index, 1)[0] as EventOf<K>;
  }
  function send(message: ClientMessage) { socket.send(JSON.stringify(message)); }
  async function barrier() {
    send({ v: 1, type: "ping", ts: Date.now() });
    await receive("pong");
  }
  return { socket, inbox, send, receive, barrier };
}

async function join(credential: Credential) {
  const client = await connect();
  client.send({ v: 1, type: "session:join", projectId: credential.projectId, token: credential.token });
  return { ...client, state: await client.receive("session:joined") };
}

async function setup() {
  const aliceTicket = await post("/rooms", { name: "Night session", userName: "Alice" });
  const path = `/rooms/${aliceTicket.projectId}`;
  const bobTicket = await post(`${path}/join`, { invite: aliceTicket.editorInvite, userName: "Bob" });
  const viewerTicket = await post(`${path}/join`, { invite: aliceTicket.viewerInvite, userName: "Viewer" });
  const alice = await join(aliceTicket);
  const bob = await join(bobTicket);
  const viewer = await join(viewerTicket);
  return { alice, bob, viewer, path, aliceTicket, bobTicket };
}

type Client = Awaited<ReturnType<typeof connect>>;

async function addTrack(client: Client, name: string, requestId: string) {
  client.send({ v: 1, type: "track:add", name, requestId });
  return (await client.receive("track:added", (event) => event.requestId === requestId)).track.id;
}

function phrase(pitch: number, start = 0) {
  return { clips: [createClip({ name: "Motif", start: 0, duration: 3840, notes: [createNote({ pitch, start, duration: 240 })] })] };
}

it("binds identity to the issued token and isolates private drafts and rooms", async () => {
  const { alice, bob, viewer, aliceTicket } = await setup();
  const unjoined = await connect();
  const other = await post("/rooms", { name: "Other", userName: "Other owner" });
  unjoined.send({ v: 1, type: "session:join", projectId: other.projectId, token: aliceTicket.token });
  expect((await unjoined.receive("error")).code).toBe("UNAUTHORIZED");
  const otherClient = await join(other);
  const [trackA, trackB] = await Promise.all([addTrack(alice, "Lead", "add-a"), addTrack(bob, "Bass", "add-b")]);
  expect((await viewer.receive("track:added")).track.ownerId).toBeDefined();
  expect(alice.state.ownerId).toBe(aliceTicket.user.id);
  expect(viewer.state.role).toBe("viewer");
  viewer.send({ v: 1, type: "track:add", name: "Blocked", requestId: "read-only" });
  expect((await viewer.receive("error")).code).toBe("FORBIDDEN");
  bob.send({ v: 1, type: "track:commit", trackId: trackA, baseRevision: 0, content: phrase(40) });
  expect((await bob.receive("error")).code).toBe("FORBIDDEN");
  alice.send({ v: 1, type: "track:draft", trackId: trackA, baseRevision: 0, content: phrase(60) });
  await alice.receive("track:draft:saved");
  const duplicate = await join(aliceTicket);
  expect(duplicate.state.drafts.map((draft) => draft.trackId)).toEqual([trackA]);
  await bob.barrier();
  await otherClient.barrier();
  expect(bob.inbox.some((event) => event.type === "track:draft:saved")).toBe(false);
  expect(otherClient.inbox.some((event) => event.type === "track:added")).toBe(false);

  alice.send({ v: 1, type: "track:commit", trackId: trackA, baseRevision: 0, content: phrase(60), requestId: "save-a" });
  bob.send({ v: 1, type: "track:commit", trackId: trackB, baseRevision: 0, content: phrase(48), requestId: "save-b" });
  const observed = await viewer.receive("track:committed", (event) => event.trackId === trackA);
  expect(observed.requestId).toBeUndefined();
  expect(observed.revision).toBe(1);
  expect((await viewer.receive("track:committed", (event) => event.trackId === trackB)).revision).toBe(1);
  duplicate.send({ v: 1, type: "track:commit", trackId: trackA, baseRevision: 0, content: phrase(60), requestId: "save-a" });
  expect((await duplicate.receive("track:committed", (event) => event.requestId === "save-a")).revision).toBe(1);
  duplicate.send({ v: 1, type: "track:commit", trackId: trackA, baseRevision: 0, content: phrase(61), requestId: "stale" });
  expect((await duplicate.receive("error")).code).toBe("REVISION_CONFLICT");
});

it("freezes committed content and keeps each session's playback to itself", async () => {
  const { alice, bob, viewer, aliceTicket, bobTicket } = await setup();
  const started = await addTrack(alice, "Lead", "lead");
  const uncommitted = await addTrack(bob, "Bass", "bass");
  const instrument = { kind: "sampler", preset: "piano" } as const;
  const effects = createTrackEffects({ reverb: { mix: 0.2 } });
  alice.send({ v: 1, type: "track:commit", trackId: started, baseRevision: 0, content: phrase(60), instrument, effects });
  await alice.receive("track:committed");
  bob.send({ v: 1, type: "track:draft", trackId: uncommitted, baseRevision: 0, content: phrase(48) });
  await bob.receive("track:draft:saved");
  alice.send({ v: 1, type: "play:request", startTick: 240, requestId: "play" });
  const { snapshot } = await alice.receive("play:snapshot");
  expect(snapshot.startTick).toBe(240);
  expect(snapshot.tracks.map((track) => track.trackId)).toEqual([started]);
  expect(snapshot.tracks[0]).toMatchObject({ instrument, effects });

  // Playback events are private to the requester (v2.9).
  await viewer.barrier();
  expect(viewer.inbox.some((event) => event.type === "play:snapshot")).toBe(false);

  alice.send({ v: 1, type: "play:pause", snapshotId: snapshot.id, positionTick: 480 });
  expect((await alice.receive("play:state")).state).toBe("paused");
  await viewer.barrier();
  expect(viewer.inbox.some((event) => event.type === "play:state")).toBe(false);

  alice.send({ v: 1, type: "track:commit", trackId: started, baseRevision: 1, content: phrase(62) });
  await alice.receive("track:committed");

  // Bob's reconnect restores his own draft, but not Alice's playback round.
  bob.socket.close();
  await once(bob.socket, "close");
  const restoredBob = (await join(bobTicket)).state;
  expect(restoredBob.playback).toBeNull();
  expect(restoredBob.drafts[0]?.trackId).toBe(uncommitted);
  expect(restoredBob.project.tracks.find((track) => track.id === started)?.revision).toBe(2);

  // Alice's own reconnect restores her paused round.
  const restoredAlice = (await join(aliceTicket)).state;
  expect(restoredAlice.playback).toMatchObject({ state: "paused", positionTick: 480, snapshot });

  alice.send({ v: 1, type: "play:resume", snapshotId: snapshot.id, positionTick: 480 });
  expect((await alice.receive("play:state")).state).toBe("playing");
  await viewer.barrier();
  expect(viewer.inbox.some((event) => event.type === "play:state")).toBe(false);
  alice.send({ v: 1, type: "play:stop", snapshotId: snapshot.id });
  await alice.receive("play:stopped");
  alice.send({ v: 1, type: "play:request" });
  expect((await alice.receive("play:snapshot")).snapshot.tracks[0]?.revision).toBe(2);
});

it("routes valid performer frames to the current snapshot and rejects stale frames", async () => {
  const { alice, bob, viewer, path, aliceTicket } = await setup();
  const phoneTicket = await post(`${path}/performer`, undefined, aliceTicket.token);
  const phone = await join(phoneTicket);
  expect(phone.state.role).toBe("performer");
  expect(phone.state.self.id).toBe(aliceTicket.user.id);
  const lead = await addTrack(alice, "Lead", "lead");
  alice.send({ v: 1, type: "track:commit", trackId: lead, baseRevision: 0, content: phrase(60) });
  await alice.receive("track:committed");
  alice.send({ v: 1, type: "play:request" });
  const { snapshot } = await alice.receive("play:snapshot");
  const frame = { v: 1, type: "live:control", trackId: lead, snapshotId: snapshot.id, seq: 1, pan: -0.5, volume: 0.75 } as const;
  bob.send(frame);
  expect((await bob.receive("error")).code).toBe("FORBIDDEN");
  phone.send({ ...frame, volume: 2 });
  expect((await phone.receive("error")).code).toBe("VALIDATION_FAILED");
  phone.send(frame);
  const first = await alice.receive("live:control");
  expect(first).toMatchObject({ userId: aliceTicket.user.id, snapshotId: snapshot.id, pan: -0.5, volume: 0.75 });
  await viewer.receive("live:control");
  phone.send(frame);
  await phone.barrier();
  await viewer.barrier();
  expect(viewer.inbox.some((event) => event.type === "live:control")).toBe(false);
  alice.send({ v: 1, type: "play:pause", snapshotId: snapshot.id, positionTick: 240 });
  // Pause is private to Alice; the performer session gets nothing for it.
  await alice.receive("play:state");
  phone.send({ ...frame, seq: 2 });
  await phone.barrier();
  await viewer.barrier();
  expect(viewer.inbox.some((event) => event.type === "live:control")).toBe(false);
  alice.send({ v: 1, type: "play:stop", snapshotId: snapshot.id });
  await alice.receive("play:stopped");
  alice.send({ v: 1, type: "play:request" });
  const next = (await alice.receive("play:snapshot")).snapshot;
  phone.send({ ...frame, seq: 3 });
  const reconnected = await join(phoneTicket);
  reconnected.send({ ...frame, snapshotId: next.id });
  const second = await alice.receive("live:control");
  expect(second.snapshotId).toBe(next.id);
  expect(second.sourceId).not.toBe(first.sourceId);
  expect(second.seq).toBe(1);
  expect(reconnected.state.project.tracks.find((track) => track.id === lead)?.mixer.pan).toBe(0);
});

it("validates edits and applies shared mixer and timing changes only with permission", async () => {
  const { alice, bob, viewer } = await setup();
  const trackId = await addTrack(alice, "Lead", "lead");
  alice.send({ v: 1, type: "track:commit", trackId, baseRevision: 0, content: phrase(60, 3), requestId: "bad" });
  expect((await alice.receive("error")).code).toBe("VALIDATION_FAILED");
  bob.send({ v: 1, type: "project:update", bpm: 90 });
  expect((await bob.receive("error")).code).toBe("FORBIDDEN");
  alice.send({ v: 1, type: "project:update", bpm: 90 });
  expect((await viewer.receive("project:updated")).bpm).toBe(90);
  alice.send({ v: 1, type: "project:update", key: { root: 2, mode: "minor" } });
  expect((await viewer.receive("project:updated")).key).toEqual({ root: 2, mode: "minor" });
  alice.send({ v: 1, type: "project:update", key: { root: 9, mode: "chromatic" } as never });
  expect((await alice.receive("error")).code).toBe("VALIDATION_FAILED");
  alice.send({ v: 1, type: "project:update", key: null });
  expect((await viewer.receive("project:updated")).key ?? null).toBeNull();
  alice.send({ v: 1, type: "project:update", rhythm: { style: "house", busy: true, fills: false, swing: 0.1 }, loopBars: 4 });
  const rhythmUpdate = await viewer.receive("project:updated");
  expect(rhythmUpdate.rhythm).toEqual({ style: "house", busy: true, fills: false, swing: 0.1 });
  expect(rhythmUpdate.loopBars).toBe(4);
  alice.send({ v: 1, type: "project:update", rhythm: { style: "pop", busy: false, fills: false, swing: 0.9 } as never });
  expect((await alice.receive("error")).code).toBe("VALIDATION_FAILED");
  alice.send({ v: 1, type: "project:update", loopBars: 5 as never });
  expect((await alice.receive("error")).code).toBe("VALIDATION_FAILED");
  alice.send({ v: 1, type: "track:mix", trackId, mixer: { volume: 0.4, soloed: true } });
  expect((await viewer.receive("track:mixed")).mixer).toMatchObject({ volume: 0.4, soloed: true });
  alice.send({ v: 1, type: "track:remove", trackId });
  expect((await viewer.receive("track:removed")).trackId).toBe(trackId);
});
