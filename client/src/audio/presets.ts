/** Built-in synth presets. Keep ids stable: they are stored in projects. */

export interface SynthPreset {
  id: string;
  label: string;
  oscillator: OscillatorType;
  /** Per-voice peak gain before velocity scaling. */
  gain: number;
  attack: number;
  decay: number;
  sustain: number;
  release: number;
  filterFrequency: number;
  filterQ: number;
}

export const SYNTH_PRESETS: Record<string, SynthPreset> = {
  "basic-saw": {
    id: "basic-saw",
    label: "Basic Saw",
    oscillator: "sawtooth",
    gain: 0.18,
    attack: 0.005,
    decay: 0.08,
    sustain: 0.65,
    release: 0.12,
    filterFrequency: 2600,
    filterQ: 0.7
  },
  "basic-square": {
    id: "basic-square",
    label: "Basic Square",
    oscillator: "square",
    gain: 0.14,
    attack: 0.005,
    decay: 0.06,
    sustain: 0.55,
    release: 0.1,
    filterFrequency: 1800,
    filterQ: 0.8
  },
  "soft-triangle": {
    id: "soft-triangle",
    label: "Soft Triangle",
    oscillator: "triangle",
    gain: 0.28,
    attack: 0.01,
    decay: 0.12,
    sustain: 0.7,
    release: 0.18,
    filterFrequency: 3200,
    filterQ: 0.6
  },
  "basic-sine": {
    id: "basic-sine",
    label: "Sine",
    oscillator: "sine",
    gain: 0.32,
    attack: 0.01,
    decay: 0.1,
    sustain: 0.8,
    release: 0.2,
    filterFrequency: 8000,
    filterQ: 0.5
  },
  pluck: {
    id: "pluck",
    label: "Pluck",
    oscillator: "sawtooth",
    gain: 0.2,
    attack: 0.002,
    decay: 0.28,
    sustain: 0.08,
    release: 0.14,
    filterFrequency: 2200,
    filterQ: 1.2
  },
  pad: {
    id: "pad",
    label: "Pad",
    oscillator: "sawtooth",
    gain: 0.12,
    attack: 0.18,
    decay: 0.3,
    sustain: 0.7,
    release: 0.45,
    filterFrequency: 1400,
    filterQ: 0.9
  }
};

export const DEFAULT_PRESET_ID = "basic-saw";

export function getSynthPreset(id: string): SynthPreset {
  return SYNTH_PRESETS[id] ?? SYNTH_PRESETS[DEFAULT_PRESET_ID]!;
}
