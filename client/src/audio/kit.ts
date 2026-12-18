/**
 * Synthesis recipes ported from the "Draw a song" engine
 * (https://prakashcollective.com/draw-a-song/) plus the v2.18 "Modal 16"
 * palette (https://github.com/madmonk13/modal-16, MIT): vibes, FM Rhodes /
 * Wurlitzer / kalimba, AM-style bells / tape flute, warm pad and electric bass.
 *
 * Every timbre is oscillators + biquad filters + gain envelopes, and the drum
 * kit is synthesized from filtered noise bursts and pitch-swept oscillators.
 * No samples, no network requests; works on BaseAudioContext so offline
 * rendering uses the same sounds as real-time playback.
 *
 * The preset ids are stored in projects (`InstrumentRef` with kind "synth"),
 * so keep them stable.
 */

import { midiToFrequency } from "./synth.js";
import type { InstrumentAdapter } from "./types.js";

export type ClassicKitPresetId =
  | "piano"
  | "guitar"
  | "strings"
  | "flute"
  | "bell"
  | "marimba"
  | "trumpet"
  | "synth"
  | "choir"
  | "chime"
  | "bass";

export type ModalPresetId =
  | "vibes"
  | "rhodes"
  | "wurly"
  | "kalimba"
  | "bells"
  | "mellotron"
  | "warm-pad"
  | "electric-bass";

export type KitPresetId = ClassicKitPresetId | ModalPresetId | "drums";

export type DrumPart =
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

export interface KitPreset {
  id: KitPresetId;
  label: string;
}

export const KIT_PRESETS: readonly KitPreset[] = [
  { id: "piano", label: "钢琴" },
  { id: "guitar", label: "吉他" },
  { id: "strings", label: "弦乐" },
  { id: "flute", label: "长笛" },
  { id: "trumpet", label: "小号" },
  { id: "marimba", label: "马林巴" },
  { id: "bell", label: "钟琴" },
  { id: "chime", label: "风铃" },
  { id: "synth", label: "合成主音" },
  { id: "choir", label: "合唱" },
  { id: "bass", label: "贝斯" },
  { id: "drums", label: "鼓组" },
  // v2.18 modal-16 palette
  { id: "vibes", label: "颤音琴" },
  { id: "rhodes", label: "电钢琴" },
  { id: "wurly", label: "沃利策" },
  { id: "kalimba", label: "卡林巴" },
  { id: "bells", label: "钟铃" },
  { id: "mellotron", label: "磁带长笛" },
  { id: "warm-pad", label: "暖垫" },
  { id: "electric-bass", label: "电贝斯" }
];

const KIT_IDS = new Set<string>(KIT_PRESETS.map((preset) => preset.id));

export function isKitPreset(value: string): value is KitPresetId {
  return KIT_IDS.has(value);
}

/** GM drum keys mapped onto the synthesised kit's parts. */
const DRUM_PART_BY_PITCH: Record<number, DrumPart> = {
  35: "kick",
  36: "kick",
  37: "rim",
  38: "snare",
  39: "clap",
  40: "snare",
  41: "tomLow",
  42: "hat",
  43: "tomMid",
  44: "hat",
  45: "tomMid",
  46: "ohat",
  47: "tomHigh",
  48: "tomHigh",
  49: "ohat",
  50: "tomHigh",
  51: "ohat",
  52: "ohat",
  53: "hat",
  54: "shaker",
  55: "ohat",
  56: "rim",
  57: "ohat",
  58: "shaker",
  59: "ohat",
  69: "shaker",
  70: "shaker",
  75: "rim",
  76: "rim",
  77: "rim",
  81: "ohat",
  82: "shaker"
};

export function drumPartForPitch(pitch: number): DrumPart {
  return DRUM_PART_BY_PITCH[Math.round(pitch)] ?? "hat";
}

const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();

