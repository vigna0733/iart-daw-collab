import { commitTrack, createClip, createNote, createProject, createTrack, createTrackDraft, PPQ, ticksPerBar, ticksPerGrid } from '@iart/shared';
import type { Clip, InstrumentRef, Project, Track, TrackDraft, TrackEffectsInput } from '@iart/shared';
import type { TrackColor } from '../features/arrangement/contracts';

export const selfId = 'demo-self';
export const linId = 'demo-lin';
const step = ticksPerGrid(PPQ, 16);
const bar = ticksPerBar({ numerator: 4, denominator: 4 }, PPQ);
const stepsPerBar = 16;
export const trackPalette: [TrackColor, ...TrackColor[]] = ['amber', 'teal', 'lilac', 'rose'];

type DemoNote = [start: number, pitch: number, length?: number, velocity?: number];

export interface DemoState {
  project: Project;
  drafts: TrackDraft[];
  bars: number;
  colors?: Record<string, TrackColor>;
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
 * 12-bar jazz blues in F. Each bar carries a rootless piano voicing and a
 * walking-bass arpeggio; drums are a ride pattern with a light snare comp.
 */
interface BluesBar {
  chord: string;
  voicing: number[];
  bass: number[];
}

const blues: BluesBar[] = [
  { chord: 'F7', voicing: [57, 60, 63, 67], bass: [41, 45, 48, 51] },
  { chord: 'Bb7', voicing: [58, 62, 65, 68], bass: [46, 50, 53, 56] },
  { chord: 'F7', voicing: [57, 60, 63, 67], bass: [41, 45, 48, 51] },
  { chord: 'Cm7', voicing: [58, 60, 63, 67], bass: [48, 51, 55, 58] },
  { chord: 'F7', voicing: [57, 60, 63, 67], bass: [41, 45, 48, 51] },
  { chord: 'Bb7', voicing: [58, 62, 65, 68], bass: [46, 50, 53, 56] },
  { chord: 'Bb7', voicing: [58, 62, 65, 68], bass: [46, 50, 53, 56] },
  { chord: 'F7', voicing: [57, 60, 63, 67], bass: [41, 45, 48, 51] },
  { chord: 'Am7', voicing: [55, 60, 64, 67], bass: [45, 48, 52, 55] },
  { chord: 'D7', voicing: [54, 57, 60, 62], bass: [50, 54, 57, 60] },
  { chord: 'Gm7', voicing: [55, 58, 62, 65], bass: [43, 46, 50, 53] },
  { chord: 'C7', voicing: [55, 58, 60, 64], bass: [48, 52, 55, 58] },
];

function chordAt(bar: number): BluesBar {
  return blues[bar % blues.length] ?? blues[0]!;
}

function drumBar(bar: number): DemoNote[] {
  const notes: DemoNote[] = [];
  // Open hi-hat stands in for the ride: the CC0 kit's cymbal sample (key 55)
  // is far hotter than every other hit, so the swing pattern uses key 46.
  const ride: DemoNote[] = bar === 11
    ? [[0, 46, 2, 100], [4, 46, 2, 88], [6, 46, 2, 84], [8, 46, 2, 96]]
    : [[0, 46, 2, 100], [4, 46, 2, 88], [6, 46, 2, 84], [8, 46, 2, 96], [12, 46, 2, 88], [14, 46, 2, 84]];
  notes.push(...ride);
  // Hi-hat foot on 2 and 4, feathered bass drum on every beat.
  notes.push([4, 42, 1, 56], [12, 42, 1, 56]);
  for (const start of [0, 4, 8, 12]) notes.push([start, 36, 1, 50]);
  // Sparse snare comping.
  notes.push(bar % 2 === 1 ? [10, 38, 1, 76] : [7, 38, 1, 68]);
  if (bar === 11) {
    notes.push([12, 47, 1, 72], [13, 45, 1, 74], [14, 41, 1, 76], [15, 38, 1, 80]);
  }
  return notes;
}

function bassBar(bar: number): DemoNote[] {
  return chordAt(bar).bass.map((pitch, index): DemoNote => [index * 4, pitch, 4, 96]);
}

const compRhythms: number[][] = [
  [0, 6, 10],
  [4, 8, 14],
  [2, 6, 12],
  [0, 3, 8, 11],
  [4, 7, 10, 14],
  [0, 6, 8, 14]
];

function pianoBar(bar: number): DemoNote[] {
  const voicing = chordAt(bar).voicing;
  const rhythm = compRhythms[bar % compRhythms.length] ?? compRhythms[0]!;
  return rhythm.flatMap((start) => voicing.map((pitch): DemoNote =>
    [start, pitch, start > 12 ? 2 : 3, 64]));
}

/** Vibes melody left as a draft so the commit flow is still demonstrable. */
const hornMelody: DemoNote[][] = [
  [[0, 69, 4, 100], [4, 72, 4, 100], [8, 75, 6, 104], [14, 74, 2, 96]],
  [[0, 72, 6, 100], [8, 70, 4, 98], [12, 67, 4, 96]],
  [[0, 69, 8, 102], [8, 67, 4, 96], [12, 65, 4, 94]],
  [[0, 63, 4, 96], [4, 65, 2, 94], [6, 67, 4, 98], [12, 69, 4, 100]],
  [[0, 70, 6, 100], [8, 69, 4, 96], [12, 67, 4, 94]],
  [[0, 65, 8, 98], [8, 67, 4, 96], [12, 69, 4, 100]],
  [[0, 72, 4, 100], [4, 75, 4, 104], [8, 77, 6, 106], [14, 75, 2, 98]],
  [[0, 76, 4, 104], [4, 72, 4, 100], [8, 69, 8, 96]],
  [[0, 74, 4, 100], [4, 72, 4, 98], [8, 69, 4, 94], [12, 66, 4, 92]],
  [[0, 67, 8, 96], [8, 70, 4, 98], [12, 72, 4, 100]],
  [[0, 72, 4, 100], [4, 75, 4, 104], [8, 74, 2, 98], [10, 72, 2, 96], [12, 70, 4, 94]],
  [[0, 69, 4, 96], [4, 67, 4, 94], [8, 65, 8, 92]]
];

function vibesBar(bar: number): DemoNote[] {
  return hornMelody[bar % hornMelody.length] ?? [];
}

const drums = [0, 4, 8].map((start, index) =>
  barPattern(`Ride Cycle 0${index + 1}`, `ride-${index + 1}`, start, 4, drumBar));
const bassline = [0, 4, 8].map((start, index) =>
  barPattern(`Walk ${String.fromCharCode(65 + index)}`, `walk-${index + 1}`, start, 4, bassBar));
const chords = [0, 4, 8].map((start, index) =>
  barPattern(`Comp ${String.fromCharCode(65 + index)}`, `comp-${index + 1}`, start, 4, pianoBar));
const vibes = [0, 6].map((start, index) =>
  barPattern(`Vibes ${index + 1}`, `vibes-${index + 1}`, start, 6, vibesBar));

/** Old demo ids and the current built-in instrument ids both resolve here. */
const instrumentRefs: Record<string, InstrumentRef> = {
  drums: { kind: 'sampler', preset: 'drums-cc0' },
  bass: { kind: 'synth', preset: 'soft-triangle' },
  keys: { kind: 'sampler', preset: 'piano' },
  pad: { kind: 'synth', preset: 'pluck' },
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
  const vibeTrack = seedTrack('pad', 'Blue Vibes', 0.5, {
    delay: { time: 0.28, feedback: 0.22, mix: 0.12 },
    reverb: { mix: 0.3 }
  });
  const keys = seedTrack('keys', 'Comp Piano', 0.62, {
    reverb: { mix: 0.2 }
  }, linId);
  const project = createProject({
    id: 'night-signals',
    name: 'Blue Hour',
    bpm: 132,
    // F blues: the seed is a 12-bar jazz blues, and the draw board snaps new
    // notes into this key so sketches stay inside the changes.
    key: { root: 5, mode: 'blues' },
    tracks: [
      commitTrack(seedTrack('drums', 'Brush Kit', 0.9, {
        reverb: { mix: 0.1 }
      }), { clips: drums }, selfId),
      commitTrack(seedTrack('bass', 'Walking Bass', 0.64), { clips: bassline }, selfId),
      { ...commitTrack(keys, { clips: chords }, linId), revision: 2 },
      vibeTrack,
    ]
  });
  return {
    project,
    drafts: [createTrackDraft(vibeTrack, { clips: vibes })],
    bars: 12,
    colors: { drums: 'amber', bass: 'teal', keys: 'lilac', pad: 'rose' }
  };
}
