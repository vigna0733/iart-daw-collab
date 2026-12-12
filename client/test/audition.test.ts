import { describe, expect, it } from "vitest";
import { commitTrack, createClip, createNote, createProject, createTrack } from "@iart/shared";
import type { Project } from "@iart/shared";
import { buildAuditionSnapshot } from "../src/features/arrangement/audition";
import type { ArrangementProject } from "../src/features/arrangement/contracts";

function makeProject(): ArrangementProject {
  const committed = commitTrack(
    createTrack({ id: "t1", name: "Committed", ownerId: "u1" }),
    {
      clips: [
        createClip({
          name: "A",
          start: 0,
          duration: 1920,
          notes: [createNote({ pitch: 60, start: 0, duration: 240 })]
        })
      ]
    },
    "u1"
  );
  const draft = createTrack({ id: "t2", name: "Draft", ownerId: "u1" });
  const base: Project = createProject({
    id: "p1",
    name: "Audition",
    bpm: 132,
    tracks: [committed, draft]
  });
  return {
    ...base,
    memberName: "me",
    canEditTiming: true,
    bars: 8,
    tracks: base.tracks.map((track) => ({
      ...track,
      ownerName: "me",
      canEdit: true,
      color: "amber" as const
    }))
  };
}

describe("buildAuditionSnapshot", () => {
  it("keeps every track and substitutes the live draft clip", () => {
    const project = makeProject();
    const clip = createClip({
      id: "live",
      name: "Live",
      start: 0,
      duration: 1920,
      notes: [createNote({ pitch: 67, start: 480, duration: 240 })]
    });

    const snapshot = buildAuditionSnapshot(project, "t2", clip);
    expect(snapshot.tracks.map((track) => track.trackId).sort()).toEqual([
      "t1",
      "t2"
    ]);

    const draftEntry = snapshot.tracks.find((track) => track.trackId === "t2");
    expect(draftEntry?.revision).toBe(1);
    expect(draftEntry?.content.clips).toHaveLength(1);
    expect(draftEntry?.content.clips[0]?.id).toBe("live");
    expect(draftEntry?.content.clips[0]?.notes[0]?.pitch).toBe(67);
  });

  it("leaves the other tracks' committed content untouched", () => {
    const project = makeProject();
    const clip = createClip({ name: "Live", start: 0, duration: 1920 });

    const snapshot = buildAuditionSnapshot(project, "t2", clip);
    const committedEntry = snapshot.tracks.find((track) => track.trackId === "t1");
    expect(committedEntry?.content.clips[0]?.name).toBe("A");
  });
});
