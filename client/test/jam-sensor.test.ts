import { describe, expect, it } from "vitest";
import {
  DEFAULT_SENSOR_CONFIG,
  SensorGestureTracker,
  sensorNoteForLane,
  sensorSidechainValue,
  shortestAngleDeltaDegrees
} from "../src/features/jam/sensor";

describe("sensor gesture mapping (v3.5)", () => {
  it("computes wrap-safe angle deltas and maps the pitch/sidechain axes", () => {
    expect(shortestAngleDeltaDegrees(179, -179)).toBe(2);
    expect(shortestAngleDeltaDegrees(-179, 179)).toBe(-2);
    expect(shortestAngleDeltaDegrees(10, 40)).toBe(30);

    const pool = [60, 62, 64, 65];
    expect(sensorNoteForLane(pool, -1)).toBe(60);
    expect(sensorNoteForLane(pool, 0)).toBe(64); // middle (round(1.5) → 2)
    expect(sensorNoteForLane(pool, 1)).toBe(65);
    expect(sensorNoteForLane(pool, 5)).toBe(65);
    expect(sensorNoteForLane(pool, -5)).toBe(60);
    expect(sensorNoteForLane([], 0)).toBeNull();

    expect(sensorSidechainValue(0.2, 0.3)).toBeCloseTo(0.5);
    expect(sensorSidechainValue(0.9, 0.5)).toBeCloseTo(1);
    expect(sensorSidechainValue(0.1, -0.5)).toBeCloseTo(0);
    expect(sensorSidechainValue(Number.NaN, 0.2)).toBeCloseTo(0.2);
  });

  it("calibrates on the first orientation sample and rests when still", () => {
    const tracker = new SensorGestureTracker();
    expect(tracker.sample(0)).toMatchObject({
      calibrated: false,
      active: false,
      hasOrientation: false,
      hasMotion: false
    });

    tracker.feedOrientation(90, 0, 0);
    const first = tracker.sample(50);
    expect(first.calibrated).toBe(true);
    expect(first.hasOrientation).toBe(true);
    expect(first.pitch).toBeCloseTo(0);
    expect(first.sidechain).toBeCloseTo(0);
    expect(first.active).toBe(false);

    // Holding the same orientation produces no activity even after a while.
    tracker.feedOrientation(90, 0, 200);
    expect(tracker.sample(1000).active).toBe(false);
  });

  it("latches activity while tilting up/down and releases after the hold window", () => {
    const tracker = new SensorGestureTracker();
    tracker.feedOrientation(90, 0, 0);
    // 90 → 105 in 100 ms = 150 deg/s (well above the 28 deg/s gate).
    tracker.feedOrientation(105, 0, 100);
    const active = tracker.sample(100);
    expect(active.active).toBe(true);
    expect(active.pitch).toBeGreaterThan(0);

    const holdMs = DEFAULT_SENSOR_CONFIG.activeHoldMs;
    expect(tracker.sample(100 + holdMs).active).toBe(true);
    expect(tracker.sample(100 + holdMs + 1).active).toBe(false);

    // Tilting down below the neutral pose produces a negative pitch.
    tracker.feedOrientation(75, 0, 500);
    const down = tracker.sample(500);
    expect(down.active).toBe(true);
    expect(tracker.sample(4000).active).toBe(false);
    expect(tracker.sample(4000).pitch).toBeLessThan(0);

    // Re-calibrating recentres on the current pose.
    tracker.feedOrientation(75, 0, 4100);
    tracker.calibrate();
    const centred = tracker.sample(4100);
    expect(centred.pitch).toBeCloseTo(0);
    expect(centred.active).toBe(false);
  });

  it("uses left/right tilt and linear acceleration for the sidechain axis", () => {
    const tracker = new SensorGestureTracker();
    tracker.feedOrientation(90, 0, 0);
    tracker.feedOrientation(90, 15, 100); // right tilt
    const right = tracker.sample(100);
    expect(right.sidechain).toBeGreaterThan(0);
    expect(right.pitch).toBeCloseTo(0);
    expect(right.active).toBe(false); // horizontal-only motion does not play notes

    tracker.feedOrientation(90, -10, 500);
    expect(tracker.sample(500).sidechain).toBeLessThan(0);

    const motionOnly = new SensorGestureTracker();
    // Horizontal acceleration (device X) feeds the sidechain without opening
    // the vertical note gate.
    motionOnly.feedMotion({
      timeMs: 1000,
      acceleration: { x: 7, y: 0, z: 0 },
      rotationRate: { alpha: 0, beta: 0, gamma: 0 }
    });
    const side = motionOnly.sample(1000);
    expect(side.calibrated).toBe(true);
    expect(side.hasMotion).toBe(true);
    expect(side.sidechain).toBeGreaterThan(0);
    expect(side.pitch).toBeCloseTo(0);
    expect(side.active).toBe(false);
  });

  it("samples up/down linear acceleration as pitch while waving", () => {
    const tracker = new SensorGestureTracker();
    tracker.feedOrientation(90, 0, 0);
    let time = 1000;
    for (let i = 0; i < 8; i += 1) {
      time += 16;
      tracker.feedMotion({
        timeMs: time,
        acceleration: { x: 0, y: 6, z: 0 },
        rotationRate: { alpha: 0, beta: 0, gamma: 0 }
      });
    }
    const up = tracker.sample(time);
    expect(up.active).toBe(true);
    expect(up.pitch).toBeGreaterThan(0);

    // Downward stroke reverses the motion contribution.
    let peak = up.pitch;
    for (let i = 0; i < 14; i += 1) {
      time += 16;
      tracker.feedMotion({
        timeMs: time,
        acceleration: { x: 0, y: -7, z: 0 },
        rotationRate: { alpha: 0, beta: 0, gamma: 0 }
      });
    }
    const down = tracker.sample(time);
    expect(down.active).toBe(true);
    expect(down.pitch).toBeLessThan(peak);

    // Stillness closes the gate and lets velocity decay back to the centre.
    for (let i = 0; i < 120; i += 1) {
      time += 16;
      tracker.feedMotion({
        timeMs: time,
        acceleration: { x: 0, y: 0, z: 0 },
        rotationRate: { alpha: 0, beta: 0, gamma: 0 }
      });
    }
    const still = tracker.sample(time + 400);
    expect(still.active).toBe(false);
    expect(Math.abs(still.pitch)).toBeLessThan(0.05);
  });

  it("derives linear motion from gravity-inclusive acceleration as a fallback", () => {
    const tracker = new SensorGestureTracker();
    tracker.feedMotion({
      timeMs: 0,
      acceleration: null,
      accelerationIncludingGravity: { x: 0, y: 9.8, z: 0 }
    });
    const baseline = tracker.sample(0);
    expect(baseline.active).toBe(false);

    // Sudden vertical bump above gravity opens the gate.
    let time = 16;
    for (let i = 0; i < 4; i += 1) {
      tracker.feedMotion({
        timeMs: time,
        acceleration: null,
        accelerationIncludingGravity: { x: 0, y: 16, z: 0 }
      });
      time += 16;
    }
    const bumped = tracker.sample(time);
    expect(bumped.active).toBe(true);
    expect(bumped.pitch).toBeGreaterThan(0);

    // Browsers that report `acceleration` as all zeros still fall back to the
    // gravity-inclusive signal while the phone moves.
    const zeroAccelTracker = new SensorGestureTracker();
    zeroAccelTracker.feedMotion({
      timeMs: 0,
      acceleration: { x: 0, y: 0, z: 0 },
      accelerationIncludingGravity: { x: 0, y: 9.8, z: 0 }
    });
    let bumpTime = 16;
    for (let i = 0; i < 4; i += 1) {
      zeroAccelTracker.feedMotion({
        timeMs: bumpTime,
        acceleration: { x: 0, y: 0, z: 0 },
        accelerationIncludingGravity: { x: 0, y: 16, z: 0 }
      });
      bumpTime += 16;
    }
    const zeroAccelBump = zeroAccelTracker.sample(bumpTime);
    expect(zeroAccelBump.active).toBe(true);
    expect(zeroAccelBump.pitch).toBeGreaterThan(0);
  });

  it("detects a quick flick once per cooldown and suppresses notes around it", () => {
    const tracker = new SensorGestureTracker();
    tracker.feedOrientation(90, 0, 0);
    tracker.feedOrientation(105, 0, 100); // ordinary wave activity
    expect(tracker.sample(100).active).toBe(true);

    const flicked = tracker.feedMotion({
      timeMs: 200,
      acceleration: { x: 0, y: 2, z: 0 },
      rotationRate: { alpha: 600, beta: 0, gamma: 0 }
    });
    expect(flicked).toBe(true);
    expect(tracker.sample(200).active).toBe(false);
    expect(tracker.sample(200 + DEFAULT_SENSOR_CONFIG.flickSuppressMs - 1).active).toBe(false);

    // Same flick inside the cooldown is ignored.
    expect(
      tracker.feedMotion({
        timeMs: 300,
        acceleration: { x: 0, y: 2, z: 0 },
        rotationRate: { alpha: 700, beta: 0, gamma: 0 }
      })
    ).toBe(false);
    expect(
      tracker.feedMotion({
        timeMs: 300 + DEFAULT_SENSOR_CONFIG.flickCooldownMs,
        acceleration: { x: 0, y: 2, z: 0 },
        rotationRate: { alpha: 700, beta: 0, gamma: 0 }
      })
    ).toBe(true);

    // Acceleration peaks can trigger the flick when gyroscope data is absent.
    const viaAccel = new SensorGestureTracker();
    expect(
      viaAccel.feedMotion({
        timeMs: 0,
        acceleration: { x: 0, y: 30, z: 0 },
        rotationRate: null
      })
    ).toBe(true);
  });
});
