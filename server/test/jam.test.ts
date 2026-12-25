import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import {
  SEQUENCER_OCTAVES,
  currentJamRoot,
  sequencerScaleNotes,
  type ClientMessage,
  type SequencerState,
  type ServerMessage
} from "@iart/shared";
import { createCollaborationServer } from "../src/server.js";

type Ticket = {
  projectId: string;
  token: string;
  user: { id: string; name: string };
  role: string;
  editorInvite?: string;
  viewerInvite?: string;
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

async function post(path: string, body?: object): Promise<Ticket> {
  const response = await fetch(url + path, {
    method: "POST",
    body: body && JSON.stringify(body),
    headers: { "content-type": "application/json" }
  });
  expect(response.status).toBe(201);
  return (await response.json()) as Ticket;
}

async function connect() {
  const socket = new WebSocket(url.replace("http:", "ws:") + "/ws");
  sockets.push(socket);
  const inbox: ServerMessage[] = [];
  socket.on("message", (data) => inbox.push(JSON.parse(data.toString()) as ServerMessage));
  await once(socket, "open");
  async function receive<K extends ServerMessage["type"]>(
    type: K,
    predicate: (event: EventOf<K>) => boolean = () => true,
    timeout = 1500
  ) {
    let index = -1;
    await vi.waitFor(
      () => {
        index = inbox.findIndex(
          (event) => event.type === type && predicate(event as EventOf<K>)
        );
        expect(index, `Waiting for ${type}`).toBeGreaterThanOrEqual(0);
      },
      { timeout, interval: 10 }
    );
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

async function join(ticket: Ticket) {
  const client = await connect();
  client.send({
    v: 1,
    type: "session:join",
    projectId: ticket.projectId,
    token: ticket.token
  });
  return { ...client, state: await client.receive("session:joined") };
}

async function setupJam() {
  const aliceTicket = await post("/rooms", {
    name: "Live Jam",
    userName: "Alice",
    kind: "jam"
  });
  const path = `/rooms/${aliceTicket.projectId}`;
  const bobTicket = await post(`${path}/join`, {
    invite: aliceTicket.editorInvite,
    userName: "Bob"
  });
  const viewerTicket = await post(`${path}/join`, {
    invite: aliceTicket.viewerInvite,
    userName: "Viewer"
  });
  const alice = await join(aliceTicket);
  const bob = await join(bobTicket);
  const viewer = await join(viewerTicket);
  return { alice, bob, viewer, path, aliceTicket, bobTicket };
}

function stateLanes(state: SequencerState, track: keyof SequencerState["seats"]) {
  return state.seats[track];
}

it("creates jam rooms that are already playing with the Velvet Dusk preset, while DAW rooms stay unchanged", async () => {
  const { alice } = await setupJam();
  expect(alice.state.roomKind).toBe("jam");
  expect(alice.state.sequencer).toBeTruthy();
  const state = alice.state.sequencer as SequencerState;
  expect(state.patterns.melody).toHaveLength(16);
  expect(state.patterns.kick).toHaveLength(16);
  expect(Object.values(state.seats).every((seat) => seat === null)).toBe(true);
  expect(state.bpm).toBe(84);
  expect(state.instruments).toEqual({
    melody: "RHODES",
    chords: "PAD",
    bass: "ELECTRIC"
  });

  const dawTicket = await post("/rooms", { name: "Old workbench", userName: "Dave" });
  const dave = await join(dawTicket);
  expect(dave.state.roomKind).toBe("daw");
  expect(dave.state.sequencer ?? null).toBeNull();
});

it("can create a jam room with a selected factory preset or opt into random generation", async () => {
  const trapTicket = await post("/rooms", {
    name: "Chrome Room",
    userName: "Mina",
    kind: "jam",
    preset: "midnight-chrome"
  });
  const trap = await join(trapTicket);
  expect(trap.state.sequencer).toMatchObject({
    name: "Chrome Room",
    bpm: 140,
    key: 0,
    scale: "aeolian",
    instruments: { melody: "BELLS", chords: "CHOIR", bass: "SUB" }
  });

  const drillTicket = await post("/rooms", {
    name: "Cobalt Room",
    userName: "Otis",
    kind: "jam",
    preset: "cobalt-drill"
  });
  const drill = await join(drillTicket);
  expect(drill.state.sequencer).toMatchObject({
    name: "Cobalt Room",
    bpm: 128,
    key: 2,
    scale: "phrygian",
    instruments: { melody: "KALIMBA", chords: "SWPAD", bass: "FRETLESS" }
  });

  const randomTicket = await post("/rooms", {
    name: "Random Room",
    userName: "Nora",
    kind: "jam",
    preset: "random"
  });
  const randomRoom = await join(randomTicket);
  expect(randomRoom.state.sequencer?.bpm).toBe(78);

  const rejected = await fetch(url + "/rooms", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      name: "Bad Room",
      userName: "Owen",
      kind: "jam",
      preset: "unknown-preset"
    })
  });
  expect(rejected.status).toBe(400);
});

