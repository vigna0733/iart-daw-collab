import { describe, expect, it } from "vitest";
import {
  DEFAULT_JAM_PRESET_ID,
  HARMONIC_PROGRESSIONS,
  JAM_PRESETS,
  SEQUENCER_MELODIC_TRACKS,
  SEQUENCER_OCTAVES,
  advanceSequencerBar,
  createJamPresetState,
  currentJamRoot,
  isJamPresetId,
  sequencerScaleNotes,
  validateSequencerState
} from "../src/index.js";

function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

describe("factory jam presets", () => {
  it("ships Velvet Dusk as a valid, named and immediately playable state", () => {
    const preset = JAM_PRESETS[DEFAULT_JAM_PRESET_ID];
    const state = createJamPresetState();

    expect(validateSequencerState(state)).toEqual({ ok: true, errors: [] });
    expect(state.name).toBe(preset.name);
    expect(state.bpm).toBe(84);
    expect(state.key).toBe(2);
    expect(state.scale).toBe("dorian");
    expect(state.instruments).toEqual({
      melody: "RHODES",
      chords: "PAD",
      bass: "ELECTRIC"
    });
    expect(state.seats).toEqual({
      melody: null,
      chords: null,
      bass: null,
      kick: null,
      snare: null,
      hihat: null,
      clap: null,
      openhat: null
    });
    expect(state.tracks.melody.level).toBe(0.7);
    expect(state.tracks.chords.level).toBe(0.5);
    expect(state.tracks.bass.level).toBe(0.58);
  });

  it("returns a fresh state, so one player's edits never mutate the preset", () => {
    const first = createJamPresetState();
    const second = createJamPresetState();
    first.patterns.melody[0]!.notes[0] = 60;
    first.tracks.melody.level = 0.1;
    first.seats.melody = "someone";

    expect(second.patterns.melody[0]?.notes).toEqual([69]);
    expect(second.tracks.melody.level).toBe(0.7);
    expect(second.seats.melody).toBeNull();
    expect(createJamPresetState("velvet-dusk", "  Room 12  ").name).toBe("Room 12");
  });

  it("keeps every melodic note inside the D Dorian pools for the current root", () => {
    const state = createJamPresetState();
    const root = currentJamRoot(state);
    for (const track of SEQUENCER_MELODIC_TRACKS) {
      const pool = new Set(
        sequencerScaleNotes(root, state.scale, SEQUENCER_OCTAVES[track])
      );
      for (const [index, step] of state.patterns[track].entries()) {
        for (const note of step.notes) {
          expect(pool.has(note), `${track} step ${index}: ${note}`).toBe(true);
        }
      }
    }
  });

  it("authors a clear Dm9 → G6/9 colour: Fmaj7/D then G6/9 over D2 → G2", () => {
    const state = createJamPresetState();
    const chords = state.patterns.chords;
    expect(chords.filter((step) => step.active).map((step) => step.notes)).toEqual([
      [53, 57, 60, 64], // F3 A3 C4 E4: Fmaj7 over D = Dm9
      [55, 59, 62, 64] // G3 B3 D4 E4: G6/9
    ]);
    expect(state.patterns.bass[0]?.notes).toEqual([38]); // D2
    expect(state.patterns.bass[8]?.notes).toEqual([43]); // G2
    // The kick is syncopated; snare and clap mark the backbeat at step 12.
    expect(
      state.patterns.kick
        .map((step, index) => (step.active ? index : -1))
        .filter((index) => index >= 0)
    ).toEqual([0, 7, 10]);
    expect(state.patterns.snare[12]?.active).toBe(true);
    expect(state.patterns.clap[12]?.active).toBe(true);
  });

  it("survives a full pattern + harmonic drift cycle without breaking the contract", () => {
    let state = createJamPresetState();
    const random = seeded(20261225);
    for (let bar = 1; bar <= 32; bar += 1) {
      state = advanceSequencerBar(state, random).state;
      expect(state.bar).toBe(bar);
      expect(validateSequencerState(state)).toEqual({ ok: true, errors: [] });
    }
    expect(state.drift.patternBars).toBe(16);
    expect(state.drift.harmonicBars).toBe(32);
    expect(HARMONIC_PROGRESSIONS[state.drift.progression]).toEqual([0, 10]);
  });

  it("recognises only registered factory preset ids", () => {
    expect(isJamPresetId("velvet-dusk")).toBe(true);
    expect(isJamPresetId("midnight-chrome")).toBe(true);
    expect(isJamPresetId("cobalt-drill")).toBe(true);
    expect(isJamPresetId("random")).toBe(false);
    expect(isJamPresetId(null)).toBe(false);
    expect(isJamPresetId("constructor")).toBe(false);
  });

  it("ships Midnight Chrome as a 140-BPM half-time trap preset with SUB, BELLS and CHOIR", () => {
    const state = createJamPresetState("midnight-chrome");
    expect(validateSequencerState(state)).toEqual({ ok: true, errors: [] });
    expect(state.name).toBe("Midnight Chrome");
    expect(state.bpm).toBe(140);
    expect(state.key).toBe(0);
    expect(state.scale).toBe("aeolian");
    expect(state.instruments).toEqual({
      melody: "BELLS",
      chords: "CHOIR",
      bass: "SUB"
    });
    expect(state.tracks.kick.level).toBe(0.9);
    expect(state.tracks.bass.level).toBe(0.64);
    expect(state.fx).toEqual({ wobble: 0.18, lofi: 0.04, vinyl: 0.03 });
    expect(state.drift).toEqual({
      patternBars: 16,
      harmonicBars: 32,
      progression: "i-bVI-bVII",
      harmonicPosition: 0,
      frozen: false
    });
  });

  it("voices Midnight Chrome as Cm9 → Abmaj7 with a half-time snare and rolling hats", () => {
    const state = createJamPresetState("midnight-chrome");
    expect(
      state.patterns.chords.filter((step) => step.active).map((step) => step.notes)
    ).toEqual([
      [51, 55, 58, 62], // Eb3 G3 Bb3 D4 over C2 = Cm9
      [56, 60, 63, 67] // Ab3 C4 Eb4 G4 over Ab2 = Abmaj7
    ]);
    expect(state.patterns.bass[0]?.notes).toEqual([36]); // C2
    expect(state.patterns.bass[8]?.notes).toEqual([44]); // Ab2
    expect(state.patterns.bass).toHaveLength(16);
    expect(
      state.patterns.kick
        .map((step, index) => (step.active ? index : -1))
        .filter((index) => index >= 0)
    ).toEqual([0, 3, 6, 10, 11, 14]);
    expect(
      state.patterns.snare
        .map((step, index) => (step.active ? index : -1))
        .filter((index) => index >= 0)
    ).toEqual([8, 15]);
    expect(state.patterns.clap[8]?.active).toBe(true);
    expect(state.patterns.hihat.filter((step) => step.active)).toHaveLength(14);
    expect(state.patterns.openhat[6]?.active).toBe(true);
    expect(state.patterns.openhat[14]?.active).toBe(true);
    expect(state.patterns.openhat[0]?.active).toBe(false);
  });

  it("survives 32 bars of Midnight Chrome evolution and starts entirely in C Aeolian pools", () => {
    let state = createJamPresetState("midnight-chrome");
    const random = seeded(808140);
    for (let bar = 1; bar <= 32; bar += 1) {
      state = advanceSequencerBar(state, random).state;
      expect(state.bar).toBe(bar);
      expect(validateSequencerState(state)).toEqual({ ok: true, errors: [] });
    }
    expect(HARMONIC_PROGRESSIONS[state.drift.progression]).toEqual([0, 8, 10]);
    expect(state.drift.harmonicPosition).toBe(1); // moved i → bVI

    // Check the original authored bar too, not only the evolved end state.
    const authored = createJamPresetState("midnight-chrome");
    const root = currentJamRoot(authored);
    for (const track of SEQUENCER_MELODIC_TRACKS) {
      const pool = new Set(
        sequencerScaleNotes(root, authored.scale, SEQUENCER_OCTAVES[track])
      );
      for (const [index, step] of authored.patterns[track].entries()) {
        for (const note of step.notes) {
          expect(pool.has(note), `${track} step ${index}: ${note}`).toBe(true);
        }
      }
    }
  });

  it("ships Cobalt Drill as a slower 128-BPM D Phrygian preset with sliding FRETLESS bass", () => {
    const state = createJamPresetState("cobalt-drill");
    expect(validateSequencerState(state)).toEqual({ ok: true, errors: [] });
    expect(state.name).toBe("Cobalt Drill");
    expect(state.bpm).toBe(128);
    expect(state.key).toBe(2);
    expect(state.scale).toBe("phrygian");
    expect(state.instruments).toEqual({
      melody: "KALIMBA",
      chords: "SWPAD",
      bass: "FRETLESS"
    });
    expect(state.tracks.melody.level).toBe(0.66);
    expect(state.tracks.bass.lpVal).toBe(44);
    expect(state.fx).toEqual({ wobble: 0.22, lofi: 0.09, vinyl: 0.05 });
    expect(state.drift).toEqual({
      patternBars: 16,
      harmonicBars: 32,
      progression: "i-bII",
      harmonicPosition: 0,
      frozen: false
    });
    expect(HARMONIC_PROGRESSIONS["i-bII"]).toEqual([0, 1]);
  });

  it("voices Cobalt Drill as Dm7 → Ebmaj7 over a 3-3-2 kick and a sliding bass", () => {
    const state = createJamPresetState("cobalt-drill");
    expect(
      state.patterns.chords.filter((step) => step.active).map((step) => step.notes)
    ).toEqual([
      [50, 53, 57, 60],
      [50, 53, 57, 60],
      [51, 55, 58, 62],
      [51, 55, 58, 62]
    ]);
    expect(
      state.patterns.bass.filter((step) => step.active).map((step) => step.notes[0])
    ).toEqual([38, 41, 38, 39, 43, 41]);
    const activeIndices = (track: "kick" | "snare" | "openhat") =>
      state.patterns[track]
        .map((step, index) => (step.active ? index : -1))
        .filter((index) => index >= 0);
    expect(activeIndices("kick")).toEqual([0, 3, 6, 8, 11, 14]);
    expect(activeIndices("snare")).toEqual([8, 15]);
    expect(activeIndices("openhat")).toEqual([7, 15]);
    expect(state.patterns.hihat.filter((step) => step.active)).toHaveLength(14);
    // Phrase one: D5 Eb5 D5 C5 — the Phrygian b2 is explicit in the hook.
    expect(state.patterns.melody[2]?.notes).toEqual([75]);
    expect(state.patterns.melody[6]?.notes).toEqual([72]);
  });

  it("starts Cobalt Drill entirely in D Phrygian pools and validates after its i→bII drift", () => {
    const authored = createJamPresetState("cobalt-drill");
    const root = currentJamRoot(authored);
    for (const track of SEQUENCER_MELODIC_TRACKS) {
      const pool = new Set(
        sequencerScaleNotes(root, authored.scale, SEQUENCER_OCTAVES[track])
      );
      for (const [index, step] of authored.patterns[track].entries()) {
        for (const note of step.notes) {
          expect(pool.has(note), `${track} step ${index}: ${note}`).toBe(true);
        }
      }
    }

    let state = authored;
    const random = seeded(128332);
    for (let bar = 1; bar <= 32; bar += 1) {
      state = advanceSequencerBar(state, random).state;
      expect(state.bar).toBe(bar);
      expect(validateSequencerState(state)).toEqual({ ok: true, errors: [] });
    }
    expect(state.drift.harmonicPosition).toBe(1);
    expect(currentJamRoot(state)).toBe(3); // D → Eb (the bII root)
  });
});
