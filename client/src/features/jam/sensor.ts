/**
 * Pure motion interpretation for the "体感指挥" sensor overlay (v3.5).
 *
 * The real-time notes are quantized to the master 16-step clock by the audio
 * engine; this module only turns device orientation / motion samples into:
 *   - a pitch axis (up/down): a fusion of phone tilt (beta) and vertical
 *     linear motion (accelerometer Y), both smoothed and calibrated;
 *   - a sidechain axis (left/right): beta-like fusion of gamma tilt and
 *     horizontal linear motion (accelerometer X);
 *   - an "activity" latch so a step only gets a live note while the phone is
 *     actually being waved up/down (holding still rests);
 *   - quick-flick detection (high rotation-rate / acceleration peak) used by
 *     the UI to cycle the controlled lane's instrument.
 *
 * Frameworks/browsers call `feedOrientation`/`feedMotion` from device events
 * and `sample(now)` when needed (engine step provider + UI telemetry). Every
 * timestamp is caller-provided milliseconds so the logic stays deterministic
 * and testable without Web APIs.
 */

export interface SensorVector {
  x: number;
  y: number;
  z: number;
}

export interface SensorRotationRate {
  alpha: number;
  beta: number;
  gamma: number;
}

export interface SensorMotionSample {
  timeMs: number;
  /** Gravity-removed linear acceleration (m/s²), if the device provides it. */
  acceleration?: SensorVector | null;
  /** Raw accelerometer reading including gravity (m/s²). */
  accelerationIncludingGravity?: SensorVector | null;
  /** Gyroscope rotation rate in deg/s, if available. */
  rotationRate?: SensorRotationRate | null;
}

export interface SensorConfig {
  /** Degrees of tilt that span the full pitch range (-1..1). */
  pitchRangeDeg: number;
  /** Degrees of tilt that span the full sidechain range (-1..1). */
  sidechainRangeDeg: number;
  /** Vertical tilt speed (deg/s) that counts as "waving". */
  verticalActivityDegPerSec: number;
  /** Vertical linear acceleration (m/s²) that counts as "waving". */
  motionActivityAccel: number;
  /** How long after the last upward/downward motion a step may still fire. */
  activeHoldMs: number;
  /** How much of the pitch/sidechain signal comes from motion vs. tilt. */
  motionWeight: number;
  /** Rotation-rate and linear-acceleration thresholds for a quick flick. */
  flickRotationDegPerSec: number;
  flickAcceleration: number;
  /** Minimum gap between flick detections. */
  flickCooldownMs: number;
  /** Notes are suppressed briefly around a flick so it does not play a note. */
  flickSuppressMs: number;
}

export const DEFAULT_SENSOR_CONFIG: Readonly<Required<SensorConfig>> = {
  pitchRangeDeg: 38,
  sidechainRangeDeg: 38,
  verticalActivityDegPerSec: 28,
  motionActivityAccel: 1.4,
  activeHoldMs: 260,
  motionWeight: 0.45,
  flickRotationDegPerSec: 520,
  flickAcceleration: 26,
  flickCooldownMs: 700,
  flickSuppressMs: 160
};

export interface SensorSnapshot {
  /** True once orientation or motion has produced a usable baseline. */
  calibrated: boolean;
  /** Pitch axis, -1..1 (negative = lower, positive = higher). */
  pitch: number;
  /** Sidechain axis, -1..1 (negative = lower, positive = higher). */
  sidechain: number;
  /** True when a step sampled right now should trigger a live note. */
  active: boolean;
  /** True only while orientation samples are being received. */
  hasOrientation: boolean;
  /** True while motion samples are being received. */
  hasMotion: boolean;
}

/** Shortest signed angular distance from `from` to `to` in degrees (-180..180). */
export function shortestAngleDeltaDegrees(from: number, to: number): number {
  let delta = (to - from) % 360;
  if (delta > 180) delta -= 360;
  if (delta < -180) delta += 360;
  return delta;
}

function clampSigned(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(-1, Math.min(1, value));
}

/**
 * Maps the -1..1 pitch axis to a note in a lane's mode/octave pool: calibrated
 * neutral (0) is the middle of the pool, +1 the highest note, -1 the lowest.
 */
export function sensorNoteForLane(
  pool: readonly number[],
  pitch: number
): number | null {
  if (pool.length === 0) {
    return null;
  }
  const normalized = clampSigned(pitch);
  const index = Math.max(
    0,
    Math.min(pool.length - 1, Math.round(((normalized + 1) / 2) * (pool.length - 1)))
  );
  return pool[index] ?? null;
}

/** Adds the left/right sidechain delta to the current FX base, clamped 0..1. */
export function sensorSidechainValue(base: number, sidechain: number): number {
  const safeBase = Number.isFinite(base) ? base : 0;
  return Math.max(0, Math.min(1, safeBase + clampSigned(sidechain)));
}

