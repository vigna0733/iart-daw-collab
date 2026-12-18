import { describe, expect, it } from "vitest";
import {
  HARMONIC_PROGRESSIONS,
  MELODY_INSTRUMENTS,
  SEQUENCER_STEPS,
  SEQUENCER_TRACKS,
  advanceSequencerBar,
  applySequencerDraw,
  canControlJamGlobal,
  canControlJamTrack,
  canJoinJamTrack,
  createSequencerState,
  currentJamRoot,
  driftSequencerHarmonic,
  driftSequencerPatterns,
  jamDelaySeconds,
  jamNoteSeconds,
  jamStepSeconds,
  lpFrequency,
  patchSequencerGlobal,
  patchSequencerTrack,
  randomizeSequencer,
  regenerateSequencerPatterns,
  sequencerChordFromRoot,
  sequencerDegreeLabel,
  sequencerDrawStride,
  sequencerNearestNote,
  sequencerScaleNotes,
  validateSequencerState,
  type SequencerState
} from "../src/index.js";

function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function fresh(seed = 7): SequencerState {
  return createSequencerState({ name: "Test Jam", random: seeded(seed) });
}

function seat(state: SequencerState, track: keyof SequencerState["seats"], userId: string | null): SequencerState {
  return { ...state, revision: state.revision + 1, seats: { ...state.seats, [track]: userId } };
}

