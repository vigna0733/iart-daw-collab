import type { PlaybackSnapshot, Tick, TrackId } from "@iart/shared";

/** Flattened, absolute-tick note event used by the scheduler. */
export interface PlaybackEvent {
  trackId: TrackId;
  pitch: number;
  /** Absolute tick on the project timeline. */
  startTick: Tick;
  /** Remaining length after trimming to the seek position. */
  durationTick: number;
  velocity: number;
}

/**
 * Flattens all clips into note events sorted by start tick.
 * Notes already finished before `fromTick` are dropped; notes overlapping
 * `fromTick` are trimmed so seeking into the middle of a chord still sounds.
 */
export function buildPlaybackEvents(
  snapshot: PlaybackSnapshot,
  fromTick: Tick = 0
): PlaybackEvent[] {
  const events: PlaybackEvent[] = [];

  for (const track of snapshot.tracks) {
    for (const clip of track.content.clips) {
      for (const note of clip.notes) {
        const absoluteStart = clip.start + note.start;
        const absoluteEnd = absoluteStart + note.duration;
        if (absoluteEnd <= fromTick) {
          continue;
        }
        events.push({
          trackId: track.trackId,
          pitch: note.pitch,
          startTick: Math.max(absoluteStart, fromTick),
          durationTick: absoluteEnd - Math.max(absoluteStart, fromTick),
          velocity: note.velocity
        });
      }
    }
  }

  return events.sort(compareEvents);
}

function compareEvents(a: PlaybackEvent, b: PlaybackEvent): number {
  if (a.startTick !== b.startTick) {
    return a.startTick - b.startTick;
  }
  if (a.trackId !== b.trackId) {
    return a.trackId < b.trackId ? -1 : 1;
  }
  return a.pitch - b.pitch;
}

export interface DueEvents {
  due: PlaybackEvent[];
  cursor: number;
}

/**
 * Consumes all events whose start tick is at or before `maxStartTick`.
 * Pure helper so scheduling can be tested without Web Audio.
 */
export function collectDueEvents(
  events: readonly PlaybackEvent[],
  cursor: number,
  maxStartTick: Tick
): DueEvents {
  let index = Math.max(0, cursor);
  const due: PlaybackEvent[] = [];
  while (index < events.length) {
    const event = events[index]!;
    if (event.startTick > maxStartTick) {
      break;
    }
    due.push(event);
    index += 1;
  }
  return { due, cursor: index };
}
