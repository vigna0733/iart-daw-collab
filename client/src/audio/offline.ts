import {
  createTrackEffects,
  snapshotEndTick,
  ticksToSeconds,
  type PlaybackSnapshot
} from "@iart/shared";
import { TrackChannel, computeAudibility } from "./channel.js";
import { createInstrument } from "./instruments.js";
import {
  BEAT_INSTRUMENT,
  BEAT_MIXER,
  BEAT_TRACK_ID,
  buildBeatEvents,
  loopLengthTicks
} from "./beat.js";
import { buildPlaybackEvents } from "./scheduler.js";

export interface RenderSnapshotOptions {
  sampleRate?: number;
  numberOfChannels?: number;
  /** Defaults to the last clip end in the snapshot. */
  durationTick?: number;
  tailSeconds?: number;
}

/**
 * Renders a snapshot without real-time playback. Useful for export and for
 * deterministic tests: scheduling happens up front against an offline clock.
 */
export async function renderSnapshotToBuffer(
  snapshot: PlaybackSnapshot,
  options: RenderSnapshotOptions = {}
): Promise<AudioBuffer> {
  const sampleRate = options.sampleRate ?? 44100;
  const numberOfChannels = options.numberOfChannels ?? 2;
  // v2.15: a loop renders one pass of the loop (like "Save audio" on the site).
  const loopLength = loopLengthTicks(snapshot);
  const endTick =
    options.durationTick ?? (loopLength > 0 ? loopLength : snapshotEndTick(snapshot));
  const tailSeconds = options.tailSeconds ?? 1;
  const seconds =
    ticksToSeconds(endTick, snapshot.bpm, snapshot.ppq) + tailSeconds;

  if (!Number.isFinite(seconds) || seconds <= 0) {
    throw new RangeError("snapshot has no renderable duration");
  }

  const ctx = new OfflineAudioContext(
    numberOfChannels,
    Math.ceil(seconds * sampleRate),
    sampleRate
  );
  const master = ctx.createGain();
  master.gain.value = 0.9;
  master.connect(ctx.destination);

  const strips = new Map<string, TrackChannel>();
  for (const track of snapshot.tracks) {
    strips.set(
      track.trackId,
      new TrackChannel(
        ctx,
        master,
        track.mixer,
        track.effects,
        (destination) =>
          createInstrument(ctx, destination, track.instrument)
      )
    );
  }
  if (snapshot.rhythm && snapshot.rhythm.style !== "none") {
    strips.set(
      BEAT_TRACK_ID,
      new TrackChannel(
        ctx,
        master,
        BEAT_MIXER,
        createTrackEffects(),
        (destination) =>
          createInstrument(ctx, destination, BEAT_INSTRUMENT)
      )
    );
  }

  await Promise.all([...strips.values()].map((strip) => strip.ready));

  const stripList = [...strips.values()];
  const audibility = computeAudibility(
    stripList.map((strip) => strip.getMix())
  );
  stripList.forEach((strip, index) => {
    strip.setAudible(audibility[index]!);
  });

  const trackEvents = buildPlaybackEvents(snapshot, 0)
    .filter((event) => event.startTick < endTick)
    .map((event) => ({
      ...event,
      durationTick: Math.max(1, Math.min(event.durationTick, endTick - event.startTick))
    }));
  const beatEvents = buildBeatEvents(snapshot, 0, endTick);
  for (const event of [...trackEvents, ...beatEvents]) {
    const strip = strips.get(event.trackId);
    if (!strip) {
      continue;
    }
    const when = ticksToSeconds(event.startTick, snapshot.bpm, snapshot.ppq);
    const duration = ticksToSeconds(
      event.durationTick,
      snapshot.bpm,
      snapshot.ppq
    );
    strip.instrument.noteOn(event.pitch, event.velocity, when, duration);
  }

  const buffer = await ctx.startRendering();
  for (const strip of strips.values()) {
    strip.dispose();
  }
  return buffer;
}
