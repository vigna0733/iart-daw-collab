import {
  DRUM_LABELS,
  SEQUENCER_DRUM_TRACKS,
  isSequencerMelodicTrack
} from "@iart/shared";
import type {
  HarmonicProgressionId,
  SequencerDrumTrackId,
  SequencerMelodicTrackId,
  SequencerScale,
  SequencerTrackId
} from "@iart/shared";

/** Numeric per-lane fields that can be dragged on a slider (all 0–100 or 0–1). */
export type TrackNumericField =
  | "level"
  | "density"
  | "lpVal"
  | "revVal"
  | "dlyVal"
  | "spreadVal";

/**
 * Modal-16 lane colours. Melodic lanes are bright and drums are pastel, so the
 * active step fill reads well against the neutral dark surfaces.
 */
export const LANE_COLORS: Record<SequencerTrackId, string> = {
  melody: "#72f09a",
  chords: "#70ccff",
  bass: "#ffbe40",
  kick: "#e878c0",
  snare: "#d4bc48",
  hihat: "#48d8a8",
  clap: "#e890a8",
  openhat: "#68b8f8"
};

export const MELODIC_LABELS: Record<SequencerMelodicTrackId, string> = {
  melody: "MELODY",
  chords: "CHORDS",
  bass: "BASS"
};

/** Lanes are numbered 1–3 (melodic), 4 (drum group) and 5–9 (individual drums). */
export const MELODIC_INDEX: Record<SequencerMelodicTrackId, number> = {
  melody: 1,
  chords: 2,
  bass: 3
};

export const DRUM_INDEX: Record<SequencerDrumTrackId, number> = {
  kick: 5,
  snare: 6,
  hihat: 7,
  clap: 8,
  openhat: 9
};

export function laneLabel(track: SequencerTrackId): string {
  return isSequencerMelodicTrack(track) ? MELODIC_LABELS[track] : DRUM_LABELS[track];
}

export const SCALE_LABELS: Record<SequencerScale, string> = {
  dorian: "Dorian 多利亚",
  phrygian: "Phrygian 弗里几亚",
  aeolian: "Aeolian 爱奥利亚",
  pentatonic: "Pentatonic 五声",
  mixolydian: "Mixolydian 混合利底亚"
};

export const PROGRESSION_LABELS: Record<HarmonicProgressionId, string> = {
  STATIC: "STATIC 静止",
  "i-bVII": "i → ♭VII",
  "i-bII": "i → ♭II（半音上行）",
  "i-bVI": "i → ♭VI",
  "i-bIII": "i → ♭III",
  "i-iv": "i → iv",
  "i-bVI-bVII": "i → ♭VI → ♭VII",
  "i-bIII-bVII": "i → ♭III → ♭VII",
  "i-iv-bVII": "i → iv → ♭VII",
  CIRCLE4: "CIRCLE4 四度圈",
  CIRCLE5: "CIRCLE5 五度圈"
};

export const TRACK_FIELD_LABELS: Record<TrackNumericField, string> = {
  level: "音量",
  density: "密度",
  lpVal: "低通",
  revVal: "混响",
  dlyVal: "延迟",
  spreadVal: "声场"
};

/**
 * Keyboard mute/solo slots: 1–3 melodic lanes, 4 the whole drum group, 5–9
 * individual drum lanes (same layout as modal-16).
 */
export const DIGIT_LANES: Record<number, { lanes: readonly SequencerTrackId[]; label: string }> = {
  1: { lanes: ["melody"], label: "MELODY" },
  2: { lanes: ["chords"], label: "CHORDS" },
  3: { lanes: ["bass"], label: "BASS" },
  4: { lanes: SEQUENCER_DRUM_TRACKS, label: "鼓组" },
  5: { lanes: ["kick"], label: "KICK" },
  6: { lanes: ["snare"], label: "SNARE" },
  7: { lanes: ["hihat"], label: "HI-HAT" },
  8: { lanes: ["clap"], label: "CLAP" },
  9: { lanes: ["openhat"], label: "OPEN HT" }
};

export function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) return error.message;
  if (typeof error === "string" && error.trim().length > 0) return error;
  return "未知错误";
}
