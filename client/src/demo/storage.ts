import { validateProject, validateTrackDraft } from '@iart/shared';
import { createSeed } from './project';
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

export function readDemoState(): DemoState {
  try {
    for (const key of obsoleteKeys) {
      localStorage.removeItem(key);
    }
    const saved = localStorage.getItem(storageKey);
    if (saved) {
      const state = JSON.parse(saved) as DemoState;
      if (isValidDemoState(state)) {
        return state;
      }
    }
  } catch {
    // The sample remains available if local data cannot be read.
  }
  return createSeed();
}
