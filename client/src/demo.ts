import {
  commitTrack,
  createClip,
  createNote,
  createProject,
  createPlaybackSnapshot,
  createTrack,
  type Clip,
  type InstrumentRef,
  type Note,
  type PlaybackSnapshot,
  type Track,
  type TrackEffectsInput
} from "@iart/shared";

const OWNER = "demo_user_1";
const NOW = 1_700_000_000_000;

function note(pitch: number, start: number, duration: number, velocity = 100): Note {
  return createNote({ pitch, start, duration, velocity });
}

function makeClip(name: string, duration: number, notes: Note[]): Clip {
  return createClip({ name, start: 0, duration, notes });
}

function makeTrack(
  id: string,
  name: string,
  instrument: InstrumentRef,
  volume: number,
  pan: number,
  clip: Clip,
  effects?: TrackEffectsInput
): Track {
  return createTrack({
    id,
    name,
    ownerId: OWNER,
    instrument,
    mixer: { volume, pan },
    effects,
    content: { clips: [clip] }
  });
}

/**
 * Two bars of a small arrangement at 120 BPM, used by the E-stage harness.
 * This is intentionally not the product UI; C group owns the real DAW screen.
 */
export function createDemoSnapshot(): PlaybackSnapshot {
  const lead = makeClip("Lead", 7680, [
    note(60, 0, 480),
    note(63, 480, 480),
    note(67, 960, 480),
    note(72, 1440, 960),
    note(70, 2400, 480),
    note(67, 2880, 480),
    note(63, 3360, 480),
    note(65, 3840, 960),
    note(68, 4800, 480),
    note(67, 5280, 480),
    note(63, 5760, 480),
    note(60, 6240, 480),
    note(55, 6720, 960)
  ]);

  const bass = makeClip("Bass", 7680, [
    note(36, 0, 480, 110),
    note(36, 960, 480, 90),
    note(43, 1920, 480, 105),
    note(41, 2880, 480, 90),
    note(36, 3840, 480, 110),
    note(41, 4800, 480, 95),
    note(39, 5760, 480, 105),
    note(36, 6720, 480, 90)
  ]);

  const piano = makeClip("Piano", 7680, [
    note(48, 0, 1920, 70),
    note(51, 0, 1920, 70),
    note(55, 0, 1920, 70),
    note(44, 1920, 1920, 65),
    note(48, 1920, 1920, 65),
    note(51, 1920, 1920, 65),
    note(46, 3840, 1920, 65),
    note(50, 3840, 1920, 65),
    note(53, 3840, 1920, 65),
    note(48, 5760, 1920, 70),
    note(51, 5760, 1920, 70),
    note(55, 5760, 1920, 70)
  ]);

  const strings = makeClip("Strings", 7680, [
    note(60, 0, 1920, 55),
    note(63, 0, 1920, 55),
    note(67, 0, 1920, 55),
    note(56, 1920, 1920, 55),
    note(60, 1920, 1920, 55),
    note(63, 1920, 1920, 55),
    note(58, 3840, 1920, 55),
    note(62, 3840, 1920, 55),
    note(65, 3840, 1920, 55),
    note(60, 5760, 1920, 55),
    note(63, 5760, 1920, 55),
    note(67, 5760, 1920, 55)
  ]);

  const drums = makeClip(
    "Drums",
    7680,
    [
      ...[0, 1920, 3840, 5760].map((start) => note(36, start, 240, 115)),
      ...[960, 2880, 4800, 6720].map((start) => note(38, start, 240, 105)),
      ...Array.from({ length: 32 }, (_, index) =>
        note(42, index * 240, 120, index % 2 === 0 ? 80 : 55)
      )
    ]
  );

  const tracks = [
    makeTrack("track_lead", "Lead", { kind: "synth", preset: "basic-saw" }, 0.7, -0.25, lead, {
      delay: { time: 0.3, feedback: 0.3, mix: 0.18 },
      reverb: { mix: 0.12 }
    }),
    makeTrack("track_strings", "Strings", { kind: "sampler", preset: "strings-cc0" }, 0.45, 0.2, strings, {
      chorus: { mix: 0.25 },
      reverb: { mix: 0.35 }
    }),
    makeTrack("track_bass", "Bass", { kind: "synth", preset: "soft-triangle" }, 0.85, 0, bass),
    makeTrack("track_piano", "Piano", { kind: "sampler", preset: "piano" }, 0.65, -0.1, piano, {
      reverb: { mix: 0.2 }
    }),
    makeTrack("track_drums", "Drums", { kind: "sampler", preset: "drums-cc0" }, 0.75, 0.15, drums, {
      reverb: { mix: 0.08 }
    })
  ].map((track) => commitTrack(track, track.content, OWNER, NOW));

  const project = createProject({
    id: "demo_project",
    name: "E-stage demo",
    bpm: 120,
    tracks,
    now: NOW
  });

  return createPlaybackSnapshot(project, OWNER, 0, NOW + 1000);
}
