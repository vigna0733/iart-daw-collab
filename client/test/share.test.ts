import { afterEach, describe, expect, it, vi } from 'vitest';
import { createClip, createNote } from '@iart/shared';
import { selfId } from '../src/demo/project';
import { createDemoRoom } from '../src/demo/room';
import { isValidDemoState, readDemoState } from '../src/demo/storage';
import { applyShareLink, restoreSharedSong } from '../src/features/share/apply';
import { decodeShare, encodeShare } from '../src/features/share/share';
import type { SharedSong } from '../src/features/share/share';

const song: SharedSong = {
  timing: {
    bpm: 104, ppq: 960, grid: 16, timeSignature: { numerator: 3, denominator: 4 },
    key: { root: 2, mode: 'dorian' }, rhythm: { style: 'pop', busy: true, fills: false, swing: 0.2 }, loopBars: 4,
  },
  trackName: '夜曲音轨',
  instrument: { kind: 'sampler', preset: 'piano' },
  clip: createClip({
    name: '中文片段', start: 2880, duration: 2880,
    notes: [createNote({ start: 0, duration: 240, pitch: 60, velocity: 87 })],
    strokes: [{ id: 'line-1', tool: 'line', points: [{ tick: 0, pitch: 60.5 }, { tick: 2880, pitch: 67 }] }],
  }),
};

const token = encodeShare(song);

function storage() {
  const values = new Map<string, string>();
  const setItem = vi.fn((key: string, value: string) => { values.set(key, value); });
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    removeItem: (key: string) => values.delete(key),
    setItem,
  });
  return setItem;
}

afterEach(() => vi.unstubAllGlobals());

describe('share links', () => {
  it('round-trips Unicode names, notes, strokes, instrument and timing', () => {
    const decoded = decodeShare(token);
    expect(decoded).toMatchObject({ timing: song.timing, trackName: song.trackName, instrument: song.instrument });
    expect(decoded.clip).toMatchObject({
      name: song.clip.name, start: song.clip.start, duration: song.clip.duration,
      notes: [{ start: 0, duration: 240, pitch: 60, velocity: 87 }], strokes: song.clip.strokes,
    });
    expect(decoded.clip.id).not.toBe(song.clip.id);
  });

  it('keeps an eight-bar, 200-note token below 12,000 characters', () => {
    const clip = createClip({
      name: '八小节', start: 0, duration: 8 * 2880,
      notes: Array.from({ length: 200 }, (_, index) => createNote({
        start: index % 96 * 240, duration: 240, pitch: 48 + Math.floor(index / 96), velocity: 100,
      })),
    });
    const encoded = encodeShare({ ...song, clip });
    expect(encoded.length).toBeLessThan(12_000);
    expect(decodeShare(encoded).clip.notes).toHaveLength(200);
  });

  it.each([
    '', 'v2.abc', 'v1.+abc', token.slice(0, -8), 'v1._w', 'v1.' + 'a'.repeat(65_536),
  ])('rejects malformed tokens (case %#)', (bad) => {
    expect(() => decodeShare(bad)).toThrow(/分享链接/);
  });

  it.each([
    ['notes', [[0, 240, 128, 87]]],
    ['notes', [[1, 240, 60, 87]]],
    ['notes', [[0, 240, 60, null]]],
    ['strokes', [{ id: 'bad', tool: 'eraser', points: [{ tick: 0, pitch: 60 }] }]],
    ['strokes', [{ id: 'bad', tool: 'line', points: [{ tick: 2881, pitch: 60 }] }]],
    ['strokes', [{ id: 'bad', tool: 'line', points: [{ tick: 0, pitch: -1 }] }]],
    ['duration', 2880 * 1025],
  ])('rejects invalid clip data in %s (case %#)', (field, value) => {
    const wire = {
      ...song,
      clip: { ...song.clip, notes: [[0, 240, 60, 87]], [field as string]: value },
    };
    const encoded = 'v1.' + Buffer.from(JSON.stringify(wire), 'utf8').toString('base64url');
    expect(() => decodeShare(encoded)).toThrow();
  });

  it('restores a valid editable workspace with committed playback', async () => {
    const state = restoreSharedSong(token);
    expect(isValidDemoState(state)).toBe(true);
    expect(state.project.name).toBe('分享 · 中文片段');
    expect(state.bars).toBe(2);
    const room = createDemoRoom(state);
    expect(room.getProject().tracks[0]).toMatchObject({ ownerId: selfId, canEdit: true, revision: 1 });
    const snapshot = await room.requestPlayback(0);
    expect(snapshot).toMatchObject({ rhythm: song.timing.rhythm, loopBars: 4 });
    expect(snapshot.tracks[0]).toMatchObject({
      instrument: song.instrument,
      content: { clips: [{ notes: [{ pitch: 60 }] }] },
    });
  });

  it('persists the restored song and keeps the editor and hash in the URL', () => {
    const setItem = storage();
    const history = { state: { tab: 1 }, replaceState: vi.fn() };
    const url = new URL(`https://example.com/?editor=pianoroll&song=${token}#mix`);
    const result = applyShareLink(url, history);
    expect(setItem).toHaveBeenCalledOnce();
    expect(readDemoState()).toEqual(result.state);
    expect(readDemoState().project.tracks[0]?.instrument).toEqual(song.instrument);
    expect(history.replaceState).toHaveBeenCalledWith(history.state, '', new URL('https://example.com/?editor=pianoroll#mix'));
    expect(applyShareLink(url, history)).toEqual({});
  });

  it('keeps the old workspace when validation fails and imports in memory when storage fails', () => {
    const setItem = storage();
    const history = { state: null, replaceState: vi.fn() };
    const original = readDemoState();
    expect(applyShareLink(new URL('https://example.com/?song=garbage'), history)).toHaveProperty('notice');
    expect(readDemoState().project.name).toBe(original.project.name);
    expect(setItem).not.toHaveBeenCalled();
    expect(history.replaceState).not.toHaveBeenCalled();

    setItem.mockImplementation(() => { throw new Error('storage disabled'); });
    const url = new URL(`https://example.com/?song=${token}`);
    expect(applyShareLink(url, history).state?.project.name).toBe('分享 · 中文片段');
    expect(url.searchParams.get('song')).toBe(token);
    expect(history.replaceState).not.toHaveBeenCalled();
  });
});
