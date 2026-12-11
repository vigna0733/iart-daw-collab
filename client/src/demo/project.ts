import { commitTrack, createClip, createNote, createProject, createTrack, createTrackDraft, PPQ, ticksPerBar, ticksPerGrid } from '@iart/shared';
import type { Clip, InstrumentRef, Project, Track, TrackDraft, TrackEffectsInput } from '@iart/shared';
import type { TrackColor } from '../features/arrangement/contracts';

export const selfId = 'demo-self';
export const linId = 'demo-lin';
const step = ticksPerGrid(PPQ, 16);
const bar = ticksPerBar({ numerator: 4, denominator: 4 }, PPQ);
export const trackPalette: [TrackColor, ...TrackColor[]] = ['amber', 'teal', 'lilac', 'rose'];

type DemoNote = [start: number, pitch: number, length?: number];

export interface DemoState {
  project: Project;
  drafts: TrackDraft[];
  bars: number;
  colors?: Record<string, TrackColor>;
}

function pattern(name: string, id: string, position: number, bars: number, rows: DemoNote[]): Clip {
  const notes = rows.map(([start, pitch, length = 1], index) => createNote({
    id: `${id}-n${index}`, pitch, start: start * step, duration: length * step, velocity: 89,
  }));
  return createClip({ id, name, start: position * bar, duration: bars * bar, notes });
}

const pulse = Array.from({ length: 8 }, (_, i): DemoNote => [i * 4, 36, 1]);
const hats = Array.from({ length: 16 }, (_, i): DemoNote => [i * 2 + 1, i % 4 === 2 ? 46 : 42, 1]);
const firstGroove: DemoNote[] = [...pulse, ...hats, [4, 39], [12, 39], [20, 39], [28, 39]];
const brokenGroove: DemoNote[] = [...pulse.filter((_, i) => i !== 4 && i !== 6), ...hats, [4, 39], [12, 39], [18, 39], [28, 39]];
const bass: DemoNote[] = [[0, 36, 3], [4, 36, 2], [7, 43, 2], [10, 39, 2], [13, 36, 3], [16, 34, 3], [20, 34, 2], [23, 41, 2], [26, 37, 2], [29, 34, 3]];
const keys: DemoNote[] = [[0, 60, 7], [0, 63, 7], [0, 67, 7], [8, 62, 8], [8, 65, 8], [8, 70, 8], [16, 58, 7], [16, 62, 7], [16, 65, 7], [24, 57, 8], [24, 60, 8], [24, 63, 8]];
const air: DemoNote[] = [[0, 72, 8], [4, 75, 10], [9, 79, 8], [14, 77, 8], [20, 72, 11], [24, 70, 6]];

const drums = [
  pattern('Pulse 01', 'pulse-1', 0, 2, firstGroove),
  pattern('Pulse 02', 'pulse-2', 2, 2, brokenGroove),
  pattern('Pulse 01', 'pulse-3', 4, 2, firstGroove),
  pattern('Pulse 02', 'pulse-4', 6, 2, brokenGroove),
];
const bassline = [
  pattern('Subline A', 'sub-a', 0, 2, bass),
  pattern('Subline B', 'sub-b', 2, 2, bass.map(([start, pitch, length]) => [start, pitch - 2, length])),
  pattern('Subline A', 'sub-c', 6, 2, bass),
];
const chords = [pattern('Glass Chords', 'glass-a', 1, 2, keys), pattern('Glass Chords', 'glass-b', 4, 2, keys)];

/** Old demo ids and the current built-in instrument ids both resolve here. */
const instrumentRefs: Record<string, InstrumentRef> = {
  drums: { kind: 'sampler', preset: 'drums-cc0' },
  bass: { kind: 'synth', preset: 'soft-triangle' },
  keys: { kind: 'sampler', preset: 'piano' },
  pad: { kind: 'synth', preset: 'pad' },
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
  const pad = seedTrack('pad', 'Afterimage', 0.54, {
    chorus: { mix: 0.2 },
    reverb: { mix: 0.32 }
  });
  const keys = seedTrack('keys', 'Glass Keys', 0.58, {
    reverb: { mix: 0.22 }
  }, linId);
  const project = createProject({ id: 'night-signals', name: 'Night Signals', tracks: [
    commitTrack(seedTrack('drums', 'Circuit Drums', 0.78, {
      reverb: { mix: 0.08 }
    }), { clips: drums }, selfId),
    commitTrack(seedTrack('bass', 'Sub Bass', 0.65), { clips: bassline }, selfId),
    { ...commitTrack(keys, { clips: chords }, linId), revision: 2 },
    pad,
  ] });
  const airClips = [pattern('Air Texture', 'air-1', 2, 2, air), pattern('Air Texture', 'air-2', 6, 2, air)];
  return { project, drafts: [createTrackDraft(pad, { clips: airClips })], bars: 8,
    colors: { drums: 'amber', bass: 'teal', keys: 'lilac', pad: 'rose' } };
}
