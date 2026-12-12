import { describe, expect, it } from "vitest";
import {
  isMusicalKey,
  keyLabel,
  keyValue,
  parseKeyValue,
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
    expect(isMusicalKey({ root: 12, mode: "blues" })).toBe(false);
    expect(isMusicalKey({ root: 5.5, mode: "blues" })).toBe(false);
    expect(isMusicalKey({ root: 5, mode: "chromatic" })).toBe(false);
    expect(isMusicalKey(null)).toBe(false);
    expect(isMusicalKey("F blues")).toBe(false);
  });
});
