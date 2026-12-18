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
  isJamMonoPreset,
  isJamPresetCovered,
  jamGlideSeconds,
  jamPresetSource,
  jamVoiceProfile,
  jamVoiceTrimDb,
  JAM_VOICE_PROFILE
} from "../src/audio/jam-voices.js";
import { MASTER_PRESET } from "../src/audio/master.js";

const jamCatalogs = [
  { layer: "melody", presets: Object.keys(MELODY_INSTRUMENTS) },
  { layer: "chords", presets: Object.keys(CHORD_INSTRUMENTS) },
  { layer: "bass", presets: Object.keys(BASS_INSTRUMENTS) }
] as const;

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

describe("jam voice tuning metadata", () => {
  it("marks the modal-16 MonoSynth presets as mono", () => {
    for (const preset of ["SUPERSW", "JUNO", "ACID303"]) {
      expect(isJamMonoPreset("melody", preset), `melody ${preset}`).toBe(true);
    }
    for (const preset of Object.keys(BASS_INSTRUMENTS)) {
      expect(isJamMonoPreset("bass", preset), `bass ${preset}`).toBe(true);
    }
    for (const preset of ["PIANO", "RHODES", "VIBES", "BELLS", "MLTRON", "WURLY", "KALIMBA"]) {
      expect(isJamMonoPreset("melody", preset), `melody ${preset}`).toBe(false);
    }
    for (const preset of Object.keys(CHORD_INSTRUMENTS)) {
      expect(isJamMonoPreset("chords", preset), `chords ${preset}`).toBe(false);
    }
    expect(isJamMonoPreset("melody", "NOPE")).toBe(false);
    expect(isJamMonoPreset("chords", "PIANO")).toBe(false);
  });

  it("ports modal-16 glide times only where modal-16 used portamento", () => {
    expect(jamGlideSeconds("bass", "FRETLESS")).toBeCloseTo(0.07);
    expect(jamGlideSeconds("melody", "ACID303")).toBeCloseTo(0.08);
    expect(jamGlideSeconds("bass", "ACID")).toBeCloseTo(0.08);
    const expected = new Map<string, number>([
      ["bass:FRETLESS", 0.07],
      ["melody:ACID303", 0.08],
      ["bass:ACID", 0.08]
    ]);
    for (const { layer, presets } of jamCatalogs) {
      for (const preset of presets) {
        const want = expected.get(`${layer}:${preset}`) ?? 0;
        expect(jamGlideSeconds(layer, preset), `${layer} ${preset}`).toBeCloseTo(want);
      }
    }
    expect(jamGlideSeconds("melody", "NOPE")).toBe(0);
    expect(jamGlideSeconds("melody", "ACID")).toBe(0);
    expect(jamGlideSeconds("bass", "ELECTRIC")).toBe(0);
  });

  it("routes jam-specific voices away from the kit while keeping the v2.18 timbres", () => {
    for (const preset of ["RHODES", "VIBES", "BELLS", "MLTRON", "WURLY", "KALIMBA"]) {
      expect(jamPresetSource("melody", preset), `melody ${preset}`).toBe("kit");
    }
    expect(jamPresetSource("chords", "PAD")).toBe("kit");
    expect(jamPresetSource("melody", "PIANO")).toBe("jam-piano");
    for (const preset of ["SUPERSW", "JUNO", "ACID303"]) {
      expect(jamPresetSource("melody", preset), `melody ${preset}`).toBe("modal-synth");
    }
    for (const preset of Object.keys(BASS_INSTRUMENTS)) {
      expect(jamPresetSource("bass", preset), `bass ${preset}`).toBe("modal-synth");
    }
    for (const preset of ["STRINGS", "ORGAN", "GLASS", "CHOIR", "CELLO", "BRSST", "SWPAD"]) {
      expect(jamPresetSource("chords", preset), `chords ${preset}`).toBe("modal-synth");
    }
    expect(jamPresetSource("bass", "ELECTRIC")).toBe("modal-synth");
    expect(jamPresetSource("melody", "NOPE")).toBeNull();
    expect(jamPresetSource("melody", "PAD")).toBeNull();
    expect(jamPresetSource("chords", "PIANO")).toBeNull();
  });

  it("keeps JAM_VOICE_PROFILE in sync with every catalog preset and helper", () => {
    for (const { layer, presets } of jamCatalogs) {
      for (const preset of presets) {
        const profile = jamVoiceProfile(layer, preset);
        expect(profile, `${layer} ${preset}`).not.toBeNull();
        if (!profile) {
          continue;
        }
        expect(profile).toEqual(JAM_VOICE_PROFILE[layer][preset]);
        expect(profile.source).toBe(jamPresetSource(layer, preset));
        expect(profile.mono).toBe(isJamMonoPreset(layer, preset));
        expect(profile.glideSeconds).toBeCloseTo(jamGlideSeconds(layer, preset));
        expect(profile.trimDb).toBeCloseTo(jamVoiceTrimDb(layer, preset));
        expect(Number.isFinite(profile.trimDb)).toBe(true);
        expect(isJamPresetCovered(layer, preset)).toBe(true);
      }
    }
    expect(jamVoiceProfile("melody", "NOPE")).toBeNull();
    expect(jamVoiceProfile("melody", "PAD")).toBeNull();
    expect(jamVoiceTrimDb("melody", "NOPE")).toBe(0);
  });

  it("calibrates reused kit levels against modal-16 without touching kit.ts", () => {
    expect(jamVoiceTrimDb("chords", "PAD")).toBeCloseTo(-1.1);
    expect(jamVoiceTrimDb("melody", "RHODES")).toBeCloseTo(-0.2);
    expect(jamVoiceTrimDb("melody", "VIBES")).toBeCloseTo(0.3);
    expect(jamVoiceTrimDb("melody", "BELLS")).toBeCloseTo(0.45);
    expect(jamVoiceTrimDb("melody", "MLTRON")).toBeCloseTo(-0.6);
    expect(jamVoiceTrimDb("melody", "WURLY")).toBeCloseTo(-0.6);
    expect(jamVoiceTrimDb("melody", "KALIMBA")).toBeCloseTo(0.45);
    // Jam voices (custom piano, modal synths) fold level into their recipe.
    expect(jamVoiceTrimDb("melody", "PIANO")).toBe(0);
    expect(jamVoiceTrimDb("melody", "SUPERSW")).toBe(0);
    expect(jamVoiceTrimDb("bass", "ELECTRIC")).toBe(0);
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
