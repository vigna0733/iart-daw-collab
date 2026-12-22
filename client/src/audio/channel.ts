import type { MixerState, TrackEffects } from "@iart/shared";
import {
  createStereoPannerCompat,
  type StereoPannerCompat
} from "./audio-compat.js";
import { TrackEffectsChain } from "./effects.js";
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

export interface AudibilityState {
  muted: boolean;
  soloed: boolean;
}

/**
 * Solo semantics: if any track is soloed, only soloed (and non-muted) tracks
 * are audible; otherwise every non-muted track is audible.
 */
export function computeAudibility(
  tracks: readonly AudibilityState[]
): boolean[] {
  const anySolo = tracks.some((track) => track.soloed);
  return tracks.map(
    (track) => !track.muted && (!anySolo || track.soloed)
  );
}

/**
 * One mixer strip: instrument -> gain -> stereo panner -> master.
 * Volume/pan updates use `setTargetAtTime`, so 20 Hz sensor frames do not
 * produce audible steps.
 */
export class TrackChannel {
  readonly gain: GainNode;
  readonly panner: StereoPannerCompat;
  readonly instrument: InstrumentAdapter;
  readonly effects: TrackEffectsChain;

  private volume: number;
  private pan: number;
  private muted: boolean;
  private soloed: boolean;
  private audible = true;

  constructor(
    private readonly ctx: BaseAudioContext,
    destination: AudioNode,
    mixer: MixerState,
    effects: TrackEffects,
    createInstrument: (destination: AudioNode) => InstrumentAdapter
  ) {
    this.volume = clamp01(mixer.volume);
    this.pan = clampPan(mixer.pan);
    this.muted = mixer.muted;
    this.soloed = mixer.soloed;
    this.audible = !mixer.muted;

    this.gain = ctx.createGain();
    this.panner = createStereoPannerCompat(ctx);
    this.gain.connect(this.panner.node);
    this.panner.node.connect(destination);

    this.effects = new TrackEffectsChain(ctx, effects);
    this.effects.output.connect(this.gain);

    const now = ctx.currentTime;
    this.gain.gain.setValueAtTime(this.effectiveVolume(), now);
    this.panner.setPan(this.pan, now);

    // The instrument feeds the effects insert, not the master directly.
    this.instrument = createInstrument(this.effects.input);
  }

  get ready(): Promise<void> {
    return this.instrument.ready;
  }

  /** Current mixer values, used when replacing the instrument in place. */
  getMix(): {
    volume: number;
    pan: number;
    muted: boolean;
    soloed: boolean;
  } {
    return {
      volume: this.volume,
      pan: this.pan,
      muted: this.muted,
      soloed: this.soloed
    };
  }

  getEffects(): TrackEffects {
    return this.effects.getEffects();
  }

  setEffects(effects: TrackEffects, when?: number): void {
    this.effects.setEffects(effects, when);
  }

  setMix(mix: TrackMix, when: number = this.ctx.currentTime): void {
    if (mix.volume !== undefined) {
      this.volume = clamp01(mix.volume);
    }
    if (mix.pan !== undefined) {
      this.pan = clampPan(mix.pan);
    }
    if (mix.muted !== undefined) {
      this.muted = mix.muted;
    }
    if (mix.soloed !== undefined) {
      this.soloed = mix.soloed;
    }
    this.applyGain(when);
    this.panner.setPan(
      this.pan,
      Math.max(when, this.ctx.currentTime),
      MIX_SMOOTHING_SECONDS
    );
  }

  setMuted(muted: boolean, when: number = this.ctx.currentTime): void {
    this.muted = muted;
    this.applyGain(when);
  }

  setSoloed(soloed: boolean, when: number = this.ctx.currentTime): void {
    this.soloed = soloed;
  }

  /** Called by the engine after recomputing global solo/mute state. */
  setAudible(audible: boolean, when: number = this.ctx.currentTime): void {
    this.audible = audible;
    this.applyGain(when);
  }

  dispose(): void {
    this.instrument.dispose();
    this.effects.dispose();
    try {
      this.gain.disconnect();
      this.panner.node.disconnect();
    } catch {
      // Already disconnected.
    }
  }

  private applyGain(when: number): void {
    this.gain.gain.setTargetAtTime(
      this.effectiveVolume(),
      Math.max(when, this.ctx.currentTime),
      MIX_SMOOTHING_SECONDS
    );
  }

  private effectiveVolume(): number {
    return this.muted || !this.audible ? 0 : this.volume;
  }
}
