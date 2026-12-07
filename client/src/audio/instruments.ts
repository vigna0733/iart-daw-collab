import type { InstrumentRef } from "@iart/shared";
import {
  SAMPLER_DEFINITIONS,
  SamplerInstrument
} from "./sampler.js";
import { PolySynth } from "./synth.js";
import type { InstrumentAdapter } from "./types.js";

export { SAMPLER_DEFINITIONS };

/**
 * Creates the right instrument adapter for a track.
 * `kind: "sampler"` uses a registered sample instrument; unknown ids and all
 * `synth` tracks use the built-in synth so playback never silently stops.
 */
export function createInstrument(
  ctx: BaseAudioContext,
  destination: AudioNode,
  instrument: InstrumentRef,
  maxVoices = 32
): InstrumentAdapter {
  if (instrument.kind === "sampler") {
    const definition = SAMPLER_DEFINITIONS[instrument.preset];
    if (definition) {
      return new SamplerInstrument(ctx, destination, definition, maxVoices);
    }
    console.warn(
      `[audio] unknown sampler preset "${instrument.preset}", using synth`
    );
  }
  return new PolySynth(ctx, destination, instrument.preset, maxVoices);
}
