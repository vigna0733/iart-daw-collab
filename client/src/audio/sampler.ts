import {
  DrumMachine,
  SplendidGrandPiano,
  type NoteHandle,
  type Smplr
} from "smplr";
import { PolySynth } from "./synth.js";
import type { InstrumentAdapter } from "./types.js";

/**
 * Sampler preset registry.
 *
 * IDs are stored in projects (`InstrumentRef.preset`), so keep them stable.
 * The first two entries use smplr's hosted demo samples; user-provided packs
 * will register additional entries here or via a manifest loader.
 */
export interface SamplerDefinition {
  id: string;
  label: string;
  /** MIDI note range loaded upfront; smaller = faster first play. */
  notesToLoad?: number[];
  create(ctx: BaseAudioContext, destination: AudioNode): Smplr;
  /** Optional mapping from MIDI pitch to a named sample (drums). */
  mapPitch?: (pitch: number) => string | number;
}

const PIANO_NOTES = [44, 46, 48, 50, 51, 53, 55, 60, 63, 67, 72];

const DRUM_NAMES: Record<number, string> = {
  35: "kick",
  36: "kick",
  38: "snare",
  39: "clap",
  42: "hihat-close",
  46: "hihat-open",
  41: "tom",
  45: "tom",
  47: "tom",
  48: "tom",
  49: "crash",
  51: "ride"
};

export const SAMPLER_DEFINITIONS: Record<string, SamplerDefinition> = {
  piano: {
    id: "piano",
    label: "Splendid Grand Piano",
    notesToLoad: PIANO_NOTES,
    create: (ctx, destination) =>
      SplendidGrandPiano(ctx, {
        destination,
        formats: ["ogg", "m4a"],
        notesToLoad: {
          notes: PIANO_NOTES,
          velocityRange: [1, 127]
        }
      })
  },
  "drums-808": {
    id: "drums-808",
    label: "TR-808",
    create: (ctx, destination) =>
      DrumMachine(ctx, {
        instrument: "TR-808",
        destination
      }),
    mapPitch: (pitch) => DRUM_NAMES[pitch] ?? pitch
  }
};

/**
 * Adapts a smplr instrument to the engine's tick/scheduler-facing interface.
 * If sample loading fails (offline demo, CORS, missing assets) it falls back
 * to the built-in synth so transport and UI flows keep working.
 */
export class SamplerInstrument implements InstrumentAdapter {
  readonly ready: Promise<void>;

  private readonly smplr: Smplr | null;
  private fallback: PolySynth | null = null;
  private readonly active = new Map<number, NoteHandle[]>();
  private readonly mapPitchFn: ((pitch: number) => string | number) | undefined;
  private disposed = false;

  constructor(
    ctx: BaseAudioContext,
    destination: AudioNode,
    definition: SamplerDefinition,
    maxVoices: number
  ) {
    this.mapPitchFn = definition.mapPitch;
    try {
      this.smplr = definition.create(ctx, destination);
    } catch (error) {
      this.smplr = null;
      this.fallback = new PolySynth(
        ctx,
        destination,
        "basic-saw",
        maxVoices
      );
      console.error(`[audio] sampler "${definition.id}" failed to create`, error);
    }

    this.ready = (this.smplr?.ready ?? Promise.resolve()).catch((error) => {
      console.error(
        `[audio] sampler "${definition.id}" failed to load; using synth fallback`,
        error
      );
      this.fallback = new PolySynth(
        ctx,
        destination,
        "basic-saw",
        maxVoices
      );
    });
  }

  noteOn(
    pitch: number,
    velocity: number,
    when: number,
    durationSeconds?: number
  ): void {
    if (this.disposed) {
      return;
    }
    if (this.fallback) {
      this.fallback.noteOn(pitch, velocity, when, durationSeconds);
      return;
    }
    if (!this.smplr) {
      return;
    }

    const note = this.mapPitch(pitch);
    try {
      const handle = this.smplr.start({
        note,
        velocity,
        time: when,
        duration:
          durationSeconds === undefined
            ? undefined
            : Math.max(0.01, durationSeconds)
      });
      if (durationSeconds === undefined) {
        const list = this.active.get(pitch);
        if (list) {
          list.push(handle);
        } else {
          this.active.set(pitch, [handle]);
        }
      }
    } catch (error) {
      console.warn(`[audio] sampler note ${pitch} failed`, error);
    }
  }

  noteOff(pitch: number, when: number): void {
    if (this.fallback) {
      this.fallback.noteOff(pitch, when);
      return;
    }
    const list = this.active.get(pitch);
    const handle = list?.shift();
    if (handle) {
      handle(when);
    }
  }

  allNotesOff(_when: number): void {
    if (this.fallback) {
      this.fallback.allNotesOff(_when);
      return;
    }
    this.smplr?.stop();
    this.active.clear();
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.fallback?.dispose();
    this.smplr?.dispose();
    this.active.clear();
  }

  private mapPitch(pitch: number): string | number {
    return this.mapPitchFn ? this.mapPitchFn(pitch) : pitch;
  }
}