/** One shared 0.5 s white-noise buffer per context (drums only). */
function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const cached = noiseCache.get(ctx);
  if (cached) {
    return cached;
  }
  const length = Math.max(1, Math.floor(ctx.sampleRate * 0.5));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let index = 0; index < data.length; index += 1) {
    data[index] = Math.random() * 2 - 1;
  }
  noiseCache.set(ctx, buffer);
  return buffer;
}

/**
 * Attack → hold → exponential release, identical to the reference engine:
 * 0.0001 → linear attack → hold → exponential decay to 0.0001.
 */
function envelope(
  gain: GainNode,
  t: number,
  peak: number,
  attack: number,
  hold: number,
  release: number
): number {
  const safePeak = Math.max(0.0001, peak);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.linearRampToValueAtTime(safePeak, t + attack);
  gain.gain.setValueAtTime(safePeak, t + attack + hold);
  gain.gain.exponentialRampToValueAtTime(
    0.0001,
    t + attack + hold + release
  );
  return t + attack + hold + release;
}

interface BuiltVoice {
  sources: AudioScheduledSourceNode[];
  nodes: AudioNode[];
}

/** Peak gains from the reference recipes are full-velocity; velocity scales them. */
function velocityLevel(velocity: number): number {
  return Math.max(0.05, Math.min(1.25, Math.max(0, velocity) / 100));
}

function buildPitched(
  ctx: BaseAudioContext,
  out: AudioNode,
  preset: ClassicKitPresetId,
  pitch: number,
  velocity: number,
  t: number,
  duration: number
): BuiltVoice {
  const sources: AudioScheduledSourceNode[] = [];
  const nodes: AudioNode[] = [];
  const level = velocityLevel(velocity);
  const f = midiToFrequency(pitch);
  const gn = ctx.createGain();
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.connect(gn).connect(out);
  nodes.push(gn, lp);

  const osc = (
    type: OscillatorType,
    freq: number,
    end: number,
    dest: AudioNode,
    detune?: number
  ): OscillatorNode => {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    if (detune) {
      o.detune.value = detune;
    }
    o.connect(dest);
    o.start(t);
    o.stop(end + 0.05);
    sources.push(o);
    nodes.push(o);
    return o;
  };
  const partial = (
    freq: number,
    end: number,
    dest: AudioNode,
    peak: number
  ): OscillatorNode => {
    const g = ctx.createGain();
    g.gain.value = peak;
    g.connect(dest);
    nodes.push(g);
    return osc("sine", freq, end, g);
  };
  const env = (
    peak: number,
    attack: number,
    hold: number,
    release: number
  ): number => envelope(gn, t, peak * level, attack, hold, release);
  const hold = Math.max(0, duration - 0.08);

  switch (preset) {
    case "piano": {
      lp.frequency.value = 3200;
      const end = env(0.3, 0.004, hold, 0.7);
      osc("triangle", f, end, lp);
      partial(f * 2, end, lp, 0.5);
      break;
    }
    case "guitar": {
      lp.frequency.setValueAtTime(4200, t);
      lp.frequency.exponentialRampToValueAtTime(700, t + 0.35);
      const end = env(0.3, 0.002, 0.03, 0.6);
      osc("sawtooth", f, end, lp);
      osc("triangle", f * 2, end, lp);
      break;
    }
    case "strings": {
      lp.frequency.value = 1500;
      const end = env(0.14, 0.12, hold, 0.5);
      osc("sawtooth", f, end, lp, -7);
      osc("sawtooth", f, end, lp, 7);
      break;
    }
    case "flute": {
      lp.frequency.value = 2600;
      const end = env(0.2, 0.06, hold, 0.25);
      const o = osc("sine", f * 2, end, lp);
      partial(f * 4, end, lp, 0.08);
      const lfo = ctx.createOscillator();
      const depth = ctx.createGain();
      lfo.frequency.value = 5;
      depth.gain.value = 4;
      lfo.connect(depth).connect(o.frequency);
      lfo.start(t);
      lfo.stop(end);
      sources.push(lfo);
      nodes.push(lfo, depth);
      break;
    }
    case "bell": {
      lp.frequency.value = 7000;
      const end = env(0.2, 0.002, 0.02, 1.6);
      osc("sine", f * 2, end, lp);
      partial(f * 5.4, t + 0.5, lp, 0.3);
      break;
    }
    case "marimba": {
      lp.frequency.value = 4000;
      const end = env(0.42, 0.002, 0.01, 0.45);
      osc("sine", f, end, lp);
      partial(f * 4, t + 0.12, lp, 0.25);
      break;
    }
    case "trumpet": {
      lp.frequency.setValueAtTime(700, t);
      lp.frequency.linearRampToValueAtTime(2400, t + 0.07);
      const end = env(0.2, 0.04, hold, 0.18);
      const o = osc("sawtooth", f, end, lp);
      osc("square", f, end, lp, 4);
      const lfo = ctx.createOscillator();
      const depth = ctx.createGain();
      lfo.frequency.value = 5.5;
      depth.gain.value = 3;
      lfo.connect(depth).connect(o.frequency);
      lfo.start(t + 0.15);
      lfo.stop(end);
      sources.push(lfo);
      nodes.push(lfo, depth);
      break;
    }
    case "synth": {
      lp.frequency.setValueAtTime(600, t);
      lp.frequency.linearRampToValueAtTime(2600, t + 0.05);
      lp.Q.value = 6;
      const end = env(0.16, 0.01, hold, 0.2);
      osc("square", f, end, lp);
      osc("sawtooth", f, end, lp, 9);
      break;
    }
    case "choir": {
      lp.frequency.value = 3000;
      const end = env(0.2, 0.18, hold, 0.5);
      const v1 = ctx.createBiquadFilter();
      const v2 = ctx.createBiquadFilter();
      v1.type = "bandpass";
      v2.type = "bandpass";
      v1.frequency.value = 800;
      v2.frequency.value = 1150;
      v1.Q.value = 6;
      v2.Q.value = 6;
      v1.connect(lp);
      v2.connect(lp);
      nodes.push(v1, v2);
      for (const detune of [-6, 6]) {
        osc("sawtooth", f, end, v1, detune);
        osc("sawtooth", f, end, v2, detune);
      }
      break;
    }
    case "chime": {
      lp.frequency.value = 9000;
      const end = env(0.14, 0.001, 0.01, 1.1);
      osc("sine", f * 4, end, lp);
      partial(f * 8.3, t + 0.3, lp, 0.2);
      break;
    }
    case "bass": {
      lp.frequency.value = 650;
      const end = env(0.38, 0.006, hold, 0.18);
      osc("square", f / 2, end, lp);
      break;
    }
  }
  return { sources, nodes };
}

