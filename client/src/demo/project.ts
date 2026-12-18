import { commitTrack, createClip, createNote, createProject, createTrack, createTrackDraft, PPQ, ticksPerBar, ticksPerGrid } from '@iart/shared';
import type { Clip, InstrumentRef, Project, Track, TrackDraft, TrackEffectsInput } from '@iart/shared';
import type { TrackColor } from '../features/arrangement/contracts';

export const selfId = 'demo-self';
export const linId = 'demo-lin';
const step = ticksPerGrid(PPQ, 16);
const bar = ticksPerBar({ numerator: 4, denominator: 4 }, PPQ);
const stepsPerBar = 16;
export const trackPalette: [TrackColor, ...TrackColor[]] = ['amber', 'teal', 'lilac', 'rose'];

/** The demo workspace lives in D Dorian: D E F G A B C. */
export const DEMO_KEY = { root: 2, mode: 'dorian' } as const;
export const DEMO_BARS = 8;

type DemoNote = [start: number, pitch: number, length?: number, velocity?: number];

export interface DemoState {
  project: Project;
  drafts: TrackDraft[];
  bars: number;
  colors?: Record<string, TrackColor>;
  fromShare?: true;
  /** v2.18: marks the demo already moved to the modal-16 palette. */
  modalPalette?: 'modal16';
}

function pattern(name: string, id: string, position: number, bars: number, rows: DemoNote[]): Clip {
  const notes = rows.map(([start, pitch, length = 1, velocity = 89], index) => createNote({
    id: `${id}-n${index}`, pitch, start: start * step, duration: length * step, velocity,
  }));
  return createClip({ id, name, start: position * bar, duration: bars * bar, notes });
}

/** One clip of `bars` bars, with each bar generated relative to its position. */
function barPattern(
  name: string,
  id: string,
  startBar: number,
  bars: number,
  build: (bar: number) => DemoNote[]
): Clip {
  const rows = Array.from({ length: bars }, (_, local) => build(startBar + local)
    .map(([start, pitch, length, velocity]): DemoNote =>
      [start + local * stepsPerBar, pitch, length, velocity]))
    .flat();
  return pattern(name, id, startBar, bars, rows);
}

/**
 * 8-bar modal vamp in D Dorian (D E F G A B C): i7 - IV7 - v7 - VII colours.
 * Every voicing and bass note below stays inside the D Dorian pitch classes.
 */
interface DorianBar {
  chord: string;
  voicing: number[];
  bass: number[];
}

const vamp: DorianBar[] = [
  { chord: 'Dm7', voicing: [50, 53, 57, 60], bass: [38, 41, 45, 48] },
  { chord: 'Dm7', voicing: [53, 57, 60, 64], bass: [38, 41, 45, 48] },
  { chord: 'G7', voicing: [55, 59, 62, 65], bass: [43, 47, 50, 53] },
  { chord: 'G7', voicing: [55, 59, 62, 65], bass: [43, 47, 50, 53] },
  { chord: 'Am7', voicing: [57, 60, 64, 67], bass: [45, 48, 52, 55] },
  { chord: 'Em7', voicing: [52, 55, 59, 62], bass: [40, 43, 47, 50] },
  { chord: 'Dm7', voicing: [50, 53, 57, 60], bass: [38, 41, 45, 48] },
  { chord: 'Dm7', voicing: [50, 53, 57, 60], bass: [38, 41, 45, 48] },
];

function chordAt(barIndex: number): DorianBar {
  return vamp[barIndex % vamp.length] ?? vamp[0]!;
}

function drumBar(barIndex: number): DemoNote[] {
  const notes: DemoNote[] = [];
  // Open hi-hat stands in for the ride: the CC0 kit's cymbal sample (key 55)
  // is far hotter than every other hit, so the pattern uses key 46.
  const ride: DemoNote[] = barIndex === 7
    ? [[0, 46, 2, 100], [4, 46, 2, 88], [6, 46, 2, 84], [8, 46, 2, 96]]
    : [[0, 46, 2, 100], [4, 46, 2, 88], [6, 46, 2, 84], [8, 46, 2, 96], [12, 46, 2, 88], [14, 46, 2, 84]];
  notes.push(...ride);
  // Hi-hat foot on 2 and 4, feathered bass drum on every beat.
  notes.push([4, 42, 1, 56], [12, 42, 1, 56]);
  for (const start of [0, 4, 8, 12]) notes.push([start, 36, 1, 50]);
  // Sparse snare comping.
  notes.push(barIndex % 2 === 1 ? [10, 38, 1, 76] : [7, 38, 1, 68]);
  if (barIndex === 7) {
    notes.push([12, 47, 1, 72], [13, 45, 1, 74], [14, 41, 1, 76], [15, 38, 1, 80]);
  }
  return notes;
}

function bassBar(barIndex: number): DemoNote[] {
  return chordAt(barIndex).bass.map((pitch, index): DemoNote => [index * 4, pitch, 4, 96]);
}

const compRhythms: number[][] = [
  [0, 6, 10],
  [4, 8, 14],
  [2, 6, 12],
  [0, 3, 8, 11],
  [4, 7, 10, 14],
  [0, 6, 8, 14]
];

