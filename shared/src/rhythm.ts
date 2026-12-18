/**
 * Project rhythm settings (v2.15): a synthesised drum groove + optional loop
 * length, ported from the "Draw a song" beat engine.
 *
 * Styles are 16-step patterns per bar (4/4: one 16th note per step). `busy`
 * adds the reference's extra hits, `fills` plays a tom/snare fill in the last
 * four steps of every 4th bar, and `swing` (0..0.6, the reference's 0-60%
 * slider) delays off-beats: odd 16ths for the original styles, and off-beat
 * 8ths for the v2.17 jazz style (`beatSwingOffset`).
 *
 * All fields are optional on `Project`: an absent `rhythm` means "no auto
 * beat", so v1/v2 projects keep their behaviour unchanged.
 */

export type BeatStyle =
  | "none"
  | "pop"
  | "hiphop"
  | "rock"
  | "house"
  | "lofi"
  | "jazz"
  | "reggaeton"
  | "trap"
  | "bhangra";

export type BeatPart =
  | "kick"
  | "snare"
  | "hat"
  | "ohat"
  | "clap"
  | "rim"
  | "shaker"
  | "tomLow"
  | "tomMid"
  | "tomHigh";

export interface ProjectRhythm {
  style: BeatStyle;
  busy: boolean;
  fills: boolean;
  /** 0..0.6 (0 = straight); off-beat 16ths are delayed by `swing * step`. */
  swing: number;
}

export const BEAT_STYLES: readonly { id: BeatStyle; label: string }[] = [
  { id: "none", label: "无节拍" },
  { id: "pop", label: "流行" },
  { id: "hiphop", label: "嘻哈" },
  { id: "rock", label: "摇滚" },
  { id: "house", label: "浩室" },
  { id: "lofi", label: "Lo-fi" },
  { id: "jazz", label: "爵士" },
  { id: "reggaeton", label: "雷鬼顿" },
  { id: "trap", label: "Trap" },
  { id: "bhangra", label: "Bhangra" }
];

export const DEFAULT_RHYTHM: ProjectRhythm = {
  style: "none",
  busy: false,
  fills: false,
  swing: 0
};

/** Loop lengths offered in the transport (4 or 8 bars). */
export const LOOP_BARS: readonly (4 | 8)[] = [4, 8];

interface BeatStyleDef {
  id: BeatStyle;
  label: string;
  hits?: Partial<Record<BeatPart, readonly number[]>>;
  busy?: Partial<Record<BeatPart, readonly number[]>>;
  /** Swing applied when the style is picked (reference defaults). */
  swing?: number;
  /** Which off-beat is delayed; defaults to the reference's odd 16ths. */
  swingKind?: "16" | "8";
}

const even = (count: number): number[] =>
  Array.from({ length: count }, (_, index) => index * (16 / count));

/** Ported from the reference's BEATS table (16 sixteenths per bar). */
const BEAT_STYLES_DEF: readonly BeatStyleDef[] = [
  { id: "none", label: "无节拍" },
  {
    id: "pop",
    label: "流行",
    hits: { kick: [0, 8], snare: [4, 12], hat: even(8) },
    busy: { kick: [6, 10], hat: even(16), snare: [15] }
  },
  {
    id: "hiphop",
    label: "嘻哈",
    hits: { kick: [0, 7, 10], snare: [4, 12], hat: even(8) },
    busy: { kick: [3, 15], hat: even(16), snare: [11] },
    swing: 0.25
  },
  {
    id: "rock",
    label: "摇滚",
    hits: { kick: [0, 8, 10], snare: [4, 12], hat: even(8) },
    busy: { kick: [6, 14], snare: [14, 15], ohat: [14] }
  },
  {
    id: "house",
    label: "浩室",
    hits: { kick: [0, 4, 8, 12], clap: [4, 12], ohat: [2, 6, 10, 14] },
    busy: { hat: even(16), shaker: [1, 3, 5, 7, 9, 11, 13, 15] }
  },
  {
    id: "lofi",
    label: "Lo-fi",
    hits: { kick: [0, 9], snare: [4, 12], hat: even(8) },
    busy: { kick: [6], rim: [7, 15] },
    swing: 0.35
  },
  {
    // v2.17: ride-like 8ths with a real 8th-note swing; feathered kick + rim on 2/4.
    id: "jazz",
    label: "爵士",
    hits: { hat: even(8), kick: [0, 8], rim: [4, 12] },
    busy: { snare: [15], kick: [6], ohat: [10] },
    swing: 0.55,
    swingKind: "8"
  },
  {
    id: "reggaeton",
    label: "雷鬼顿",
    hits: { kick: [0, 4, 8, 12], snare: [3, 6, 11, 14] },
    busy: { hat: even(8), rim: [7, 15] }
  },
  {
    id: "trap",
    label: "Trap",
    hits: { kick: [0, 10], clap: [8], hat: even(8) },
    busy: { hat: even(16), kick: [3, 7] }
  },
  {
    id: "bhangra",
    label: "Bhangra",
    hits: { tomLow: [0, 3, 6, 8, 11, 14], tomHigh: [4, 12], shaker: even(16) },
    busy: { clap: [4, 12], tomHigh: [10] }
  }
];

