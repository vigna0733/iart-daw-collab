import { commitTrack, createClip, createNote, createProject, createTrack, createTrackDraft, createTrackEffects, validateProject, validateTrackDraft } from '@iart/shared';
import type { Clip, GridDivision, MixerState, Note, TimeSignature } from '@iart/shared';
import type { TrackColor } from '../features/arrangement/contracts';
import { createSeed, demoInstrument, linId, selfId, trackPalette } from './project';
import type { DemoState } from './project';

const storageKey = 'iart:night-signals:arrangement-v5';
const previousKey = 'iart:night-signals:arrangement-v4';
const olderKey = 'iart:night-signals:arrangement-v2';
const legacyKey = 'iart:night-signals:arrangement-v1';

interface LegacyClip extends Omit<Clip, 'duration' | 'notes'> {
  length: number;
  notes: (Omit<Note, 'duration'> & { length: number })[];
}

interface LegacyProject {
  id: string;
  name: string;
  bars: number;
  timing: { bpm: number; numerator: number; denominator: TimeSignature['denominator']; grid: GridDivision };
  tracks: {
    id: string;
    name: string;
    canEdit: boolean;
    instrument: string;
    color?: TrackColor;
    settings: Omit<MixerState, 'soloed'> & { solo: boolean };
    published?: { revision: number; clips: LegacyClip[] };
    draft?: LegacyClip[];
  }[];
}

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
    const current = localStorage.getItem(storageKey);
    const saved = current ?? localStorage.getItem(previousKey) ?? localStorage.getItem(olderKey);
    if (saved) {
      // Only a pre-v5 payload needs the demo key backfilled; a v5 payload that
      // has no key means the user chose "free semitones" and must stay free.
      const state = upgradeState(JSON.parse(saved) as DemoState, current === null);
      if (isValidDemoState(state)) {
        if (current === null) persistDemoState(state);
        return state;
      }
    }
    const previous = localStorage.getItem(legacyKey);
    if (previous) {
      const migrated = migrate(JSON.parse(previous) as LegacyProject);
      if (migrated) {
        persistDemoState(migrated);
        return migrated;
      }
    }
  } catch {
    // The sample remains available if local data cannot be read.
  }
  return createSeed();
}

/**
 * Upgrades a saved demo state: re-maps legacy instrument ids, fills the
 * per-track effects added in the E-stage engine, and (v5) gives the jazz demo
 * its project key so the draw board can snap to F blues.
 */
function upgradeState(state: DemoState, backfillKey: boolean): DemoState {
  return {
    ...state,
    project: {
      ...state.project,
      key: state.project.key ?? (backfillKey ? { root: 5, mode: 'blues' } : undefined),
      tracks: state.project.tracks.map((track) => ({
        ...track,
        instrument: demoInstrument(track.instrument?.preset ?? 'basic-saw'),
        effects: track.effects ?? createTrackEffects()
      }))
    }
  };
}

function migrate(previous: LegacyProject): DemoState | undefined {
  if (previous?.id !== 'night-signals' || !Array.isArray(previous.tracks)) return;
  const draftInputs = new Map<string, LegacyClip[]>();
  const colors: Record<string, TrackColor> = Object.create(null);
  const tracks = previous.tracks.map((track) => {
    const ownerId = track.canEdit ? selfId : linId;
    const { solo, ...mixer } = track.settings;
    const created = createTrack({ id: track.id, name: track.name, ownerId,
      instrument: demoInstrument(track.instrument), mixer: { ...mixer, soloed: solo } });
    if (track.color && trackPalette.includes(track.color)) colors[track.id] = track.color;
    if (track.canEdit && track.draft) draftInputs.set(track.id, track.draft);
    if (!track.published || track.published.revision <= 0) return created;
    const committed = commitTrack(created, { clips: track.published.clips.map(migrateClip) }, ownerId);
    return { ...committed, revision: track.published.revision };
  });
  const { bpm, numerator, denominator, grid } = previous.timing;
  const project = createProject({ id: previous.id, name: previous.name, bpm, timeSignature: { numerator, denominator }, grid, tracks });
  const drafts = tracks.flatMap((track) => {
    const clips = draftInputs.get(track.id);
    return clips ? [createTrackDraft(track, { clips: clips.map(migrateClip) })] : [];
  });
  const supported: GridDivision[] = [grid, 16, 32];
  for (const nextGrid of supported) {
    if (nextGrid < grid) continue;
    const state = { project: { ...project, grid: nextGrid }, drafts, bars: previous.bars, colors };
    if (isValidDemoState(state)) return state;
  }
}

function migrateClip({ length, notes, ...clip }: LegacyClip): Clip {
  return createClip({ ...clip, duration: length, notes: notes.map(({ length: duration, velocity, ...note }) =>
    createNote({ ...note, duration, velocity: Math.round(velocity * 127) }),
  ) });
}
