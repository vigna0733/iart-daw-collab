import { describe, expect, it } from "vitest";
import { recoverLateStepClock } from "../src/audio/jam-clock";

describe("jam step clock recovery (v3.6 mobile stutter fix)", () => {
  it("keeps the clock untouched when the next step is on time or slightly late", () => {
    expect(recoverLateStepClock(10.0, 4, 9.8, 0.192, 16)).toEqual({
      skipped: 0,
      nextStepTime: 10.0,
      nextStepIndex: 4
    });
    // 30 ms late is inside the default tolerance (half a step, max 120 ms).
    expect(recoverLateStepClock(9.97, 4, 10.0, 0.192, 16)).toEqual({
      skipped: 0,
      nextStepTime: 9.97,
      nextStepIndex: 4
    });
  });

  it("skips whole steps instead of firing a burst after a long stall", () => {
    // 0.7 s stall at 78 BPM (step ≈ 0.192 s): skip 3 steps, keep phase.
    const step = 0.1923076923;
    const result = recoverLateStepClock(10.0, 14, 10.7, step, 16);
    expect(result.skipped).toBeGreaterThanOrEqual(3);
    expect(result.nextStepTime).toBeCloseTo(10.0 + result.skipped * step);
    expect(result.nextStepIndex).toBe((14 + result.skipped) % 16);
    // The new next step is never far behind now (no chain of past-due notes).
    expect(result.nextStepTime).toBeGreaterThan(10.7 - Math.min(0.12, step * 0.5) - 1e-9);
    expect(result.nextStepTime).toBeLessThan(10.7 + step);
  });

  it("handles a short pause, wrapping the step index and custom tolerance", () => {
    const paused = recoverLateStepClock(5.0, 15, 5.5, 0.25, 16);
    expect(paused.skipped).toBe(2); // cutoff 5.375 (tol 0.125) → 5.0+2*0.25=5.5
    expect(paused.nextStepTime).toBeCloseTo(5.5);
    expect(paused.nextStepIndex).toBe(1);

    const custom = recoverLateStepClock(0, 0, 1.0, 0.2, 16, 0.1);
    expect(custom.skipped).toBe(5); // cutoff 0.9 → ceil(0.9/0.2) = 5
    expect(custom.nextStepTime).toBeCloseTo(1.0);
    expect(custom.nextStepIndex).toBe(5);
  });

  it("ignores invalid values without crashing", () => {
    expect(recoverLateStepClock(1, 2, 5, 0, 16)).toEqual({
      skipped: 0,
      nextStepTime: 1,
      nextStepIndex: 2
    });
    expect(recoverLateStepClock(1, 2, Number.NaN, 0.2, 16)).toEqual({
      skipped: 0,
      nextStepTime: 1,
      nextStepIndex: 2
    });
  });
});
