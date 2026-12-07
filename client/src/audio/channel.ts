import type { MixerState } from "@iart/shared";
import type { InstrumentAdapter, TrackMix } from "./types.js";

/** Parameter smoothing time constant; ~95% settled in 3x this value. */
const MIX_SMOOTHING_SECONDS = 0.03;

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(1, value));
}

export function clampPan(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(-1, Math.min(1, value));
}

/**
 * One mixer strip: instrument -> gain -> stereo panner -> master.
 * Volume/pan updates use `setTargetAtTime`, so 20 Hz sensor frames do not
 * produce audible steps.
 */
export class TrackChannel {
  readonly gain: GainNode;
  readonly panner: StereoPannerNode;
  readonly instrument: InstrumentAdapter;

  private volume: number;
  private pan: number;
  private muted: boolean;

  constructor(
    private readonly ctx: BaseAudioContext,
    destination: AudioNode,
    mixer: MixerState,
    instrument: InstrumentAdapter
  ) {
    this.volume = clamp01(mixer.volume);
    this.pan = clampPan(mixer.pan);
    this.muted = mixer.muted;

    this.gain = ctx.createGain();
    this.panner = ctx.createStereoPanner();
    this.gain.connect(this.panner);
    this.panner.connect(destination);

    const now = ctx.currentTime;
    this.gain.gain.setValueAtTime(this.effectiveVolume(), now);
    this.panner.pan.setValueAtTime(this.pan, now);

    this.instrument = instrument;
  }

  get ready(): Promise<void> {
    return this.instrument.ready;
  }

  /** Current mixer values, used when replacing the instrument in place. */
  getMix(): { volume: number; pan: number; muted: boolean } {
    return {
      volume: this.volume,
      pan: this.pan,
      muted: this.muted
    };
  }

  setMix(mix: TrackMix, when: number = this.ctx.currentTime): void {
    if (mix.volume !== undefined) {
      this.volume = clamp01(mix.volume);
    }
    if (mix.pan !== undefined) {
      this.pan = clampPan(mix.pan);
    }
    const at = Math.max(when, this.ctx.currentTime);
    this.gain.gain.setTargetAtTime(
      this.effectiveVolume(),
      at,
      MIX_SMOOTHING_SECONDS
    );
    this.panner.pan.setTargetAtTime(this.pan, at, MIX_SMOOTHING_SECONDS);
  }

  setMuted(muted: boolean, when: number = this.ctx.currentTime): void {
    this.muted = muted;
    this.gain.gain.setTargetAtTime(
      this.effectiveVolume(),
      Math.max(when, this.ctx.currentTime),
      MIX_SMOOTHING_SECONDS
    );
  }

  dispose(): void {
    this.instrument.dispose();
    try {
      this.gain.disconnect();
      this.panner.disconnect();
    } catch {
      // Already disconnected.
    }
  }

  private effectiveVolume(): number {
    return this.muted ? 0 : this.volume;
  }
}
