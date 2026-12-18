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
  fatOscillatorLayout,
  isJamMonoPreset,
  isJamPresetCovered,
  jamGlideSeconds,
  jamPresetModulation,
  jamPresetOscillators,
  jamPresetRolloff,
  jamPresetSource,
  jamVoiceProfile,
  jamVoiceTrimDb,
  JAM_DRUM_PROFILES,
  JAM_VOICE_PROFILE,
  partialWaveCoefficients,
  type JamDrumId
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
    // All three synthesis families are implemented directly in the jam layer.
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

  it("routes every preset to its modal-16 synthesis family (no kit reuse left)", () => {
    for (const preset of ["RHODES", "WURLY", "KALIMBA"]) {
      expect(jamPresetSource("melody", preset), `melody ${preset}`).toBe("modal-fm");
    }
    for (const preset of ["VIBES", "BELLS", "MLTRON"]) {
      expect(jamPresetSource("melody", preset), `melody ${preset}`).toBe("modal-am");
    }
    expect(jamPresetSource("melody", "PIANO")).toBe("jam-piano");
    for (const preset of ["SUPERSW", "JUNO", "ACID303"]) {
      expect(jamPresetSource("melody", preset), `melody ${preset}`).toBe("modal-synth");
    }
    for (const preset of Object.keys(CHORD_INSTRUMENTS)) {
      expect(jamPresetSource("chords", preset), `chords ${preset}`).toBe("modal-poly");
    }
    for (const preset of Object.keys(BASS_INSTRUMENTS)) {
      expect(jamPresetSource("bass", preset), `bass ${preset}`).toBe("modal-synth");
    }
    expect(jamPresetSource("melody", "NOPE")).toBeNull();
    expect(jamPresetSource("melody", "PAD")).toBeNull();
    expect(jamPresetSource("chords", "PIANO")).toBeNull();

    const sources = new Set<string>();
    for (const { layer, presets } of jamCatalogs) {
      for (const preset of presets) {
        const source = jamPresetSource(layer, preset);
        if (source) {
          sources.add(source);
        }
      }
    }
    expect(sources).toEqual(
      new Set(["modal-fm", "modal-am", "modal-synth", "modal-poly", "jam-piano"])
    );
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

  it("folds every voice level into its recipe (no extra trims)", () => {
    for (const { layer, presets } of jamCatalogs) {
      for (const preset of presets) {
        expect(jamVoiceTrimDb(layer, preset), `${layer} ${preset}`).toBe(0);
      }
    }
  });
});

