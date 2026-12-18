import type { InstrumentRef } from "@iart/shared";

/** Drum tracks edit kick/snare/hat bands instead of pitch rows. */
/* ----------------------------------------------------------------- drums */

export interface DrumZone {
  id: "hat" | "snare" | "kick";
  label: string;
  /** GM drum key; the sampler maps it onto the CC0 kit. */
  pitch: number;
}

/** Top → bottom, same layout as the reference board. */
export const DRUM_ZONES: readonly DrumZone[] = [
  { id: "hat", label: "踩镲", pitch: 42 },
  { id: "snare", label: "军鼓", pitch: 38 },
  { id: "kick", label: "底鼓", pitch: 36 }
];

/** A drum track gets zone editing instead of pitch editing. */
export function isDrumTrack(instrument?: InstrumentRef | null): boolean {
  // Both the CC0 sampler kit and the synthesised "drums" recipe (v2.12).
  return !!instrument && /drum|perc/i.test(instrument.preset);
}

/** Vertical position inside the canvas → the drum zone's GM key. */
export function drumPitchForY(y: number, height: number): number {
  const fallback = DRUM_ZONES[0]?.pitch ?? 42;
  if (!Number.isFinite(y) || !Number.isFinite(height) || height <= 0) {
    return fallback;
  }
  const ratio = Math.max(0, Math.min(0.999, y / height));
  const zone = DRUM_ZONES[Math.floor(ratio * DRUM_ZONES.length)];
  return zone?.pitch ?? fallback;
}

/** Which band a stored note belongs to (unknown pitches snap by range). */
export function drumZoneForPitch(pitch: number): DrumZone {
  if (pitch >= 40) {
    return DRUM_ZONES[0] ?? { id: "hat", label: "踩镲", pitch: 42 };
  }
  if (pitch >= 37) {
    return DRUM_ZONES[1] ?? { id: "snare", label: "军鼓", pitch: 38 };
  }
  return DRUM_ZONES[2] ?? { id: "kick", label: "底鼓", pitch: 36 };
}

/** Index of the band for a pitch: 0 = top (hat), 2 = bottom (kick). */
export function drumZoneIndex(pitch: number): number {
  const zone = drumZoneForPitch(pitch);
  const index = DRUM_ZONES.findIndex((candidate) => candidate.id === zone.id);
  return index < 0 ? 0 : index;
}
