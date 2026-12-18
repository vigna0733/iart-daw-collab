import { commitTrack, createPlaybackSnapshot, createTrack, createTrackDraft, findTrack, validateProject, validateTrack, validateTrackContent, validateTrackDraft } from '@iart/shared';
import type { Track, TrackContent, TrackDraft, ValidationResult } from '@iart/shared';
import type { ArrangementProject, RoomGateway } from '../features/arrangement/contracts';
import { demoInstrument, linId, selfId, trackPalette } from './project';
import type { DemoState } from './project';
import { persistDemoState, readDemoState } from './storage';

export function createDemoRoom(initialState = readDemoState()): RoomGateway {
  let state = initialState;
  let view = toView(state);
  const listeners = new Set<() => void>();

  function update(next: DemoState) {
    state = next;
    view = toView(next);
    persistDemoState(state);
    listeners.forEach((listener) => listener());
  }

  function getTrack(trackId: string, requireOwner = false) {
    const track = findTrack(state.project, trackId);
    if (!track) throw new Error('找不到该音轨。');
    if (requireOwner && track.ownerId !== selfId) throw new Error('这条音轨仅供只读查看。');
    return track;
  }

  function replaceTrack(track: Track, drafts = state.drafts) {
    const project = { ...state.project, updatedAt: Date.now(),
      tracks: state.project.tracks.map((current) => current.id === track.id ? track : current) };
    update({ ...state, project, drafts });
  }

  function currentDraft(track: Track) {
    return state.drafts.find((draft) => draft.trackId === track.id) ?? createTrackDraft(track);
  }

  function saveDraft(current: TrackDraft, content: TrackContent) {
    const draft = { ...current, content, updatedAt: Date.now() };
    assertValid(validateTrackDraft(draft, state.project), '片段无法保存');
    update({ ...state, drafts: [...state.drafts.filter((item) => item.trackId !== draft.trackId), draft] });
  }

  return {
    getProject: () => view,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async setTiming({ bpm, timeSignature, grid, key, rhythm, loopBars }) {
      const project = { ...state.project, bpm, timeSignature, grid, updatedAt: Date.now() };
      if (key === null) delete project.key;
      else if (key !== undefined) project.key = { ...key };
      if (rhythm === null) delete project.rhythm;
      else if (rhythm !== undefined) project.rhythm = { ...rhythm };
      if (loopBars === null) delete project.loopBars;
      else if (loopBars !== undefined) project.loopBars = loopBars;
      const message = grid === state.project.grid ? '工程时间设置无效' : '已有片段或音符与新网格不对齐，已保留原网格';
      assertValid(validateProject(project), message);
      for (const draft of state.drafts) assertValid(validateTrackDraft(draft, project), message);
      update({ ...state, project });
    },
    async addTrack() {
      const project = state.project;
      const track = createTrack({ name: `新音轨 ${String(project.tracks.length + 1).padStart(2, '0')}`,
        ownerId: selfId, instrument: demoInstrument('keys'), mixer: { volume: 0.65 } });
      const colors = { ...state.colors, [track.id]: trackPalette[project.tracks.length % trackPalette.length] ?? trackPalette[0] };
      update({ ...state, colors, project: { ...project, tracks: [...project.tracks, track], updatedAt: Date.now() } });
      return track.id;
    },
    async removeTrack(trackId) {
      getTrack(trackId, true);
      const colors = { ...state.colors };
      delete colors[trackId];
      update({ ...state, colors, project: { ...state.project, updatedAt: Date.now(),
        tracks: state.project.tracks.filter((track) => track.id !== trackId) },
      drafts: state.drafts.filter((draft) => draft.trackId !== trackId) });
    },
    async updateTrackSettings(trackId, patch) {
      const track = getTrack(trackId);
      const { instrument, effects, ...mixer } = patch;
      if ((instrument || effects) && track.ownerId !== selfId) {
        throw new Error('这条音轨仅供只读查看。');
      }
      const next: Track = {
        ...track,
        ...(instrument ? { instrument: { ...instrument } } : {}),
        ...(effects ? { effects: {
          chorus: { ...effects.chorus },
          delay: { ...effects.delay },
          reverb: { ...effects.reverb }
        } } : {}),
        mixer: { ...track.mixer, ...mixer }
      };
      assertValid(validateTrack(next, state.project), '音轨设置无效');
      replaceTrack(next);
    },
    async saveClip(trackId, clip) {
      const draft = currentDraft(getTrack(trackId, true));
      const { clips } = draft.content;
      saveDraft(draft, { clips: clips.some((current) => current.id === clip.id)
        ? clips.map((current) => current.id === clip.id ? clip : current)
        : [...clips, clip] });
    },
    async removeClip(trackId, clipId) {
      const draft = currentDraft(getTrack(trackId, true));
      saveDraft(draft, { clips: draft.content.clips.filter((clip) => clip.id !== clipId) });
    },
    async commitTrack(trackId) {
      const track = getTrack(trackId, true);
      const draft = currentDraft(track);
      if (draft.baseRevision !== track.revision) throw new Error('音轨版本已变更，草稿已保留。');
      assertValid(validateTrackContent(draft.content, state.project), '音轨无法提交');
      const committed = commitTrack(track, draft.content, selfId);
      replaceTrack(committed, state.drafts.filter((item) => item.trackId !== trackId));
      return committed;
    },
    async requestPlayback(startTick) {
      return createPlaybackSnapshot(state.project, selfId, startTick);
    },
  };
}

function toView(state: DemoState): ArrangementProject {
  return {
    ...state.project, memberName: '我', sessionLabel: '本地工作台', canEditTiming: true, bars: state.bars,
    tracks: state.project.tracks.map((track, index) => {
      const canEdit = track.ownerId === selfId;
      const color = state.colors?.[track.id];
      return { ...track, canEdit, ownerName: canEdit ? '我' : track.ownerId === linId ? 'Lin' : track.ownerId,
        color: color && trackPalette.includes(color) ? color : trackPalette[index % trackPalette.length] ?? trackPalette[0],
        draft: canEdit ? state.drafts.find((draft) => draft.trackId === track.id) : undefined };
    }),
  };
}

function assertValid(result: ValidationResult, message: string) {
  if (result.ok) return;
  const issue = result.errors[0];
  throw new Error(issue ? `${message}（${issue.path} · ${issue.code}）` : message);
}
