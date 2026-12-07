import { getSynthPreset, type SynthPreset } from "./presets.js";
import type { InstrumentAdapter } from "./types.js";

export function midiToFrequency(pitch: number): number {
  return 440 * 2 ** ((pitch - 69) / 12);
}

/**
 * One oscillator + low-pass + ADSR voice.
 * Times are in AudioContext seconds so notes stay sample-accurate.
 */
export class SynthVoice {
  readonly pitch: number;

  private readonly ctx: BaseAudioContext;
  private readonly osc: OscillatorNode;
  private readonly filter: BiquadFilterNode;
  private readonly amp: GainNode;
  private readonly preset: SynthPreset;
  private readonly startedAt: number;
  private released = false;
  private stopped = false;

  onEnded?: (voice: SynthVoice) => void;

  constructor(
    ctx: BaseAudioContext,
    destination: AudioNode,
    preset: SynthPreset,
    pitch: number,
    velocity: number,
    when: number
  ) {
    this.ctx = ctx;
    this.preset = preset;
    this.pitch = pitch;
    this.startedAt = when;

    const peak = Math.max(
      0.0001,
      preset.gain * Math.pow(Math.max(0, Math.min(127, velocity)) / 127, 1.5)
    );
    const sustain = Math.max(0.0001, peak * preset.sustain);

    this.osc = ctx.createOscillator();
    this.osc.type = preset.oscillator;
    this.osc.frequency.setValueAtTime(midiToFrequency(pitch), when);

    this.filter = ctx.createBiquadFilter();
    this.filter.type = "lowpass";
    this.filter.frequency.setValueAtTime(preset.filterFrequency, when);
    this.filter.Q.setValueAtTime(preset.filterQ, when);

    this.amp = ctx.createGain();
    this.amp.gain.setValueAtTime(0.0001, when);
    this.amp.gain.exponentialRampToValueAtTime(
      peak,
      when + Math.max(0.001, preset.attack)
    );
    this.amp.gain.exponentialRampToValueAtTime(
      sustain,
      when + Math.max(0.001, preset.attack) + Math.max(0.001, preset.decay)
    );

    this.osc.connect(this.filter);
    this.filter.connect(this.amp);
    this.amp.connect(destination);
    this.osc.onended = () => {
      this.disconnect();
      this.onEnded?.(this);
    };
    this.osc.start(when);
  }

  get isReleased(): boolean {
    return this.released;
  }

  /** Starts the release stage and stops the oscillator after the tail. */
  release(when: number): void {
    if (this.released || this.stopped) {
      return;
    }
    this.released = true;
    const at = Math.max(when, this.startedAt);
    this.rampDown(at, this.preset.release);
    this.stopOscillator(at + this.preset.release * 4 + 0.01);
  }

  /** Immediately silences the voice (transport stop / seek). */
  stop(when: number): void {
    if (this.stopped) {
      return;
    }
    this.stopped = true;
    if (when < this.startedAt) {
      // Cancel a voice that has not started yet; do not let its attack leak.
      this.stopOscillator(when);
      return;
    }
    const at = Math.max(when, this.startedAt);
    this.rampDown(at, 0.02);
    this.stopOscillator(at + 0.06);
  }

  dispose(): void {
    if (this.stopped) {
      return;
    }
    this.stopped = true;
    this.stopOscillator(this.ctx.currentTime);
    this.disconnect();
  }

  private rampDown(at: number, release: number): void {
    const gain = this.amp.gain;
    if (typeof gain.cancelAndHoldAtTime === "function") {
      gain.cancelAndHoldAtTime(at);
    } else {
      gain.cancelScheduledValues(at);
      gain.setValueAtTime(0.0001, at);
    }
    gain.setTargetAtTime(0.0001, at, Math.max(0.005, release / 3));
  }

  private stopOscillator(when: number): void {
    try {
      this.osc.stop(when);
    } catch {
      // Already stopped; nothing to do.
    }
  }

  private disconnect(): void {
    try {
      this.osc.disconnect();
      this.filter.disconnect();
      this.amp.disconnect();
    } catch {
      // Nodes may already be disconnected.
    }
  }
}

/** Polyphonic synth for one track. Voice stealing keeps the graph bounded. */
export class PolySynth implements InstrumentAdapter {
  readonly ready: Promise<void> = Promise.resolve();

  private readonly voices = new Set<SynthVoice>();
  private readonly preset: SynthPreset;

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly destination: AudioNode,
    presetId: string,
    private readonly maxVoices = 32
  ) {
    this.preset = getSynthPreset(presetId);
  }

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
    const voice = new SynthVoice(
      this.ctx,
      this.destination,
      this.preset,
      pitch,
      velocity,
      start
    );
    voice.onEnded = (ended) => {
      this.voices.delete(ended);
    };
    this.voices.add(voice);

    if (durationSeconds !== undefined) {
      voice.release(start + Math.max(0.01, durationSeconds));
    }

    while (this.voices.size > this.maxVoices) {
      const oldest = this.voices.values().next().value as
        | SynthVoice
        | undefined;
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
    for (const voice of this.voices) {
      voice.stop(when);
    }
    this.voices.clear();
  }

  dispose(): void {
    for (const voice of this.voices) {
      voice.dispose();
    }
    this.voices.clear();
  }
}
