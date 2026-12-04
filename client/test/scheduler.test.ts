import {
  commitTrack,
  createClip,
  createNote,
  createProject,
  createPlaybackSnapshot,
  createTrack,
  type PlaybackSnapshot
} from "@iart/shared";
import { describe, expect, it } from "vitest";
import {
  buildPlaybackEvents,
  collectDueEvents
} from "../src/audio/scheduler.js";

function makeSnapshot(): PlaybackSnapshot {
  const trackA = createTrack({
    id: "track_a",
    name: "A",
    ownerId: "user_1",
    content: {
      clips: [
        createClip({
          id: "clip_a",
          name: "A",
          start: 960,
          duration: 1920,
          notes: [
            createNote({ id: "a1", pitch: 60, start: 0, duration: 480 }),
            createNote({ id: "a2", pitch: 64, start: 480, duration: 240 })
          ]
        })
      ]
    }
  });
  const trackB = createTrack({
    id: "track_b",
    name: "B",
    ownerId: "user_1",
    content: {
      clips: [
        createClip({
          id: "clip_b",
          name: "B",
          start: 0,
          duration: 960,
          notes: [createNote({ id: "b1", pitch: 48, start: 0, duration: 960 })]
        })
      ]
    }
  });

  const project = createProject({
    id: "project_1",
    name: "Scheduler",
    tracks: [
      commitTrack(trackA, trackA.content, "user_1", 1),
      commitTrack(trackB, trackB.content, "user_1", 1)
    ]
  });
  return createPlaybackSnapshot(project, "viewer_1", 0, 2);
}

describe("buildPlaybackEvents", () => {
  it("flattens clips to absolute ticks and sorts by start", () => {
    const events = buildPlaybackEvents(makeSnapshot(), 0);
    expect(events.map((event) => [event.trackId, event.startTick, event.pitch])).toEqual([
      ["track_b", 0, 48],
      ["track_a", 960, 60],
      ["track_a", 1440, 64]
    ]);
    expect(events[1]!.durationTick).toBe(480);
  });

  it("trims notes that overlap the seek position", () => {
    const events = buildPlaybackEvents(makeSnapshot(), 1000);
    expect(events[0]).toMatchObject({
      trackId: "track_a",
      pitch: 60,
      startTick: 1000,
      durationTick: 440
    });
  });

  it("drops notes that already finished", () => {
    const events = buildPlaybackEvents(makeSnapshot(), 1440);
    expect(events.map((event) => event.pitch)).toEqual([64]);
    expect(events[0]!.durationTick).toBe(240);
  });

  it("returns an empty list for an empty snapshot", () => {
    const empty = createPlaybackSnapshot(
      createProject({ name: "Empty" }),
      "viewer_1"
    );
    expect(buildPlaybackEvents(empty)).toEqual([]);
  });
});

describe("collectDueEvents", () => {
  const events = buildPlaybackEvents(makeSnapshot(), 0);

  it("advances the cursor only past due events", () => {
    const first = collectDueEvents(events, 0, 0);
    expect(first.due).toHaveLength(1);
    expect(first.cursor).toBe(1);

    const second = collectDueEvents(events, first.cursor, 1200);
    expect(second.due.map((event) => event.pitch)).toEqual([60]);
    expect(second.cursor).toBe(2);
  });

  it("consumes nothing when the window is before the cursor", () => {
    const result = collectDueEvents(events, 2, 500);
    expect(result.due).toEqual([]);
    expect(result.cursor).toBe(2);
  });
});
