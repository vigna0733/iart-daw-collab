import { createClip, createNote, createProject, createTrack, ticksPerBar, validateProject } from '@iart/shared';
import type { Clip, InstrumentRef, Note, Project } from '@iart/shared';

export type ShareTiming = Pick<Project, 'bpm' | 'timeSignature' | 'grid' | 'ppq' | 'key' | 'rhythm' | 'loopBars'>;

export interface SharedSong {
  timing: ShareTiming;
  trackName: string;
  instrument: InstrumentRef;
  clip: Clip;
}

type NoteRow = [Note['start'], Note['duration'], Note['pitch'], Note['velocity']];
type WireSong = Omit<SharedSong, 'clip'> & {
  clip: Omit<Clip, 'id' | 'notes'> & { notes: NoteRow[] };
};

const version = 'v1.';
const maxTokenLength = 65_536;
const invalidSong = '分享链接内容无效。';

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function validateSong({ timing, trackName, instrument, clip }: SharedSong) {
  const project = createProject({ id: 'share', name: '分享' });
  // Pass the original fields to the validators before factory defaults can hide invalid values.
  const track = { ...createTrack({ name: trackName, ownerId: 'share' }), instrument, content: { clips: [clip] } };
  const result = validateProject({
    ...project, bpm: timing.bpm, timeSignature: timing.timeSignature, grid: timing.grid,
    ppq: timing.ppq, key: timing.key, rhythm: timing.rhythm, loopBars: timing.loopBars, tracks: [track],
  });
  if (!result.ok || clip.notes.length === 0) throw new Error(invalidSong);

  const end = clip.start + clip.duration;
  const bars = Math.ceil(end / ticksPerBar(timing.timeSignature, timing.ppq));
  if (!Number.isSafeInteger(end) || !Number.isSafeInteger(timing.ppq) || bars > 1024) {
    throw new Error('分享片段超出支持的时间轴范围。');
  }
}

export function encodeShare(song: SharedSong): string {
  validateSong(song);
  const { bpm, timeSignature, grid, ppq, key, rhythm, loopBars } = song.timing;
  const { name, start, duration, color, notes, strokes } = song.clip;
  const { kind, preset } = song.instrument;
  const wire: WireSong = {
    timing: { bpm, timeSignature, grid, ppq, key, rhythm, loopBars },
    trackName: song.trackName,
    instrument: { kind, preset },
    clip: {
      name, start, duration, color, strokes,
      notes: notes.map(({ start, duration, pitch, velocity }) => [start, duration, pitch, velocity]),
    },
  };
  const token = version + toBase64Url(new TextEncoder().encode(JSON.stringify(wire)));
  if (token.length > maxTokenLength) throw new Error('片段内容过多，无法生成分享链接。');
  return token;
}

export function decodeShare(token: string): SharedSong {
  if (token.length > maxTokenLength) throw new Error('分享链接过长。');
  if (!token.startsWith(version)) throw new Error('无法识别分享链接版本。');

  const encoded = token.slice(version.length);
  let wire: WireSong;
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(encoded)) throw new Error(invalidSong);
    const bytes = Uint8Array.from(atob(encoded.replaceAll('-', '+').replaceAll('_', '/')), (char) => char.charCodeAt(0));
    if (toBase64Url(bytes) !== encoded) throw new Error(invalidSong);
    wire = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as WireSong;
  } catch {
    throw new Error(invalidSong);
  }

  if (!wire?.timing || !Array.isArray(wire.clip?.notes)) throw new Error(invalidSong);
  const { name, start, duration, color, strokes } = wire.clip;
  const notes = wire.clip.notes.map((row) => {
    if (!Array.isArray(row) || row.length !== 4 || !row.every((value) => typeof value === 'number')) {
      throw new Error(invalidSong);
    }
    const [noteStart, noteDuration, pitch, velocity] = row;
    return createNote({ start: noteStart, duration: noteDuration, pitch, velocity });
  });
  const clip = { ...createClip({ name, start, duration, notes, color }), strokes };
  const song = { timing: wire.timing, trackName: wire.trackName, instrument: wire.instrument, clip };
  validateSong(song);
  return song;
}
