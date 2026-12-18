import { commitTrack, createProject, createTrack, ticksPerBar } from '@iart/shared';
import { selfId } from '../../demo/project';
import type { DemoState } from '../../demo/project';
import { persistDemoState } from '../../demo/storage';
import { decodeShare } from './share';

export function restoreSharedSong(token: string): DemoState {
  const { timing, trackName, instrument, clip } = decodeShare(token);
  const barTicks = ticksPerBar(timing.timeSignature, timing.ppq);
  const track = commitTrack(createTrack({ name: trackName, ownerId: selfId, instrument }), { clips: [clip] }, selfId);
  const { bpm, timeSignature, grid, ppq, key, rhythm, loopBars } = timing;
  return {
    project: createProject({ id: 'night-signals', name: `分享 · ${clip.name}`, bpm, timeSignature, grid, ppq, key, rhythm, loopBars, tracks: [track] }),
    bars: Math.max(1, Math.ceil((clip.start + clip.duration) / barTicks)),
    drafts: [],
    colors: { [track.id]: 'amber' },
    fromShare: true,
  };
}

export function applyShareLink(url: URL, history: Pick<History, 'state' | 'replaceState'>): { state?: DemoState; notice?: string } {
  const token = url.searchParams.get('song');
  if (token === null) return {};

  let state: DemoState;
  try {
    state = restoreSharedSong(token);
  } catch (error) {
    return { notice: error instanceof Error ? error.message : '无法导入分享链接。' };
  }

  // If storage is blocked, retain the link so refreshing can restore the song again.
  if (persistDemoState(state)) {
    url.searchParams.delete('song');
    try {
      history.replaceState(history.state, '', url);
    } catch {
      // Import still succeeds in memory and storage if browser history is unavailable.
    }
  }
  return { state };
}
