import { describe, expect, it } from "vitest";
import { PPQ, type TimeSignature } from "../src/model.js";
import {
  barsToTicks,
  beatsToTicks,
  formatBarBeatTick,
  gridSeconds,
  isTickAligned,
  quarterNotesToTicks,
  secondsPerTick,
  secondsToTicks,
  snapTick,
  tickToBarBeat,
  ticksPerBar,
  ticksPerBeat,
  ticksPerGrid,
  ticksToQuarterNotes,
  ticksToSeconds
} from "../src/time.js";

const fourFour: TimeSignature = { numerator: 4, denominator: 4 };
const sixEight: TimeSignature = { numerator: 6, denominator: 8 };

describe("ticksPerGrid", () => {
  it("maps note divisions to ticks at PPQ 960", () => {
    expect(ticksPerGrid(PPQ, 4)).toBe(960);
    expect(ticksPerGrid(PPQ, 8)).toBe(480);
    expect(ticksPerGrid(PPQ, 16)).toBe(240);
    expect(ticksPerGrid(PPQ, 32)).toBe(120);
  });

  it("rejects a PPQ that cannot represent the grid exactly", () => {
    expect(() => ticksPerGrid(100, 32)).toThrow(/cannot be divided/);
    expect(() => ticksPerGrid(0, 16)).toThrow(/ppq/);
  });
});

describe("tempo conversion", () => {
  it("converts ticks and seconds at 120 BPM", () => {
    expect(secondsPerTick(120, PPQ)).toBeCloseTo(60 / (120 * PPQ), 12);
    expect(ticksToSeconds(960, 120, PPQ)).toBeCloseTo(0.5, 12);
    expect(ticksToSeconds(3840, 120, PPQ)).toBeCloseTo(2, 12);
    expect(secondsToTicks(0.5, 120, PPQ)).toBeCloseTo(960, 9);
  });

  it("handles non-integer BPM", () => {
    expect(ticksToSeconds(960, 90, PPQ)).toBeCloseTo(60 / 90, 12);
    expect(secondsToTicks(1, 90, PPQ)).toBeCloseTo(1440, 9);
  });

  it("rejects invalid tempo values", () => {
    expect(() => secondsPerTick(0)).toThrow(RangeError);
    expect(() => ticksToSeconds(Number.NaN, 120)).toThrow(RangeError);
  });

  it("converts grid units to seconds", () => {
    expect(gridSeconds(PPQ, 16, 120)).toBeCloseTo(0.125, 12);
    expect(gridSeconds(PPQ, 8, 120)).toBeCloseTo(0.25, 12);
  });

  it("converts quarter notes", () => {
    expect(ticksToQuarterNotes(960, PPQ)).toBe(1);
    expect(quarterNotesToTicks(2.5, PPQ)).toBe(2400);
  });
});

describe("bars and beats", () => {
  it("computes beat and bar lengths", () => {
    expect(ticksPerBeat(fourFour, PPQ)).toBe(960);
    expect(ticksPerBar(fourFour, PPQ)).toBe(3840);
    expect(ticksPerBeat(sixEight, PPQ)).toBe(480);
    expect(ticksPerBar(sixEight, PPQ)).toBe(2880);
  });

  it("converts between bars/beats and ticks", () => {
    expect(beatsToTicks(4, fourFour, PPQ)).toBe(3840);
    expect(barsToTicks(2, fourFour, PPQ)).toBe(7680);
    expect(barsToTicks(2, sixEight, PPQ)).toBe(5760);
  });

  it("reports 1-based bar, beat and tick-in-beat", () => {
    expect(tickToBarBeat(0, fourFour, PPQ)).toEqual({
      bar: 1,
      beat: 1,
      tickInBeat: 0
    });
    expect(tickToBarBeat(3840, fourFour, PPQ)).toEqual({
      bar: 2,
      beat: 1,
      tickInBeat: 0
    });
    expect(tickToBarBeat(3840 + 960 + 120, fourFour, PPQ)).toEqual({
      bar: 2,
      beat: 2,
      tickInBeat: 120
    });
  });

  it("formats positions", () => {
    expect(formatBarBeatTick(0, fourFour, PPQ)).toBe("1.1.000");
    expect(formatBarBeatTick(3840 + 960 + 120, fourFour, PPQ)).toBe("2.2.120");
    expect(formatBarBeatTick(120.9, fourFour, PPQ)).toBe("1.1.120");
  });

  it("rejects negative positions", () => {
    expect(() => tickToBarBeat(-1, fourFour, PPQ)).toThrow(RangeError);
  });
});

describe("snapping", () => {
  it("snaps to the nearest grid unit by default", () => {
    expect(snapTick(250, 240)).toBe(240);
    expect(snapTick(361, 240)).toBe(480);
    expect(snapTick(119, 240)).toBe(0);
  });

  it("supports floor and ceil modes", () => {
    expect(snapTick(361, 240, "floor")).toBe(240);
    expect(snapTick(361, 240, "ceil")).toBe(480);
  });

  it("checks alignment", () => {
    expect(isTickAligned(480, 240)).toBe(true);
    expect(isTickAligned(500, 240)).toBe(false);
    expect(isTickAligned(0, 240)).toBe(true);
  });

  it("rejects invalid units", () => {
    expect(() => snapTick(100, 0)).toThrow(RangeError);
  });
});