const STYLE_BY_ID = new Map<string, BeatStyleDef>(
  BEAT_STYLES_DEF.map((style) => [style.id, style])
);

/** GM drum keys for the synthesised kit (see `client/src/audio/kit.ts`). */
export const BEAT_PART_PITCH: Record<BeatPart, number> = {
  kick: 36,
  snare: 38,
  hat: 42,
  ohat: 46,
  clap: 39,
  rim: 37,
  shaker: 54,
  tomLow: 41,
  tomMid: 45,
  tomHigh: 47
};

const FILL: readonly BeatPart[] = ["tomHigh", "tomMid", "tomLow", "snare"];

export function isBeatStyle(value: unknown): value is BeatStyle {
  return typeof value === "string" && STYLE_BY_ID.has(value);
}

export function isLoopBars(value: unknown): value is 4 | 8 {
  return value === 4 || value === 8;
}

export function isProjectRhythm(value: unknown): value is ProjectRhythm {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as { style?: unknown; busy?: unknown; fills?: unknown; swing?: unknown };
  return (
    isBeatStyle(candidate.style) &&
    typeof candidate.busy === "boolean" &&
    typeof candidate.fills === "boolean" &&
    typeof candidate.swing === "number" &&
    Number.isFinite(candidate.swing) &&
    candidate.swing >= 0 &&
    candidate.swing <= 0.6
  );
}

export function cloneRhythm(rhythm: ProjectRhythm): ProjectRhythm {
  return { style: rhythm.style, busy: rhythm.busy, fills: rhythm.fills, swing: rhythm.swing };
}

/** Swing a style starts with when picked (reference defaults + jazz). */
export const STYLE_SWING: Partial<Record<BeatStyle, number>> = {
  hiphop: 0.25,
  lofi: 0.35,
  jazz: 0.55
};

/** The swing a style starts with when picked (hip-hop .25, lo-fi .35, jazz .55). */
export function styleSwing(style: BeatStyle): number {
  return STYLE_SWING[style] ?? 0;
}

/** Which off-beat the style swings: odd 16ths by default, off-beat 8ths for jazz. */
export function beatSwingKind(style: BeatStyle): "16" | "8" {
  return STYLE_BY_ID.get(style)?.swingKind ?? "16";
}

/**
 * Tick delay applied to one 16th step by swing.
 * - `"16"` styles (reference behaviour): odd 16ths move by `swing * step`;
 * - `"8"` styles (jazz): off-beat 8ths (steps 2, 6, 10, 14) move by
 *   `swing * step`, so 0.55 sits close to a triplet swing (~62% of the beat).
 */
export function beatSwingOffset(
  style: BeatStyle,
  step16: number,
  stepTicks: number,
  swing: number
): number {
  if (!(swing > 0)) {
    return 0;
  }
  const swung =
    beatSwingKind(style) === "8" ? step16 % 4 === 2 : Math.abs(step16 % 2) === 1;
  return swung ? swing * stepTicks : 0;
}

/**
 * Swing delay (in ticks) for an arbitrary note start tick (v2.18).
 *
 * Only notes lying exactly on a 16th-note boundary are moved: odd 16ths for
 * the original styles, off-beat 8ths for jazz. Off-grid notes stay put so
 * finer grids keep their feel. Storage ticks are untouched; playback adds the
 * offset so hand-drawn and generated notes swing together with the beat.
 */
export function swingTickOffset(
  style: BeatStyle,
  tick: number,
  ppq: number,
  swing: number
): number {
  if (!(swing > 0) || !Number.isFinite(tick) || tick < 0 || !Number.isFinite(ppq) || ppq <= 0) {
    return 0;
  }
  const stepTicks = ppq / 4;
  if (!(stepTicks > 0)) {
    return 0;
  }
  const step = Math.round(tick / stepTicks);
  if (Math.abs(tick - step * stepTicks) > 0.0001) {
    return 0;
  }
  return beatSwingOffset(style, step, stepTicks, swing);
}

/**
 * Which parts play on this sixteenth step, ported from the reference:
 * - fills: every 4th bar (bar % 4 === 3), last four steps, tom/snare + kick;
 * - otherwise the style's hits, plus the `busy` set if enabled.
 */
export function beatHits(
  style: BeatStyle,
  busy: boolean,
  fills: boolean,
  bar: number,
  step16: number
): BeatPart[] {
  const definition = STYLE_BY_ID.get(style);
  if (!definition?.hits) {
    return [];
  }
  if (fills && bar % 4 === 3 && step16 >= 12) {
    const part = FILL[step16 - 12];
    if (!part) {
      return [];
    }
    return step16 === 12 ? [part, "kick"] : [part];
  }
  const parts: BeatPart[] = [];
  const collect = (set: Partial<Record<BeatPart, readonly number[]>> | undefined) => {
    if (!set) {
      return;
    }
    for (const [part, steps] of Object.entries(set) as [BeatPart, readonly number[]][]) {
      if (steps.includes(step16)) {
        parts.push(part);
      }
    }
  };
  collect(definition.hits);
  if (busy) {
    collect(definition.busy);
  }
  return [...new Set(parts)];
}
