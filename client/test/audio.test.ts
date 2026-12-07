import { describe, expect, it } from "vitest";
import {
  clamp01,
  clampPan,
  computeAudibility
} from "../src/audio/channel.js";
import { getSynthPreset, SYNTH_PRESETS } from "../src/audio/presets.js";
import { SAMPLER_DEFINITIONS } from "../src/audio/sampler.js";

describe("mixer clamping", () => {
  it("clamps volume to [0, 1]", () => {
    expect(clamp01(-0.5)).toBe(0);
    expect(clamp01(0.42)).toBe(0.42);
    expect(clamp01(2)).toBe(1);
    expect(clamp01(Number.NaN)).toBe(0);
  });

  it("clamps pan to [-1, 1]", () => {
    expect(clampPan(-4)).toBe(-1);
    expect(clampPan(0.3)).toBe(0.3);
    expect(clampPan(4)).toBe(1);
    expect(clampPan(Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe("solo / mute audibility", () => {
  it("plays every non-muted track when nothing is soloed", () => {
    expect(
      computeAudibility([
        { muted: false, soloed: false },
        { muted: true, soloed: false },
        { muted: false, soloed: false }
      ])
    ).toEqual([true, false, true]);
  });

  it("plays only soloed, non-muted tracks when any solo is active", () => {
    expect(
      computeAudibility([
        { muted: false, soloed: true },
        { muted: false, soloed: false },
        { muted: true, soloed: true }
      ])
    ).toEqual([true, false, false]);
  });

  it("handles an empty mixer", () => {
    expect(computeAudibility([])).toEqual([]);
  });
});

describe("synth presets", () => {
  it("resolves known presets", () => {
    expect(getSynthPreset("pad").id).toBe("pad");
    expect(getSynthPreset("basic-saw").oscillator).toBe("sawtooth");
  });

  it("falls back to the default preset for unknown ids", () => {
    expect(getSynthPreset("does-not-exist").id).toBe("basic-saw");
  });

  it("keeps every preset id consistent with its key", () => {
    for (const [key, preset] of Object.entries(SYNTH_PRESETS)) {
      expect(preset.id).toBe(key);
      expect(preset.gain).toBeGreaterThan(0);
    }
  });
});

describe("sampler registry", () => {
  it("registers the CC0 demo instruments", () => {
    expect(SAMPLER_DEFINITIONS.piano).toBeDefined();
    expect(SAMPLER_DEFINITIONS["strings-cc0"]).toBeDefined();
    expect(SAMPLER_DEFINITIONS["drums-cc0"]).toBeDefined();
  });

  it("maps GM drum pitches to the FreePats SF2 kit", () => {
    expect(SAMPLER_DEFINITIONS["drums-cc0"]!.mapPitch?.(36)).toBe(48);
    expect(SAMPLER_DEFINITIONS["drums-cc0"]!.mapPitch?.(38)).toBe(50);
    expect(SAMPLER_DEFINITIONS["drums-cc0"]!.mapPitch?.(42)).toBe(52);
  });
});
