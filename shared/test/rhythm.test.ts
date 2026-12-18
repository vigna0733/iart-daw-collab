import { describe, expect, it } from "vitest";
import {
  BEAT_PART_PITCH,
  BEAT_STYLES,
  DEFAULT_RHYTHM,
  beatHits,
  beatSwingKind,
  beatSwingOffset,
  cloneRhythm,
  swingTickOffset,
  createPlaybackSnapshot,
  createProject,
  isBeatStyle,
  isLoopBars,
  isProjectRhythm,
  styleSwing,
  validatePlaybackSnapshot,
  validateProject
} from "../src/index.js";

describe("project rhythm (v2.15)", () => {
  it("lists the reference beat styles and validates structures", () => {
    expect(BEAT_STYLES.map((style) => style.id)).toEqual([
      "none",
      "pop",
      "hiphop",
      "rock",
      "house",
      "lofi",
      "jazz",
      "reggaeton",
      "trap",
      "bhangra"
    ]);
    for (const style of BEAT_STYLES) {
      expect(isBeatStyle(style.id)).toBe(true);
    }
    expect(isBeatStyle("disco")).toBe(false);
    expect(isProjectRhythm(DEFAULT_RHYTHM)).toBe(true);
    expect(isProjectRhythm({ style: "pop", busy: true, fills: false, swing: 0.6 })).toBe(true);
    expect(isProjectRhythm({ style: "pop", busy: true, fills: false, swing: 0.7 })).toBe(false);
    expect(isProjectRhythm({ style: "pop", busy: 1, fills: false, swing: 0 })).toBe(false);
    expect(isProjectRhythm(null)).toBe(false);
    expect(isLoopBars(4)).toBe(true);
    expect(isLoopBars(8)).toBe(true);
    expect(isLoopBars(6)).toBe(false);
  });

  it("plays the reference pop pattern and adds the busy hits", () => {
    expect(beatHits("none", false, false, 0, 0)).toEqual([]);
    expect(beatHits("pop", false, false, 0, 0)).toEqual(["kick", "hat"]);
    expect(beatHits("pop", false, false, 0, 4)).toContain("snare");
    expect(beatHits("pop", false, false, 0, 2)).toContain("hat");
    expect(beatHits("pop", false, false, 0, 6)).not.toContain("kick");
    expect(beatHits("pop", true, false, 0, 6)).toContain("kick");
    expect(beatHits("pop", true, false, 0, 1)).toContain("hat");
    expect(beatHits("house", false, false, 0, 2)).toContain("ohat");
    expect(beatHits("bhangra", false, false, 0, 4)).toContain("tomHigh");
    // v2.17 jazz: ride-like 8ths, feathered kick, rim on 2/4, busy adds open-hat/snare.
    expect(beatHits("jazz", false, false, 0, 0).sort()).toEqual(["hat", "kick"]);
    expect(beatHits("jazz", false, false, 0, 2)).toEqual(["hat"]);
    expect(beatHits("jazz", false, false, 0, 4).sort()).toEqual(["hat", "rim"]);
    expect(beatHits("jazz", true, false, 0, 10).sort()).toEqual(["hat", "ohat"]);
  });

  it("plays a fill in the last four 16ths of every fourth bar", () => {
    expect(beatHits("pop", false, true, 3, 12)).toEqual(["tomHigh", "kick"]);
    expect(beatHits("pop", false, true, 3, 13)).toEqual(["tomMid"]);
    expect(beatHits("pop", false, true, 3, 14)).toEqual(["tomLow"]);
    expect(beatHits("pop", false, true, 3, 15)).toEqual(["snare"]);
    expect(beatHits("pop", false, true, 2, 13)).not.toContain("tomMid");
    expect(beatHits("pop", false, false, 3, 13)).not.toContain("tomMid");
    // Busy/Fills do not add hits to the "none" style.
    expect(beatHits("none", true, true, 3, 12)).toEqual([]);
  });

  it("keeps the reference swing defaults and GM drum keys", () => {
    expect(styleSwing("hiphop")).toBe(0.25);
    expect(styleSwing("lofi")).toBe(0.35);
    expect(styleSwing("jazz")).toBe(0.55);
    expect(styleSwing("pop")).toBe(0);
    expect(BEAT_PART_PITCH.kick).toBe(36);
    expect(BEAT_PART_PITCH.snare).toBe(38);
    expect(BEAT_PART_PITCH.hat).toBe(42);
    expect(BEAT_PART_PITCH.ohat).toBe(46);
    expect(BEAT_PART_PITCH.tomLow).toBe(41);
    expect(BEAT_PART_PITCH.tomMid).toBe(45);
    expect(BEAT_PART_PITCH.tomHigh).toBe(47);
  });

  it("swings odd 16ths by default and off-beat 8ths in jazz", () => {
    expect(beatSwingKind("pop")).toBe("16");
    expect(beatSwingKind("jazz")).toBe("8");
    expect(beatSwingOffset("pop", 1, 240, 0.5)).toBe(120);
    expect(beatSwingOffset("pop", 2, 240, 0.5)).toBe(0);
    expect(beatSwingOffset("pop", 1, 240, 0)).toBe(0);
    // jazz delays the off-beat 8ths (steps 2, 6, 10, 14) but not odd 16ths.
    expect(beatSwingOffset("jazz", 0, 240, 0.55)).toBe(0);
    expect(beatSwingOffset("jazz", 2, 240, 0.55)).toBeCloseTo(132);
    expect(beatSwingOffset("jazz", 1, 240, 0.55)).toBe(0);
    expect(beatSwingOffset("jazz", 4, 240, 0.55)).toBe(0);
    expect(beatSwingOffset("jazz", 6, 240, 0.55)).toBeCloseTo(132);
    expect(beatSwingOffset("jazz", 2, 240, 0)).toBe(0);
    expect(isProjectRhythm({ style: "jazz", busy: false, fills: false, swing: 0.55 })).toBe(true);
  });

  it("computes the playback swing offset for arbitrary note ticks", () => {
    // ppq 960: a 16th is 240 ticks.
    expect(swingTickOffset("pop", 0, 960, 0.5)).toBe(0); // even 16th
    expect(swingTickOffset("pop", 240, 960, 0.5)).toBe(120); // odd 16th
    expect(swingTickOffset("pop", 480, 960, 0.5)).toBe(0); // even 16th
    expect(swingTickOffset("jazz", 240, 960, 0.55)).toBe(0); // jazz leaves odd 16ths straight
    expect(swingTickOffset("jazz", 480, 960, 0.55)).toBeCloseTo(132); // off-beat 8th
    expect(swingTickOffset("jazz", 960, 960, 0.55)).toBe(0); // on-beat 8th
    expect(swingTickOffset("jazz", 120, 960, 0.55)).toBe(0); // not on a 16th boundary
    expect(swingTickOffset("pop", 240, 960, 0)).toBe(0);
  });

  it("stores rhythm and loopBars on the project and copies them into snapshots", () => {
    const rhythm = { style: "lofi" as const, busy: false, fills: true, swing: 0.35 };
    const project = createProject({ name: "Loop", rhythm, loopBars: 8 });
    expect(project.rhythm).toEqual(rhythm);
    expect(project.rhythm).not.toBe(rhythm);
    expect(project.loopBars).toBe(8);
    const snapshot = createPlaybackSnapshot(project, "user_1");
    expect(snapshot.rhythm).toEqual(rhythm);
    expect(snapshot.loopBars).toBe(8);
    expect(cloneRhythm(rhythm)).toEqual(rhythm);

    expect(validateProject(project).ok).toBe(true);
    expect(validatePlaybackSnapshot(snapshot).ok).toBe(true);
  });

  it("rejects invalid rhythm and loop lengths on projects and snapshots", () => {
    const project = createProject({ name: "Bad" });
    const badRhythm = { ...project, rhythm: { style: "pop", busy: false, fills: false, swing: 0.9 } };
    expect(validateProject(badRhythm as never).errors.map((issue) => issue.code)).toContain("INVALID_RHYTHM");
    const badLoop = { ...project, loopBars: 6 };
    expect(validateProject(badLoop as never).errors.map((issue) => issue.code)).toContain("INVALID_LOOP_BARS");
    const snapshot = createPlaybackSnapshot(project, "user_1");
    const badSnapshot = { ...snapshot, rhythm: { style: "pop", busy: "yes", fills: false, swing: 0 } };
    expect(validatePlaybackSnapshot(badSnapshot as never).errors.map((issue) => issue.code)).toContain("INVALID_RHYTHM");
  });
});
