/**
 * Step-clock maintenance helper for the jam look-ahead scheduler.
 *
 * Mobile WebViews occasionally stall the main thread past the look-ahead
 * window (React renders, GC, tab switches). Scheduling every past-due step at
 * once produces audible bursts; instead advance the clock past skipped steps
 * while allowing at most a small (< half a step) late trigger.
 */

export interface JamClockRecovery {
  /** Number of whole steps skipped to catch up with `now`. */
  skipped: number;
  nextStepTime: number;
  nextStepIndex: number;
}

export function recoverLateStepClock(
  nextStepTime: number,
  nextStepIndex: number,
  now: number,
  stepSeconds: number,
  stepCount: number,
  toleranceSeconds?: number
): JamClockRecovery {
  if (
    !Number.isFinite(nextStepTime) ||
    !Number.isFinite(nextStepIndex) ||
    !Number.isFinite(now) ||
    !Number.isFinite(stepSeconds) ||
    stepSeconds <= 0 ||
    stepCount <= 0
  ) {
    return { skipped: 0, nextStepTime, nextStepIndex };
  }
  const tolerance = Math.max(
    0,
    toleranceSeconds ?? Math.min(0.12, stepSeconds * 0.5)
  );
  const cutoff = now - tolerance;
  if (nextStepTime >= cutoff) {
    return { skipped: 0, nextStepTime, nextStepIndex };
  }
  const skipped = Math.ceil((cutoff - nextStepTime) / stepSeconds);
  const wrappedIndex =
    (((nextStepIndex + skipped) % stepCount) + stepCount) % stepCount;
  return {
    skipped,
    nextStepTime: nextStepTime + skipped * stepSeconds,
    nextStepIndex: wrappedIndex
  };
}