describe("modal-16 wave / filter / modulation metadata", () => {
  it("builds partial-limited periodic waves with Tone's series formulas", () => {
    const saw = partialWaveCoefficients("sawtooth", 8);
    expect(saw.real).toHaveLength(9);
    expect(saw.imag).toHaveLength(9);
    for (const value of saw.real) {
      expect(value).toBe(0);
    }
    expect(saw.imag[0]).toBe(0);
    expect(saw.imag[1]).toBeCloseTo(2 / Math.PI);
    expect(saw.imag[2]).toBeCloseTo(-1 / Math.PI);
    expect(saw.imag[3]).toBeCloseTo(2 / (3 * Math.PI));
    expect(saw.imag[4]).toBeCloseTo(-1 / (2 * Math.PI));
    expect(saw.imag[8]).toBeCloseTo(-1 / (4 * Math.PI));

    const square = partialWaveCoefficients("square", 4);
    expect(square.imag[1]).toBeCloseTo(4 / Math.PI);
    expect(square.imag[2]).toBe(0);
    expect(square.imag[3]).toBeCloseTo(4 / (3 * Math.PI));
    expect(square.imag[4]).toBe(0);

    const triangle = partialWaveCoefficients("triangle", 8);
    expect(triangle.imag[1]).toBeCloseTo(Math.pow(2 / Math.PI, 2) * 2);
    expect(triangle.imag[2]).toBe(0);
    expect(triangle.imag[3]).toBeCloseTo(-Math.pow(2 / (3 * Math.PI), 2) * 2);
    expect(triangle.imag[5]).toBeCloseTo(Math.pow(2 / (5 * Math.PI), 2) * 2);
    expect(triangle.imag[7]).toBeCloseTo(-Math.pow(2 / (7 * Math.PI), 2) * 2);

    const sine = partialWaveCoefficients("sine", 8);
    expect(sine.imag[1]).toBe(1);
    for (let partial = 2; partial <= 8; partial += 1) {
      expect(sine.imag[partial]).toBe(0);
    }
    // A quarter-cycle phase shift rotates the fundamental into the real part.
    const shifted = partialWaveCoefficients("sine", 1, 0.25);
    expect(shifted.real[1]).toBeCloseTo(1);
    expect(shifted.imag[1]).toBeCloseTo(0);
    expect(partialWaveCoefficients("sawtooth", 0).imag).toHaveLength(2);
  });

  it("uses the partial-limited waves modal-16 specified for pads/strings/cello", () => {
    const pad = jamPresetOscillators("chords", "PAD") ?? [];
    expect(pad).toHaveLength(1);
    expect(pad[0]?.wave).toBe("triangle8");
    expect(pad[0]?.gain).toBe(1);
    expect(pad[0]?.phaseCycles).toBe(0);
    expect(jamPresetOscillators("chords", "CHOIR")?.[0]?.wave).toBe("triangle8");
    expect(jamPresetOscillators("chords", "STRINGS")?.[0]?.wave).toBe("sawtooth8");
    expect(jamPresetOscillators("chords", "CELLO")?.[0]?.wave).toBe("sawtooth4");
    expect(jamPresetOscillators("chords", "ORGAN")?.[0]?.wave).toBe("square");
    expect(jamPresetOscillators("chords", "GLASS")?.[0]?.wave).toBe("sine");
    expect(jamPresetOscillators("chords", "NOPE")).toBeNull();
  });

  it("lays out fat oscillators with Tone's detune, phase and gain", () => {
    const layout = fatOscillatorLayout(3, 30);
    expect(layout.count).toBe(3);
    expect(layout.detuneCents).toEqual([-15, 0, 15]);
    expect(layout.phaseCycles).toEqual([0, 1 / 3, 2 / 3]);
    expect(layout.gainPerOscillator).toBeCloseTo(Math.pow(10, (-6 - 1.1 * 3) / 20));
    const two = fatOscillatorLayout(2, 15);
    expect(two.detuneCents).toEqual([-7.5, 7.5]);
    expect(two.phaseCycles).toEqual([0, 0.5]);
    expect(two.gainPerOscillator).toBeCloseTo(Math.pow(10, (-6 - 1.1 * 2) / 20));

    const superSaw = jamPresetOscillators("melody", "SUPERSW") ?? [];
    expect(superSaw).toHaveLength(3);
    expect(superSaw.map((osc) => osc.wave)).toEqual(["sawtooth", "sawtooth", "sawtooth"]);
    expect(superSaw.map((osc) => osc.detuneCents)).toEqual([-15, 0, 15]);
    expect(superSaw.map((osc) => osc.phaseCycles)).toEqual([0, 1 / 3, 2 / 3]);
    for (const osc of superSaw) {
      expect(osc.gain).toBeCloseTo(Math.pow(10, (-6 - 1.1 * 3) / 20));
    }

    const juno = jamPresetOscillators("melody", "JUNO") ?? [];
    expect(juno).toHaveLength(2);
    expect(juno[0]?.wave).toBe("square");
    expect(juno.map((osc) => osc.detuneCents)).toEqual([-7.5, 7.5]);
    expect(juno.map((osc) => osc.phaseCycles)).toEqual([0, 0.5]);

    expect(jamPresetOscillators("chords", "BRSST")).toHaveLength(2);
    expect(jamPresetOscillators("chords", "SWPAD")).toHaveLength(3);
    const reese = jamPresetOscillators("bass", "REESE") ?? [];
    expect(reese).toHaveLength(2);
    expect(reese[0]?.detuneCents).toBeCloseTo(-5);
    expect(reese[1]?.detuneCents).toBeCloseTo(5);
    expect(reese[0]?.phaseCycles).toBe(0);
    expect(reese[1]?.phaseCycles).toBeCloseTo(0.5);
  });

  it("keeps the modal-16 filter rolloffs", () => {
    const cascaded = [
      ["melody", "SUPERSW"],
      ["melody", "ACID303"],
      ["bass", "ELECTRIC"],
      ["bass", "SUB"],
      ["bass", "SYNTH"],
      ["bass", "MOOG"],
      ["bass", "ACID"],
      ["bass", "REESE"]
    ] as const;
    for (const [layer, preset] of cascaded) {
      expect(jamPresetRolloff(layer, preset), `${layer} ${preset}`).toBe(-24);
    }
    expect(jamPresetRolloff("melody", "JUNO")).toBe(-12);
    expect(jamPresetRolloff("bass", "FRETLESS")).toBe(-12);
    expect(jamPresetRolloff("melody", "PIANO")).toBe(-12);
    for (const preset of Object.keys(CHORD_INSTRUMENTS)) {
      expect(jamPresetRolloff("chords", preset), `chords ${preset}`).toBeNull();
    }
    expect(jamPresetRolloff("melody", "RHODES")).toBeNull();
    expect(jamPresetRolloff("melody", "NOPE")).toBeNull();
  });

  it("exposes faithful FM and AM recipes", () => {
    expect(jamPresetModulation("melody", "RHODES")).toEqual({
      type: "fm",
      harmonicity: 3.01,
      modulationIndex: 3.5
    });
    expect(jamPresetModulation("melody", "WURLY")).toEqual({
      type: "fm",
      harmonicity: 3.5,
      modulationIndex: 4.2
    });
    expect(jamPresetModulation("melody", "KALIMBA")).toEqual({
      type: "fm",
      harmonicity: 3.5,
      modulationIndex: 1.0
    });
    expect(jamPresetModulation("melody", "VIBES")).toEqual({
      type: "am",
      harmonicity: 4.0,
      modulationIndex: null
    });
    expect(jamPresetModulation("melody", "BELLS")).toEqual({
      type: "am",
      harmonicity: 5.5,
      modulationIndex: null
    });
    expect(jamPresetModulation("melody", "MLTRON")).toEqual({
      type: "am",
      harmonicity: 2.8,
      modulationIndex: null
    });
    expect(jamPresetModulation("melody", "SUPERSW")).toBeNull();
    expect(jamPresetModulation("melody", "NOPE")).toBeNull();

    const rhodes = jamPresetOscillators("melody", "RHODES") ?? [];
    expect(rhodes).toHaveLength(2);
    expect(rhodes[0]).toMatchObject({ wave: "triangle", harmonic: 1 });
    expect(rhodes[1]).toMatchObject({ wave: "square", harmonic: 3.01 });
    const vibes = jamPresetOscillators("melody", "VIBES") ?? [];
    expect(vibes[0]?.wave).toBe("sine");
    expect(vibes[1]?.harmonic).toBeCloseTo(4.0);
  });

  it("gives the jam piano stretched partials, detuned strings and per-partial decays", () => {
    const partials = jamPresetOscillators("melody", "PIANO") ?? [];
    expect(partials).toHaveLength(11);
    const fundamentals = partials.filter((part) => part.harmonic === 1);
    expect(fundamentals).toHaveLength(2);
    expect(fundamentals.map((part) => part.detuneCents).sort((a, b) => a - b)).toEqual([-3, 3]);
    const upper = partials.filter((part) => part.harmonic > 1);
    expect(upper).toHaveLength(9);
    for (let index = 0; index < upper.length; index += 1) {
      const ordinal = index + 2;
      const harmonic = upper[index]?.harmonic ?? 0;
      expect(harmonic, `partial ${ordinal}`).toBeGreaterThan(ordinal);
      expect(harmonic, `partial ${ordinal}`).toBeLessThan(ordinal * 1.03);
      expect(upper[index]?.decaySeconds ?? 0).toBeGreaterThan(0);
    }
    const decays = upper.map((part) => part.decaySeconds ?? 0);
    for (let index = 1; index < decays.length; index += 1) {
      expect(decays[index]!).toBeLessThan(decays[index - 1]!);
    }
  });
});