function buildDrum(
  ctx: BaseAudioContext,
  out: AudioNode,
  part: DrumPart,
  t: number,
  vol: number
): BuiltVoice {
  const sources: AudioScheduledSourceNode[] = [];
  const nodes: AudioNode[] = [];

  /** A short filtered noise burst. */
  const hit = (
    type: BiquadFilterType,
    freqHz: number,
    q: number,
    at: number,
    peak: number,
    decay: number
  ): void => {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer(ctx);
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freqHz;
    if (q) {
      f.Q.value = q;
    }
    const gn = ctx.createGain();
    src.connect(f).connect(gn).connect(out);
    envelope(gn, at, peak, 0.001, 0.005, decay);
    src.start(at);
    src.stop(at + decay + 0.05);
    sources.push(src);
    nodes.push(src, f, gn);
  };

  /** A pitch-swept sine tom (f0 → 0.55 f0). */
  const tom = (f0: number, at: number, peak: number): void => {
    const o = ctx.createOscillator();
    const gn = ctx.createGain();
    o.frequency.setValueAtTime(f0, at);
    o.frequency.exponentialRampToValueAtTime(f0 * 0.55, at + 0.25);
    o.connect(gn).connect(out);
    envelope(gn, at, peak, 0.002, 0.01, 0.3);
    o.start(at);
    o.stop(at + 0.4);
    sources.push(o);
    nodes.push(o, gn);
  };

  switch (part) {
    case "kick": {
      const o = ctx.createOscillator();
      const gn = ctx.createGain();
      o.frequency.setValueAtTime(140, t);
      o.frequency.exponentialRampToValueAtTime(42, t + 0.18);
      o.connect(gn).connect(out);
      envelope(gn, t, 0.95 * vol, 0.002, 0.02, 0.3);
      o.start(t);
      o.stop(t + 0.4);
      sources.push(o);
      nodes.push(o, gn);
      break;
    }
    case "snare":
      hit("bandpass", 1800, 0.8, t, 0.5 * vol, 0.16);
      tom(190, t, 0.18 * vol);
      break;
    case "hat":
      hit("highpass", 7500, 0, t, 0.2 * vol, 0.045);
      break;
    case "ohat":
      hit("highpass", 6500, 0, t, 0.18 * vol, 0.25);
      break;
    case "clap":
      for (const delay of [0, 0.012, 0.024]) {
        hit("bandpass", 1300, 1.2, t + delay, 0.4 * vol, 0.1);
      }
      break;
    case "rim": {
      const o = ctx.createOscillator();
      const gn = ctx.createGain();
      o.type = "triangle";
      o.frequency.value = 1700;
      o.connect(gn).connect(out);
      envelope(gn, t, 0.25 * vol, 0.001, 0.002, 0.03);
      o.start(t);
      o.stop(t + 0.06);
      sources.push(o);
      nodes.push(o, gn);
      break;
    }
    case "shaker":
      hit("highpass", 9000, 0, t, 0.1 * vol, 0.06);
      break;
    case "tomLow":
      tom(110, t, 0.7 * vol);
      break;
    case "tomMid":
      tom(160, t, 0.6 * vol);
      break;
    case "tomHigh":
      tom(230, t, 0.55 * vol);
      break;
  }
  return { sources, nodes };
}

