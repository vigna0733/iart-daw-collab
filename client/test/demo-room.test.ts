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
    removeItem: (key: string) => storage.delete(key),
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

  it('seeds the demo in D Dorian with a project key and lets the owner change or clear it', async () => {
    const room = createDemoRoom();
    const initial = room.getProject();
    expect(initial.key).toEqual({ root: 2, mode: 'dorian' });

    const timing = { bpm: initial.bpm, timeSignature: initial.timeSignature, ppq: initial.ppq, grid: initial.grid };
    await room.setTiming({ ...timing, key: { root: 0, mode: 'major' } });
    expect(room.getProject().key).toEqual({ root: 0, mode: 'major' });

    await room.setTiming({ ...timing, key: null });
    expect(room.getProject().key).toBeUndefined();
  });

  it('applies rhythm and loop settings through setTiming', async () => {
    const room = createDemoRoom();
    const initial = room.getProject();
    expect(initial.rhythm).toBeUndefined();
    const timing = { bpm: initial.bpm, timeSignature: initial.timeSignature, ppq: initial.ppq, grid: initial.grid, key: initial.key, rhythm: initial.rhythm, loopBars: initial.loopBars };
    await room.setTiming({ ...timing, rhythm: { style: 'trap', busy: true, fills: false, swing: 0.1 }, loopBars: 8 });
    expect(room.getProject().rhythm).toEqual({ style: 'trap', busy: true, fills: false, swing: 0.1 });
    expect(room.getProject().loopBars).toBe(8);
    const snapshot = await room.requestPlayback(0);
    expect(snapshot.rhythm).toEqual({ style: 'trap', busy: true, fills: false, swing: 0.1 });
    expect(snapshot.loopBars).toBe(8);

    await room.setTiming({ ...timing, rhythm: null, loopBars: null });
    expect(room.getProject().rhythm).toBeUndefined();
    expect(room.getProject().loopBars).toBeUndefined();
  });

  it('updates owned track sound and effects, and keeps tracks owned by others read-only', async () => {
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

    // The seeded piano track is unlocked for testing: it is owned by the local user.
    await room.updateTrackSettings('keys', {
      instrument: { kind: 'synth', preset: 'pad' }
    });
    expect(room.getProject().tracks.find((track) => track.id === 'keys')?.instrument).toEqual({
      kind: 'synth',
      preset: 'pad'
    });

    // A track owned by Lin is still read-only: sound cannot be replaced, mix stays local.
    const seed = createSeed();
    const lockedState = {
      ...seed,
      project: {
        ...seed.project,
        tracks: seed.project.tracks.map((track) =>
          track.id === 'bass' ? { ...track, ownerId: 'demo-lin' } : track)
      }
    };
    storage.set('iart:night-signals:arrangement-v6', JSON.stringify(lockedState));
    const locked = createDemoRoom();
    await expect(locked.updateTrackSettings('bass', {
      instrument: { kind: 'synth', preset: 'pad' }
    })).rejects.toThrow('只读');
    await locked.updateTrackSettings('bass', { pan: 0.4 });
    expect(locked.getProject().tracks.find((track) => track.id === 'bass')?.mixer.pan).toBe(0.4);
  });

  it('unlocks Lin piano track in an existing v6 save for dev testing', () => {
    const seed = createSeed();
    const saved = {
      ...seed,
      project: {
        ...seed.project,
        tracks: seed.project.tracks.map((track) =>
          track.id === 'keys' ? { ...track, ownerId: 'demo-lin' } : track)
      }
    };
    storage.set('iart:night-signals:arrangement-v6', JSON.stringify(saved));

    const project = createDemoRoom().getProject();
    const keys = project.tracks.find((track) => track.id === 'keys');
    expect(keys?.ownerId).toBe('demo-self');
    // The unlocked state is written back so the next read is already editable.
    expect(storage.get('iart:night-signals:arrangement-v6')).toContain('"ownerId":"demo-self"');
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

  it('clears old demo workspaces and seeds the D Dorian example with synthesis recipes', () => {
    const seed = createSeed();
    const old = { ...seed, project: { ...seed.project, key: { root: 5, mode: 'blues' } } };
    storage.set('iart:night-signals:arrangement-v5', JSON.stringify(old));
    storage.set('iart:night-signals:arrangement-v4', JSON.stringify(old));
    storage.set('iart:night-signals:arrangement-v2', JSON.stringify(old));
    storage.set('iart:night-signals:arrangement-v1', JSON.stringify({ id: 'night-signals' }));

    const project = createDemoRoom().getProject();
    expect(project.key).toEqual({ root: 2, mode: 'dorian' });
    expect(project.tracks.find((track) => track.id === 'drums')?.instrument).toEqual({
      kind: 'synth',
      preset: 'drums'
    });
    expect(project.tracks.find((track) => track.id === 'keys')?.instrument).toEqual({
      kind: 'synth',
      preset: 'rhodes'
    });
    expect(project.tracks.find((track) => track.id === 'bass')?.instrument).toEqual({
      kind: 'synth',
      preset: 'electric-bass'
    });
    expect(project.tracks.find((track) => track.id === 'pad')?.instrument).toEqual({
      kind: 'synth',
      preset: 'vibes'
    });
    expect(project.tracks.every((track) => track.effects !== undefined)).toBe(true);
    // The retired F blues saves are gone.
    expect([...storage.keys()]).toEqual([]);
  });

  it('migrates an existing v6 save from the old sampler instruments to the modal-16 palette', () => {
    const seed = createSeed();
    const saved = {
      ...seed,
      modalPalette: undefined,
      project: {
        ...seed.project,
        tracks: seed.project.tracks.map((track) => {
          if (track.id === 'drums') return { ...track, instrument: { kind: 'sampler' as const, preset: 'drums-cc0' } };
          if (track.id === 'keys') return { ...track, instrument: { kind: 'sampler' as const, preset: 'piano' } };
          if (track.id === 'bass') return { ...track, instrument: { kind: 'synth' as const, preset: 'soft-triangle' } };
          if (track.id === 'pad') return { ...track, instrument: { kind: 'synth' as const, preset: 'pluck' } };
          return track;
        })
      }
    };
    storage.set('iart:night-signals:arrangement-v6', JSON.stringify(saved));

    const project = createDemoRoom().getProject();
    expect(project.tracks.find((track) => track.id === 'drums')?.instrument).toEqual({ kind: 'synth', preset: 'drums' });
    expect(project.tracks.find((track) => track.id === 'keys')?.instrument).toEqual({ kind: 'synth', preset: 'rhodes' });
    expect(project.tracks.find((track) => track.id === 'bass')?.instrument).toEqual({ kind: 'synth', preset: 'electric-bass' });
    expect(project.tracks.find((track) => track.id === 'pad')?.instrument).toEqual({ kind: 'synth', preset: 'vibes' });
    // Notes are untouched; the migrated state is written back.
    expect(project.tracks.find((track) => track.id === 'keys')?.content.clips.length).toBe(2);
    expect(storage.get('iart:night-signals:arrangement-v6')).toContain('"preset":"rhodes"');
  });

  it('upgrades a pre-v2.18 demo save to the modal-16 palette without touching custom sounds', () => {
    const seed = createSeed();
    const saved = {
      ...seed,
      modalPalette: undefined,
      project: {
        ...seed.project,
        tracks: seed.project.tracks.map((track) => {
          if (track.id === 'drums') return track;
          if (track.id === 'keys') return { ...track, instrument: { kind: 'synth' as const, preset: 'piano' } };
          if (track.id === 'bass') return { ...track, instrument: { kind: 'synth' as const, preset: 'bass' } };
          if (track.id === 'pad') return { ...track, instrument: { kind: 'synth' as const, preset: 'flute' } };
          return track;
        })
      }
    };
    storage.set('iart:night-signals:arrangement-v6', JSON.stringify(saved));
    let project = createDemoRoom().getProject();
    expect(project.tracks.find((track) => track.id === 'keys')?.instrument.preset).toBe('rhodes');
    expect(project.tracks.find((track) => track.id === 'bass')?.instrument.preset).toBe('electric-bass');
    expect(project.tracks.find((track) => track.id === 'pad')?.instrument.preset).toBe('vibes');

    // Once marked, a later custom choice is never overridden again.
    const custom = JSON.parse(storage.get('iart:night-signals:arrangement-v6')!) as typeof saved;
    custom.project.tracks = custom.project.tracks.map((track) =>
      track.id === 'keys' ? { ...track, instrument: { kind: 'synth' as const, preset: 'piano' } } : track);
    storage.set('iart:night-signals:arrangement-v6', JSON.stringify(custom));
    project = createDemoRoom().getProject();
    expect(project.tracks.find((track) => track.id === 'keys')?.instrument.preset).toBe('piano');
  });

  it('keeps every seeded note inside D Dorian', () => {
    const project = createSeed().project;
    const key = project.key;
    expect(key).toEqual({ root: 2, mode: 'dorian' });
    const dorian = new Set([0, 2, 3, 5, 7, 9, 10]);
    for (const track of project.tracks) {
      // Drums use kit keys (36/38/42/46/47), not scale degrees.
      if (track.id === 'drums') continue;
      for (const clip of track.content.clips) {
        for (const note of clip.notes) {
          expect(dorian.has(((note.pitch - (key?.root ?? 0)) % 12 + 12) % 12), `${track.id} pitch ${note.pitch}`).toBe(true);
        }
      }
    }
    for (const draft of createSeed().drafts) {
      for (const clip of draft.content.clips) {
        for (const note of clip.notes) {
          expect(dorian.has(((note.pitch - 2) % 12 + 12) % 12), `draft pitch ${note.pitch}`).toBe(true);
        }
      }
    }
  });
});
