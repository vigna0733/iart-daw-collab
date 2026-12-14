import { describe, expect, it } from "vitest";
import {
  isMusicalKey,
  keyLabel,
  keyValue,
  parseKeyValue,
  SCALE_GROUPS,
  scalePitchSet,
  snapToScale
} from "../src/scale.js";

describe("scale helpers", () => {
  it("returns the pitch unchanged when the project has no key", () => {
    expect(snapToScale(61, null)).toBe(61);
    expect(snapToScale(61, undefined)).toBe(61);
  });

  it("snaps into the key, resolving ties downwards", () => {
    const cMajor = { root: 0, mode: "major" as const };
    expect(snapToScale(60, cMajor)).toBe(60);
    expect(snapToScale(61, cMajor)).toBe(60);
    expect(snapToScale(63, cMajor)).toBe(62);
    expect(snapToScale(66, cMajor)).toBe(65);
  });

  it("keeps the whole chromatic range inside the key", () => {
    const blues = { root: 5, mode: "blues" as const };
    const legal = scalePitchSet(blues);
    expect(legal.size).toBeGreaterThan(50);
    for (let pitch = 0; pitch <= 127; pitch += 1) {
      expect(legal.has(snapToScale(pitch, blues))).toBe(true);
    }
  });

  it("labels and round-trips select values", () => {
    const fBlues = { root: 5, mode: "blues" as const };
    expect(keyLabel(fBlues)).toBe("F 布鲁斯");
    expect(keyValue(fBlues)).toBe("5:blues");
    expect(parseKeyValue("5:blues")).toEqual(fBlues);
    expect(parseKeyValue("")).toBeNull();
    expect(parseKeyValue("12:blues")).toBeNull();
    expect(parseKeyValue("0:chromatic")).toBeNull();
  });

  it("rejects malformed keys at the boundary", () => {
    expect(isMusicalKey({ root: 5, mode: "blues" })).toBe(true);
    expect(isMusicalKey({ root: 11, mode: "pentatonic" })).toBe(true);
    expect(isMusicalKey({ root: 0, mode: "dorian" })).toBe(true);
    expect(isMusicalKey({ root: 0, mode: "phrygian" })).toBe(true);
    expect(isMusicalKey({ root: 0, mode: "lydian" })).toBe(true);
    expect(isMusicalKey({ root: 0, mode: "mixolydian" })).toBe(true);
    expect(isMusicalKey({ root: 0, mode: "locrian" })).toBe(true);
    expect(isMusicalKey({ root: 12, mode: "blues" })).toBe(false);
    expect(isMusicalKey({ root: 5.5, mode: "blues" })).toBe(false);
    expect(isMusicalKey({ root: 5, mode: "chromatic" })).toBe(false);
    expect(isMusicalKey(null)).toBe(false);
    expect(isMusicalKey("F blues")).toBe(false);
  });

  it("covers the church modes with the right semitone offsets", () => {
    const c = (mode: Parameters<typeof scalePitchSet>[0]["mode"]) =>
      [...scalePitchSet({ root: 0, mode })].filter((pitch) => pitch < 12);
    expect(c("dorian")).toEqual([0, 2, 3, 5, 7, 9, 10]);
    expect(c("phrygian")).toEqual([0, 1, 3, 5, 7, 8, 10]);
    expect(c("lydian")).toEqual([0, 2, 4, 6, 7, 9, 11]);
    expect(c("mixolydian")).toEqual([0, 2, 4, 5, 7, 9, 10]);
    expect(c("locrian")).toEqual([0, 1, 3, 5, 6, 8, 10]);
    // 7 modes x 12 roots + "free" are in the picker groups.
    expect(SCALE_GROUPS.flatMap((group) => group.modes)).toEqual([
      "major",
      "minor",
      "pentatonic",
      "blues",
      "dorian",
      "phrygian",
      "lydian",
      "mixolydian",
      "locrian"
    ]);
  });
});
