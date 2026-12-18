import { validateProject, validateTrackDraft } from '@iart/shared';
import { createSeed, linId, selfId } from './project';
import type { DemoState } from './project';

const storageKey = 'iart:night-signals:arrangement-v6';
/**
 * The v1–v5 saves belonged to the retired F blues workspace (and older demo
 * layouts). The D Dorian example is a clean slate: drop them on read so
 * everyone opens the same new workspace.
 */
const obsoleteKeys = [
  'iart:night-signals:arrangement-v5',
  'iart:night-signals:arrangement-v4',
  'iart:night-signals:arrangement-v2',
  'iart:night-signals:arrangement-v1'
];

export function isValidDemoState(state: DemoState) {
  return state?.project?.id === 'night-signals'
    && Number.isInteger(state.bars) && state.bars > 0
    && Array.isArray(state.drafts) && validateProject(state.project).ok
    && state.drafts.every((draft) => validateTrackDraft(draft, state.project).ok);
}

export function persistDemoState(state: DemoState) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
  } catch {
    // The demo continues in memory if the browser blocks storage.
  }
}

/**
 * Dev-stage unlock: a v6 save still carrying Lin's piano track gets it handed
 * to the local user so it can be edited and tested.
 */
function unlockKeys(state: DemoState): DemoState {
  if (!state.project.tracks.some((track) => track.id === 'keys' && track.ownerId === linId)) {
    return state;
  }
  return {
    ...state,
    project: {
      ...state.project,
      tracks: state.project.tracks.map((track) =>
        track.id === 'keys' && track.ownerId === linId ? { ...track, ownerId: selfId } : track)
    }
  };
}

export function readDemoState(): DemoState {
  try {
    for (const key of obsoleteKeys) {
      localStorage.removeItem(key);
    }
    const saved = localStorage.getItem(storageKey);
    if (saved) {
      const state = JSON.parse(saved) as DemoState;
      if (isValidDemoState(state)) {
        const unlocked = unlockKeys(state);
        if (unlocked !== state) {
          persistDemoState(unlocked);
        }
        return unlocked;
      }
    }
  } catch {
    // The sample remains available if local data cannot be read.
  }
  return createSeed();
}
