import { describe, expect, it } from "vitest";
import {
  MAX_STROKE_POINTS,
  commitTrack,
  createClip,
  createNote,
  createPlaybackSnapshot,
  createProject,
  createTrack,
  createTrackDraft,
  type Clip,
  type Project,
  type Track,
  type TrackContent
} from "../src/model.js";
import {
  validateClip,
  validateNote,
  validatePlaybackSnapshot,
  validateProject,
  validateTrackDraft,
  type ValidationResult
} from "../src/validation.js";

function codes(result: ValidationResult): string[] {
  return result.ok ? [] : result.errors.map((issue) => issue.code);
}

function makeTrack(): Track {
  const note = createNote({
    id: "note_1",
    pitch: 60,
    start: 0,
    duration: 240,
    velocity: 100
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

function makeProject(): Project {
  const track = makeTrack();
  const committed = commitTrack(track, track.content, "user_1", 2000);
  return createProject({
    id: "project_1",
    name: "Demo",
    tracks: [committed],
    now: 1000
  });
}

describe("validateNote", () => {
  const base = createNote({
    id: "note_1",
    pitch: 60,
    start: 240,
    duration: 480
  });

  it("accepts a grid-aligned note", () => {
    expect(validateNote(base).ok).toBe(true);
  });

  it("rejects durations that are not grid multiples", () => {
    const result = validateNote({ ...base, duration: 300 });
    expect(codes(result)).toContain("NOT_GRID_ALIGNED");
  });

  it("rejects misaligned starts when required", () => {
    const result = validateNote({ ...base, start: 100 });
    expect(codes(result)).toContain("NOT_GRID_ALIGNED");
    expect(
      validateNote(
        { ...base, start: 100 },
        { requireStartAligned: false }
      ).ok
    ).toBe(true);
  });

  it("rejects pitches and velocities outside MIDI range", () => {
    expect(codes(validateNote({ ...base, pitch: 128 }))).toContain(
      "OUT_OF_RANGE"
    );
    expect(codes(validateNote({ ...base, velocity: -1 }))).toContain(
      "OUT_OF_RANGE"
    );
  });

  it("rejects notes that extend past the clip", () => {
    const result = validateNote(
      { ...base, start: 1680, duration: 480 },
      { clipDuration: 1920 }
    );
    expect(codes(result)).toContain("NOTE_OUT_OF_CLIP");
  });
});

describe("validateProject", () => {
  it("accepts the default committed project", () => {
    expect(validateProject(makeProject()).ok).toBe(true);
  });

  it("rejects an invalid tempo", () => {
    const project = { ...makeProject(), bpm: 0 };
    expect(codes(validateProject(project))).toContain("OUT_OF_RANGE");
  });

  it("rejects an invalid time signature", () => {
    const project = {
      ...makeProject(),
      timeSignature: { numerator: 4, denominator: 3 as never }
    };
    expect(codes(validateProject(project))).toContain("INVALID_TIME_SIGNATURE");
  });

  it("rejects effects outside their ranges", () => {
    const project = makeProject();
    project.tracks[0]!.effects.chorus.mix = 2;
    expect(codes(validateProject(project))).toContain("INVALID_EFFECTS");
  });

  it("rejects a PPQ that cannot represent the grid", () => {
    const project = { ...makeProject(), ppq: 100, grid: 32 as const };
    expect(codes(validateProject(project))).toContain("INVALID_GRID");
  });

  it("rejects duplicate track ids", () => {
    const project = makeProject();
    const track = project.tracks[0]!;
    const duplicated = { ...project, tracks: [track, { ...track }] };
    expect(codes(validateProject(duplicated))).toContain("DUPLICATE_ID");
  });

  it("rejects inconsistent commit metadata", () => {
    const track = makeTrack();
    track.revision = 1;
    track.committedAt = null;
    track.committedBy = null;
    const project = createProject({
      id: "project_2",
      name: "Broken",
      tracks: [track],
      now: 1000
    });
    expect(codes(validateProject(project))).toContain("INVALID_REVISION");
  });

  it("rejects duplicate clip and note ids", () => {
    const project = makeProject();
    const track = project.tracks[0]!;
    const clip = track.content.clips[0]!;
    const content: TrackContent = { clips: [clip, { ...clip }] };
    const duplicated = {
      ...project,
      tracks: [{ ...track, content }]
    };
    const result = validateProject(duplicated);
    expect(codes(result).filter((code) => code === "DUPLICATE_ID").length).toBeGreaterThanOrEqual(2);
  });
});

describe("validatePlaybackSnapshot", () => {
  it("excludes never-committed tracks", () => {
    const committed = makeProject();
    const draftOnly = makeTrack();
    draftOnly.id = "track_2";
    draftOnly.name = "Draft";
    const project: Project = {
      ...committed,
      tracks: [committed.tracks[0]!, draftOnly]
    };
    const snapshot = createPlaybackSnapshot(project, "user_1", 0, 3000);
    expect(snapshot.tracks).toHaveLength(1);
    expect(snapshot.tracks[0]!.trackId).toBe("track_1");
    expect(validatePlaybackSnapshot(snapshot).ok).toBe(true);
  });

  it("rejects snapshots that reference revision 0", () => {
    const snapshot = createPlaybackSnapshot(makeProject(), "user_1");
    const broken = {
      ...snapshot,
      tracks: [{ ...snapshot.tracks[0]!, revision: 0 }]
    };
    expect(codes(validatePlaybackSnapshot(broken))).toContain(
      "INVALID_REVISION"
    );
  });
});

describe("validateTrackDraft", () => {
  it("accepts a draft derived from a track", () => {
    const draft = createTrackDraft(makeTrack(), undefined, 500);
    expect(validateTrackDraft(draft).ok).toBe(true);
  });

  it("rejects a negative base revision", () => {
    const draft = { ...createTrackDraft(makeTrack()), baseRevision: -1 };
    expect(codes(validateTrackDraft(draft))).toContain("INVALID_REVISION");
  });
});

describe("validateProject key", () => {
  it("accepts projects with and without a key", () => {
    const project = makeProject();
    expect(validateProject(project).ok).toBe(true);
    expect(
      validateProject({ ...project, key: { root: 5, mode: "blues" } }).ok
    ).toBe(true);
  });
  it("rejects a root outside 0-11 or an unknown mode", () => {
    const project = makeProject();
    const badRoot = {
      ...project,
      key: { root: 12, mode: "blues" }
    } as unknown as Project;
    const badMode = {
      ...project,
      key: { root: 0, mode: "chromatic" }
    } as unknown as Project;
    expect(codes(validateProject(badRoot))).toContain("INVALID_KEY");
    expect(codes(validateProject(badMode))).toContain("INVALID_KEY");
  });
});

describe("validateClip strokes (v2.5)", () => {
  function withStrokes(strokes: unknown): Clip {
    return {
      ...createClip({ name: "C", start: 0, duration: 1920 }),
      strokes
    } as unknown as Clip;
  }

  it("accepts a well-formed gesture", () => {
    const clip = createClip({
      name: "C",
      start: 0,
      duration: 1920,
      strokes: [
        {
          id: "s1",
          tool: "free",
          points: [
            { tick: 0, pitch: 60 },
            { tick: 480, pitch: 62.5 }
          ]
        }
      ]
    });
    expect(validateClip(clip).ok).toBe(true);
  });

  it("rejects a stroke point outside the clip", () => {
    const clip = withStrokes([
      { id: "s1", tool: "free", points: [{ tick: 5000, pitch: 60 }] }
    ]);
    expect(codes(validateClip(clip))).toContain("INVALID_STROKE");
  });

  it("rejects the eraser as a stored tool and oversized gestures", () => {
    const erase = withStrokes([
      { id: "s1", tool: "erase", points: [{ tick: 0, pitch: 60 }] }
    ]);
    expect(codes(validateClip(erase))).toContain("INVALID_STROKE");

    const long = withStrokes([
      {
        id: "s1",
        tool: "free",
        points: Array.from({ length: MAX_STROKE_POINTS + 1 }, () => ({
          tick: 0,
          pitch: 60
        }))
      }
    ]);
    expect(codes(validateClip(long))).toContain("INVALID_STROKE");
  });
});