/**
 * v2.18: "Modal 16" style voices. Settings follow modal-16's Tone.js
 * instruments (FM/AM/mono/poly with their envelopes, filters and levels) and
 * are re-implemented here with plain Web Audio nodes.
 */
interface ModalVoiceSpec {
  kind: "fm" | "partial" | "pad" | "bass";
  amplitude: number;
  attack: number;
  decay: number;
  sustain: number;
  release: number;
  carrier?: OscillatorType;
  detune?: readonly number[];
  lowpass: number;
  lowpassQ?: number;
  highpass?: number;
  /** partial = additive approximation of modal-16's AMSynth */
  partialRatio?: number;
  partialLevel?: number;
  partialAttack?: number;
  partialDecay?: number;
  partialSustain?: number;
  partialRelease?: number;
  /** fm = modal-16's FMSynth */
  modType?: OscillatorType;
  modRatio?: number;
  modIndex?: number;
  modAttack?: number;
  modDecay?: number;
  modSustain?: number;
  modRelease?: number;
}

const MODAL_SPECS: Record<ModalPresetId, ModalVoiceSpec> = {
  vibes: {
    kind: "partial",
    amplitude: 0.34,
    attack: 0.004,
    decay: 0.75,
    sustain: 0.12,
    release: 1.6,
    carrier: "sine",
    partialRatio: 4,
    partialLevel: 0.32,
    partialAttack: 0.5,
    partialDecay: 0.1,
    partialSustain: 1,
    partialRelease: 0.5,
    lowpass: 5200
  },
  rhodes: {
    kind: "fm",
    amplitude: 0.36,
    attack: 0.008,
    decay: 0.12,
    sustain: 0.82,
    release: 2,
    carrier: "triangle",
    modType: "square",
    modRatio: 3.01,
    modIndex: 3.5,
    modAttack: 0.002,
    modDecay: 0.22,
    modSustain: 0.45,
    modRelease: 0.9,
    lowpass: 4800
  },
  wurly: {
    kind: "fm",
    amplitude: 0.3,
    attack: 0.001,
    decay: 0.28,
    sustain: 0.32,
    release: 1.4,
    carrier: "triangle",
    modType: "square",
    modRatio: 3.5,
    modIndex: 4.2,
    modAttack: 0.001,
    modDecay: 0.1,
    modSustain: 0.06,
    modRelease: 0.6,
    lowpass: 4200
  },
  kalimba: {
    kind: "fm",
    amplitude: 0.42,
    attack: 0.001,
    decay: 1.1,
    sustain: 0,
    release: 0.8,
    carrier: "sine",
    modType: "sine",
    modRatio: 3.5,
    modIndex: 1,
    modAttack: 0.001,
    modDecay: 0.22,
    modSustain: 0,
    modRelease: 0.4,
    lowpass: 6500
  },
  bells: {
    kind: "partial",
    amplitude: 0.42,
    attack: 0.001,
    decay: 1.1,
    sustain: 0,
    release: 1,
    carrier: "sine",
    partialRatio: 5.5,
    partialLevel: 0.28,
    partialAttack: 0.001,
    partialDecay: 0.35,
    partialSustain: 0.05,
    partialRelease: 0.6,
    lowpass: 8000
  },
  mellotron: {
    kind: "partial",
    amplitude: 0.3,
    attack: 0.06,
    decay: 0.08,
    sustain: 0.94,
    release: 0.8,
    carrier: "sine",
    partialRatio: 2.8,
    partialLevel: 0.22,
    partialAttack: 0.55,
    partialDecay: 0.1,
    partialSustain: 0.88,
    partialRelease: 0.6,
    lowpass: 4200
  },
  "warm-pad": {
    kind: "pad",
    amplitude: 0.2,
    attack: 1.4,
    decay: 0.6,
    sustain: 0.72,
    release: 5,
    carrier: "triangle",
    detune: [-7, 0, 7],
    lowpass: 1500
  },
  "electric-bass": {
    kind: "bass",
    amplitude: 0.42,
    attack: 0.04,
    decay: 0.45,
    sustain: 0.55,
    release: 2.2,
    carrier: "triangle",
    lowpass: 700,
    lowpassQ: 3.5,
    highpass: 55
  }
};

