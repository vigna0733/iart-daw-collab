import { validatePlaybackSnapshot } from '@iart/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSeed } from '../src/demo/project';
import { createDemoRoom } from '../src/demo/room';

let storage: Map<string, string>;

beforeEach(() => {
  storage = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  });
});

afterEach(() => vi.unstubAllGlobals());

describe('arrangement demo and shared model', () => {
  it('captures the requested start tick and keeps drafts out of an existing snapshot', async () => {
    const room = createDemoRoom();
    const first = await room.requestPlayback(480);
    expect(first.startTick).toBe(480);
    expect(validatePlaybackSnapshot(first).ok).toBe(true);
    expect(first.tracks.map((track) => track.trackId)).toEqual(['drums', 'bass', 'keys']);

    const committed = await room.commitTrack('pad');
    expect(committed.revision).toBe(1);
    const next = await room.requestPlayback(0);
    expect(next.tracks.find((track) => track.trackId === 'pad')?.content.clips).toHaveLength(2);
    expect(first.tracks).toHaveLength(3);
  });

  it('seeds the jazz demo with a project key and lets the owner change or clear it', async () => {
    const room = createDemoRoom();
    const initial = room.getProject();
    expect(initial.key).toEqual({ root: 5, mode: 'blues' });

    const timing = { bpm: initial.bpm, timeSignature: initial.timeSignature, ppq: initial.ppq, grid: initial.grid };
    await room.setTiming({ ...timing, key: { root: 0, mode: 'major' } });
    expect(room.getProject().key).toEqual({ root: 0, mode: 'major' });

    await room.setTiming({ ...timing, key: null });
    expect(room.getProject().key).toBeUndefined();
  });

  it('updates the owned track sound and effects but keeps read-only tracks on local mix only', async () => {
    const room = createDemoRoom();
    await room.updateTrackSettings('drums', {
      instrument: { kind: 'sampler', preset: 'piano' },
      effects: { chorus: { mix: 0.3 }, delay: { time: 0.4, feedback: 0.2, mix: 0.1 }, reverb: { mix: 0.25 } },
      volume: 0.55,
      pan: -0.2
    });
    const drums = room.getProject().tracks.find((track) => track.id === 'drums');
    expect(drums?.instrument).toEqual({ kind: 'sampler', preset: 'piano' });
    expect(drums?.effects.chorus.mix).toBe(0.3);
    expect(drums?.mixer).toMatchObject({ volume: 0.55, pan: -0.2 });

    await expect(room.updateTrackSettings('keys', {
      instrument: { kind: 'synth', preset: 'pad' }
    })).rejects.toThrow('只读');
    await room.updateTrackSettings('keys', { pan: 0.4 });
    expect(room.getProject().tracks.find((track) => track.id === 'keys')?.mixer.pan).toBe(0.4);
  });

  it('keeps the previous grid and draft when changing the grid would invalidate notes', async () => {
    const room = createDemoRoom();
    const initial = room.getProject();
    const { bpm, timeSignature, ppq } = initial;
    await expect(room.setTiming({ bpm, timeSignature, ppq, grid: 8 })).rejects.toThrow('已保留原网格');
    expect(room.getProject()).toBe(initial);
    await room.setTiming({ bpm, timeSignature, ppq, grid: 32 });
    expect(room.getProject().grid).toBe(32);
    expect(room.getProject().tracks.find((track) => track.id === 'pad')?.draft?.baseRevision).toBe(0);
  });

  it('upgrades saved v2 data with legacy instruments and fills effects', () => {
    const seed = createSeed();
    const legacy = {
      ...seed,
      project: {
        ...seed.project,
        tracks: seed.project.tracks.map((track) => ({
          ...track,
          instrument: { kind: 'synth', preset: track.id },
          effects: undefined
        }))
      }
    };
    storage.set('iart:night-signals:arrangement-v2', JSON.stringify(legacy));

    const project = createDemoRoom().getProject();
    expect(project.tracks.find((track) => track.id === 'drums')?.instrument).toEqual({
      kind: 'sampler',
      preset: 'drums-cc0'
    });
    expect(project.tracks.find((track) => track.id === 'keys')?.instrument).toEqual({
      kind: 'sampler',
      preset: 'piano'
    });
    expect(project.tracks.every((track) => track.effects !== undefined)).toBe(true);
    expect(storage.has('iart:night-signals:arrangement-v5')).toBe(true);
  });

  it('migrates an older draft and committed revision without moving their notes', () => {
    const note = { id: 'old-note', pitch: 60, start: 240, length: 240, velocity: 0.5 };
    const clip = { id: 'old-clip', name: 'Old clip', start: 0, length: 1920, notes: [note] };
    storage.set('iart:night-signals:arrangement-v1', JSON.stringify({
      id: 'night-signals', name: 'Older project', bars: 8,
      timing: { bpm: 120, numerator: 4, denominator: 4, grid: 8 },
      tracks: [{ id: 'old-track', name: 'Older track', canEdit: true, instrument: 'keys', color: 'lilac',
        settings: { volume: 0.6, pan: 0, muted: false, solo: true }, published: { revision: 3, clips: [clip] },
        draft: [{ ...clip, notes: [{ ...note, pitch: 62 }] }],
      }],
    }));

    const project = createDemoRoom().getProject();
    const track = project.tracks[0];
    expect(track).toBeDefined();
    expect(project.grid).toBe(16);
    expect(track?.revision).toBe(3);
    expect(track?.color).toBe('lilac');
    expect(track?.mixer.soloed).toBe(true);
    expect(track?.content.clips[0]?.notes[0]).toEqual({ id: 'old-note', pitch: 60, start: 240, duration: 240, velocity: 64 });
    expect(track?.draft?.baseRevision).toBe(3);
    expect(track?.draft?.content.clips[0]?.notes[0]?.pitch).toBe(62);
    expect(storage.has('iart:night-signals:arrangement-v5')).toBe(true);
  });
});