it("lets members join and leave lanes, with one controller per lane and no viewer control", async () => {
  const { alice, bob, viewer } = await setupJam();

  bob.send({ v: 1, type: "jam:join", track: "melody", requestId: "b-join" });
  const joined = await bob.receive("jam:state", (event) => event.requestId === "b-join");
  expect(stateLanes(joined.state, "melody")).toBe(bob.state.self.id);
  // Everyone else sees the seat change, without the requestId.
  const broadcast = await alice.receive("jam:state");
  expect(broadcast.requestId).toBeUndefined();
  expect(stateLanes(broadcast.state, "melody")).toBe(bob.state.self.id);
  await viewer.receive("jam:state");

  alice.send({ v: 1, type: "jam:join", track: "melody", requestId: "a-join" });
  const denied = await alice.receive("error");
  expect(denied.code).toBe("FORBIDDEN");
  expect(denied.requestId).toBe("a-join");

  viewer.send({ v: 1, type: "jam:join", track: "bass", requestId: "v-join" });
  expect((await viewer.receive("error")).code).toBe("FORBIDDEN");

  alice.send({ v: 1, type: "jam:join", track: "chords", requestId: "a-chords" });
  const chords = await alice.receive("jam:state", (event) => event.requestId === "a-chords");
  expect(stateLanes(chords.state, "chords")).toBe(alice.state.self.id);
  await bob.receive("jam:state");
  await viewer.receive("jam:state");

  bob.send({ v: 1, type: "jam:leave", track: "melody", requestId: "b-leave" });
  const left = await bob.receive("jam:state", (event) => event.requestId === "b-leave");
  expect(stateLanes(left.state, "melody")).toBeNull();
  await alice.receive("jam:state");
  await viewer.receive("jam:state");
  expect(left.state.revision).toBeGreaterThan(chords.state.revision);
});

it("only the seat holder (or host, for mute) can edit a lane", async () => {
  const { alice, bob } = await setupJam();
  bob.send({ v: 1, type: "jam:join", track: "bass", requestId: "join-bass" });
  const joined = await bob.receive("jam:state", (event) => event.requestId === "join-bass");
  await alice.receive("jam:state");

  const steps = joined.state.patterns.bass.map((step, index) =>
    index === 0 ? { active: true, notes: [38], vel: 0.8 } : { ...step, active: false, notes: [] }
  );
  bob.send({ v: 1, type: "jam:track", track: "bass", patch: { steps, level: 0.6, instrument: "MOOG" }, requestId: "edit-bass" });
  const edited = await bob.receive("jam:state", (event) => event.requestId === "edit-bass");
  expect(edited.state.patterns.bass).toEqual(steps);
  expect(edited.state.tracks.bass.level).toBe(0.6);
  expect(edited.state.instruments.bass).toBe("MOOG");
  await alice.receive("jam:state");

  // Host can mute a lane from the console but cannot rewrite someone else's lane.
  alice.send({ v: 1, type: "jam:track", track: "bass", patch: { muted: true }, requestId: "host-mute" });
  const muted = await alice.receive("jam:state", (event) => event.requestId === "host-mute");
  expect(muted.state.tracks.bass.muted).toBe(true);
  await bob.receive("jam:state");

  alice.send({ v: 1, type: "jam:track", track: "bass", patch: { level: 0.1 }, requestId: "host-edit" });
  expect((await alice.receive("error")).code).toBe("FORBIDDEN");

  bob.send({ v: 1, type: "jam:track", track: "bass", patch: { level: 5 }, requestId: "bad-level" });
  expect((await bob.receive("error")).code).toBe("VALIDATION_FAILED");

  bob.send({ v: 1, type: "jam:track", track: "kick", patch: { instrument: "PAD" }, requestId: "bad-drum" });
  expect((await bob.receive("error")).code).toBe("FORBIDDEN");

  // Once seated, the holder can toggle drum steps too.
  bob.send({ v: 1, type: "jam:join", track: "kick", requestId: "join-kick" });
  const kickSeat = await bob.receive("jam:state", (event) => event.requestId === "join-kick");
  await alice.receive("jam:state");
  const kickSteps = kickSeat.state.patterns.kick.map((step, index) => ({
    ...step,
    active: index === 0
  }));
  bob.send({ v: 1, type: "jam:track", track: "kick", patch: { steps: kickSteps }, requestId: "edit-kick" });
  const kickEdited = await bob.receive("jam:state", (event) => event.requestId === "edit-kick");
  expect(kickEdited.state.patterns.kick[0]?.active).toBe(true);
  await alice.receive("jam:state");
});

