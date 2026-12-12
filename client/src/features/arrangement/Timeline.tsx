import { isCommitted, snapTick, ticksPerBar, ticksPerGrid } from '@iart/shared';
import type { Clip, MixerState } from '@iart/shared';
import { AudioLines, Drum, Layers2, LockKeyhole, Piano, Plus, SlidersHorizontal, Volume2, Waves } from 'lucide-react';
import { Fragment, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent } from 'react';
import type { ArrangementProject, ArrangementTrack } from './contracts';
import { hasDraftChanges, instrumentFamily, instrumentName, visibleClips } from './project-view';

export type Selection = { trackId: string; clipId?: string };

interface Props {
  project: ArrangementProject;
  selection?: Selection;
  position: number;
  bars: number;
  zoom: number;
  onSelect(selection: Selection): void;
  onSeek(tick: number): void;
  onAddTrack(): void;
  onCreateClip(track: ArrangementTrack, tick: number): void;
  onEditClip(track: ArrangementTrack, clip: Clip): void;
  onMix(trackId: string, patch: Partial<MixerState>): void;
  onOpenMixer(trackId: string): void;
  onOpenClip(): void;
}

const icons = { drums: Drum, bass: AudioLines, keys: Piano, pad: Waves, other: AudioLines };
type Drag = { trackId: string; clip: Clip; kind: 'move' | 'resize'; x: number; width: number };

function fits(track: ArrangementTrack, clip: Clip, total: number) {
  return clip.start >= 0 && clip.duration > 0 && clip.start + clip.duration <= total
    && visibleClips(track).every((other) => other.id === clip.id || other.start >= clip.start + clip.duration || other.start + other.duration <= clip.start);
}

