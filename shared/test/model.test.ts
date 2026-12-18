import { describe, expect, it } from "vitest";
import {
  cloneContent,
  commitTrack,
  createClip,
  createId,
  createNote,
  createPlaybackSnapshot,
  createProject,
  createTrack,
  createTrackDraft,
  isCommitted,
  projectEndTick,
  snapshotEndTick,
  type TrackContent
} from "../src/model.js";

function trackWithNote(pitch = 60): ReturnType<typeof createTrack> {
  const note = createNote({
    id: "note_1",
    pitch,
    start: 0,
    duration: 240
  });
  const clip = createClip({
    id: "clip_1",
    name: "Lead",
    start: 0,
    duration: 1920,
    notes: [note]
  });
  return createTrack({
    id: "track_1",
    name: "Lead",
    ownerId: "user_1",
    content: { clips: [clip] }
  });
}

describe("factories", () => {
  it("creates a project with musical defaults", () => {
    const project = createProject({ name: "Untitled", now: 123 });
    expect(project.bpm).toBe(120);
    expect(project.grid).toBe(16);
    expect(project.ppq).toBe(960);
    expect(project.timeSignature).toEqual({ numerator: 4, denominator: 4 });
    expect(project.createdAt).toBe(123);
    expect(project.tracks).toEqual([]);
  });

  it("keeps an optional project key", () => {
    const keyed = createProject({
      name: "Blues",
      key: { root: 5, mode: "blues" },
      now: 1
    });
    expect(keyed.key).toEqual({ root: 5, mode: "blues" });
    expect(createProject({ name: "Free", now: 1 }).key).toBeUndefined();
  });

  it("clones clip strokes instead of sharing them", () => {
    const strokes = [
      { id: "s1", tool: "free" as const, points: [{ tick: 0, pitch: 60 }] }
    ];
    const clip = createClip({ name: "C", start: 0, duration: 1920, strokes });
    strokes[0]!.points[0]!.pitch = 72;
    expect(clip.strokes?.[0]?.points[0]?.pitch).toBe(60);

    const copy = cloneContent({ clips: [clip] });
    copy.clips[0]!.strokes![0]!.points[0]!.pitch = 48;
    expect(clip.strokes?.[0]?.points[0]?.pitch).toBe(60);
  });

  it("creates never-committed tracks", () => {
    const track = createTrack({ name: "Bass", ownerId: "user_1" });
    expect(track.revision).toBe(0);
    expect(track.committedAt).toBeNull();
    expect(isCommitted(track)).toBe(false);
    expect(track.instrument.kind).toBe("synth");
    expect(track.mixer.volume).toBe(0.8);
    expect(track.effects).toEqual({
      chorus: { mix: 0 },
      delay: { time: 0.28, feedback: 0.25, mix: 0 },
      reverb: { mix: 0 }
    });
  });

  it("creates unique ids", () => {
    const ids = new Set(Array.from({ length: 100 }, () => createId("test")));
    expect(ids.size).toBe(100);
  });
});

describe("commitTrack", () => {
  it("increments the revision and snapshots the content", () => {
    const track = trackWithNote();
    const content: TrackContent = track.content;
    const committed = commitTrack(track, content, "user_1", 5000);

    expect(committed.revision).toBe(1);
    expect(committed.committedAt).toBe(5000);
    expect(committed.committedBy).toBe("user_1");
    expect(isCommitted(committed)).toBe(true);
    expect(track.revision).toBe(0);

    content.clips[0]!.notes[0]!.pitch = 30;
    expect(committed.content.clips[0]!.notes[0]!.pitch).toBe(60);
  });

  it("derives drafts from the committed revision", () => {
    const committed = commitTrack(trackWithNote(), trackWithNote().content, "user_1");
    const draft = createTrackDraft(committed, undefined, 6000);
    expect(draft.baseRevision).toBe(1);
    expect(draft.ownerId).toBe("user_1");
    expect(draft.updatedAt).toBe(6000);
    expect(draft.content).not.toBe(committed.content);
  });

  it("can commit an instrument change together with content", () => {
    const track = trackWithNote();
    const committed = commitTrack(
      track,
      track.content,
      "user_1",
      7000,
      { kind: "sampler", preset: "piano" }
    );
    expect(committed.instrument).toEqual({
      kind: "sampler",
      preset: "piano"
    });
    expect(committed.revision).toBe(1);
    expect(track.instrument.kind).toBe("synth");
  });

  it("can commit an effects change", () => {
    const track = trackWithNote();
    const committed = commitTrack(
      track,
      track.content,
      "user_1",
      8000,
      track.instrument,
      {
        chorus: { mix: 0.2 },
        delay: { time: 0.3, feedback: 0.4, mix: 0.15 },
        reverb: { mix: 0.25 }
      }
    );
    expect(committed.effects.reverb.mix).toBe(0.25);
    expect(committed.revision).toBe(1);
    expect(track.effects.reverb.mix).toBe(0);
  });
});

describe("playback snapshots", () => {
  it("only contains committed tracks", () => {
    const committed = commitTrack(
      trackWithNote(),
      trackWithNote().content,
      "user_1",
      100
    );
    const draft = createTrack({ id: "track_2", name: "Draft", ownerId: "user_2" });
    const project = createProject({
      id: "project_1",
      name: "Demo",
      tracks: [committed, draft],
      now: 100
    });

    const snapshot = createPlaybackSnapshot(project, "viewer_1", 0, 200);
    expect(snapshot.tracks.map((track) => track.trackId)).toEqual(["track_1"]);
    expect(snapshot.bpm).toBe(120);
    expect(snapshot.ppq).toBe(960);
    expect(snapshot.schemaVersion).toBe(1);
    expect(snapshot.tracks[0]!.name).toBe("Lead");
    expect(snapshot.tracks[0]!.instrument).toEqual({
      kind: "synth",
      preset: "basic-saw"
    });
    expect(snapshot.tracks[0]!.mixer.volume).toBe(0.8);
  });

  it("reports the end tick of a snapshot", () => {
    const track = trackWithNote();
    const project = createProject({
      name: "Demo",
      tracks: [commitTrack(track, track.content, "user_1")]
    });
    const snapshot = createPlaybackSnapshot(project, "viewer_1");
    expect(snapshotEndTick(snapshot)).toBe(1920);
  });

  it("is isolated from later edits", () => {
    const track = commitTrack(trackWithNote(), trackWithNote().content, "user_1");
    const project = createProject({
      id: "project_1",
      name: "Demo",
      tracks: [track]
    });
    const snapshot = createPlaybackSnapshot(project, "viewer_1");

    project.tracks[0]!.content.clips[0]!.notes[0]!.pitch = 30;
    expect(snapshot.tracks[0]!.content.clips[0]!.notes[0]!.pitch).toBe(60);
  });

  it("rejects an invalid start tick", () => {
    const project = createProject({ name: "Demo" });
    expect(() => createPlaybackSnapshot(project, "viewer_1", -1)).toThrow(
      RangeError
    );
    expect(() => createPlaybackSnapshot(project, "viewer_1", 1.5)).toThrow(
      RangeError
    );
  });
});

describe("projectEndTick", () => {
  it("uses the furthest clip end", () => {
    const track = trackWithNote();
    track.content.clips.push(
      createClip({
        id: "clip_2",
        name: "Outro",
        start: 3840,
        duration: 960
      })
    );
    const project = createProject({ name: "Demo", tracks: [track] });
    expect(projectEndTick(project)).toBe(4800);
    expect(projectEndTick(createProject({ name: "Empty" }))).toBe(0);
  });
});
