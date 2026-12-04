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

const instrumentNames = {
  drums: '鼓组',
  bass: '合成贝斯',
  keys: '合成键盘',
  pad: '氛围合成器',
};

export function instrumentFamily(instrument: InstrumentRef) {
  const { preset } = instrument;
  return preset === 'drums' || preset === 'bass' || preset === 'keys' || preset === 'pad' ? preset : 'other';
}

export function instrumentName(instrument: InstrumentRef) {
  const family = instrumentFamily(instrument);
  return family === 'other' ? instrument.kind === 'sampler' ? '采样器' : '合成器' : instrumentNames[family];
}
