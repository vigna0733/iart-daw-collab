import {
  createPlaybackSnapshot,
  createProject,
  type PlaybackSnapshot,
  type ProjectRhythm
} from "@iart/shared";
import { describe, expect, it } from "vitest";
import {
  BEAT_TRACK_ID,
  buildBeatEvents,
  loopLengthTicks,
  wrapLoopTick
} from "../src/audio/beat.js";

const BAR = 3840; // 4/4 at PPQ 960
const STEP = 240;

function snapshotWith(rhythm?: ProjectRhythm, loopBars?: 4 | 8): PlaybackSnapshot {
  const project = createProject({ name: "Beat", bpm: 120, rhythm, loopBars });
  return createPlaybackSnapshot(project, "user_1");
}

const rhythm = (patch: Partial<ProjectRhythm> = {}): ProjectRhythm => ({
  style: "pop",
  busy: false,
  fills: false,
  swing: 0,
  ...patch
});

describe("buildBeatEvents (v2.15)", () => {
  it("returns nothing without a rhythm or with style none", () => {
    expect(buildBeatEvents(snapshotWith(), 0, BAR)).toEqual([]);
    expect(buildBeatEvents(snapshotWith(rhythm({ style: "none" })), 0, BAR)).toEqual([]);
    expect(buildBeatEvents(snapshotWith(rhythm()), BAR, BAR)).toEqual([]);
  });

  it("plays the pop pattern on the 16th grid", () => {
    const events = buildBeatEvents(snapshotWith(rhythm()), 0, BAR);
    expect(events.every((event) => event.trackId === BEAT_TRACK_ID)).toBe(true);
    expect(events.filter((event) => event.pitch === 36).map((event) => event.startTick)).toEqual([0, 8 * STEP]);
    expect(events.filter((event) => event.pitch === 38).map((event) => event.startTick)).toEqual([4 * STEP, 12 * STEP]);
    const hats = events.filter((event) => event.pitch === 42);
    expect(hats.map((event) => event.startTick)).toEqual([0, 2, 4, 6, 8, 10, 12, 14].map((step) => step * STEP));
    // Off-beat hi-hats are the quiet ones (step 2, 6, 10, 14).
    expect(hats.find((event) => event.startTick === 2 * STEP)?.velocity).toBe(72);
    expect(hats.find((event) => event.startTick === 0)?.velocity).toBe(100);
  });

  it("adds the busy set (extra kicks, 16th hats, ghost snare)", () => {
    const events = buildBeatEvents(snapshotWith(rhythm({ busy: true })), 0, BAR);
    expect(events.filter((event) => event.pitch === 36).map((event) => event.startTick)).toEqual([
      0, 6 * STEP, 8 * STEP, 10 * STEP
    ]);
    expect(events.filter((event) => event.pitch === 42)).toHaveLength(16);
    expect(events.filter((event) => event.pitch === 38).map((event) => event.startTick)).toContain(15 * STEP);
  });

  it("plays a fill in the last four 16ths of every fourth bar", () => {
    const events = buildBeatEvents(snapshotWith(rhythm({ fills: true })), 3 * BAR, 4 * BAR);
    const at = (tick: number) => events.filter((event) => event.startTick === tick).map((event) => event.pitch).sort();
    expect(at(3 * BAR + 12 * STEP)).toEqual([36, 47]); // tomHigh + kick
    expect(at(3 * BAR + 13 * STEP)).toEqual([45]); // tomMid
    expect(at(3 * BAR + 14 * STEP)).toEqual([41]); // tomLow
    expect(at(3 * BAR + 15 * STEP)).toEqual([38]); // snare
    // A non-fill bar keeps the regular pattern.
    const plain = buildBeatEvents(snapshotWith(rhythm({ fills: true })), 2 * BAR, 3 * BAR);
    expect(plain.filter((event) => event.startTick === 2 * BAR + 13 * STEP).map((event) => event.pitch)).toEqual([]);
  });

  it("delays odd sixteenths by swing * step", () => {
    // hip-hop kicks on [0, 7, 10]; step 7 is odd, so 7 * 240 + 0.25 * 240 = 1740.
    const events = buildBeatEvents(snapshotWith(rhythm({ style: "hiphop", swing: 0.25 })), 0, BAR);
    expect(events.filter((event) => event.pitch === 36).map((event) => event.startTick)).toEqual([
      0,
      7 * STEP + 60,
      10 * STEP
    ]);
  });

  it("swings off-beat 8ths for the jazz style", () => {
    const events = buildBeatEvents(snapshotWith(rhythm({ style: "jazz", swing: 0.55 })), 0, BAR);
    expect(events.filter((event) => event.pitch === 42).map((event) => event.startTick)).toEqual([
      0,
      2 * STEP + 132,
      4 * STEP,
      6 * STEP + 132,
      8 * STEP,
      10 * STEP + 132,
      12 * STEP,
      14 * STEP + 132
    ]);
    expect(events.filter((event) => event.pitch === 36).map((event) => event.startTick)).toEqual([0, 8 * STEP]);
    expect(events.filter((event) => event.pitch === 37).map((event) => event.startTick)).toEqual([4 * STEP, 12 * STEP]);
  });

  it("only emits events inside [fromTick, untilTick)", () => {
    const events = buildBeatEvents(snapshotWith(rhythm()), 480, 1200);
    expect(events.map((event) => [event.startTick, event.pitch])).toEqual([
      [480, 42],
      [960, 38],
      [960, 42]
    ]);
  });
});

describe("loop helpers", () => {
  it("computes the loop length from loopBars", () => {
    expect(loopLengthTicks(snapshotWith(rhythm()))).toBe(0);
    expect(loopLengthTicks(snapshotWith(rhythm(), 4))).toBe(4 * BAR);
    expect(loopLengthTicks(snapshotWith(rhythm(), 8))).toBe(8 * BAR);
  });

  it("wraps ticks into the loop", () => {
    expect(wrapLoopTick(0, 4 * BAR)).toBe(0);
    expect(wrapLoopTick(4 * BAR, 4 * BAR)).toBe(0);
    expect(wrapLoopTick(4 * BAR + 480, 4 * BAR)).toBe(480);
    expect(wrapLoopTick(-240, 4 * BAR)).toBe(4 * BAR - 240);
    expect(wrapLoopTick(1234, 0)).toBe(1234);
  });
});
