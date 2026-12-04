/**
 * Pure time/grid helpers.
 *
 * Model positions are integer ticks; seconds only appear at the audio
 * boundary. A "grid unit" is the project's minimum editable duration, derived
 * from PPQ and the grid division (e.g. 1/16 at PPQ 960 = 240 ticks).
 */

import { PPQ, type GridDivision, type TimeSignature } from "./model.js";

export type SnapMode = "nearest" | "floor" | "ceil";

export interface BarBeatTick {
  /** 1-based bar. */
  bar: number;
  /** 1-based beat inside the bar. */
  beat: number;
  /** Tick offset inside the beat. */
  tickInBeat: number;
}

export function assertValidBpm(bpm: number): void {
  if (!Number.isFinite(bpm) || bpm <= 0) {
    throw new RangeError(`bpm must be a positive finite number, got ${bpm}`);
  }
}

export function assertValidPpq(ppq: number): void {
  if (!Number.isInteger(ppq) || ppq <= 0) {
    throw new RangeError(`ppq must be a positive integer, got ${ppq}`);
  }
}

/** Ticks in one grid unit. 1/16 at PPQ 960 => 240 ticks. */
export function ticksPerGrid(ppq: number, grid: GridDivision): number {
  assertValidPpq(ppq);
  const unit = (4 * ppq) / grid;
  if (!Number.isInteger(unit) || unit <= 0) {
    throw new RangeError(
      `ppq ${ppq} cannot be divided by grid 1/${grid} without fractions`
    );
  }
  return unit;
}

/** Seconds per tick at a constant tempo. */
export function secondsPerTick(bpm: number, ppq: number = PPQ): number {
  assertValidBpm(bpm);
  assertValidPpq(ppq);
  return 60 / (bpm * ppq);
}

export function ticksToSeconds(
  ticks: number,
  bpm: number,
  ppq: number = PPQ
): number {
  if (!Number.isFinite(ticks)) {
    throw new RangeError(`ticks must be finite, got ${ticks}`);
  }
  return ticks * secondsPerTick(bpm, ppq);
}

export function secondsToTicks(
  seconds: number,
  bpm: number,
  ppq: number = PPQ
): number {
  if (!Number.isFinite(seconds)) {
    throw new RangeError(`seconds must be finite, got ${seconds}`);
  }
  return seconds / secondsPerTick(bpm, ppq);
}

export function roundToTick(ticks: number): number {
  return Math.round(ticks);
}

/** Musical position in quarter notes (beat unit of PPQ). */
export function ticksToQuarterNotes(ticks: number, ppq: number = PPQ): number {
  assertValidPpq(ppq);
  return ticks / ppq;
}

export function quarterNotesToTicks(
  quarterNotes: number,
  ppq: number = PPQ
): number {
  assertValidPpq(ppq);
  return quarterNotes * ppq;
}

/** Ticks in one beat of the given time signature signature. */
export function ticksPerBeat(
  timeSignature: TimeSignature,
  ppq: number = PPQ
): number {
  assertValidPpq(ppq);
  const ticks = (4 * ppq) / timeSignature.denominator;
  if (!Number.isInteger(ticks) || ticks <= 0) {
    throw new RangeError(
      `ppq ${ppq} cannot represent a 1/${timeSignature.denominator} beat`
    );
  }
  return ticks;
}

export function ticksPerBar(
  timeSignature: TimeSignature,
  ppq: number = PPQ
): number {
  return ticksPerBeat(timeSignature, ppq) * timeSignature.numerator;
}

export function beatsToTicks(
  beats: number,
  timeSignature: TimeSignature,
  ppq: number = PPQ
): number {
  return beats * ticksPerBeat(timeSignature, ppq);
}

export function barsToTicks(
  bars: number,
  timeSignature: TimeSignature,
  ppq: number = PPQ
): number {
  return bars * ticksPerBar(timeSignature, ppq);
}

/**
 * Converts an absolute tick to 1-based bar/beat plus tick-in-beat.
 * Negative positions are not valid transport positions.
 */
export function tickToBarBeat(
  tick: number,
  timeSignature: TimeSignature,
  ppq: number = PPQ
): BarBeatTick {
  if (!Number.isFinite(tick) || tick < 0) {
    throw new RangeError(`tick must be a non-negative number, got ${tick}`);
  }
  const beatsPerBar = timeSignature.numerator;
  const ticksBeat = ticksPerBeat(timeSignature, ppq);
  const ticksBar = ticksBeat * beatsPerBar;
  const position = Math.floor(tick);
  const whole = Math.floor(position / ticksBar);
  const inBar = position - whole * ticksBar;
  const beatIndex = Math.floor(inBar / ticksBeat);
  return {
    bar: whole + 1,
    beat: beatIndex + 1,
    tickInBeat: inBar - beatIndex * ticksBeat
  };
}

/** Formats a transport position as `bar.beat.tick`, e.g. `2.3.120`. */
export function formatBarBeatTick(
  tick: number,
  timeSignature: TimeSignature,
  ppq: number = PPQ
): string {
  const position = tickToBarBeat(tick, timeSignature, ppq);
  return `${position.bar}.${position.beat}.${position.tickInBeat
    .toString()
    .padStart(3, "0")}`;
}

export function isTickAligned(tick: number, unit: number): boolean {
  if (!Number.isFinite(tick) || !Number.isFinite(unit) || unit <= 0) {
    return false;
  }
  return Math.abs(tick / unit - Math.round(tick / unit)) < 1e-9;
}

export function snapTick(
  tick: number,
  unit: number,
  mode: SnapMode = "nearest"
): number {
  if (!Number.isFinite(unit) || unit <= 0) {
    throw new RangeError(`unit must be a positive number, got ${unit}`);
  }
  const ratio = tick / unit;
  const snapped =
    mode === "floor"
      ? Math.floor(ratio)
      : mode === "ceil"
        ? Math.ceil(ratio)
        : Math.round(ratio);
  return snapped * unit;
}

/** Duration of one grid unit in seconds at the given tempo. */
export function gridSeconds(
  ppq: number,
  grid: GridDivision,
  bpm: number
): number {
  return ticksToSeconds(ticksPerGrid(ppq, grid), bpm, ppq);
}
