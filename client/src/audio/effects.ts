import type { TrackEffects } from "@iart/shared";

const SMOOTHING_SECONDS = 0.03;
const IMPULSE_SECONDS = 1.4;

const impulseCache = new WeakMap<BaseAudioContext, AudioBuffer>();

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.max(min, Math.min(max, value));
}

/** Deterministic decaying-noise impulse; avoids shipping an IR file. */
function createImpulseResponse(ctx: BaseAudioContext): AudioBuffer {
  const cached = impulseCache.get(ctx);
  if (cached) {
    return cached;
  }

  const length = Math.max(1, Math.floor(ctx.sampleRate * IMPULSE_SECONDS));
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  let seed = 0x12345678;
  const random = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };

  for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
    const data = buffer.getChannelData(channel);
    for (let index = 0; index < length; index += 1) {
      const decay = Math.pow(1 - index / length, 2.5);
      data[index] = (random() * 2 - 1) * decay;
    }
  }

  impulseCache.set(ctx, buffer);
  return buffer;
}

/**
 * Per-track insert effects:
 *
 *   input ─┬─ dry ────────────────────────┬─ output
 *          ├─ chorus (modulated delay) ────┤
 *          ├─ delay (feedback) ─────────────┤
 *          └─ reverb (convolver) ───────────┘
 *
 * The dry path stays at unity; wet paths are parallel sends. The master
 * limiter handles peaks when several effects are fully wet.
 */
export class TrackEffectsChain {
  readonly input: GainNode;
  readonly output: GainNode;

  private readonly ctx: BaseAudioContext;
  private readonly chorusDelay: DelayNode;
  private readonly chorusWet: GainNode;
  private readonly delay: DelayNode;
  private readonly delayFeedback: GainNode;
  private readonly delayWet: GainNode;
  private readonly reverb: ConvolverNode;
  private readonly reverbWet: GainNode;
  private readonly lfo: OscillatorNode;
  private readonly lfoDepth: GainNode;
  private current: TrackEffects;
  private disposed = false;

  constructor(ctx: BaseAudioContext, effects: TrackEffects) {
    this.ctx = ctx;
    this.current = cloneEffects(effects);

    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.input.connect(this.output);

    this.chorusDelay = ctx.createDelay(0.1);
    this.chorusDelay.delayTime.value = 0.02;
    this.chorusWet = ctx.createGain();
    this.chorusWet.gain.value = clamp(effects.chorus.mix, 0, 1);
    this.input.connect(this.chorusDelay);
    this.chorusDelay.connect(this.chorusWet);
    this.chorusWet.connect(this.output);

    this.lfo = ctx.createOscillator();
    this.lfo.type = "sine";
    this.lfo.frequency.value = 0.6;
    this.lfoDepth = ctx.createGain();
    this.lfoDepth.gain.value = 0.003;
    this.lfo.connect(this.lfoDepth);
    this.lfoDepth.connect(this.chorusDelay.delayTime);
    this.lfo.start();

    this.delay = ctx.createDelay(2);
    this.delay.delayTime.value = clamp(effects.delay.time, 0.02, 1.2);
    this.delayFeedback = ctx.createGain();
    this.delayFeedback.gain.value = clamp(effects.delay.feedback, 0, 0.85);
    this.delayWet = ctx.createGain();
    this.delayWet.gain.value = clamp(effects.delay.mix, 0, 1);
    this.input.connect(this.delay);
    this.delay.connect(this.delayFeedback);
    this.delayFeedback.connect(this.delay);
    this.delay.connect(this.delayWet);
    this.delayWet.connect(this.output);

    this.reverb = ctx.createConvolver();
    this.reverb.buffer = createImpulseResponse(ctx);
    this.reverbWet = ctx.createGain();
    this.reverbWet.gain.value = clamp(effects.reverb.mix, 0, 1) * 0.8;
    this.input.connect(this.reverb);
    this.reverb.connect(this.reverbWet);
    this.reverbWet.connect(this.output);
  }

  getEffects(): TrackEffects {
    return cloneEffects(this.current);
  }

  setEffects(
    effects: TrackEffects,
    when: number = this.ctx.currentTime
  ): void {
    if (this.disposed) {
      return;
    }
    this.current = cloneEffects(effects);
    const at = Math.max(when, this.ctx.currentTime);

    this.chorusWet.gain.setTargetAtTime(
      clamp(effects.chorus.mix, 0, 1),
      at,
      SMOOTHING_SECONDS
    );
    this.delay.delayTime.setTargetAtTime(
      clamp(effects.delay.time, 0.02, 1.2),
      at,
      SMOOTHING_SECONDS
    );
    this.delayFeedback.gain.setTargetAtTime(
      clamp(effects.delay.feedback, 0, 0.85),
      at,
      SMOOTHING_SECONDS
    );
    this.delayWet.gain.setTargetAtTime(
      clamp(effects.delay.mix, 0, 1),
      at,
      SMOOTHING_SECONDS
    );
    this.reverbWet.gain.setTargetAtTime(
      clamp(effects.reverb.mix, 0, 1) * 0.8,
      at,
      SMOOTHING_SECONDS
    );
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    try {
      this.lfo.stop();
    } catch {
      // Already stopped.
    }
    for (const node of [
      this.input,
      this.output,
      this.chorusDelay,
      this.chorusWet,
      this.delay,
      this.delayFeedback,
      this.delayWet,
      this.reverb,
      this.reverbWet,
      this.lfoDepth
    ]) {
      try {
        node.disconnect();
      } catch {
        // Already disconnected.
      }
    }
  }
}

function cloneEffects(effects: TrackEffects): TrackEffects {
  return {
    chorus: { ...effects.chorus },
    delay: { ...effects.delay },
    reverb: { ...effects.reverb }
  };
}
