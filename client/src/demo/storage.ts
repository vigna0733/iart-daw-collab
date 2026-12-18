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
    return true;
  } catch {
    // The demo continues in memory if the browser blocks storage.
    return false;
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

/**
 * v2.12: the "Draw a song" synthesis recipes replaced the sampler sounds in
 * the demo. Existing v6 saves keep their notes but switch their instruments.
 */
const KIT_MIGRATION: Record<string, string> = {
  'sampler:piano': 'piano',
  'sampler:drums-cc0': 'drums',
  'sampler:strings-cc0': 'strings',
  'synth:soft-triangle': 'bass',
  'synth:pluck': 'flute'
};

function adoptKitInstruments(state: DemoState): DemoState {
  let changed = false;
  const tracks = state.project.tracks.map((track) => {
    const target = KIT_MIGRATION[`${track.instrument.kind}:${track.instrument.preset}`];
    if (!target) {
      return track;
    }
    changed = true;
    return { ...track, instrument: { kind: 'synth' as const, preset: target } };
  });
  return changed ? { ...state, project: { ...state.project, tracks } } : state;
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
        let next = unlockKeys(state);
        if (next.fromShare !== true) next = adoptKitInstruments(next);
        if (next !== state) {
          persistDemoState(next);
        }
        return next;
      }
    }
  } catch {
    // The sample remains available if local data cannot be read.
  }
  return createSeed();
}