describe("classic drum-machine recipes", () => {
  it("uses a low punchy kick with no multi-kHz laser sweep", () => {
    const kick = JAM_DRUM_PROFILES.kick.kick;
    expect(kick).toBeDefined();
    if (!kick) {
      return;
    }
    expect(kick.bodyHz).toBeGreaterThanOrEqual(48);
    expect(kick.bodyHz).toBeLessThanOrEqual(55);
    expect(kick.pitchStartHz).toBeGreaterThanOrEqual(215);
    expect(kick.pitchStartHz).toBeLessThanOrEqual(235);
    expect(kick.pitchStartHz).toBeLessThan(400);
    expect(kick.pitchDecaySeconds).toBeGreaterThanOrEqual(0.06);
    expect(kick.pitchDecaySeconds).toBeLessThanOrEqual(0.07);
    expect(kick.ampDecaySeconds).toBeGreaterThanOrEqual(0.55);
    expect(kick.ampDecaySeconds).toBeLessThanOrEqual(0.7);
    expect(kick.clickLevel).toBeGreaterThan(0);
    expect(kick.clickLevel).toBeLessThanOrEqual(0.2);
    expect(kick.clickDecaySeconds).toBeGreaterThan(0);
    expect(kick.clickDecaySeconds).toBeLessThanOrEqual(0.004);
    expect(kick.drive).toBeGreaterThan(1);
  });

  it("builds a snare with two tonal modes plus band-limited noise", () => {
    const snare = JAM_DRUM_PROFILES.snare.snare;
    expect(snare).toBeDefined();
    if (!snare) {
      return;
    }
    expect(snare.bodyModes).toHaveLength(2);
    expect(snare.bodyModes[0]?.hz).toBeGreaterThanOrEqual(170);
    expect(snare.bodyModes[0]?.hz).toBeLessThanOrEqual(230);
    expect(snare.bodyModes[1]?.hz).toBeGreaterThanOrEqual(300);
    expect(snare.bodyModes[1]?.hz).toBeLessThanOrEqual(350);
    for (const mode of snare.bodyModes) {
      expect(mode.gain).toBeGreaterThan(0);
      expect(mode.decaySeconds).toBeGreaterThan(0.04);
      expect(mode.decaySeconds).toBeLessThan(0.1);
    }
    expect(snare.noiseHighpassHz).toBeGreaterThanOrEqual(1000);
    expect(snare.noiseBandpassHz).toBeGreaterThanOrEqual(3000);
    expect(snare.noiseBandpassHz).toBeLessThanOrEqual(3500);
    expect(snare.noiseGain).toBeGreaterThan(0);
    expect(snare.noiseDecaySeconds).toBeGreaterThanOrEqual(0.18);
    expect(snare.noiseDecaySeconds).toBeLessThanOrEqual(0.25);
    expect(snare.snapGain).toBeGreaterThanOrEqual(0.4);
    expect(snare.snapHighpassHz).toBeGreaterThan(snare.noiseHighpassHz);
  });

  it("gives hi-hats six inharmonic square oscillators and metallic filtering", () => {
    for (const lane of ["hihat", "openhat"] as const) {
      const hat = JAM_DRUM_PROFILES[lane].hat;
      expect(hat, lane).toBeDefined();
      if (!hat) {
        continue;
      }
      expect(hat.fundamentalHz).toBeCloseTo(40);
      expect(hat.oscillatorRatios).toEqual([2, 3, 4.16, 5.43, 6.79, 8.21]);
      const frequencies = hat.oscillatorRatios.map((ratio) => hat.fundamentalHz * ratio);
      expect(frequencies[0]).toBeCloseTo(80);
      expect(frequencies[frequencies.length - 1]).toBeCloseTo(328.4);
      expect(hat.oscillatorGain).toBeGreaterThan(0);
      expect(hat.highpassHz).toBeGreaterThanOrEqual(6500);
      expect(hat.highpassHz).toBeLessThanOrEqual(7500);
      expect(hat.peakingHz).toBeGreaterThanOrEqual(9000);
      expect(hat.peakingHz).toBeLessThanOrEqual(10000);
      expect(hat.metalBoost).toBeGreaterThan(1);
      expect(hat.noiseHighpassHz).toBeGreaterThanOrEqual(7500);
      expect(hat.noiseGain).toBeGreaterThan(0);
    }
    const closed = JAM_DRUM_PROFILES.hihat.hat;
    const open = JAM_DRUM_PROFILES.openhat.hat;
    if (closed && open) {
      const closedTotal = closed.stages.reduce((sum, stage) => sum + stage.seconds, 0);
      const openTotal = open.stages.reduce((sum, stage) => sum + stage.seconds, 0);
      expect(closedTotal).toBeGreaterThanOrEqual(0.04);
      expect(closedTotal).toBeLessThanOrEqual(0.07);
      expect(openTotal).toBeGreaterThanOrEqual(0.3);
      expect(openTotal).toBeLessThanOrEqual(0.45);
      expect(openTotal).toBeGreaterThan(closedTotal * 3);
      expect(open.stages.length).toBeGreaterThan(1);
    }
  });

  it("gives the clap a multi-burst envelope and decaying tail", () => {
    const clap = JAM_DRUM_PROFILES.clap.clap;
    expect(clap).toBeDefined();
    if (!clap) {
      return;
    }
    expect(clap.bursts).toBeGreaterThanOrEqual(3);
    expect(clap.bursts).toBeLessThanOrEqual(4);
    expect(clap.burstSpacingSeconds).toBeGreaterThanOrEqual(0.008);
    expect(clap.burstSpacingSeconds).toBeLessThanOrEqual(0.012);
    expect(clap.burstDecaySeconds).toBeGreaterThan(0);
    expect(clap.burstDecaySeconds).toBeLessThan(clap.burstSpacingSeconds);
    expect(clap.tailDecaySeconds).toBeGreaterThanOrEqual(0.12);
    expect(clap.tailDecaySeconds).toBeLessThanOrEqual(0.2);
    expect(clap.highpassHz).toBeGreaterThanOrEqual(500);
    expect(clap.bandpassHz).toBeGreaterThanOrEqual(1000);
    expect(clap.bandpassHz).toBeLessThanOrEqual(1200);
    // Brighter parallel air layer carries the 909-style top above the body.
    expect(clap.airHighpassHz).toBeGreaterThanOrEqual(5000);
    expect(clap.airHighpassHz).toBeLessThanOrEqual(8000);
    expect(clap.airGain).toBeGreaterThan(0);
    expect(clap.airGain).toBeLessThan(1);
  });

  it("keeps the measured dry kit level hierarchy (kick > clap > openhat > hihat > snare)", () => {
    expect(JAM_DRUM_PROFILES.kick.volumeDb).toBeGreaterThan(
      JAM_DRUM_PROFILES.clap.volumeDb
    );
    expect(JAM_DRUM_PROFILES.clap.volumeDb).toBeGreaterThan(
      JAM_DRUM_PROFILES.openhat.volumeDb
    );
    expect(JAM_DRUM_PROFILES.openhat.volumeDb).toBeGreaterThan(
      JAM_DRUM_PROFILES.hihat.volumeDb
    );
    expect(JAM_DRUM_PROFILES.hihat.volumeDb).toBeGreaterThan(
      JAM_DRUM_PROFILES.snare.volumeDb
    );
  });

  it("rejects unknown drum lanes before touching Web Audio", () => {
    const fakeContext = null as unknown as BaseAudioContext;
    const fakeDestination = null as unknown as AudioNode;
    expect(() =>
      createJamDrum(fakeContext, fakeDestination, "cowbell" as JamDrumId)
    ).toThrow(/Unknown jam drum lane/);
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