it("reserves global controls for the room owner and lets owners randomize auto lanes", async () => {
  const { alice, bob, viewer } = await setupJam();
  alice.send({
    v: 1,
    type: "jam:global",
    patch: { bpm: 96, key: 2, scale: "phrygian", fx: { lofi: 0.4 }, drift: { patternBars: 4 } },
    requestId: "global"
  });
  const changed = await alice.receive("jam:state", (event) => event.requestId === "global");
  expect(changed.state.bpm).toBe(96);
  expect(changed.state.key).toBe(2);
  expect(changed.state.scale).toBe("phrygian");
  expect(changed.state.fx.lofi).toBe(0.4);
  expect(changed.state.drift.patternBars).toBe(4);
  await bob.receive("jam:state");
  await viewer.receive("jam:state");

  bob.send({ v: 1, type: "jam:global", patch: { bpm: 120 }, requestId: "bob-global" });
  expect((await bob.receive("error")).code).toBe("FORBIDDEN");
  viewer.send({ v: 1, type: "jam:global", patch: { bpm: 120 }, requestId: "viewer-global" });
  expect((await viewer.receive("error")).code).toBe("FORBIDDEN");

  // Bob claims melody; host RANDOM (auto) must leave the claimed lane alone.
  bob.send({ v: 1, type: "jam:join", track: "melody", requestId: "bob-melody" });
  const beforeRandom = (await bob.receive("jam:state", (event) => event.requestId === "bob-melody")).state;
  await alice.receive("jam:state");
  await viewer.receive("jam:state");
  alice.send({ v: 1, type: "jam:randomize", scope: "auto", requestId: "rand-auto" });
  const randomized = await alice.receive("jam:state", (event) => event.requestId === "rand-auto");
  expect(randomized.state.patterns.melody).toEqual(beforeRandom.patterns.melody);
  expect(randomized.state.patterns.chords).not.toEqual(beforeRandom.patterns.chords);
  await bob.receive("jam:state");
  await viewer.receive("jam:state");

  bob.send({ v: 1, type: "jam:randomize", scope: "auto", requestId: "bob-rand" });
  expect((await bob.receive("error")).code).toBe("FORBIDDEN");

  // A seat holder may regenerate their own lane.
  bob.send({ v: 1, type: "jam:randomize", scope: "melody", requestId: "bob-rand-melody" });
  const own = await bob.receive("jam:state", (event) => event.requestId === "bob-rand-melody");
  expect(own.state.patterns.melody).not.toEqual(beforeRandom.patterns.melody);
  await alice.receive("jam:state");
  await viewer.receive("jam:state");
});

it("auto-evolves unclaimed lanes on the bar clock and repairs claimed lanes' out-of-mode notes", async () => {
  const { alice, bob } = await setupJam();
  bob.send({ v: 1, type: "jam:join", track: "melody", requestId: "bob-melody" });
  const joined = await bob.receive("jam:state", (event) => event.requestId === "bob-melody");
  await alice.receive("jam:state");
  const melody = joined.state.patterns.melody;

  alice.send({
    v: 1,
    type: "jam:global",
    patch: { bpm: 160, drift: { patternBars: 1, harmonicBars: 1 } },
    requestId: "fast-drift"
  });
  const patched = await alice.receive("jam:state", (event) => event.requestId === "fast-drift");
  expect(patched.state.bpm).toBe(160);
  await bob.receive("jam:state");

  // bpm 160 => one bar = 1.5 s; the server broadcasts when the drift fires.
  const auto = await alice.receive(
    "jam:state",
    (event) => !event.requestId && event.state.bar >= patched.state.bar + 1,
    5000
  );
  // v3.3: the claimed melody keeps its rhythm/velocity and in-mode notes, but
  // any note outside the new mode/octave pool is replaced with mode notes.
  const root = currentJamRoot(auto.state);
  const pool = new Set(sequencerScaleNotes(root, auto.state.scale, SEQUENCER_OCTAVES.melody));
  for (const [index, step] of auto.state.patterns.melody.entries()) {
    const before = melody[index]!;
    expect(step.active).toBe(before.active);
    expect(step.vel).toBe(before.vel);
    for (const note of step.notes) {
      expect(pool.has(note), `melody step ${index} note ${note}`).toBe(true);
    }
  }
  expect(auto.state.patterns.chords).not.toEqual(patched.state.patterns.chords);
  expect(auto.state.drift.harmonicPosition).toBe(
    (patched.state.drift.harmonicPosition + 1) % 2
  );
  expect(auto.state.revision).toBeGreaterThan(patched.state.revision);
});

it("releases seats when a member disconnects so their lanes go back to auto", async () => {
  const { alice, bob } = await setupJam();
  bob.send({ v: 1, type: "jam:join", track: "chords", requestId: "bob-chords" });
  await bob.receive("jam:state", (event) => event.requestId === "bob-chords");
  await alice.receive("jam:state");
  bob.socket.close();
  const released = await alice.receive("jam:state", (event) => event.state.seats.chords === null);
  expect(released.state.seats.chords).toBeNull();
  expect(released.requestId).toBeUndefined();
});
