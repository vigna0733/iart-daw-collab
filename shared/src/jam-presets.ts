/**
 * Hand-authored, factory-fresh Jam starting points.
 *
 * A preset is a complete SequencerState, not just an instrument patch: the
 * groove, voicings, sound selection, mix, effects and evolution settings all
 * belong to the same composition. Keep the state JSON-serialisable and valid
 * under validateSequencerState().
 */

import {
  SEQUENCER_STEPS,
  defaultSequencerTrackState,
  emptySequencerSeats,
  makeSequencerStep,
  type SequencerState,
  type SequencerStep,
  type SequencerTrackId,
  type SequencerTrackState
} from "./sequencer.js";

export const JAM_PRESETS = {
  "velvet-dusk": {
    id: "velvet-dusk",
    name: "Velvet Dusk",
    mood: "暖色电钢 · 绒感铺底 · 轻声灵魂乐",
    bpm: 84,
    key: "D Dorian",
    description:
      "Dm9 → G6/9 的一小节循环：电钢旋律留出呼吸，暖垫铺开声场，圆润电贝斯与松弛鼓点托底。"
  },
  "midnight-chrome": {
    id: "midnight-chrome",
    name: "Midnight Chrome",
    mood: "暗色半拍 Trap · 808 低频 · 冷光铃音",
    bpm: 140,
    key: "C Aeolian",
    description:
      "Cm9 → Abmaj7 的半拍 Trap：SUB 贝斯跟着切分底鼓走，冷光铃音悬在暗色 CHOIR 铺底之上。"
  },
  "cobalt-drill": {
    id: "cobalt-drill",
    name: "Cobalt Drill",
    mood: "冷硬 Drill · 滑音低音 · 弗里吉亚暗色",
    bpm: 128,
    key: "D Phrygian",
    description:
      "更慢、更沉的 D Phrygian Drill：Dm7 → Ebmaj7 半音压迫，FRETLESS 低音贴着 3-3-2 底鼓滑行，冷硬拨弦反复半音动机。"
  }
} as const;

export type JamPresetId = keyof typeof JAM_PRESETS;
export const JAM_PRESET_IDS = Object.keys(JAM_PRESETS) as JamPresetId[];
export const DEFAULT_JAM_PRESET_ID: JamPresetId = "velvet-dusk";

export function isJamPresetId(value: unknown): value is JamPresetId {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(JAM_PRESETS, value)
  );
}

interface NoteEvent {
  readonly step: number;
  readonly notes?: readonly number[];
  readonly vel: number;
}

/** Builds a fresh 16-step lane from explicit, zero-based step events. */
function stepsFor(
  track: SequencerTrackId,
  events: readonly NoteEvent[]
): SequencerStep[] {
  const steps = Array.from({ length: SEQUENCER_STEPS }, () =>
    makeSequencerStep(track)
  );
  for (const event of events) {
    steps[event.step] = {
      active: true,
      notes: [...(event.notes ?? [])],
      vel: event.vel
    };
  }
  return steps;
}

function trackState(
  track: SequencerTrackId,
  overrides: Partial<SequencerTrackState>
): SequencerTrackState {
  return { ...defaultSequencerTrackState(track), ...overrides };
}