function pianoBar(barIndex: number): DemoNote[] {
  const voicing = chordAt(barIndex).voicing;
  const rhythm = compRhythms[barIndex % compRhythms.length] ?? compRhythms[0]!;
  return rhythm.flatMap((start) => voicing.map((pitch): DemoNote =>
    [start, pitch, start > 12 ? 2 : 3, 64]));
}

/** Lead melody left as a draft so the commit flow is still demonstrable. */
const dolianMelody: DemoNote[][] = [
  [[0, 62, 4, 100], [4, 65, 4, 100], [8, 69, 4, 102], [12, 72, 4, 98]],
  [[0, 71, 4, 100], [4, 69, 4, 98], [8, 67, 8, 96]],
  [[0, 67, 4, 98], [4, 71, 4, 100], [8, 74, 4, 102], [12, 77, 4, 100]],
  [[0, 76, 4, 100], [4, 74, 4, 98], [8, 71, 4, 96], [12, 67, 4, 94]],
  [[0, 69, 6, 98], [6, 72, 2, 96], [8, 76, 4, 100], [12, 79, 4, 102]],
  [[0, 77, 4, 100], [4, 76, 4, 98], [8, 74, 4, 96], [12, 71, 4, 94]],
  [[0, 74, 8, 100], [8, 77, 4, 100], [12, 81, 4, 102]],
  [[0, 79, 4, 100], [4, 77, 4, 98], [8, 74, 8, 96]],
];

function vibesBar(barIndex: number): DemoNote[] {
  return dolianMelody[barIndex % dolianMelody.length] ?? [];
}

const drums = [0, 4].map((start, index) =>
  barPattern(`Ride Cycle 0${index + 1}`, `ride-${index + 1}`, start, 4, drumBar));
const bassline = [0, 4].map((start, index) =>
  barPattern(`Walk ${String.fromCharCode(65 + index)}`, `walk-${index + 1}`, start, 4, bassBar));
const chords = [0, 4].map((start, index) =>
  barPattern(`Comp ${String.fromCharCode(65 + index)}`, `comp-${index + 1}`, start, 4, pianoBar));
const vibes = [0, 4].map((start, index) =>
  barPattern(`Lead ${index + 1}`, `vibes-${index + 1}`, start, 4, vibesBar));

/** Old demo ids and the current built-in instrument ids both resolve here. */
const instrumentRefs: Record<string, InstrumentRef> = {
  // v2.12: the demo uses synthesised recipes, no samples.
  // v2.18: the band moves to the modal-16 palette (vibes lead, FM Rhodes
  // comping, electric bass, synthesised drums).
  drums: { kind: 'synth', preset: 'drums' },
  bass: { kind: 'synth', preset: 'electric-bass' },
  keys: { kind: 'synth', preset: 'rhodes' },
  pad: { kind: 'synth', preset: 'vibes' },
  // Legacy ids (sampler kit / old synth presets) stay resolvable for old data.
  'drums-cc0': { kind: 'sampler', preset: 'drums-cc0' },
  'strings-cc0': { kind: 'sampler', preset: 'strings-cc0' },
  piano: { kind: 'sampler', preset: 'piano' }
};

export function demoInstrument(preset: string): InstrumentRef {
  return instrumentRefs[preset] ?? { kind: 'synth', preset };
}

function seedTrack(
  id: string,
  name: string,
  volume: number,
  effects?: TrackEffectsInput,
  ownerId = selfId
): Track {
  return createTrack({
    id,
    name,
    ownerId,
    instrument: demoInstrument(id),
    mixer: { volume },
    effects
  });
}

export function createSeed(): DemoState {
  const vibeTrack = seedTrack('pad', 'Dorian Lead', 0.72, {
    chorus: { mix: 0.3 },
    delay: { time: 0.43, feedback: 0.28, mix: 0.08 },
    reverb: { mix: 0.22 }
  });
  // Unlocked for testing (dev stage): the piano track is editable by the local
  // user even though it was originally seeded as Lin's read-only track.
  const keys = seedTrack('keys', 'Dorian Keys', 0.5, {
    chorus: { mix: 0.35 },
    reverb: { mix: 0.45 }
  });
  const project = createProject({
    id: 'night-signals',
    name: 'Dorian Sketch',
    bpm: 104,
    // D Dorian: the draw board snaps new notes into this key.
    key: DEMO_KEY,
    tracks: [
      commitTrack(seedTrack('drums', 'Dorian Kit', 0.9, {
        reverb: { mix: 0.15 }
      }), { clips: drums }, selfId),
      commitTrack(seedTrack('bass', 'Dorian Bass', 0.55, {
        reverb: { mix: 0.08 }
      }), { clips: bassline }, selfId),
      { ...commitTrack(keys, { clips: chords }, selfId), revision: 2 },
      vibeTrack,
    ]
  });
  return {
    project,
    drafts: [createTrackDraft(vibeTrack, { clips: vibes })],
    bars: DEMO_BARS,
    colors: { drums: 'amber', bass: 'teal', keys: 'lilac', pad: 'rose' },
    modalPalette: 'modal16'
  };
}