const MODAL_IDS = new Set<string>(Object.keys(MODAL_SPECS));

export function isModalKitPreset(value: string): value is ModalPresetId {
  return MODAL_IDS.has(value);
}

/** Full attack/decay/sustain/release envelope; returns the end time. */
function scheduleAdsr(
  param: AudioParam,
  t: number,
  peak: number,
  attack: number,
  decay: number,
  sustain: number,
  release: number,
  duration: number
): number {
  const safePeak = Math.max(0.0001, peak);
  const a = Math.max(0.0005, attack);
  const d = Math.max(0.01, decay);
  const off = Math.max(t + Math.max(0.03, duration), t + a + 0.002);
  param.cancelScheduledValues(t);
  param.setValueAtTime(0.0001, t);
  param.linearRampToValueAtTime(safePeak, t + a);
  if (t + a + d <= off) {
    const held = Math.max(0.0001, safePeak * Math.max(0.0001, sustain));
    param.exponentialRampToValueAtTime(held, t + a + d);
    param.setValueAtTime(held, off);
  } else {
    param.setValueAtTime(safePeak, off);
  }
  param.exponentialRampToValueAtTime(0.0001, off + Math.max(0.02, release));
  return off + Math.max(0.02, release);
}

function buildModalVoice(
  ctx: BaseAudioContext,
  out: AudioNode,
  preset: ModalPresetId,
  pitch: number,
  velocity: number,
  t: number,
  duration: number
): BuiltVoice {
  const spec = MODAL_SPECS[preset];
  const sources: AudioScheduledSourceNode[] = [];
  const nodes: AudioNode[] = [];
  const level = velocityLevel(velocity);
  const frequency = midiToFrequency(pitch);
  const peak = Math.max(0.0001, spec.amplitude * level);

  const voiceGain = ctx.createGain();
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = spec.lowpass;
  if (spec.lowpassQ) {
    lp.Q.value = spec.lowpassQ;
  }
  lp.connect(voiceGain);
  voiceGain.connect(out);
  nodes.push(voiceGain, lp);

  let entry: AudioNode = lp;
  if (spec.highpass) {
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = spec.highpass;
    hp.connect(lp);
    entry = hp;
    nodes.push(hp);
  }
  if (spec.kind === "bass") {
    // MonoSynth-style filter envelope: opens for the attack, settles down.
    lp.frequency.setValueAtTime(Math.min(spec.lowpass * 1.6, 1400), t);
    lp.frequency.exponentialRampToValueAtTime(spec.lowpass, t + 0.35);
  }

  const end = scheduleAdsr(
    voiceGain.gain,
    t,
    peak,
    spec.attack,
    spec.decay,
    spec.sustain,
    spec.release,
    duration
  );

  const osc = (
    type: OscillatorType,
    frequencyHz: number,
    detune = 0
  ): OscillatorNode => {
    const node = ctx.createOscillator();
    node.type = type;
    node.frequency.value = frequencyHz;
    if (detune) {
      node.detune.value = detune;
    }
    node.start(t);
    node.stop(end + 0.05);
    sources.push(node);
    nodes.push(node);
    return node;
  };

  if (spec.kind === "fm") {
    const carrier = osc(spec.carrier ?? "triangle", frequency);
    const modulator = osc(
      spec.modType ?? "sine",
      frequency * (spec.modRatio ?? 2)
    );
    const modulation = ctx.createGain();
    modulation.gain.value = 0;
    modulator.connect(modulation);
    modulation.connect(carrier.frequency);
    // FM index scales with the carrier frequency so high notes stay in tune.
    scheduleAdsr(
      modulation.gain,
      t,
      (spec.modIndex ?? 2) * frequency * 0.5,
      spec.modAttack ?? 0.002,
      spec.modDecay ?? 0.2,
      spec.modSustain ?? 0.4,
      spec.modRelease ?? 0.8,
      duration
    );
    carrier.connect(entry);
    nodes.push(modulation);
  } else if (spec.kind === "partial") {
    // Additive stand-in for modal-16's AMSynth: carrier + modulated partial.
    const carrier = osc(spec.carrier ?? "sine", frequency);
    carrier.connect(entry);
    const partial = osc("sine", frequency * (spec.partialRatio ?? 2));
    const partialGain = ctx.createGain();
    partialGain.gain.value = 0;
    partial.connect(partialGain);
    partialGain.connect(entry);
    scheduleAdsr(
      partialGain.gain,
      t,
      peak * (spec.partialLevel ?? 0.3),
      spec.partialAttack ?? 0.01,
      spec.partialDecay ?? 0.3,
      spec.partialSustain ?? 0.1,
      spec.partialRelease ?? 0.5,
      duration
    );
    nodes.push(partialGain);
  } else if (spec.kind === "pad") {
    for (const detune of spec.detune ?? [0]) {
      const voice = osc(spec.carrier ?? "triangle", frequency, detune);
      voice.connect(entry);
    }
  } else {
    const voice = osc(spec.carrier ?? "triangle", frequency);
    voice.connect(entry);
  }

  return { sources, nodes };
}

