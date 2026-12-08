import {
  PPQ,
  snapTick,
  ticksPerBar,
  ticksPerBeat,
  ticksPerGrid
} from "@iart/shared";
import type {
  GridDivision,
  Note,
  SnapMode,
  TimeSignature,
  Tick
} from "@iart/shared";

/**
 * Viewport math for the piano roll.
 *
 * Everything here is pure: no DOM, no shared state. The view layer turns a
 * `PianoRollViewport` plus notes into pixels, and pixels back into ticks /
 * pitches. Keeping the math separate makes snapping and hit-testing unit
 * testable without a browser.
 */
export interface PianoRollViewport {
  ppq: number;
  grid: GridDivision;
  timeSignature: TimeSignature;
  /** Horizontal scale: pixels per tick. */
  pxPerTick: number;
  /** Vertical scale: pixels per semitone. */
  pxPerPitch: number;
  /** Leftmost visible tick. */
  scrollTick: number;
  /** Vertical scroll offset in pixels from the top of `highPitch`. */
  scrollY: number;
  /** Highest MIDI pitch shown at the top. */
  highPitch: number;
  /** Lowest MIDI pitch shown at the bottom. */
  lowPitch: number;
  width: number;
  height: number;
}

export const MIN_PX_PER_TICK = 0.02;
export const MAX_PX_PER_TICK = 2;
/** How close to a note's right edge the pointer must be to resize. */
export const RESIZE_HANDLE_PX = 6;

export interface ViewportOptions {
  ppq?: number;
  grid?: GridDivision;
  timeSignature?: TimeSignature;
  pxPerTick?: number;
  pxPerPitch?: number;
  scrollTick?: number;
  scrollY?: number;
  highPitch?: number;
  lowPitch?: number;
  width?: number;
  height?: number;
}

export function createViewport(options: ViewportOptions = {}): PianoRollViewport {
  return {
    ppq: options.ppq ?? PPQ,
    grid: options.grid ?? 16,
    timeSignature: options.timeSignature ?? { numerator: 4, denominator: 4 },
    pxPerTick: options.pxPerTick ?? 0.25,
    pxPerPitch: options.pxPerPitch ?? 14,
    scrollTick: options.scrollTick ?? 0,
    scrollY: options.scrollY ?? 0,
    highPitch: options.highPitch ?? 84,
    lowPitch: options.lowPitch ?? 24,
    width: options.width ?? 960,
    height: options.height ?? 480
  };
}

/** Ticks in one grid unit (the smallest editable duration). */
export function gridUnit(viewport: PianoRollViewport): number {
  return ticksPerGrid(viewport.ppq, viewport.grid);
}

export function beatUnit(viewport: PianoRollViewport): number {
  return ticksPerBeat(viewport.timeSignature, viewport.ppq);
}

export function barUnit(viewport: PianoRollViewport): number {
  return ticksPerBar(viewport.timeSignature, viewport.ppq);
}

export function tickToX(tick: number, viewport: PianoRollViewport): number {
  return (tick - viewport.scrollTick) * viewport.pxPerTick;
}

export function xToTick(x: number, viewport: PianoRollViewport): number {
  return viewport.scrollTick + x / viewport.pxPerTick;
}

export function pitchToY(pitch: number, viewport: PianoRollViewport): number {
  return (viewport.highPitch - pitch) * viewport.pxPerPitch - viewport.scrollY;
}

export function yToPitch(y: number, viewport: PianoRollViewport): number {
  const raw =
    viewport.highPitch - Math.floor((y + viewport.scrollY) / viewport.pxPerPitch);
  return Math.min(viewport.highPitch, Math.max(viewport.lowPitch, raw));
}

export function snapToGrid(
  tick: number,
  viewport: PianoRollViewport,
  mode: SnapMode = "nearest"
): Tick {
  return snapTick(tick, gridUnit(viewport), mode);
}

export interface NoteRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function noteToRect(note: Note, viewport: PianoRollViewport): NoteRect {
  return {
    x: tickToX(note.start, viewport),
    y: pitchToY(note.pitch, viewport),
    w: Math.max(2, note.duration * viewport.pxPerTick),
    h: Math.max(2, viewport.pxPerPitch - 1)
  };
}

export interface NoteHit {
  note: Note;
  edge: "body" | "resize";
}

/**
 * Finds the topmost note under a point. Notes are drawn in array order, so the
 * last matching note wins, which matches what the user sees on top.
 */
export function hitTestNote(
  notes: readonly Note[],
  px: number,
  py: number,
  viewport: PianoRollViewport
): NoteHit | null {
  for (let index = notes.length - 1; index >= 0; index -= 1) {
    const note = notes[index];
    if (!note) {
      continue;
    }
    const rect = noteToRect(note, viewport);
    if (px >= rect.x && px <= rect.x + rect.w && py >= rect.y && py <= rect.y + rect.h) {
      const edge =
        px >= rect.x + rect.w - RESIZE_HANDLE_PX ? "resize" : "body";
      return { note, edge };
    }
  }
  return null;
}

/** Zooms around a fixed pixel anchor so the tick under the cursor stays put. */
export function zoomAt(
  viewport: PianoRollViewport,
  factor: number,
  anchorX: number
): PianoRollViewport {
  const pxPerTick = Math.min(
    MAX_PX_PER_TICK,
    Math.max(MIN_PX_PER_TICK, viewport.pxPerTick * factor)
  );
  const anchorTick = xToTick(anchorX, viewport);
  return {
    ...viewport,
    pxPerTick,
    scrollTick: Math.max(0, anchorTick - anchorX / pxPerTick)
  };
}

export function scrollBy(
  viewport: PianoRollViewport,
  deltaXPx: number,
  deltaYPx: number
): PianoRollViewport {
  return {
    ...viewport,
    scrollTick: Math.max(0, viewport.scrollTick + deltaXPx / viewport.pxPerTick),
    scrollY: Math.max(0, viewport.scrollY + deltaYPx)
  };
}

/** The pitch is a black key on a piano keyboard (for row striping). */
export function isBlackKey(pitch: number): boolean {
  const semitone = ((pitch % 12) + 12) % 12;
  return (
    semitone === 1 ||
    semitone === 3 ||
    semitone === 6 ||
    semitone === 8 ||
    semitone === 10
  );
}
