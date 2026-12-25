import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_JAM_PRESET_ID,
  JAM_PRESETS,
  SEQUENCER_OCTAVES,
  canControlJamTrack,
  currentJamRoot,
  sequencerScaleNotes,
  validateSequencerState
} from "@iart/shared";
import { LocalJamRoom } from "../src/features/jam/local-jam-room";

function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function room(seed = 9): LocalJamRoom {
  return new LocalJamRoom({ name: "Local Jam", userName: "Tester", random: seeded(seed) });
}

afterEach(() => {
  vi.useRealTimers();
});

describe("local jam room", () => {
  it("starts from the factory Velvet Dusk preset with no claimed lanes", () => {
    const r = room();
    const state = r.getState();
    expect(validateSequencerState(state)).toEqual({ ok: true, errors: [] });
    expect(state.name).toBe("Local Jam");
    expect(state.bpm).toBe(JAM_PRESETS[DEFAULT_JAM_PRESET_ID].bpm);
    expect(state.instruments.melody).toBe("RHODES");
    expect(r.getConnection().status).toBe("ready");
    expect(r.getMembers()).toHaveLength(1);
    expect(r.getMembers()[0]?.user.name).toBe("Tester");
    expect(r.self.id).toBe(r.ownerId);
    for (const seat of Object.values(state.seats)) {
      expect(seat).toBeNull();
    }
  });

  it("can opt back into fully random generation with preset: null", () => {
    const randomRoom = new LocalJamRoom({
      name: "Random Jam",
      userName: "Tester",
      random: seeded(7),
      preset: null
    });
    const state = randomRoom.getState();
    expect(validateSequencerState(state)).toEqual({ ok: true, errors: [] });
    expect(state.bpm).toBe(78);
    expect(state.name).toBe("Random Jam");
  });

  it("can open directly into the Midnight Chrome trap preset", () => {
    const trap = new LocalJamRoom({ preset: "midnight-chrome", userName: "Tester" });
    const state = trap.getState();
    expect(validateSequencerState(state)).toEqual({ ok: true, errors: [] });
    expect(state.name).toBe("Midnight Chrome");
    expect(state.bpm).toBe(140);
    expect(state.instruments).toEqual({
      melody: "BELLS",
      chords: "CHOIR",
      bass: "SUB"
    });
  });

  it("can open directly into the Cobalt Drill preset", () => {
    const drill = new LocalJamRoom({ preset: "cobalt-drill", userName: "Tester" });
    const state = drill.getState();
    expect(validateSequencerState(state)).toEqual({ ok: true, errors: [] });
    expect(state.name).toBe("Cobalt Drill");
    expect(state.bpm).toBe(128);
    expect(state.scale).toBe("phrygian");
    expect(state.instruments).toEqual({
      melody: "KALIMBA",
      chords: "SWPAD",
      bass: "FRETLESS"
    });
  });

  it("requires joining a lane before editing it; the host can still mute any lane", async () => {
    const r = room();
    await expect(r.updateTrack("melody", { level: 0.2 })).rejects.toThrow();
    await r.joinTrack("melody");
    expect(canControlJamTrack(r.getState(), "melody", r.self.id)).toBe(true);
    await r.updateTrack("melody", { level: 0.2 });
    expect(r.getState().tracks.melody.level).toBe(0.2);
    expect(r.getState().revision).toBeGreaterThan(1);

    // Host mute-only patch on a lane someone else holds / nobody holds.
    await r.updateTrack("chords", { muted: true });
    expect(r.getState().tracks.chords.muted).toBe(true);
    await expect(r.updateTrack("chords", { level: 0.3 })).rejects.toThrow();

    await r.leaveTrack("melody");
    await expect(r.updateTrack("melody", { level: 0.4 })).rejects.toThrow();
    await expect(r.leaveTrack("melody")).rejects.toThrow();
  });

  it("regenerates lanes according to the randomize scope", async () => {
    const r = room();
    await r.joinTrack("melody");
    const before = r.getState();
    await r.randomize("auto");
    const afterAuto = r.getState();
    expect(afterAuto.patterns.melody).toEqual(before.patterns.melody);
    expect(afterAuto.patterns.chords).not.toEqual(before.patterns.chords);
    expect(afterAuto.patterns.kick).not.toEqual(before.patterns.kick);

    await r.randomize("melody");
    expect(r.getState().patterns.melody).not.toEqual(afterAuto.patterns.melody);
    await r.randomize("all");
    expect(r.getState().patterns.melody).not.toEqual(afterAuto.patterns.melody);
  });

  it("evolves unclaimed lanes on the bar clock and freezes claimed lanes", async () => {
    const r = room(3);
    await r.updateGlobal({ bpm: 160, drift: { patternBars: 1, harmonicBars: 1 } });
    await r.joinTrack("melody");
    const melody = r.getState().patterns.melody;
    const chords = r.getState().patterns.chords;
    const before = r.getState();
    r.advanceBarForTest();
    const after = r.getState();
    expect(after.bar).toBe(before.bar + 1);
    expect(after.revision).toBe(before.revision + 1);
    // v3.3: the controlled melody keeps its rhythm/vel and in-mode notes, but
    // out-of-mode notes are repaired to the new mode (root moved i → bVII).
    const root = currentJamRoot(after);
    const pool = new Set(sequencerScaleNotes(root, after.scale, SEQUENCER_OCTAVES.melody));
    for (const [index, step] of after.patterns.melody.entries()) {
      const old = melody[index]!;
      expect(step.active).toBe(old.active);
      expect(step.vel).toBe(old.vel);
      for (const note of step.notes) {
        expect(pool.has(note), `melody step ${index} note ${note}`).toBe(true);
      }
    }
    expect(after.patterns.chords).not.toEqual(chords);
    expect(after.drift.harmonicPosition).toBe(1);
    expect(validateSequencerState(after)).toEqual({ ok: true, errors: [] });

    await r.updateGlobal({ drift: { frozen: true } });
    const frozen = r.getState();
    r.advanceBarForTest();
    expect(r.getState().patterns).toEqual(frozen.patterns);
    expect(r.getState().drift.harmonicPosition).toBe(frozen.drift.harmonicPosition);
  });

  it("advances its bar clock only while playing and pauses/resumes cleanly", async () => {
    vi.useFakeTimers();
    const r = room(4);
    await r.updateGlobal({ bpm: 160, drift: { patternBars: 1, harmonicBars: 1 } });
    const before = r.getState();
    r.open();
    // modal-16 parity: opening the room does not evolve patterns while stopped.
    await vi.advanceTimersByTimeAsync(5000);
    expect(r.getState().bar).toBe(before.bar);
    expect(r.getState().patterns).toEqual(before.patterns);

    // 160 BPM = 1500 ms/bar; the room ticks 250 ms before the bar line.
    r.setPlaying(true);
    await vi.advanceTimersByTimeAsync(1249);
    expect(r.getState().bar).toBe(before.bar);
    await vi.advanceTimersByTimeAsync(2);
    expect(r.getState().bar).toBe(before.bar + 1);
    expect(r.getState().revision).toBeGreaterThan(before.revision);

    r.setPlaying(false);
    const paused = r.getState();
    await vi.advanceTimersByTimeAsync(5000);
    expect(r.getState().bar).toBe(paused.bar);
    expect(r.getState().patterns).toEqual(paused.patterns);

    r.setPlaying(true);
    await vi.advanceTimersByTimeAsync(1251);
    expect(r.getState().bar).toBe(paused.bar + 1);

    // Closing stops the clock; reopening while still playing resumes it.
    r.close();
    const closed = r.getState();
    await vi.advanceTimersByTimeAsync(5000);
    expect(r.getState().bar).toBe(closed.bar);
    r.open();
    await vi.advanceTimersByTimeAsync(1251);
    expect(r.getState().bar).toBe(closed.bar + 1);
    r.close();
  });
});
