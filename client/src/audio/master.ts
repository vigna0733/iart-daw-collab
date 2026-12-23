/**
 * Master chain inspired by modal-16's default mix (v2.18).
 *
 * modal-16 runs everything through:
 *   low-pass (~8 kHz, -24 dB) → gentle waveshaper saturation → subtle room
 *   reverb → tape wobble (Vibrato, 0.6 Hz) → compressor (-16 dB, 4:1) → gain
 *   (0.82) → destination.
 *
 * This module re-creates that colour with plain Web Audio nodes so real-time
 * playback and offline rendering share the same "warm tape" master.
 */

import { capReverbSecondsForMobile } from "./audio-compat.js";

const REVERB_SECONDS = 3.2;
const REVERB_WET = 0.14;
const LO_FREQUENCY = 8200;
const WOBBLE_FREQUENCY = 0.55;
const WOBBLE_DEPTH_SECONDS = 0.0007;
const WOBBLE_BASE_SECONDS = 0.006;
const MASTER_GAIN = 0.82;
/** Extra wobble depth at fx.wobble = 1 (0.0007 s … 0.0025 s). */
const WOBBLE_EXTRA_DEPTH_SECONDS = 0.0018;
/** Lowest master low-pass cutoff at fx.lofi = 1 (modal-16: 8000 → 180 Hz). */
const LO_FLOOR_FREQUENCY = 180;
const VINYL_FILTER_FREQUENCY = 2600;
const VINYL_MAX_GAIN = 0.026;
const VINYL_NOISE_SECONDS = 2;

export interface MasterFx {
  lofi?: number;
  wobble?: number;
  vinyl?: number;
}

export interface MasterChain {
  input: GainNode;
  /** Applies the master "living room" FX (lofi low-pass, tape wobble, vinyl). */
  setFx(fx: MasterFx): void;
  dispose(): void;
}

const impulseCache = new WeakMap<BaseAudioContext, AudioBuffer>();
const vinylNoiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();

function clamp01(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(1, value));
}

/** 8200 Hz at lofi 0 (the historical default) down to ~180 Hz at lofi 1. */
function lofiCutoff(lofi: number): number {
  const amount = clamp01(lofi);
  return (
    (LO_FREQUENCY - LO_FLOOR_FREQUENCY) * Math.pow(1 - amount * 0.88, 1.8) +
    LO_FLOOR_FREQUENCY
  );
}

function wobbleDepth(wobble: number): number {
  return WOBBLE_DEPTH_SECONDS + clamp01(wobble) * WOBBLE_EXTRA_DEPTH_SECONDS;
}

/** Deterministic, low-passed pink-ish noise used as the vinyl bed. */
function createVinylNoise(ctx: BaseAudioContext): AudioBuffer {
  const cached = vinylNoiseCache.get(ctx);
  if (cached) {
    return cached;
  }
  const length = Math.max(1, Math.floor(ctx.sampleRate * VINYL_NOISE_SECONDS));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let seed = 0x7123abcd;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };
  // Paul Kellet's economy pink-noise filter, fed by the seeded LCG.
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;
  for (let index = 0; index < length; index += 1) {
    const white = random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.969 * b2 + white * 0.153852;
    b3 = 0.8665 * b3 + white * 0.3104856;
    b4 = 0.55 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.016898;
    const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
    b6 = white * 0.115926;
    data[index] = Math.max(-1, Math.min(1, pink));
  }
  vinylNoiseCache.set(ctx, buffer);
  return buffer;
}

function createIr(ctx: BaseAudioContext): AudioBuffer {
  const cached = impulseCache.get(ctx);
  if (cached) {
    return cached;
  }
  const seconds = capReverbSecondsForMobile(REVERB_SECONDS);
  const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  let seed = 0x51f15e;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };
  for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
    const data = buffer.getChannelData(channel);
    for (let index = 0; index < length; index += 1) {
      const decay = Math.pow(1 - index / length, 2.8);
      data[index] = (random() * 2 - 1) * decay * 0.6;
    }
  }
  impulseCache.set(ctx, buffer);
  return buffer;
}

function saturationCurve(): Float32Array<ArrayBuffer> {
  const size = 1024;
  const curve = new Float32Array(new ArrayBuffer(size * 4));
  // tanh drive with unity small-signal gain: soft-clips peaks like modal-16's
  // low-wet Distortion (distortion 0.04, wet 0.3).
  for (let index = 0; index < size; index += 1) {
    const x = (index / (size - 1)) * 2 - 1;
    curve[index] = Math.tanh(1.2 * x) / 1.2;
  }
  return curve;
}