function createVelvetDuskState(customName?: string): SequencerState {
  const preset = JAM_PRESETS["velvet-dusk"];
  const name = customName?.trim() || preset.name;

  return {
    revision: 0,
    name,
    bpm: preset.bpm,
    key: 2, // D
    scale: "dorian",
    tracks: {
      // RHODES is an FM electric piano: warm, round and still articulate.
      melody: trackState("melody", {
        level: 0.7,
        density: 0.45,
        lpVal: 72,
        revVal: 30,
        dlyVal: 12,
        spreadVal: 72
      }),
      // PAD (triangle8) gives the two four-note voicings a velvety bed.
      chords: trackState("chords", {
        level: 0.5,
        density: 0.2,
        lpVal: 50,
        revVal: 52,
        dlyVal: 6,
        spreadVal: 92
      }),
      // ELECTRIC is the round triangle-wave bass; keep it dry and centred.
      bass: trackState("bass", {
        level: 0.58,
        density: 0.28,
        lpVal: 55,
        revVal: 6,
        dlyVal: 0,
        spreadVal: 0
      }),
      // A relaxed boom-bap pocket: syncopated kick 0/7/10, backbeats on 4/12.
      kick: trackState("kick", { level: 0.8, density: 0.55 }),
      snare: trackState("snare", { level: 0.64, density: 0.45 }),
      hihat: trackState("hihat", { level: 0.45, density: 0.45 }),
      clap: trackState("clap", { level: 0.28, density: 0.25 }),
      openhat: trackState("openhat", { level: 0.32, density: 0.35 })
    },
    drumBus: { revVal: 20, dlyVal: 8, lpVal: 76 },
    instruments: { melody: "RHODES", chords: "PAD", bass: "ELECTRIC" },
    patterns: {
      // A two-note sigh in Fmaj7/D (Dm9), then a lift to G6/9.
      // A4 C5 E5 D5 | B4 D5 G5 E5 D5 B4 — every note belongs to D Dorian.
      melody: stepsFor("melody", [
        { step: 0, notes: [69], vel: 0.72 }, // A4
        { step: 3, notes: [72], vel: 0.55 }, // C5
        { step: 4, notes: [76], vel: 0.64 }, // E5
        { step: 6, notes: [74], vel: 0.58 }, // D5
        { step: 8, notes: [71], vel: 0.66 }, // B4
        { step: 10, notes: [74], vel: 0.54 }, // D5
        { step: 11, notes: [79], vel: 0.6 }, // G5
        { step: 12, notes: [76], vel: 0.62 }, // E5
        { step: 14, notes: [74], vel: 0.53 }, // D5
        { step: 15, notes: [71], vel: 0.46 } // B4
      ]),
      // Beat 1: F3-A3-C4-E4 over D2 (Fmaj7/D = Dm9 without the doubled root).
      // Beat 3: G3-B3-D4-E4 over G2 (G6/9). The top voice steps F→G, C→D;
      // E stays as the common tone, so the change is smooth rather than blocky.
      chords: stepsFor("chords", [
        { step: 0, notes: [53, 57, 60, 64], vel: 0.58 },
        { step: 8, notes: [55, 59, 62, 64], vel: 0.54 }
      ]),
      // D2 - A2 - G2 - D3, with soft syncopated ghost notes between.
      bass: stepsFor("bass", [
        { step: 0, notes: [38], vel: 0.82 }, // D2
        { step: 3, notes: [38], vel: 0.44 }, // D2 (ghost)
        { step: 6, notes: [45], vel: 0.58 }, // A2 (pick-up)
        { step: 8, notes: [43], vel: 0.78 }, // G2
        { step: 10, notes: [47], vel: 0.46 }, // B2
        { step: 12, notes: [43], vel: 0.44 }, // G2
        { step: 14, notes: [50], vel: 0.58 } // D3 (leads home)
      ]),
      kick: stepsFor("kick", [
        { step: 0, vel: 0.92 },
        { step: 7, vel: 0.68 },
        { step: 10, vel: 0.64 }
      ]),
      snare: stepsFor("snare", [
        { step: 4, vel: 0.72 },
        { step: 12, vel: 0.78 },
        { step: 15, vel: 0.3 }
      ]),
      hihat: stepsFor("hihat", [
        { step: 0, vel: 0.62 },
        { step: 2, vel: 0.36 },
        { step: 4, vel: 0.52 },
        { step: 8, vel: 0.58 },
        { step: 10, vel: 0.34 },
        { step: 12, vel: 0.5 },
        { step: 15, vel: 0.28 }
      ]),
      clap: stepsFor("clap", [{ step: 12, vel: 0.42 }]),
      openhat: stepsFor("openhat", [
        { step: 6, vel: 0.5 },
        { step: 14, vel: 0.46 }
      ])
    },
    // A warm tape finish, not a lo-fi wash: gentle top-end roll-off and a
    // barely-there bed of vinyl noise.
    fx: { wobble: 0.22, lofi: 0.1, vinyl: 0.04 },
    // Keep the loop pristine for 16 bars; let the harmony breathe for 32 bars
    // before i→bVII starts evolving unclaimed lanes automatically.
    drift: {
      patternBars: 16,
      harmonicBars: 32,
      progression: "i-bVII",
      harmonicPosition: 0,
      frozen: false
    },
    seats: emptySequencerSeats(),
    bar: 0
  };
}