export class SensorGestureTracker {
  private config: Required<SensorConfig>;
  /** Orientation baseline (calibrated neutral) and smoothed raw angles. */
  private baseBeta: number | null = null;
  private baseGamma: number | null = null;
  private rawBeta: number | null = null;
  private rawGamma: number | null = null;
  private smoothBeta = 0;
  private smoothGamma = 0;
  private lastOrientationMs: number | null = null;
  private orientationSeen = false;
  /** Motion-derived signals (normalized vertical/horizontal velocity). */
  private gravity: SensorVector | null = null;
  private smoothAccelX = 0;
  private smoothAccelY = 0;
  private motionX = 0;
  private motionY = 0;
  private lastMotionMs: number | null = null;
  private motionSeen = false;
  private lastActivityMs = -Infinity;
  private lastFlickMs = -Infinity;
  private suppressUntilMs = -Infinity;

  constructor(config: Partial<SensorConfig> = {}) {
    this.config = { ...DEFAULT_SENSOR_CONFIG, ...config };
  }

  /** Snapshot of the current calibration state (used by the UI). */
  get hasOrientation(): boolean {
    return this.orientationSeen;
  }

  get hasMotion(): boolean {
    return this.motionSeen;
  }

  /**
   * Re-centres the pitch/sidechain controls on the phone's current pose and
   * clears motion velocity/activity. If no orientation has arrived yet the
   * next orientation sample becomes the baseline automatically.
   */
  calibrate(): void {
    if (this.rawBeta !== null && this.rawGamma !== null) {
      this.baseBeta = this.rawBeta;
      this.baseGamma = this.rawGamma;
      this.smoothBeta = this.rawBeta;
      this.smoothGamma = this.rawGamma;
    } else {
      this.baseBeta = null;
      this.baseGamma = null;
    }
    this.motionX = 0;
    this.motionY = 0;
    this.smoothAccelX = 0;
    this.smoothAccelY = 0;
    this.gravity = null;
    this.lastMotionMs = null;
    this.lastActivityMs = -Infinity;
    this.lastFlickMs = -Infinity;
    this.suppressUntilMs = -Infinity;
  }

  /** Feeds a deviceorientation sample (degrees). Returns nothing. */
  feedOrientation(beta: number, gamma: number, timeMs: number): void {
    if (!Number.isFinite(beta) || !Number.isFinite(gamma) || !Number.isFinite(timeMs)) {
      return;
    }
    this.orientationSeen = true;
    if (this.baseBeta === null || this.baseGamma === null) {
      // First valid sample is the automatic neutral pose.
      this.baseBeta = beta;
      this.baseGamma = gamma;
      this.rawBeta = beta;
      this.rawGamma = gamma;
      this.smoothBeta = beta;
      this.smoothGamma = gamma;
      this.lastOrientationMs = timeMs;
      return;
    }
    const previousMs = this.lastOrientationMs ?? timeMs;
    const dtSec = Math.max(0.004, Math.min(0.1, (timeMs - previousMs) / 1000));
    this.lastOrientationMs = timeMs;

    const previousBeta = this.rawBeta ?? beta;
    const previousGamma = this.rawGamma ?? gamma;
    const deltaBeta = shortestAngleDeltaDegrees(previousBeta, beta);
    const deltaGamma = shortestAngleDeltaDegrees(previousGamma, gamma);
    this.rawBeta = beta;
    this.rawGamma = gamma;

    const betaSpeed = Math.abs(deltaBeta) / dtSec;
    if (betaSpeed >= this.config.verticalActivityDegPerSec) {
      this.lastActivityMs = timeMs;
    }

    // Exponential smoothing with wrap-safe deltas.
    const alpha = 0.35;
    this.smoothBeta += deltaBeta * alpha;
    this.smoothGamma += deltaGamma * alpha;
  }

  /**
   * Feeds a devicemotion sample. Returns true when a quick flick (instrument
   * switch gesture) was detected on this sample.
   */
  feedMotion(sample: SensorMotionSample): boolean {
    const { timeMs } = sample;
    if (!Number.isFinite(timeMs)) {
      return false;
    }
    this.motionSeen = true;
    const linear = this.linearAcceleration(sample);
    const ax = linear.x;
    const ay = linear.y;
    const az = linear.z;

    const previousMs = this.lastMotionMs ?? timeMs;
    const dtSec = Math.max(0.004, Math.min(0.1, (timeMs - previousMs) / 1000));
    this.lastMotionMs = timeMs;

    const accelAlpha = 1 - Math.exp(-dtSec / 0.12);
    this.smoothAccelX += (ax - this.smoothAccelX) * accelAlpha;
    this.smoothAccelY += (ay - this.smoothAccelY) * accelAlpha;

    if (Math.abs(this.smoothAccelY) >= this.config.motionActivityAccel) {
      this.lastActivityMs = timeMs;
    }

    // Leaky velocity estimate: an up/down stroke leaves a signed vertical
    // motion pulse that decays back to 0 when the phone is still.
    const decay = Math.exp(-dtSec / 0.35);
    const gain = 4;
    this.motionX = clampSigned(this.motionX * decay + this.smoothAccelX * dtSec * gain);
    this.motionY = clampSigned(this.motionY * decay + this.smoothAccelY * dtSec * gain);

    const flick = this.detectFlick(sample, ax, ay, az, timeMs);
    return flick;
  }