describe("v3 live jam sequencer model", () => {
  it("creates a complete, valid, immediately playable room state", () => {
    const state = fresh();
    expect(state.revision).toBe(0);
    expect(state.bpm).toBe(78);
    expect(state.key).toBe(0);
    expect(state.scale).toBe("dorian");
    expect(state.name).toBe("Test Jam");
    expect(state.drift.progression).toBe("i-bVII");
    expect(state.drift.frozen).toBe(false);
    expect(validateSequencerState(state)).toEqual({ ok: true, errors: [] });
    for (const track of SEQUENCER_TRACKS) {
      expect(state.patterns[track]).toHaveLength(SEQUENCER_STEPS);
      expect(state.seats[track]).toBeNull();
    }
    for (const track of ["melody", "chords", "bass"] as const) {
      expect(state.patterns[track].some((step) => step.active)).toBe(true);
    }
    // Drums are present at modal-16's density defaults.
    expect(
      (["kick", "snare", "hihat", "clap", "openhat"] as const).some((track) =>
        state.patterns[track].some((step) => step.active)
      )
    ).toBe(true);
  });

  it("is deterministic with an injected RNG and keeps every note in the project mode", () => {
    const a = fresh(11);
    const b = fresh(11);
    expect(a.patterns).toEqual(b.patterns);
    const scale = new Set(sequencerScaleNotes(0, "dorian", [0, 1, 2, 3, 4, 5, 6, 7, 8]));
    const check = (state: SequencerState) => {
      for (const track of ["melody", "chords", "bass"] as const) {
        for (const step of state.patterns[track]) {
          for (const note of step.notes) {
            expect(scale.has(note), `${track} ${note}`).toBe(true);
          }
        }
      }
      for (const track of ["kick", "snare", "hihat", "clap", "openhat"] as const) {
        for (const step of state.patterns[track]) {
          expect(step.notes).toEqual([]);
        }
      }
    };
    check(a);
    expect(validateSequencerState(a)).toEqual({ ok: true, errors: [] });
    // A different seed explores a different pattern.
    expect(fresh(12).patterns).not.toEqual(a.patterns);
  });

  it("generates scale notes and degree labels like modal-16", () => {
    const notes = sequencerScaleNotes(2, "dorian", [4, 5]);
    expect(notes[0]).toBe(62); // D4
    expect(notes).toContain(72); // D5
    expect(notes.every((note) => [2, 4, 5, 7, 9, 11, 0].includes(note % 12))).toBe(true);
    expect(sequencerDegreeLabel(2, "dorian", 62)).toBe("1[4]");
    expect(sequencerDegreeLabel(2, "dorian", 65)).toBe("3[4]");
    expect(sequencerDegreeLabel(2, "pentatonic", 62)).toBe("1[4]");
  });

  it("builds deterministic chords from a root", () => {
    const notes = sequencerScaleNotes(0, "dorian", [3, 4]);
    const chord = sequencerChordFromRoot(notes, notes[0]!);
    expect(chord).toEqual([notes[0], 51, 55]); // C3, Eb3, G3 in C Dorian
    expect(sequencerChordFromRoot([], 60)).toEqual([60]);
  });

  it("regenerates patterns and supports randomize scopes while respecting seats", () => {
    let state = fresh(2);
    const before = state.patterns;
    const regenerated = regenerateSequencerPatterns(state, seeded(3), ["melody"]);
    expect(regenerated.revision).toBe(state.revision + 1);
    expect(regenerated.patterns.melody).not.toEqual(before.melody);
    expect(regenerated.patterns.chords).toEqual(before.chords);
    expect(regenerated.drift.harmonicPosition).toBe(0);
    expect(validateSequencerState(regenerated)).toEqual({ ok: true, errors: [] });

    state = seat(regenerated, "melody", "user-a");
    const auto = randomizeSequencer(state, seeded(4), "auto");
    expect(auto.patterns.melody).toEqual(state.patterns.melody);
    expect(auto.patterns.chords).not.toEqual(state.patterns.chords);
    expect(auto.patterns.kick).not.toEqual(state.patterns.kick);

    const all = randomizeSequencer(state, seeded(5), "all");
    expect(all.patterns.melody).not.toEqual(state.patterns.melody);
    expect(all.revision).toBe(state.revision + 1);

    // A single-lane randomize does not rewind the progression.
    const moved = {
      ...state,
      drift: { ...state.drift, harmonicPosition: 1 }
    };
    const single = randomizeSequencer(moved, seeded(6), "kick");
    expect(single.drift.harmonicPosition).toBe(1);
    expect(single.patterns.kick).not.toEqual(moved.patterns.kick);
    expect(single.patterns.melody).toEqual(moved.patterns.melody);
  });

  it("drifts unclaimed lanes on the bar clock and freezes claimed lanes", () => {
    let state = fresh(9);
    state = {
      ...state,
      drift: { ...state.drift, patternBars: 2, harmonicBars: 2 },
      seats: { ...state.seats, melody: "user-a" }
    };
    const melodyBefore = state.patterns.melody;
    const bar1 = advanceSequencerBar(state, seeded(1));
    expect(bar1.changed).toBe(false);
    expect(bar1.state.bar).toBe(1);
    expect(bar1.state.revision).toBe(state.revision);

    const bar2 = advanceSequencerBar(bar1.state, seeded(2));
    expect(bar2.changed).toBe(true);
    expect(bar2.state.bar).toBe(2);
    expect(bar2.state.revision).toBe(state.revision + 1);
    expect(bar2.state.patterns.melody).toEqual(melodyBefore);
    expect(bar2.state.patterns.chords).not.toEqual(state.patterns.chords);
    expect(bar2.state.drift.harmonicPosition).toBe(1);
    expect(currentJamRoot(bar2.state)).toBe(10); // C + 10 = Bb (i-bVII)
    expect(validateSequencerState(bar2.state)).toEqual({ ok: true, errors: [] });

    const frozen = { ...state, drift: { ...state.drift, frozen: true } };
    const frozenBar = advanceSequencerBar(frozen, seeded(3));
    expect(frozenBar.changed).toBe(false);
    expect(frozenBar.state.patterns).toEqual(frozen.patterns);
    expect(frozenBar.state.bar).toBe(1);

    // modal-16 parity: the progression still moves on at a harmonic drift
    // boundary when every melodic lane is held, while patterns stay untouched.
    const allSeated = {
      ...state,
      seats: {
        melody: "a",
        chords: "b",
        bass: "c",
        kick: "a",
        snare: "b",
        hihat: "c",
        clap: "a",
        openhat: "b"
      },
      drift: { ...state.drift, patternBars: 1, harmonicBars: 1 }
    };
    const allSeatedBar = advanceSequencerBar(allSeated, seeded(7));
    expect(allSeatedBar.changed).toBe(false);
    expect(allSeatedBar.state.patterns).toEqual(allSeated.patterns);
    expect(allSeatedBar.state.drift.harmonicPosition).toBe(1);
    expect(currentJamRoot(allSeatedBar.state)).toBe(10);
  });

  it("drifts patterns/harmony explicitly and rewrites unclaimed melodic notes", () => {
    const base = fresh(13);
    const drifted = driftSequencerPatterns(base, seeded(4), ["kick", "clap"]);
    expect(drifted.revision).toBe(base.revision + 1);
    expect(drifted.patterns.melody).toEqual(base.patterns.melody);
    expect(validateSequencerState(drifted)).toEqual({ ok: true, errors: [] });

    const seated = seat(base, "chords", "user-a");
    const chordBefore = seated.patterns.chords;
    const harmonic = driftSequencerHarmonic(seated, seeded(5), ["melody", "chords", "bass"]);
    expect(harmonic.drift.harmonicPosition).toBe(1);
    expect(harmonic.patterns.chords).toEqual(chordBefore);
    expect(currentJamRoot(harmonic)).toBe(10);
    // Seated lanes keep their notes even though the harmony moved on.
    for (const step of harmonic.patterns.chords) {
      for (const note of step.notes) {
        expect(Number.isInteger(note)).toBe(true);
        expect(note).toBeGreaterThanOrEqual(24);
        expect(note).toBeLessThanOrEqual(108);
      }
    }
    expect(validateSequencerState(harmonic)).toEqual({ ok: true, errors: [] });
  });

  it("derives hand-drawing density from the lane and snaps to the mode", () => {
    expect(sequencerDrawStride("melody", 0.32)).toBe(2);
    expect(sequencerDrawStride("melody", 0.1)).toBe(4);
    expect(sequencerDrawStride("melody", 0.6)).toBe(1);
    expect(sequencerDrawStride("chords", 0.16)).toBe(4);
    expect(sequencerDrawStride("chords", 0.3)).toBe(2);
    expect(sequencerDrawStride("chords", 0.6)).toBe(1);
    expect(sequencerDrawStride("bass", 0.26)).toBe(2);
    expect(sequencerDrawStride("melody", Number.NaN)).toBe(4);

    // C Dorian in the melody octave pool [4, 5]: C D Eb F G A Bb.
    const notes = sequencerScaleNotes(0, "dorian", [4, 5]);
    expect(sequencerNearestNote(notes, 63)).toBe(63); // Eb4 is in the mode
    expect(sequencerNearestNote(notes, 61)).toBe(60); // C#4 → C4 (lower on tie)
    expect(sequencerNearestNote(notes, 64)).toBe(63); // E4 → Eb4
    expect(sequencerNearestNote([], 60)).toBeNull();
  });

  it("turns a hand-drawn stroke into density-thinned, interpolated steps", () => {
    const state = fresh(5);
    const empty = state.patterns.melody.map(() => ({ active: false, notes: [], vel: 0.7 }));
    // Seed an odd-step note inside the future stroke: the stroke owns the
    // columns it crosses and the stride-skipped column must be cleared.
    const seeded = empty.map((step, index) =>
      index === 1 ? { active: true, notes: [60], vel: 0.7 } : step
    );
    // melody density default 0.32 => stride 2; draw D4 (62) → D5 (74) over steps 0–15.
    const next = applySequencerDraw("melody", state, seeded, [
      { step: 0, midi: 62 },
      { step: 15, midi: 74 }
    ]);
    const active = next.map((step, index) => ({ index, step })).filter(({ step }) => step.active);
    expect(active.map(({ index }) => index)).toEqual([0, 2, 4, 6, 8, 10, 12, 14, 15]);
    const pool = new Set(sequencerScaleNotes(0, "dorian", [4, 5]));
    for (const { step } of active) {
      expect(step.notes).toHaveLength(1);
      expect(pool.has(step.notes[0]!)).toBe(true);
    }
    expect(next[0]?.notes[0]).toBe(62);
    expect(next[15]?.notes[0]).toBe(74);
    expect(next[8]?.notes[0]).toBeGreaterThan(65);
    expect(next[8]?.notes[0]).toBeLessThan(72);
    expect(next[1]?.active).toBe(false);
    expect(next[1]?.notes).toEqual([]);
    expect(validateSequencerState({ ...state, patterns: { ...state.patterns, melody: next } }))
      .toEqual({ ok: true, errors: [] });
    // The stroke replaces the columns it crosses; skipped columns are cleared,
    // while columns outside the stroke are left as they were.
    expect(next[1]?.active).toBe(false);
    expect(next[1]?.notes).toEqual([]);
    const outside = seeded.map((step, index) =>
      index === 15 ? { ...step, active: true, notes: [74], vel: 0.7 } : step
    );
    const partial = applySequencerDraw("melody", state, outside, [
      { step: 4, midi: 64 },
      { step: 6, midi: 65 }
    ]);
    expect(partial[1]?.active).toBe(true); // outside 4–6 → untouched
    expect(partial[5]?.active).toBe(false); // inside 4–6 but skipped by stride 2 → cleared
    expect(partial[4]?.active).toBe(true);
    expect(partial[6]?.active).toBe(true);
    expect(partial[15]?.active).toBe(true);
    expect(partial[15]?.notes).toEqual([74]);
    // The source array is not mutated.
    expect(empty.every((step) => !step.active)).toBe(true);

    // Dense lane: stride 1 writes every covered step.
    const denseState = {
      ...state,
      tracks: { ...state.tracks, melody: { ...state.tracks.melody, density: 0.8 } }
    };
    const dense = applySequencerDraw("melody", denseState, empty, [
      { step: 3, midi: 62 },
      { step: 6, midi: 67 }
    ]);
    expect(dense.map((step, index) => (step.active ? index : -1)).filter((index) => index >= 0)).toEqual([3, 4, 5, 6]);

    // Sparse chords: stride 4, roots build diatonic triads inside the chord pool.
    const chordEmpty = state.patterns.chords.map(() => ({ active: false, notes: [], vel: 0.5 }));
    const chords = applySequencerDraw("chords", state, chordEmpty, [
      { step: 1, midi: 50 },
      { step: 14, midi: 62 }
    ]);
    const chordActive = chords
      .map((step, index) => ({ index, step }))
      .filter(({ step }) => step.active);
    expect(chordActive.map(({ index }) => index)).toEqual([1, 4, 8, 12, 14]);
    const chordPool = new Set(sequencerScaleNotes(0, "dorian", [3, 4]));
    for (const { step } of chordActive) {
      expect(step.notes.length).toBeGreaterThanOrEqual(2);
      expect(step.notes.length).toBeLessThanOrEqual(3);
      expect(step.notes[0]).toBeDefined();
      for (const note of step.notes) {
        expect(chordPool.has(note)).toBe(true);
      }
    }
    expect(chords[1]?.notes).toEqual([50, 53, 57]);
    expect(validateSequencerState({ ...state, patterns: { ...state.patterns, chords } }))
      .toEqual({ ok: true, errors: [] });
  });

  it("toggles a single clicked step and snaps out-of-scale pitches", () => {
    const state = fresh(6);
    const single = state.patterns.melody.map(() => ({ active: false, notes: [], vel: 0.7 }));
    const on = applySequencerDraw(
      "melody",
      state,
      single,
      [{ step: 4, midi: 61 }],
      { toggle: true }
    );
    expect(on[4]).toMatchObject({ active: true, notes: [60], vel: 0.7 });
    const off = applySequencerDraw("melody", state, on, [{ step: 4, midi: 60 }], { toggle: true });
    expect(off[4]).toMatchObject({ active: false, notes: [], vel: 0.7 });
    // Clicking a different pitch replaces the note instead of clearing it.
    const replaced = applySequencerDraw("melody", state, on, [{ step: 4, midi: 67 }], { toggle: true });
    expect(replaced[4]).toMatchObject({ active: true, notes: [67] });

    // Chords: clicking the root clears; clicking another tone re-roots the chord.
    const chord = applySequencerDraw(
      "chords",
      state,
      single,
      [{ step: 2, midi: 50 }],
      { toggle: true }
    );
    expect(chord[2]?.notes).toEqual([50, 53, 57]);
    const chordOff = applySequencerDraw("chords", state, chord, [{ step: 2, midi: 50 }], { toggle: true });
    expect(chordOff[2]).toMatchObject({ active: false, notes: [] });
    const reRooted = applySequencerDraw("chords", state, chord, [{ step: 2, midi: 53 }], { toggle: true });
    expect(reRooted[2]?.notes[0]).toBe(53);
    expect(reRooted[2]?.notes.length).toBeGreaterThanOrEqual(2);
  });

  it("patches track controls, steps and instruments with validation", () => {
    const state = fresh(21);
    const steps = state.patterns.melody.map((step, index) =>
      index === 0
        ? { active: true, notes: [74], vel: 0.8 }
        : { ...step, active: false, notes: [] }
    );
    const patched = patchSequencerTrack(state, "melody", {
      steps,
      level: 0.5,
      density: 0.4,
      muted: true,
      lpVal: 80,
      revVal: 30,
      dlyVal: 10,
      spreadVal: 70,
      instrument: "RHODES"
    });
    expect(patched.patterns.melody).toEqual(steps);
    expect(patched.tracks.melody).toMatchObject({
      level: 0.5,
      density: 0.4,
      muted: true,
      lpVal: 80,
      revVal: 30,
      dlyVal: 10,
      spreadVal: 70
    });
    expect(patched.instruments.melody).toBe("RHODES");
    expect(patched.instruments.chords).toBe(state.instruments.chords);
    expect(validateSequencerState(patched)).toEqual({ ok: true, errors: [] });

    expect(() => patchSequencerTrack(state, "melody", { level: 2 })).toThrow();
    expect(() => patchSequencerTrack(state, "kick", { instrument: "PAD" })).toThrow();
    expect(() => patchSequencerTrack(state, "melody", { instrument: "PAD" })).toThrow();
    expect(() => patchSequencerTrack(state, "melody", { nope: 1 } as never)).toThrow();
    expect(() =>
      patchSequencerTrack(state, "melody", {
        steps: steps.slice(0, 15)
      })
    ).toThrow();
    expect(() =>
      patchSequencerTrack(state, "melody", {
        steps: steps.map((step, index) => (index === 0 ? { ...step, notes: [200] } : step))
      })
    ).toThrow();
    // Drums can toggle steps but never carry notes.
    const kickSteps = state.patterns.kick.map((step, index) => ({
      ...step,
      active: index === 0
    }));
    expect(patchSequencerTrack(state, "kick", { steps: kickSteps }).patterns.kick[0]?.active).toBe(true);
    expect(() =>
      patchSequencerTrack(state, "kick", {
        steps: kickSteps.map((step, index) => (index === 0 ? { ...step, notes: [36] } : step))
      })
    ).toThrow();
  });

  it("patches global controls, rewrites unclaimed lanes on key/scale/progression changes", () => {
    const state = seat(fresh(31), "bass", "user-a");
    const bassBefore = state.patterns.bass;
    const bpmOnly = patchSequencerGlobal(state, { bpm: 96, fx: { wobble: 0.5 }, name: "Night Jam" }, seeded(2));
    expect(bpmOnly.bpm).toBe(96);
    expect(bpmOnly.fx.wobble).toBe(0.5);
    expect(bpmOnly.name).toBe("Night Jam");
    expect(bpmOnly.patterns).toEqual(state.patterns);
    expect(bpmOnly.revision).toBe(state.revision + 1);

    const rekeyed = patchSequencerGlobal(state, { key: 2, scale: "phrygian" }, seeded(3));
    expect(rekeyed.key).toBe(2);
    expect(rekeyed.scale).toBe("phrygian");
    expect(rekeyed.drift.harmonicPosition).toBe(0);
    expect(rekeyed.patterns.bass).toEqual(bassBefore);
    expect(rekeyed.patterns.melody).not.toEqual(state.patterns.melody);
    expect(validateSequencerState(rekeyed)).toEqual({ ok: true, errors: [] });
    // New notes stay in D Phrygian.
    const phrygian = new Set([0, 1, 3, 5, 7, 8, 10].map((interval) => (2 + interval) % 12));
    for (const track of ["melody", "chords"] as const) {
      for (const step of rekeyed.patterns[track]) {
        for (const note of step.notes) {
          expect(phrygian.has(note % 12), `${track} ${note}`).toBe(true);
        }
      }
    }

    const progressed = patchSequencerGlobal(
      { ...state, drift: { ...state.drift, harmonicPosition: 1 } },
      { drift: { progression: "i-bVI" } },
      seeded(4)
    );
    expect(progressed.drift.progression).toBe("i-bVI");
    expect(progressed.drift.harmonicPosition).toBe(0);
    expect(currentJamRoot(progressed)).toBe(0);
    expect(validateSequencerState(progressed)).toEqual({ ok: true, errors: [] });

    expect(() => patchSequencerGlobal(state, { bpm: 10 })).toThrow();
    expect(() => patchSequencerGlobal(state, { key: 12 })).toThrow();
    expect(() => patchSequencerGlobal(state, { unknown: true } as never)).toThrow();
    expect(() => patchSequencerGlobal(state, { drift: { progression: "NOPE" as never } })).toThrow();
  });

  it("computes seats, permissions, roots and timing helpers", () => {
    let state = fresh(4);
    expect(canJoinJamTrack(state, "melody", "a")).toBe(true);
    expect(canControlJamTrack(state, "melody", "a")).toBe(false);
    expect(canControlJamGlobal("a", "a")).toBe(true);
    expect(canControlJamGlobal("b", "a")).toBe(false);
    state = seat(state, "melody", "a");
    expect(canJoinJamTrack(state, "melody", "a")).toBe(true);
    expect(canJoinJamTrack(state, "melody", "b")).toBe(false);
    expect(canControlJamTrack(state, "melody", "a")).toBe(true);
    expect(canControlJamTrack(state, "melody", "b")).toBe(false);

    const i = { ...state, drift: { ...state.drift, harmonicPosition: 1 } };
    expect(currentJamRoot(i)).toBe(10);
    expect(currentJamRoot({ ...state, drift: { ...state.drift, progression: "CIRCLE4", harmonicPosition: 2 } })).toBe(10);
    expect(Object.keys(HARMONIC_PROGRESSIONS)).toContain("CIRCLE5");
    expect(Object.keys(MELODY_INSTRUMENTS)).toContain("VIBES");

    expect(jamStepSeconds(120)).toBeCloseTo(0.125);
    expect(jamNoteSeconds("melody", 120)).toBeCloseTo(0.25);
    expect(jamNoteSeconds("chords", 120)).toBeCloseTo(1);
    expect(jamNoteSeconds("bass", 120)).toBeCloseTo(0.75);
    expect(jamDelaySeconds("melody", 120)).toBeCloseTo(0.375);
    expect(jamDelaySeconds("chords", 120)).toBeCloseTo(0.75);
    expect(jamDelaySeconds("bass", 120)).toBeCloseTo(0.5);
    expect(jamDelaySeconds("drumBus", 120)).toBeCloseTo(0.125);
    expect(lpFrequency(0, 500, 15000)).toBeCloseTo(500);
    expect(lpFrequency(100, 500, 15000)).toBeCloseTo(15000);
    expect(lpFrequency(50, 500, 15000)).toBeCloseTo(Math.sqrt(500 * 15000));
  });

  it("rejects malformed states with readable validation issues", () => {
    const good = fresh(8);
    const cases: [string, unknown][] = [
      ["missing tracks", { ...good, tracks: { ...good.tracks, melody: undefined } }],
      ["bad bpm", { ...good, bpm: 999 }],
      ["bad key", { ...good, key: 13 }],
      ["bad scale", { ...good, scale: "chromatic" }],
      ["short pattern", { ...good, patterns: { ...good.patterns, melody: good.patterns.melody.slice(0, 8) } }],
      ["bad note", { ...good, patterns: { ...good.patterns, melody: good.patterns.melody.map((step, i) => (i === 0 ? { ...step, active: true, notes: [12] } : step)) } }],
      ["duplicate chord note", { ...good, patterns: { ...good.patterns, chords: good.patterns.chords.map((step, i) => (i === 0 ? { ...step, active: true, notes: [60, 60] } : step)) } }],
      ["inactive step with notes allowed; active melody without note rejected", { ...good, patterns: { ...good.patterns, melody: good.patterns.melody.map((step, i) => (i === 0 ? { ...step, active: true, notes: [] } : step)) } }],
      ["bad drift progression", { ...good, drift: { ...good.drift, progression: "nope" } }],
      ["harmonicPosition out of range", { ...good, drift: { ...good.drift, progression: "i-bVII", harmonicPosition: 5 } }],
      ["bad seat", { ...good, seats: { ...good.seats, melody: 5 } }],
      ["bad instrument", { ...good, instruments: { ...good.instruments, melody: "PAD" } }],
      ["bad fx", { ...good, fx: { ...good.fx, lofi: 2 } }]
    ];
    for (const [label, value] of cases) {
      expect(validateSequencerState(value).ok, label).toBe(false);
    }
    expect(validateSequencerState(null).ok).toBe(false);
  });
});