export function createMasterChain(
  ctx: BaseAudioContext,
  destination: AudioNode
): MasterChain {
  const nodes: AudioNode[] = [];
  const sources: AudioScheduledSourceNode[] = [];
  const track = <T extends AudioNode>(node: T): T => {
    nodes.push(node);
    return node;
  };

  const input = track(ctx.createGain());

  const low1 = track(ctx.createBiquadFilter());
  low1.type = "lowpass";
  low1.frequency.value = LO_FREQUENCY;
  low1.Q.value = 0.7;
  const low2 = track(ctx.createBiquadFilter());
  low2.type = "lowpass";
  low2.frequency.value = LO_FREQUENCY;
  low2.Q.value = 0.7;

  const saturator = track(ctx.createWaveShaper());
  saturator.curve = saturationCurve();
  saturator.oversample = "2x";

  // Tape wobble: a tiny modulated delay (Tone.Vibrato ~0.6 Hz).
  const wobble = track(ctx.createDelay(0.05));
  wobble.delayTime.value = WOBBLE_BASE_SECONDS;
  const lfo = track(ctx.createOscillator());
  lfo.type = "sine";
  lfo.frequency.value = WOBBLE_FREQUENCY;
  const lfoDepth = track(ctx.createGain());
  lfoDepth.gain.value = WOBBLE_DEPTH_SECONDS;
  lfo.connect(lfoDepth);
  lfoDepth.connect(wobble.delayTime);
  lfo.start(0);
  sources.push(lfo);

  // Parallel room reverb (wet 14%).
  const dry = track(ctx.createGain());
  dry.gain.value = 1 - REVERB_WET;
  const convolver = track(ctx.createConvolver());
  convolver.buffer = createIr(ctx);
  const wet = track(ctx.createGain());
  wet.gain.value = REVERB_WET;
  const reverbSum = track(ctx.createGain());

  // Compressor (-16 dB, 4:1, 50 ms attack, 300 ms release) + makeup/gain.
  const compressor = track(ctx.createDynamicsCompressor());
  compressor.threshold.value = -16;
  compressor.knee.value = 6;
  compressor.ratio.value = 4;
  compressor.attack.value = 0.05;
  compressor.release.value = 0.3;

  const gain = track(ctx.createGain());
  gain.gain.value = MASTER_GAIN;

  // Safety limiter after the modal-16-style compressor.
  const limiter = track(ctx.createDynamicsCompressor());
  limiter.threshold.value = -3;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.15;

  // Vinyl bed: looping filtered noise summed into the compressor (bypassing
  // the tape filter/saturation/reverb), silent until setFx() raises it.
  const vinylSource = track(ctx.createBufferSource());
  vinylSource.buffer = createVinylNoise(ctx);
  vinylSource.loop = true;
  const vinylFilter = track(ctx.createBiquadFilter());
  vinylFilter.type = "lowpass";
  vinylFilter.frequency.value = VINYL_FILTER_FREQUENCY;
  vinylFilter.Q.value = 0.7;
  const vinylGain = track(ctx.createGain());
  vinylGain.gain.value = 0;
  vinylSource.connect(vinylFilter);
  vinylFilter.connect(vinylGain);
  vinylGain.connect(compressor);
  vinylSource.start(0);
  sources.push(vinylSource);

  input.connect(low1);
  low1.connect(low2);
  low2.connect(saturator);
  saturator.connect(wobble);
  wobble.connect(dry);
  wobble.connect(convolver);
  convolver.connect(wet);
  dry.connect(reverbSum);
  wet.connect(reverbSum);
  reverbSum.connect(compressor);
  compressor.connect(gain);
  gain.connect(limiter);
  limiter.connect(destination);

  const fxState = { lofi: 0, wobble: 0, vinyl: 0 };

  return {
    input,
    setFx(fx: MasterFx): void {
      if (fx.lofi !== undefined) {
        fxState.lofi = clamp01(fx.lofi);
      }
      if (fx.wobble !== undefined) {
        fxState.wobble = clamp01(fx.wobble);
      }
      if (fx.vinyl !== undefined) {
        fxState.vinyl = clamp01(fx.vinyl);
      }
      const at = ctx.currentTime;
      const cutoff = lofiCutoff(fxState.lofi);
      low1.frequency.setTargetAtTime(cutoff, at, 0.05);
      low2.frequency.setTargetAtTime(cutoff, at, 0.05);
      lfoDepth.gain.setTargetAtTime(wobbleDepth(fxState.wobble), at, 0.1);
      vinylGain.gain.setTargetAtTime(fxState.vinyl * VINYL_MAX_GAIN, at, 0.1);
    },
    dispose(): void {
      for (const source of sources) {
        try {
          source.stop();
        } catch {
          // Already stopped.
        }
      }
      for (const node of nodes) {
        try {
          node.disconnect();
        } catch {
          // Already disconnected.
        }
      }
    }
  };
}

/** Exposed for tests / documentation. */
export const MASTER_PRESET = {
  reverbSeconds: REVERB_SECONDS,
  reverbWet: REVERB_WET,
  lowpassHz: LO_FREQUENCY,
  wobbleHz: WOBBLE_FREQUENCY,
  gain: MASTER_GAIN
} as const;