  /** Snapshot for step triggering / UI telemetry at `nowMs`. */
  sample(nowMs: number): SensorSnapshot {
    const hasOrientation = this.orientationSeen && this.baseBeta !== null && this.baseGamma !== null;
    const calibrated = hasOrientation || this.motionSeen;
    let tiltPitch = 0;
    let tiltSidechain = 0;
    if (hasOrientation && this.baseBeta !== null && this.baseGamma !== null) {
      tiltPitch = clampSigned(
        shortestAngleDeltaDegrees(this.baseBeta, this.smoothBeta) / this.config.pitchRangeDeg
      );
      tiltSidechain = clampSigned(
        shortestAngleDeltaDegrees(this.baseGamma, this.smoothGamma) / this.config.sidechainRangeDeg
      );
    }
    const motion = this.config.motionWeight;
    const tilt = 1 - motion;
    const pitch = clampSigned(tiltPitch * tilt + this.motionY * motion);
    const sidechain = clampSigned(tiltSidechain * tilt + this.motionX * motion);
    const active =
      calibrated &&
      nowMs >= this.suppressUntilMs &&
      nowMs - this.lastActivityMs <= this.config.activeHoldMs;
    return {
      calibrated,
      pitch,
      sidechain,
      active,
      hasOrientation: this.orientationSeen,
      hasMotion: this.motionSeen
    };
  }

  /** Gravity-removed linear acceleration; falls back to a high-pass filter. */
  private linearAcceleration(sample: SensorMotionSample): SensorVector {
    const accel = sample.acceleration;
    const accelVector: SensorVector | null =
      accel &&
      Number.isFinite(accel.x) &&
      Number.isFinite(accel.y) &&
      Number.isFinite(accel.z)
        ? { x: accel.x, y: accel.y, z: accel.z }
        : null;
    const including = sample.accelerationIncludingGravity;
    const includingVector: SensorVector | null =
      including &&
      Number.isFinite(including.x) &&
      Number.isFinite(including.y) &&
      Number.isFinite(including.z)
        ? { x: including.x, y: including.y, z: including.z }
        : null;
    const accelIsZero =
      accelVector !== null &&
      accelVector.x === 0 &&
      accelVector.y === 0 &&
      accelVector.z === 0;
    // Some Android browsers expose `acceleration` as all zeros even while
    // moving; in that case derive linear acceleration from gravity-inclusive
    // data instead.
    if (accelVector && !(accelIsZero && includingVector)) {
      return accelVector;
    }
    if (!includingVector) {
      return accelVector ?? { x: 0, y: 0, z: 0 };
    }
    const raw = includingVector;
    if (!this.gravity) {
      this.gravity = { x: raw.x, y: raw.y, z: raw.z };
      return { x: 0, y: 0, z: 0 };
    }
    // Low-pass gravity estimate (alpha ≈ 0.85) then subtract it.
    const alpha = 0.15;
    this.gravity = {
      x: this.gravity.x * (1 - alpha) + raw.x * alpha,
      y: this.gravity.y * (1 - alpha) + raw.y * alpha,
      z: this.gravity.z * (1 - alpha) + raw.z * alpha
    };
    return {
      x: raw.x - this.gravity.x,
      y: raw.y - this.gravity.y,
      z: raw.z - this.gravity.z
    };
  }

  private detectFlick(
    sample: SensorMotionSample,
    ax: number,
    ay: number,
    az: number,
    timeMs: number
  ): boolean {
    if (timeMs - this.lastFlickMs < this.config.flickCooldownMs) {
      return false;
    }
    // While an arm is being waved the acceleration is high, but a quick flick
    // is much sharper: require a high rotation-rate peak and/or a strong
    // linear-acceleration spike.
    const rotation = sample.rotationRate;
    let rotationMagnitude = 0;
    if (rotation) {
      const a = Number.isFinite(rotation.alpha) ? rotation.alpha : 0;
      const b = Number.isFinite(rotation.beta) ? rotation.beta : 0;
      const c = Number.isFinite(rotation.gamma) ? rotation.gamma : 0;
      rotationMagnitude = Math.sqrt(a * a + b * b + c * c);
    }
    const accelMagnitude = Math.sqrt(ax * ax + ay * ay + az * az);
    const flick =
      rotationMagnitude >= this.config.flickRotationDegPerSec ||
      accelMagnitude >= this.config.flickAcceleration;
    if (!flick) {
      return false;
    }
    this.lastFlickMs = timeMs;
    this.suppressUntilMs = timeMs + this.config.flickSuppressMs;
    return true;
  }
}
