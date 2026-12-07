import {
  Soundfont2 as Soundfont2Instrument,
  type NoteHandle,
  type Smplr
} from "smplr";
import { SoundFont2 } from "soundfont2";
import { PolySynth } from "./synth.js";
import type { InstrumentAdapter } from "./types.js";

/**
 * Sampler preset registry.
 *
 * IDs are stored in projects (`InstrumentRef.preset`), so keep them stable.
 * All demo entries are local CC0 SF2 files from FreePats:
 * - `piano`: Upright Piano KW
 * - `strings-cc0`: Synth Strings #1
 * - `drums-cc0`: Synthesizer Percussion
 */
export interface SamplerDefinition {
  id: string;
  label: string;
  create(ctx: BaseAudioContext, destination: AudioNode): Smplr;
  /** Optional extra async step, e.g. selecting an SF2 preset. */
  prepare?: (instrument: Smplr) => Promise<void>;
  /** Optional mapping from MIDI pitch to a named sample (drums). */
  mapPitch?: (pitch: number) => string | number;
}

/** GM drum keys -> FreePats SF2 keys (its kit starts at MIDI 48). */
const CC0_DRUM_MAP: Record<number, number> = {
  35: 48,
  36: 48,
  38: 50,
  39: 63,
  41: 57,
  42: 52,
  45: 59,
  46: 54,
  47: 61,
  49: 55,
  51: 55
};

interface Sf2DefinitionInput {
  id: string;
  label: string;
  url: string;
  mapPitch?: (pitch: number) => string | number;
}

function sf2Definition(input: Sf2DefinitionInput): SamplerDefinition {
  return {
    id: input.id,
    label: input.label,
    create: (ctx, destination) =>
      Soundfont2Instrument(ctx, {
        url: input.url,
        destination,
        createSoundfont: (data) => new SoundFont2(data)
      }),
    prepare: async (instrument) => {
      const sampler = instrument as ReturnType<typeof Soundfont2Instrument>;
      await sampler.ready;
      const name = sampler.instrumentNames[0];
      if (name) {
        await sampler.loadInstrument(name);
      }
    },
    ...(input.mapPitch ? { mapPitch: input.mapPitch } : {})
  };
}

export const SAMPLER_DEFINITIONS: Record<string, SamplerDefinition> = {
  piano: sf2Definition({
    id: "piano",
    label: "FreePats Upright Piano KW (CC0)",
    url: "/samples/freepats-upright-piano/UprightPianoKW-small-20190703.sf2"
  }),
  "strings-cc0": sf2Definition({
    id: "strings-cc0",
    label: "FreePats Synth Strings #1 (CC0)",
    url: "/samples/freepats-synth-strings/SynthStrings1-20200528.sf2"
  }),
  "drums-cc0": sf2Definition({
    id: "drums-cc0",
    label: "FreePats Synth Percussion (CC0)",
    url: "/samples/freepats-percussion/SynthesizerPercussion-20220718.sf2",
    mapPitch: (pitch) => CC0_DRUM_MAP[pitch] ?? pitch
  })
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

    const baseReady = this.smplr?.ready ?? Promise.resolve();
    this.ready = baseReady
      .then(async () => {
        if (this.smplr && definition.prepare) {
          await definition.prepare(this.smplr);
        }
      })
      .catch((error) => {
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
