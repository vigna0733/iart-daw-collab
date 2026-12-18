import { describe, expect, it } from "vitest";
import {
  BASS_INSTRUMENTS,
  CHORD_INSTRUMENTS,
  DRUM_VELOCITY,
  MELODY_INSTRUMENTS,
  SEQUENCER_DELAY_BEATS,
  SEQUENCER_NOTE_STEPS,
  SEQUENCER_REVERB_SECONDS,
  createSequencerState,
  jamDelaySeconds,
  jamNoteSeconds,
  jamStepSeconds,
  lpFrequency
} from "@iart/shared";
import { createJamEngine } from "../src/audio/jam.js";
import {
  createJamDrum,
  createJamInstrument,
  isJamPresetCovered
} from "../src/audio/jam-voices.js";
import { MASTER_PRESET } from "../src/audio/master.js";

describe("jam preset coverage", () => {
  it("covers every key of the shared instrument catalogs", () => {
    for (const preset of Object.keys(MELODY_INSTRUMENTS)) {
      expect(isJamPresetCovered("melody", preset), `melody ${preset}`).toBe(true);
    }
    for (const preset of Object.keys(CHORD_INSTRUMENTS)) {
      expect(isJamPresetCovered("chords", preset), `chords ${preset}`).toBe(true);
    }
    for (const preset of Object.keys(BASS_INSTRUMENTS)) {
      expect(isJamPresetCovered("bass", preset), `bass ${preset}`).toBe(true);
    }
  });

  it("rejects unknown presets and cross-layer presets", () => {
    expect(isJamPresetCovered("melody", "PAD")).toBe(false);
    expect(isJamPresetCovered("chords", "PIANO")).toBe(false);
    expect(isJamPresetCovered("bass", "VIBES")).toBe(false);
    expect(isJamPresetCovered("melody", "not-a-preset")).toBe(false);
    expect(isJamPresetCovered("chords", "toString")).toBe(false);
    expect(isJamPresetCovered("bass", "__proto__")).toBe(false);
    // At least one preset per layer is intentionally NOT handled by KIT_REUSE,
    // so the custom synth voices are exercised by the coverage table.
    expect(isJamPresetCovered("melody", "SUPERSW")).toBe(true);
    expect(isJamPresetCovered("chords", "STRINGS")).toBe(true);
    expect(isJamPresetCovered("bass", "REESE")).toBe(true);
  });

  it("throws a clear error for unknown presets before touching Web Audio", () => {
    const fakeContext = null as unknown as BaseAudioContext;
    const fakeDestination = null as unknown as AudioNode;
    // The coverage guard runs before any AudioNode is created.
    expect(() =>
      createJamInstrument(fakeContext, fakeDestination, "melody", "NO-SUCH-PRESET")
    ).toThrow(/Unknown melody jam preset/);
    expect(createJamEngine).toBeTypeOf("function");
    expect(createJamDrum).toBeTypeOf("function");
    expect(createJamInstrument).toBeTypeOf("function");
  });
});

describe("jam timing helpers", () => {
  it("derives step, note and delay lengths from bpm", () => {
    expect(jamStepSeconds(120)).toBeCloseTo(0.125);
    expect(jamStepSeconds(60)).toBeCloseTo(0.25);
    expect(jamStepSeconds(0)).toBe(jamStepSeconds(1));

    expect(jamNoteSeconds("melody", 120)).toBeCloseTo(0.25);
    expect(jamNoteSeconds("chords", 120)).toBeCloseTo(1);
    expect(jamNoteSeconds("bass", 120)).toBeCloseTo(0.75);
    expect(jamNoteSeconds("hihat", 120)).toBeCloseTo(0.125);
    expect(jamNoteSeconds("openhat", 120)).toBeCloseTo(0.25);

    expect(jamDelaySeconds("melody", 120)).toBeCloseTo(0.375);
    expect(jamDelaySeconds("chords", 120)).toBeCloseTo(0.75);
    expect(jamDelaySeconds("bass", 120)).toBeCloseTo(0.5);
    expect(jamDelaySeconds("drumBus", 120)).toBeCloseTo(0.125);
  });

  it("keeps the shared note/velocity/reverb tables sane", () => {
    for (const steps of Object.values(SEQUENCER_NOTE_STEPS)) {
      expect(steps).toBeGreaterThan(0);
    }
    for (const velocity of Object.values(DRUM_VELOCITY)) {
      expect(velocity).toBeGreaterThan(0);
      expect(velocity).toBeLessThanOrEqual(1);
    }
    for (const seconds of Object.values(SEQUENCER_REVERB_SECONDS)) {
      expect(seconds).toBeGreaterThan(0);
    }
    for (const beats of Object.values(SEQUENCER_DELAY_BEATS)) {
      expect(beats).toBeGreaterThan(0);
    }
  });

  it("log-maps low-pass ranges like modal-16", () => {
    expect(lpFrequency(0, 500, 15000)).toBeCloseTo(500);
    expect(lpFrequency(100, 500, 15000)).toBeCloseTo(15000);
    expect(lpFrequency(50, 100, 20000)).toBeCloseTo(100 * Math.sqrt(20000 / 100));
    expect(lpFrequency(-20, 80, 3000)).toBeCloseTo(80);
    expect(lpFrequency(400, 80, 3000)).toBeCloseTo(3000);
  });
});

describe("jam engine without Web Audio", () => {
  it("stores state and accepts transport calls before unlock()", () => {
    const engine = createJamEngine();
    const state = createSequencerState({ random: () => 0.5 });

    expect(engine.isPlaying()).toBe(false);
    expect(() => engine.setStepListener(() => {})).not.toThrow();
    expect(() => engine.setState(state)).not.toThrow();
    expect(() => engine.setStutter("1x")).not.toThrow();
    expect(() => engine.setStutter("2x")).not.toThrow();
    expect(() => engine.setStutter(null)).not.toThrow();
    expect(() => engine.stop()).not.toThrow();
    expect(engine.isPlaying()).toBe(false);
    expect(() => engine.dispose()).not.toThrow();
    // Disposing twice must stay harmless.
    expect(() => engine.dispose()).not.toThrow();
  });

  it("exposes the complete JamEngine surface", () => {
    const engine = createJamEngine();
    expect(typeof engine.unlock).toBe("function");
    expect(typeof engine.play).toBe("function");
    expect(typeof engine.stop).toBe("function");
    expect(typeof engine.isPlaying).toBe("function");
    expect(typeof engine.setState).toBe("function");
    expect(typeof engine.setStutter).toBe("function");
    expect(typeof engine.setStepListener).toBe("function");
    expect(typeof engine.dispose).toBe("function");
    engine.dispose();
  });
});

describe("master preset", () => {
  it("keeps the modal-16 mix constants unchanged", () => {
    expect(MASTER_PRESET.gain).toBeCloseTo(0.82);
    expect(MASTER_PRESET.reverbWet).toBeCloseTo(0.14);
    expect(MASTER_PRESET.lowpassHz).toBe(8200);
    expect(MASTER_PRESET.wobbleHz).toBeCloseTo(0.55);
    expect(MASTER_PRESET.reverbSeconds).toBeCloseTo(3.2);
  });
});