export function Timeline({ project, selection, position, bars, zoom, onSelect, onSeek, onAddTrack, onCreateClip, onEditClip, onMix, onOpenMixer, onOpenClip }: Props) {
  const scroll = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const autoFollow = useRef(0);
  const [ghost, setGhost] = useState<{ id: string; clip: Clip } | null>(null);
  const { timeSignature, ppq, grid } = project;
  const barTicks = ticksPerBar(timeSignature, ppq);
  const total = barTicks * bars;
  const quantum = ticksPerGrid(ppq, grid);
  const lastGrid = snapTick(total - 1, quantum, 'floor');
  const ratio = (tick: number) => `${tick / total * 100}%`;
  const playhead = Math.min(total, position);
  const style = {
    '--timeline-min': `${Math.round(bars * 100 * zoom / 100)}px`,
    '--zoom-factor': zoom / 100,
    '--bar-size': `${100 / bars}%`,
    '--beat-size': `${100 / (bars * timeSignature.numerator)}%`,
    '--playhead': ratio(playhead),
  } as CSSProperties;

  function snappedAt(clientX: number, area: HTMLElement) {
    const rect = area.getBoundingClientRect();
    const tick = snapTick((clientX - rect.left) / rect.width * total, quantum);
    return Math.max(0, Math.min(lastGrid, tick));
  }

  function snappedEdit(track: ArrangementTrack, clip: Clip, kind: Drag['kind'], delta: number) {
    if (delta === 0) return clip;
    const minimumLength = snapTick(Math.max(quantum, ...clip.notes.map((note) => note.start + note.duration)), quantum, 'ceil');
    const updated = kind === 'move' ? { ...clip, start: snapTick(clip.start + delta, quantum) }
      : { ...clip, duration: Math.max(minimumLength, snapTick(clip.duration + delta, quantum)) };
    return fits(track, updated, total) ? updated : clip;
  }

  function startDrag(event: PointerEvent<HTMLElement>, track: ArrangementTrack, clip: Clip, kind: Drag['kind']) {
    if (event.button !== 0 || !track.canEdit) return;
    const lane = event.currentTarget.closest<HTMLElement>('.track-lane');
    if (!lane) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { trackId: track.id, clip, kind, x: event.clientX, width: lane.clientWidth };
  }

  function moveDrag(event: PointerEvent<HTMLElement>, track: ArrangementTrack) {
    const current = drag.current;
    if (!current || current.trackId !== track.id) return;
    const clip = snappedEdit(track, current.clip, current.kind, (event.clientX - current.x) / current.width * total);
    setGhost({ id: current.clip.id, clip });
  }

  function endDrag(event: PointerEvent<HTMLElement>, track: ArrangementTrack) {
    const current = drag.current;
    if (!current || current.trackId !== track.id) return;
    const clip = snappedEdit(track, current.clip, current.kind, (event.clientX - current.x) / current.width * total);
    cancelDrag();
    if (clip.start !== current.clip.start || clip.duration !== current.clip.duration) onEditClip(track, clip);
  }

  function cancelDrag() {
    drag.current = null;
    setGhost(null);
  }

  function followPlayhead(head: HTMLDivElement | null) {
    const area = scroll.current;
    if (!head || !area || position === autoFollow.current) return;
    const previous = autoFollow.current;
    autoFollow.current = position;
    const bounds = area.getBoundingClientRect();
    const x = head.getBoundingClientRect().left;
    const trackWidth = area.querySelector('.track-heading')?.getBoundingClientRect().width ?? 0;
    if (x > bounds.right - 24) area.scrollLeft += x - bounds.right + 80;
    if (position < previous && x < bounds.left + trackWidth) area.scrollLeft -= bounds.left + trackWidth - x + 30;
  }

  return (
    <div className="timeline-scroll" ref={scroll} style={style}>
      <div className="timeline-table" style={{ gridTemplateRows: `41px ${'76px '.repeat(project.tracks.length)}minmax(60px, 1fr)` }}>
        <div className="track-heading sticky-track"><span><Layers2 size={16} /> 音轨 <span className="track-count">{String(project.tracks.length).padStart(2, '0')}</span></span><button type="button" className="icon-button" title="添加音轨" aria-label="添加音轨" onClick={onAddTrack} disabled={project.canAddTracks === false}><Plus size={17} /></button></div>
        <div className="ruler-cell">
          <button className="ruler" type="button" aria-label="时间轴定位" title="点击时间轴定位，方向键移动一格" onClick={(event) => { if (event.detail) onSeek(snappedAt(event.clientX, event.currentTarget)); }} onKeyDown={(event) => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'Home') return;
            event.preventDefault();
            const target = event.key === 'Home' ? 0 : position + (event.key === 'ArrowLeft' ? -quantum : quantum);
            onSeek(Math.max(0, Math.min(lastGrid, snapTick(target, quantum))));
          }}>
            {Array.from({ length: bars }, (_, index) => <span className="bar-number" key={index}>{String(index + 1).padStart(2, '0')}</span>)}
          </button>
          <div className="playhead ruler-head" ref={followPlayhead} aria-hidden="true" />
        </div>
        {project.tracks.map((track, index) => {
          const active = selection?.trackId === track.id;
          const Icon = icons[instrumentFamily(track.instrument)];
          const dirty = hasDraftChanges(track);
          const committed = isCommitted(track);
          return (
            <Fragment key={track.id}>
              <div className={`track-cell sticky-track color-${track.color}${active ? ' is-active' : ''}`}>
                <button type="button" className="track-identity" onClick={() => onSelect({ trackId: track.id })} aria-pressed={active}>
                  <span className="track-icon"><Icon size={17} /></span>
                  <span className="track-copy"><span className="track-name">{track.name}</span><span className="track-instrument">{instrumentName(track.instrument)} <span>·</span> {track.ownerName}</span></span>
                </button>
                <span className="track-badge" title={!track.canEdit ? '只读音轨' : dirty || !committed ? '未提交' : '已提交'}>{!track.canEdit ? <LockKeyhole size={13} /> : <span className={dirty || !committed ? 'draft-dot' : 'published-dot'} />}</span>
                <div className="track-mix">
                  <span className="track-number">{String(index + 1).padStart(2, '0')}</span>
                  <button type="button" className="mix-toggle" disabled={track.canMix === false} aria-pressed={track.mixer.muted} aria-label={`静音 ${track.name}`} title="静音" onClick={() => onMix(track.id, { muted: !track.mixer.muted })}>M</button>
                  <button type="button" className="mix-toggle" disabled={track.canMix === false} aria-pressed={track.mixer.soloed} aria-label={`独奏 ${track.name}`} title="独奏" onClick={() => onMix(track.id, { soloed: !track.mixer.soloed })}>S</button>
                  <button type="button" className="mix-toggle mixer-toggle" aria-label={`音色与效果 ${track.name}`} title="音色与效果" onClick={() => onOpenMixer(track.id)}><SlidersHorizontal size={12} /></button>
                  <label className="volume-control"><Volume2 size={12} /><input type="range" min={0} max={1} step={0.01} value={track.mixer.volume} disabled={track.canMix === false} style={{ '--volume': `${track.mixer.volume * 100}%` } as CSSProperties} aria-label={`${track.name} 音量`} title={`音量 ${Math.round(track.mixer.volume * 100)}%`} onChange={(event) => onMix(track.id, { volume: Number(event.target.value) })} /></label>
                </div>
              </div>
              <div className={`track-lane color-${track.color}${active ? ' is-active' : ''}`} data-track={track.id} onClick={() => onSelect({ trackId: track.id })} onDoubleClick={(event) => {
                if (track.canEdit) onCreateClip(track, snappedAt(event.clientX, event.currentTarget));
              }}>
                <div className="playhead" aria-hidden="true" />
                {visibleClips(track).map((source) => {
                  const clip = ghost?.id === source.id ? ghost.clip : source;
                  const selected = active && selection.clipId === clip.id;
                  const notes = clip.notes;
                  const low = Math.min(...notes.map((note) => note.pitch));
                  const high = Math.max(...notes.map((note) => note.pitch));
                  return (
                    <button type="button" className={`clip${selected ? ' is-selected' : ''}${!committed ? ' is-draft' : ''}`} key={clip.id} aria-label={`${clip.name}${!track.canEdit ? '（只读）' : ''}`} aria-pressed={selected} style={{ left: ratio(clip.start), width: ratio(clip.duration) }}
                      onClick={(event) => { event.stopPropagation(); onSelect({ trackId: track.id, clipId: clip.id }); }}
                      onDoubleClick={(event) => { event.stopPropagation(); onSelect({ trackId: track.id, clipId: clip.id }); onOpenClip(); }}
                      onPointerDown={(event) => { onSelect({ trackId: track.id, clipId: clip.id }); startDrag(event, track, source, 'move'); }}
                      onPointerMove={(event) => moveDrag(event, track)} onPointerUp={(event) => endDrag(event, track)} onPointerCancel={cancelDrag} onLostPointerCapture={cancelDrag}
                      onKeyDown={(event) => {
                        if (!track.canEdit || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
                        event.preventDefault();
                        const updated = snappedEdit(track, source, event.shiftKey ? 'resize' : 'move', event.key === 'ArrowLeft' ? -quantum : quantum);
                        if (updated !== source) onEditClip(track, updated);
                      }}>
                      <span className="clip-label">{!track.canEdit && <LockKeyhole size={10} />}{clip.name}</span>
                      <span className="clip-notes" aria-hidden="true">{notes.map((note) => <i key={note.id} style={{ left: `${note.start / clip.duration * 100}%`, width: `${note.duration / clip.duration * 100}%`, bottom: `${high === low ? 44 : 8 + (note.pitch - low) / (high - low) * 63}%` }} />)}</span>
                      {track.canEdit && <span className="clip-resize" title="拖动调整片段长度" aria-hidden="true" onPointerDown={(event) => { event.stopPropagation(); onSelect({ trackId: track.id, clipId: clip.id }); startDrag(event, track, source, 'resize'); }} />}
                    </button>
                  );
                })}
              </div>
            </Fragment>
          );
        })}
        <div className="track-spare sticky-track" /><div className="track-lane spare-lane"><div className="playhead" aria-hidden="true" /></div>
      </div>
    </div>
  );
}
