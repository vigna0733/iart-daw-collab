import {
  BEAT_PART_PITCH,
  beatHits,
  beatSwingOffset,
  ticksPerBar,
  type InstrumentRef,
  type MixerState,
  type PlaybackSnapshot,
  type Tick
} from "@iart/shared";
import type { PlaybackEvent } from "./scheduler.js";

/** Synthetic track id the engine uses for the auto drum groove (v2.15). */
export const BEAT_TRACK_ID = "__beat__";

/** The groove is a regular Drums track instrument so the synth kit plays it. */
export const BEAT_INSTRUMENT: InstrumentRef = {
  kind: "synth",
  preset: "drums"
};

export const BEAT_MIXER: MixerState = {
  volume: 0.62,
  pan: 0,
  muted: false,
  soloed: false
};

/**
 * Generates auto-beat note events for [fromTick, untilTick) from
 * `snapshot.rhythm` (ported from the reference `beatHits` + `swingOf`).
 *
 * - 16 steps per bar, scaled to the bar length so odd meters still line up;
 * - swing delays odd 16ths (reference behaviour) or off-beat 8ths (jazz),
 * - fills replace the last four 16ths of every 4th bar.
 */
export function buildBeatEvents(
  snapshot: PlaybackSnapshot,
  fromTick: Tick,
  untilTick: Tick
): PlaybackEvent[] {
  const rhythm = snapshot.rhythm;
  if (!rhythm || rhythm.style === "none" || untilTick <= fromTick) {
    return [];
  }
  const barTicks = ticksPerBar(snapshot.timeSignature, snapshot.ppq);
  if (!Number.isFinite(barTicks) || barTicks <= 0) {
    return [];
  }
  const step16 = barTicks / 16;
  const events: PlaybackEvent[] = [];
  const firstBar = Math.floor(fromTick / barTicks);
  const lastBar = Math.floor((untilTick - 1) / barTicks);
  for (let bar = firstBar; bar <= lastBar; bar += 1) {
    const barStart = bar * barTicks;
    for (let step = 0; step < 16; step += 1) {
      const hits = beatHits(rhythm.style, rhythm.busy, rhythm.fills, bar, step);
      if (hits.length === 0) {
        continue;
      }
      const swing = beatSwingOffset(rhythm.style, step, step16, rhythm.swing);
      const startTick = barStart + step * step16 + swing;
      if (startTick < fromTick || startTick >= untilTick) {
        continue;
      }
      for (const part of hits) {
        events.push({
          trackId: BEAT_TRACK_ID,
          pitch: BEAT_PART_PITCH[part],
          startTick,
          durationTick: step16,
          // Off-beat hi-hats are softer, like the reference's .7 hat volume.
          velocity: part === "hat" && step % 4 !== 0 ? 72 : 100
        });
      }
    }
  }
  return events.sort(compareBeatEvents);
}

function compareBeatEvents(a: PlaybackEvent, b: PlaybackEvent): number {
  if (a.startTick !== b.startTick) {
    return a.startTick - b.startTick;
  }
  return a.pitch - b.pitch;
}

/** Loop length in ticks for a snapshot, or 0 when looping is off. */
export function loopLengthTicks(snapshot: PlaybackSnapshot): number {
  if (!snapshot.loopBars) {
    return 0;
  }
  const barTicks = ticksPerBar(snapshot.timeSignature, snapshot.ppq);
  return Number.isFinite(barTicks) && barTicks > 0
    ? snapshot.loopBars * barTicks
    : 0;
}

/** Wraps a tick into [0, loopLength); a non-positive loop length is identity. */
export function wrapLoopTick(tick: number, loopLength: number): number {
  if (!(loopLength > 0)) {
    return tick;
  }
  return ((tick % loopLength) + loopLength) % loopLength;
}
