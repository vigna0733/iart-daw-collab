import { describe, expect, it } from "vitest";
import { mapPose, smoothMix } from "../src/features/performance/mapping";
import { FRAME_MS, LocalLiveChannel } from "../src/features/performance/mock";
import { PROTOCOL_VERSION, type ServerLiveControlMessage } from "@iart/shared";

const zero = { pitch: 0, heading: 359 };
const mix = { pan: -0.25, volume: 0.7 };

describe("performance controls", () => {
  it("preserves neutral mix through jitter and the heading wrap", () => {
    expect(mapPose({ pitch: -3, heading: 1 }, zero, mix)).toEqual(mix);
    expect(mapPose({ pitch: 0, heading: 8 }, zero, mix).volume).toBeCloseTo(0.7 + 6 / 42);
  });
  it("clamps both axes and smooths large movements", () => {
    const loud = mapPose({ pitch: 90, heading: 80 }, zero, { pan: 0.5, volume: 0.8 });
    expect(loud).toEqual({ pan: 1, volume: 1 });
    expect(mapPose({ pitch: -90, heading: 270 }, zero, mix)).toEqual({ pan: -1, volume: 0 });
    expect(smoothMix({ pan: 0, volume: 0 }, loud)).toEqual({ pan: 0.22, volume: 0.22 });
  });
  it("uses a 20 Hz cadence and resumes without replaying disconnected frames", () => {
    expect(1000 / FRAME_MS).toBe(20);
    const seen: ServerLiveControlMessage[] = [];
    const link = new LocalLiveChannel("me", frame => seen.push(frame));
    link.send("lead", mix);
    link.connected = false;
    link.send("lead", mix);
    link.connected = true;
    link.send("lead", { pan: 0, volume: 0 });
    expect(seen.map(frame => frame.seq)).toEqual([1, 2]);
    expect(seen[1]).toMatchObject({ v: PROTOCOL_VERSION, type: "live:control", userId: "me", volume: 0 });
    link.receive(seen[0]!);
    link.receive(seen[1]!);
    expect(seen).toHaveLength(2);
    link.receive({ ...seen[0]!, userId: "other" });
    expect(seen).toHaveLength(3);
  });
});
