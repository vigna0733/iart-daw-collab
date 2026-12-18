import { isCommitted, ticksPerBar, ticksPerGrid, tickToBarBeat } from '@iart/shared';
import type { InstrumentRef, MixerState } from '@iart/shared';
import type { ArrangementProject, ArrangementTrack, Timing } from './contracts';

export function visibleClips(track: ArrangementTrack) {
  if (track.canEdit && track.draft) return track.draft.content.clips;
  return isCommitted(track) ? track.content.clips : [];
}

export function hasDraftChanges(track: ArrangementTrack) {
  return track.canEdit && (track.hasSoundDraft || (track.draft !== undefined
    && JSON.stringify(track.draft.content) !== JSON.stringify(track.content)));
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
  pad: 'pad',
  // "Draw a song" synthesis recipes (v2.12)
  guitar: 'keys',
  strings: 'keys',
  flute: 'keys',
  trumpet: 'keys',
  marimba: 'keys',
  bell: 'keys',
  chime: 'keys',
  synth: 'keys',
  choir: 'pad',
  bass: 'bass',
  drums: 'drums',
  // Modal 16 palette (v2.18)
  vibes: 'keys',
  rhodes: 'keys',
  wurly: 'keys',
  kalimba: 'keys',
  bells: 'keys',
  mellotron: 'keys',
  'warm-pad': 'pad',
  'electric-bass': 'bass'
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
  pad: '氛围合成器',
  guitar: '吉他',
  strings: '弦乐',
  flute: '长笛',
  trumpet: '小号',
  marimba: '马林巴',
  bell: '钟琴',
  chime: '风铃',
  synth: '合成主音',
  choir: '合唱',
  bass: '贝斯',
  drums: '鼓组',
  vibes: '颤音琴',
  rhodes: '电钢琴',
  wurly: '沃利策',
  kalimba: '卡林巴',
  bells: '钟铃',
  mellotron: '磁带长笛',
  'warm-pad': '暖垫',
  'electric-bass': '电贝斯'
};

export interface InstrumentOption {
  value: string;
  label: string;
  ref: InstrumentRef;
}

function option(preset: string, label: string, kind: InstrumentRef['kind']): InstrumentOption {
  return { value: `${kind}:${preset}`, label, ref: { kind, preset } };
}

/** Built-in sound library exposed by the workbench channel strip. */
export const instrumentGroups: { label: string; items: InstrumentOption[] }[] = [
  {
    label: '合成音色',
    items: [
      option('piano', '钢琴 · 合成', 'synth'),
      option('guitar', '吉他', 'synth'),
      option('strings', '弦乐 · 合成', 'synth'),
      option('flute', '长笛', 'synth'),
      option('trumpet', '小号', 'synth'),
      option('marimba', '马林巴', 'synth'),
      option('bell', '钟琴', 'synth'),
      option('chime', '风铃', 'synth'),
      option('synth', '合成主音', 'synth'),
      option('choir', '合唱', 'synth'),
      option('bass', '贝斯', 'synth'),
      option('drums', '鼓组 · 合成', 'synth')
    ]
  },
  {
    label: 'Modal 16 音色',
    items: [
      option('vibes', '颤音琴 · AM', 'synth'),
      option('rhodes', '电钢琴 · FM', 'synth'),
      option('wurly', '沃利策 · FM', 'synth'),
      option('kalimba', '卡林巴 · FM', 'synth'),
      option('bells', '钟铃 · AM', 'synth'),
      option('mellotron', '磁带长笛 · AM', 'synth'),
      option('warm-pad', '暖垫 · 三角波', 'synth'),
      option('electric-bass', '电贝斯 · 三角波', 'synth')
    ]
  },
  {
    label: '采样器',
    items: [
      option('piano', '钢琴 · Upright KW', 'sampler'),
      option('strings-cc0', '弦乐 · Synth Strings', 'sampler'),
      option('drums-cc0', '鼓组 · Synth Percussion', 'sampler')
    ]
  },
  {
    label: '基础合成器',
    items: [
      option('basic-saw', '锯齿波', 'synth'),
      option('basic-square', '方波', 'synth'),
      option('soft-triangle', '三角波', 'synth'),
      option('basic-sine', '正弦波', 'synth'),
      option('pluck', '拨弦', 'synth'),
      option('pad', '氛围 Pad', 'synth')
    ]
  }
];

export const instrumentOptions = instrumentGroups.flatMap((group) => group.items);

export function instrumentValue(instrument: InstrumentRef) {
  return `${instrument.kind}:${instrument.preset}`;
}

export function instrumentFromValue(value: string): InstrumentRef | undefined {
  const separator = value.indexOf(':');
  if (separator < 0) return undefined;
  const kind = value.slice(0, separator);
  const preset = value.slice(separator + 1);
  if ((kind !== 'sampler' && kind !== 'synth') || !preset) return undefined;
  return { kind, preset };
}

export function instrumentFamily(instrument: InstrumentRef) {
  return instrumentFamilies[instrument.preset] ?? 'other';
}

export function instrumentName(instrument: InstrumentRef) {
  return instrumentNames[instrument.preset] ?? (instrument.kind === 'sampler' ? '采样器' : '合成器');
}
