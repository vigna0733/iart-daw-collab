import { isCommitted, ticksPerBar, ticksPerGrid, tickToBarBeat } from '@iart/shared';
import type { InstrumentRef, MixerState } from '@iart/shared';
import type { ArrangementProject, ArrangementTrack, Timing } from './contracts';

export function visibleClips(track: ArrangementTrack) {
  if (track.canEdit && track.draft) return track.draft.content.clips;
  return isCommitted(track) ? track.content.clips : [];
}

export function hasDraftChanges(track: ArrangementTrack) {
  return track.canEdit && track.draft !== undefined
    && JSON.stringify(track.draft.content) !== JSON.stringify(track.content);
}

export function projectBars(project: ArrangementProject) {
  const barTicks = ticksPerBar(project.timeSignature, project.ppq);
  let lastClipEnd = 0;
  for (const track of project.tracks) {
    for (const clip of visibleClips(track)) lastClipEnd = Math.max(lastClipEnd, clip.start + clip.duration);
    if (!isCommitted(track)) continue;
    for (const clip of track.content.clips) lastClipEnd = Math.max(lastClipEnd, clip.start + clip.duration);
  }
  return Math.max(project.bars, Math.ceil(lastClipEnd / barTicks));
}

export function positionLabel(tick: number, timing: Timing) {
  const { bar, beat, tickInBeat } = tickToBarBeat(tick, timing.timeSignature, timing.ppq);
  const step = Math.floor(tickInBeat / ticksPerGrid(timing.ppq, timing.grid)) + 1;
  return [bar, beat, step].map((value) => String(value).padStart(2, '0')).join('.');
}

export function effectiveVolume(mixer: MixerState, hasSolo: boolean) {
  return mixer.muted || (hasSolo && !mixer.soloed) ? 0 : mixer.volume;
}

const instrumentFamilies: Record<string, 'drums' | 'bass' | 'keys' | 'pad'> = {
  'drums-cc0': 'drums',
  piano: 'keys',
  'strings-cc0': 'keys',
  'soft-triangle': 'bass',
  'basic-saw': 'bass',
  'basic-square': 'bass',
  'basic-sine': 'keys',
  pluck: 'keys',
  pad: 'pad'
};

const instrumentNames: Record<string, string> = {
  'drums-cc0': '鼓组',
  piano: '钢琴',
  'strings-cc0': '弦乐',
  'soft-triangle': '合成贝斯',
  'basic-saw': '合成器',
  'basic-square': '合成器',
  'basic-sine': '合成器',
  pluck: '拨弦',
  pad: '氛围合成器'
};

export function instrumentFamily(instrument: InstrumentRef) {
  return instrumentFamilies[instrument.preset] ?? 'other';
}

export function instrumentName(instrument: InstrumentRef) {
  return instrumentNames[instrument.preset] ?? (instrument.kind === 'sampler' ? '采样器' : '合成器');
}