function buildVoice(
  ctx: BaseAudioContext,
  out: AudioNode,
  preset: KitPresetId,
  pitch: number,
  velocity: number,
  t: number,
  duration: number
): BuiltVoice {
  if (preset === "drums") {
    return buildDrum(
      ctx,
      out,
      drumPartForPitch(pitch),
      t,
      velocityLevel(velocity)
    );
  }
  if (isModalKitPreset(preset)) {
    return buildModalVoice(ctx, out, preset, pitch, velocity, t, duration);
  }
  return buildPitched(ctx, out, preset, pitch, velocity, t, duration);
}

/** One note: its own output gain makes early stop/cleanup trivial. */
class KitVoice {
  readonly pitch: number;
  released = false;
  onEnded?: (voice: KitVoice) => void;

  private readonly out: GainNode;
  private readonly sources: AudioScheduledSourceNode[];
  private readonly nodes: AudioNode[];
  private readonly startAt: number;
  private remaining: number;
  private cleaned = false;

  constructor(
    ctx: BaseAudioContext,
    destination: AudioNode,
    preset: KitPresetId,
    pitch: number,
    velocity: number,
    when: number,
    duration: number
  ) {
    this.pitch = pitch;
    this.startAt = when;
    this.out = ctx.createGain();
    this.out.connect(destination);
    const built = buildVoice(ctx, this.out, preset, pitch, velocity, when, duration);
    this.sources = built.sources;
    this.nodes = [...built.nodes, this.out];
    this.remaining = this.sources.length;
    if (this.remaining === 0) {
      this.cleanup();
    }
    for (const source of this.sources) {
      source.addEventListener("ended", () => {
        this.remaining -= 1;
        if (this.remaining <= 0) {
          this.cleanup();
        }
      });
    }
  }