function createMidnightChromeState(customName?: string): SequencerState {
  const preset = JAM_PRESETS["midnight-chrome"];
  const name = customName?.trim() || preset.name;

  return {
    revision: 0,
    name,
    bpm: preset.bpm,
    key: 0, // C
    scale: "aeolian",
    tracks: {
      // Cold, glassy AM bells; dotted-eighth delay turns the sparse hook
      // into a long tail without filling every sixteenth.
      melody: trackState("melody", {
        level: 0.64,
        density: 0.36,
        lpVal: 58,
        revVal: 28,
        dlyVal: 22,
        spreadVal: 38
      }),
      // Dry-ish, dark CHOIR pad: Cm9 then Abmaj7 in close four-part voicings.
      chords: trackState("chords", {
        level: 0.48,
        density: 0.18,
        lpVal: 60,
        revVal: 56,
        dlyVal: 10,
        spreadVal: 95
      }),
      // A sine SUB for an 808-like low end. The long release lets one hit
      // carry through the gaps while the next trigger reshapes the line.
      bass: trackState("bass", {
        level: 0.64,
        density: 0.32,
        lpVal: 62,
        revVal: 0,
        dlyVal: 0,
        spreadVal: 0
      }),
      // Half-time trap: snare/clap land only on step 8; syncopated kicks
      // and rolling sixteenth hats carry the pocket.
      kick: trackState("kick", { level: 0.9, density: 0.62 }),
      snare: trackState("snare", { level: 0.68, density: 0.3 }),
      hihat: trackState("hihat", { level: 0.5, density: 0.72 }),
      clap: trackState("clap", { level: 0.34, density: 0.22 }),
      openhat: trackState("openhat", { level: 0.37, density: 0.25 })
    },
    drumBus: { revVal: 10, dlyVal: 0, lpVal: 96 },
    instruments: { melody: "BELLS", chords: "CHOIR", bass: "SUB" },
    patterns: {
      // G4 Bb4 C5 Eb5 D5 | G5 Eb5 C5 Bb4 Ab4 — a high, glassy question and
      // answer. Every note is in C Aeolian and works over both upper voicings.
      melody: stepsFor("melody", [
        { step: 0, notes: [67], vel: 0.68 }, // G4
        { step: 2, notes: [70], vel: 0.55 }, // Bb4
        { step: 3, notes: [72], vel: 0.64 }, // C5
        { step: 5, notes: [75], vel: 0.58 }, // Eb5
        { step: 6, notes: [74], vel: 0.54 }, // D5
        { step: 8, notes: [79], vel: 0.62 }, // G5
        { step: 10, notes: [75], vel: 0.56 }, // Eb5
        { step: 11, notes: [72], vel: 0.54 }, // C5
        { step: 13, notes: [70], vel: 0.56 }, // Bb4
        { step: 14, notes: [68], vel: 0.52 } // Ab4 → G4 on the next bar
      ]),
      // Steps 0–7: Eb3 G3 Bb3 D4 over C2 = Cm9 (no doubled root).
      // Steps 8–15: Ab3 C4 Eb4 G4 over Ab2 = Abmaj7. Every voice lifts a
      // fourth at the change, a dark-to-radiant lift without leaving C Aeolian.
      chords: stepsFor("chords", [
        { step: 0, notes: [51, 55, 58, 62], vel: 0.56 },
        { step: 8, notes: [56, 60, 63, 67], vel: 0.54 }
      ]),
      // C2 - G2 - Ab2 - C3 - Eb2: sub-bass answers the kick pattern and
      // follows Cm9 → Abmaj7, with G2 as a two-step pick-up into the change.
      bass: stepsFor("bass", [
        { step: 0, notes: [36], vel: 0.92 }, // C2
        { step: 3, notes: [36], vel: 0.6 }, // C2 (re-articulated)
        { step: 6, notes: [43], vel: 0.7 }, // G2 (pick-up)
        { step: 8, notes: [44], vel: 0.86 }, // Ab2
        { step: 11, notes: [48], vel: 0.54 }, // C3
        { step: 14, notes: [39], vel: 0.66 } // Eb2 → C2 on the next bar
      ]),
      kick: stepsFor("kick", [
        { step: 0, vel: 0.94 },
        { step: 3, vel: 0.62 },
        { step: 6, vel: 0.7 },
        { step: 10, vel: 0.64 },
        { step: 11, vel: 0.5 },
        { step: 14, vel: 0.68 }
      ]),
      snare: stepsFor("snare", [
        { step: 8, vel: 0.78 },
        { step: 15, vel: 0.26 }
      ]),
      hihat: stepsFor("hihat", [
        { step: 0, vel: 0.62 },
        { step: 1, vel: 0.33 },
        { step: 2, vel: 0.45 },
        { step: 3, vel: 0.34 },
        { step: 4, vel: 0.55 },
        { step: 5, vel: 0.31 },
        { step: 7, vel: 0.36 },
        { step: 8, vel: 0.56 },
        { step: 9, vel: 0.32 },
        { step: 10, vel: 0.49 },
        { step: 11, vel: 0.32 },
        { step: 12, vel: 0.52 },
        { step: 13, vel: 0.31 },
        { step: 15, vel: 0.34 }
      ]),
      clap: stepsFor("clap", [{ step: 8, vel: 0.5 }]),
      openhat: stepsFor("openhat", [
        { step: 6, vel: 0.5 },
        { step: 14, vel: 0.46 }
      ])
    },
    // Crisp, clean top end with only a whisper of tape colour.
    fx: { wobble: 0.18, lofi: 0.04, vinyl: 0.03 },
    // The authored Cm9 → Abmaj7 bar stays intact for 16 bars, then automatic
    // evolution can move toward Cm → Ab → Bb without leaving the modal colour.
    drift: {
      patternBars: 16,
      harmonicBars: 32,
      progression: "i-bVI-bVII",
      harmonicPosition: 0,
      frozen: false
    },
    seats: emptySequencerSeats(),
    bar: 0
  };
}

