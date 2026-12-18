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

const REVERB_SECONDS = 3.2;
const REVERB_WET = 0.14;
const LO_FREQUENCY = 8200;
const WOBBLE_FREQUENCY = 0.55;
const WOBBLE_DEPTH_SECONDS = 0.0007;
const WOBBLE_BASE_SECONDS = 0.006;
const MASTER_GAIN = 0.82;

export interface MasterChain {
  input: GainNode;
  dispose(): void;
}

const impulseCache = new WeakMap<BaseAudioContext, AudioBuffer>();

function createIr(ctx: BaseAudioContext): AudioBuffer {
  const cached = impulseCache.get(ctx);
  if (cached) {
    return cached;
  }
  const length = Math.max(1, Math.floor(ctx.sampleRate * REVERB_SECONDS));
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

  return {
    input,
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