  get isReleased(): boolean {
    return this.released;
  }

  /** noteOff / early stop: fade the voice out and stop every source. */
  release(when: number): void {
    this.stop(when);
  }

  stop(when: number): void {
    if (this.released) {
      return;
    }
    this.released = true;
    const at = Math.max(when, this.startAt);
    try {
      this.out.gain.cancelScheduledValues(at);
      this.out.gain.setTargetAtTime(0.0001, at, 0.01);
    } catch {
      // Gain automation on a disconnected node is harmless.
    }
    for (const source of this.sources) {
      try {
        source.stop(at + 0.04);
      } catch {
        // Already stopped or ended.
      }
    }
  }

  dispose(): void {
    this.stop(0);
    this.cleanup();
  }

  private cleanup(): void {
    if (this.cleaned) {
      return;
    }
    this.cleaned = true;
    for (const node of this.nodes) {
      try {
        node.disconnect();
      } catch {
        // Already disconnected.
      }
    }
    this.onEnded?.(this);
  }
}

/**
 * Polyphonic adapter for one of the ported recipes. Polyphony is bounded like
 * `PolySynth`; voices free their nodes when their sources end.
 */
export class KitSynth implements InstrumentAdapter {
  readonly ready: Promise<void> = Promise.resolve();

  private readonly voices = new Set<KitVoice>();

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly destination: AudioNode,
    private readonly preset: KitPresetId,
    private readonly maxVoices = 32
  ) {}

  noteOn(
    pitch: number,
    velocity: number,
    when: number,
    durationSeconds?: number
  ): void {
    if (velocity <= 0) {
      return;
    }
    const start = Math.max(when, this.ctx.currentTime);
    const voice = new KitVoice(
      this.ctx,
      this.destination,
      this.preset,
      pitch,
      velocity,
      start,
      durationSeconds ?? 0.4
    );
    voice.onEnded = (ended) => {
      this.voices.delete(ended);
    };
    this.voices.add(voice);

    while (this.voices.size > this.maxVoices) {
      const oldest = this.voices.values().next().value as KitVoice | undefined;
      if (!oldest) {
        break;
      }
      oldest.stop(start);
      this.voices.delete(oldest);
    }
  }

  noteOff(pitch: number, when: number): void {
    for (const voice of this.voices) {
      if (voice.pitch === pitch && !voice.isReleased) {
        voice.release(when);
        return;
      }
    }
  }

  allNotesOff(when: number): void {
    for (const voice of [...this.voices]) {
      voice.stop(when);
    }
    this.voices.clear();
  }

  dispose(): void {
    for (const voice of [...this.voices]) {
      voice.dispose();
    }
    this.voices.clear();
  }
}