function createCobaltDrillState(customName?: string): SequencerState {
  const preset = JAM_PRESETS["cobalt-drill"];
  const name = customName?.trim() || preset.name;

  return {
    revision: 0,
    name,
    bpm: preset.bpm,
    key: 2, // D
    scale: "phrygian",
    tracks: {
      // KALIMBA's FM pluck is drier and harder than Midnight Chrome's bells;
      // dotted-eighth delay and a narrow chorus leave room for the sliding bass.
      melody: trackState("melody", {
        level: 0.66,
        density: 0.4,
        lpVal: 62,
        revVal: 30,
        dlyVal: 22,
        spreadVal: 46
      }),
      // Fat-saw SWPAD for a darker, colder drone than PAD or CHOIR.
      chords: trackState("chords", {
        level: 0.44,
        density: 0.22,
        lpVal: 56,
        revVal: 58,
        dlyVal: 10,
        spreadVal: 96
      }),
      // FRETLESS is the bass catalog's only low-end voice with portamento
      // (70 ms). It becomes a sliding "drill bass" instead of a static sub.
      bass: trackState("bass", {
        level: 0.62,
        density: 0.34,
        lpVal: 44,
        revVal: 6,
        dlyVal: 0,
        spreadVal: 0
      }),
      // 3-3-2 twice: 0,3,6 | 8,11,14. The backbeat stays on the half-time
      // third beat; a much lighter second snare is a ghost at step 15.
      kick: trackState("kick", { level: 0.9, density: 0.58 }),
      snare: trackState("snare", { level: 0.7, density: 0.3 }),
      hihat: trackState("hihat", { level: 0.5, density: 0.68 }),
      clap: trackState("clap", { level: 0.34, density: 0.22 }),
      openhat: trackState("openhat", { level: 0.38, density: 0.27 })
    },
    drumBus: { revVal: 12, dlyVal: 0, lpVal: 92 },
    instruments: { melody: "KALIMBA", chords: "SWPAD", bass: "FRETLESS" },
    patterns: {
      // D5 Eb5 D5 C5 | Bb4 A4 Bb4 D5. The semitone D→Eb and Bb→A neighbors
      // are the hook; every note belongs to D Phrygian.
      melody: stepsFor("melody", [
        { step: 0, notes: [74], vel: 0.68 }, // D5
        { step: 2, notes: [75], vel: 0.5 }, // Eb5 (b2)
        { step: 3, notes: [74], vel: 0.6 }, // D5
        { step: 6, notes: [72], vel: 0.55 }, // C5
        { step: 8, notes: [70], vel: 0.64 }, // Bb4
        { step: 10, notes: [69], vel: 0.5 }, // A4
        { step: 11, notes: [70], vel: 0.56 }, // Bb4
        { step: 14, notes: [74], vel: 0.54 } // D5 → Eb5 on the next bar
      ]),
      // Dm7: D3 F3 A3 C4 → Ebmaj7: Eb3 G3 Bb3 D4. Every voice steps up one or
      // two semitones together, the dark Phrygian bII lift, and both chords
      // are repeated four steps in to give SWPAD's slow attack time to bloom.
      chords: stepsFor("chords", [
        { step: 0, notes: [50, 53, 57, 60], vel: 0.54 },
        { step: 4, notes: [50, 53, 57, 60], vel: 0.46 },
        { step: 8, notes: [51, 55, 58, 62], vel: 0.54 },
        { step: 12, notes: [51, 55, 58, 62], vel: 0.46 }
      ]),
      // Six legato bass entries follow the kick's 3-3-2 grid. FRETLESS glides:
      // D2 → F2 → D2 over Dm7, then Eb2 → G2 → F2 over Ebmaj7.
      // The next bar's D2 turns the last F2 into a falling minor-third slide.
      bass: stepsFor("bass", [
        { step: 0, notes: [38], vel: 0.92 }, // D2
        { step: 3, notes: [41], vel: 0.64 }, // F2
        { step: 6, notes: [38], vel: 0.68 }, // D2
        { step: 8, notes: [39], vel: 0.88 }, // Eb2
        { step: 11, notes: [43], vel: 0.6 }, // G2
        { step: 14, notes: [41], vel: 0.66 } // F2 → D2 on the next bar
      ]),
      kick: stepsFor("kick", [
        { step: 0, vel: 0.94 },
        { step: 3, vel: 0.68 },
        { step: 6, vel: 0.64 },
        { step: 8, vel: 0.9 },
        { step: 11, vel: 0.62 },
        { step: 14, vel: 0.68 }
      ]),
      snare: stepsFor("snare", [
        { step: 8, vel: 0.8 },
        { step: 15, vel: 0.27 }
      ]),
      hihat: stepsFor("hihat", [
        { step: 0, vel: 0.62 },
        { step: 1, vel: 0.32 },
        { step: 2, vel: 0.46 },
        { step: 3, vel: 0.3 },
        { step: 4, vel: 0.54 },
        { step: 5, vel: 0.31 },
        { step: 6, vel: 0.38 },
        { step: 8, vel: 0.56 },
        { step: 9, vel: 0.32 },
        { step: 10, vel: 0.47 },
        { step: 11, vel: 0.29 },
        { step: 12, vel: 0.52 },
        { step: 13, vel: 0.3 },
        { step: 14, vel: 0.37 }
      ]),
      clap: stepsFor("clap", [{ step: 8, vel: 0.52 }]),
      openhat: stepsFor("openhat", [
        { step: 7, vel: 0.5 },
        { step: 15, vel: 0.46 }
      ])
    },
    // Darker, dirtier top than Midnight Chrome while keeping the low end dry.
    fx: { wobble: 0.22, lofi: 0.09, vinyl: 0.05 },
    // The i→bII root lift is a real, selectable progression. Unclaimed lanes
    // begin evolving after 16 bars and the root rises D→Eb at bar 32.
    drift: {
      patternBars: 16,
      harmonicBars: 32,
      progression: "i-bII",
      harmonicPosition: 0,
      frozen: false
    },
    seats: emptySequencerSeats(),
    bar: 0
  };
}

/**
 * Builds a fresh (never shared) SequencerState for a factory preset.
 * `customName` is used for room names; the preset name is the local default.
 */
export function createJamPresetState(
  presetId: JamPresetId = DEFAULT_JAM_PRESET_ID,
  customName?: string
): SequencerState {
  switch (presetId) {
    case "velvet-dusk":
      return createVelvetDuskState(customName);
    case "midnight-chrome":
      return createMidnightChromeState(customName);
    case "cobalt-drill":
      return createCobaltDrillState(customName);
  }
}
