import {
  commitTrack,
  createClip,
  createNote,
  createProject,
  createPlaybackSnapshot,
  createTrack,
  type Clip,
  type Note,
  type PlaybackSnapshot,
  type Track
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
  preset: string,
  volume: number,
  pan: number,
  clip: Clip
): Track {
  return createTrack({
    id,
    name,
    ownerId: OWNER,
    instrument: { kind: "synth", preset },
    mixer: { volume, pan },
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

  const pad = makeClip("Pad", 7680, [
    note(48, 0, 1920, 70),
    note(51, 0, 1920, 70),
    note(55, 0, 1920, 70),
    note(44, 1920, 1920, 70),
    note(48, 1920, 1920, 70),
    note(51, 1920, 1920, 70),
    note(46, 3840, 1920, 70),
    note(50, 3840, 1920, 70),
    note(53, 3840, 1920, 70),
    note(48, 5760, 1920, 70),
    note(51, 5760, 1920, 70),
    note(55, 5760, 1920, 70)
  ]);

  const tracks = [
    makeTrack("track_lead", "Lead", "basic-saw", 0.7, -0.25, lead),
    makeTrack("track_bass", "Bass", "soft-triangle", 0.85, 0, bass),
    makeTrack("track_pad", "Pad", "pad", 0.5, 0.25, pad)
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
