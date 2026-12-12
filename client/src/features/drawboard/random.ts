import { createNote, scalePitchSet } from "@iart/shared";
import type { Clip, MusicalKey, Note } from "@iart/shared";
import { gridUnit, type PianoRollViewport } from "../pianoroll/grid";
import { clipStepCount } from "./cells";
import { DRUM_ZONES } from "./drums";

/** "Surprise me": a playable sketch inside the key or on the drum pads. */
/* -------------------------------------------------------------- surprise */

export interface RandomPatternOptions {
  clip: Clip;
  viewport: PianoRollViewport;
  key?: MusicalKey | null;
  drum?: boolean;
  /** Injectable RNG so the generator is testable. */
  random?: () => number;
}

/**
 * "Surprise me": a playable sketch inside the current key (or the drum zones).
 * Notes always land on grid multiples inside the clip, so the result can be
 * validated by `validateClip` and undone as one step.
 */
export function randomPattern(options: RandomPatternOptions): Note[] {
  const { clip, viewport, key, drum = false } = options;
  const random = options.random ?? Math.random;
  const unit = gridUnit(viewport);
  const steps = clipStepCount(clip.duration, unit);
  if (steps <= 0) {
    return [];
  }

  if (drum) {
    const notes: Note[] = [];
    for (let step = 0; step < steps; step += 1) {
      if (random() < 0.55) {
        continue;
      }
      const roll = random();
      const zone = roll < 0.45 ? DRUM_ZONES[2] : roll < 0.8 ? DRUM_ZONES[1] : DRUM_ZONES[0];
      notes.push(
        createNote({
          pitch: zone?.pitch ?? 36,
          start: step * unit,
          duration: unit,
          velocity: 84 + Math.round(random() * 20)
        })
      );
    }
    return notes;
  }

  const pitches: number[] = [];
  if (key) {
    const legal = scalePitchSet(key);
    for (let pitch = 48; pitch <= 79; pitch += 1) {
      if (legal.has(pitch)) {
        pitches.push(pitch);
      }
    }
  } else {
    for (let pitch = 48; pitch <= 76; pitch += 12) {
      pitches.push(pitch, pitch + 2, pitch + 4, pitch + 7, pitch + 9);
    }
  }
  if (pitches.length === 0) {
    return [];
  }

  const notes: Note[] = [];
  let index = Math.floor(pitches.length / 2);
  let step = 0;
  while (step < steps) {
    if (random() < 0.18) {
      step += 1;
      continue;
    }
    const length = Math.min(steps - step, random() < 0.65 ? 1 : 2);
    const pitch = pitches[Math.max(0, Math.min(pitches.length - 1, index))] ?? 60;
    notes.push(
      createNote({
        pitch,
        start: step * unit,
        duration: length * unit,
        velocity: 78 + Math.round(random() * 30)
      })
    );
    index += Math.round(random() * 4 - 2);
    step += length;
  }
  return notes;
}
