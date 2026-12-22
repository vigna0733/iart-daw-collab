/**
 * Browser glue for the sensor overlay: permission requests (iOS 13+ requires
 * `DeviceMotionEvent.requestPermission()` / `DeviceOrientationEvent.requestPermission()`
 * from a user gesture, and modern browsers only expose sensors on HTTPS or
 * localhost) plus window event listeners that feed the pure tracker.
 *
 * The permission calls are started synchronously in the caller's click/tap
 * handler so Safari's transient user activation is preserved.
 */

import type { SensorMotionSample, SensorRotationRate, SensorVector } from "./sensor.js";

export type SensorPermissionState = "granted" | "denied" | "unsupported";

export interface SensorAccessResult {
  orientation: SensorPermissionState;
  motion: SensorPermissionState;
  secureContext: boolean;
}

interface PermissionCapableConstructor {
  requestPermission?: () => Promise<"granted" | "denied">;
}

type SensorWindow = Window & {
  DeviceOrientationEvent?: PermissionCapableConstructor;
  DeviceMotionEvent?: PermissionCapableConstructor;
  isSecureContext?: boolean;
};

function askPermission(
  ctor: PermissionCapableConstructor | undefined
): Promise<SensorPermissionState> {
  if (typeof ctor === "undefined") {
    return Promise.resolve("unsupported");
  }
  const request = ctor.requestPermission;
  if (typeof request !== "function") {
    // Android Chrome / desktop: no explicit permission prompt; listeners may
    // still produce data (on insecure origins they may simply stay silent).
    return Promise.resolve("granted");
  }
  try {
    const result = request.call(ctor);
    return Promise.resolve(result)
      .then((state) => (state === "granted" ? "granted" : "denied"))
      .catch(() => "denied" as const);
  } catch {
    return Promise.resolve("denied");
  }
}

/**
 * Requests orientation + motion access. Call directly from a click/tap handler
 * (no awaits before calling) so the permission prompts stay inside the gesture.
 */
export function requestSensorAccess(): Promise<SensorAccessResult> {
  if (typeof window === "undefined") {
    return Promise.resolve({
      orientation: "unsupported",
      motion: "unsupported",
      secureContext: false
    });
  }
  const scope = window as SensorWindow;
  const secureContext = scope.isSecureContext !== false;
  // Start both permission prompts synchronously, before any await.
  const orientationPromise = askPermission(scope.DeviceOrientationEvent);
  const motionPromise = askPermission(scope.DeviceMotionEvent);
  return Promise.all([orientationPromise, motionPromise]).then(([orientation, motion]) => ({
    orientation,
    motion,
    secureContext
  }));
}

export interface SensorEventHandlers {
  onOrientation(beta: number, gamma: number, timeMs: number): void;
  onMotion(sample: SensorMotionSample): void;
}

export interface SensorEventHandle {
  stop(): void;
}

function readVector(value: unknown): SensorVector | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  const x = candidate.x;
  const y = candidate.y;
  const z = candidate.z;
  if (
    typeof x !== "number" ||
    typeof y !== "number" ||
    typeof z !== "number" ||
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(z)
  ) {
    return null;
  }
  return { x, y, z };
}

function readRotation(value: unknown): SensorRotationRate | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  const alpha = candidate.alpha;
  const beta = candidate.beta;
  const gamma = candidate.gamma;
  if (typeof alpha !== "number" && typeof beta !== "number" && typeof gamma !== "number") {
    return null;
  }
  return {
    alpha: typeof alpha === "number" && Number.isFinite(alpha) ? alpha : 0,
    beta: typeof beta === "number" && Number.isFinite(beta) ? beta : 0,
    gamma: typeof gamma === "number" && Number.isFinite(gamma) ? gamma : 0
  };
}

/** Subscribes the global deviceorientation/devicemotion events. */
export function attachSensorEvents(handlers: SensorEventHandlers): SensorEventHandle {
  if (typeof window === "undefined") {
    return { stop(): void {} };
  }
  const onOrientation = (event: Event): void => {
    const orientation = event as DeviceOrientationEvent;
    if (
      typeof orientation.beta !== "number" ||
      typeof orientation.gamma !== "number" ||
      !Number.isFinite(orientation.beta) ||
      !Number.isFinite(orientation.gamma)
    ) {
      return;
    }
    handlers.onOrientation(orientation.beta, orientation.gamma, performance.now());
  };
  const onMotion = (event: Event): void => {
    const motion = event as DeviceMotionEvent;
    handlers.onMotion({
      timeMs: performance.now(),
      acceleration: readVector(motion.acceleration),
      accelerationIncludingGravity: readVector(motion.accelerationIncludingGravity),
      rotationRate: readRotation(motion.rotationRate)
    });
  };
  window.addEventListener("deviceorientation", onOrientation);
  window.addEventListener("devicemotion", onMotion);
  return {
    stop(): void {
      window.removeEventListener("deviceorientation", onOrientation);
      window.removeEventListener("devicemotion", onMotion);
    }
  };
}
