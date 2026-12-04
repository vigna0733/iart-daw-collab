import { createNote, ticksPerBeat, ticksPerGrid } from '@iart/shared';
import type { CSSProperties, MouseEvent } from 'react';
import type { PianoRollProps } from '../features/arrangement/contracts';

const names = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const noteName = (pitch: number) => `${names[pitch % 12]}${Math.floor(pitch / 12) - 1}`;

export function DemoPianoRoll(props: PianoRollProps) {
  const { clip, timing, color, onPreview } = props;
  const step = ticksPerGrid(timing.ppq, timing.grid);
  const first = clip.notes.length ? Math.floor(Math.min(...clip.notes.map((note) => note.pitch)) / 12) * 12 : 60;
  const last = Math.min(127, Math.max(first + 11, ...clip.notes.map((note) => note.pitch)));
  const pitches = Array.from({ length: last - first + 1 }, (_, index) => last - index);
  const style = { '--rows': pitches.length, '--step-width': `${step / clip.duration * 100}%`, '--beat-width': `${ticksPerBeat(timing.timeSignature, timing.ppq) / clip.duration * 100}%` } as CSSProperties;

  function addNote(event: MouseEvent<HTMLDivElement>) {
    if (props.mode !== 'edit') return;
    const rect = event.currentTarget.getBoundingClientRect();
    const start = Math.floor((event.clientX - rect.left) / rect.width * clip.duration / step) * step;
    const index = Math.floor((event.clientY - rect.top) / rect.height * pitches.length);
    const pitch = pitches[index];
    if (start < 0 || start + step > clip.duration || pitch === undefined) return;
    const note = createNote({ pitch, start, duration: step, velocity: 92 });
    props.onChange({ ...clip, notes: [...clip.notes, note] });
    onPreview(note.pitch, note.velocity);
  }

  return (
    <div className={`demo-roll color-${color}`} style={style} aria-label={props.mode === 'readonly' ? '只读钢琴窗' : '演示钢琴窗'}>
      <div className="roll-keys">
        {pitches.map((pitch) => <button type="button" key={pitch} className={noteName(pitch).includes('♯') ? 'is-sharp' : ''} aria-label={`试听 ${noteName(pitch)}`} onClick={() => onPreview(pitch, 83)}>{pitch % 12 === 0 || pitch % 12 === 7 ? noteName(pitch) : ''}</button>)}
      </div>
      <div className="roll-grid" data-mode={props.mode} onClick={addNote} title={props.mode === 'edit' ? '点击空白格添加音符' : '当前片段仅供查看与试听'}>
        {clip.notes.map((note) => <button type="button" className="roll-note" key={note.id} aria-label={`音符 ${noteName(note.pitch)}`} title={`${noteName(note.pitch)} · 力度 ${note.velocity}`} style={{ left: `${note.start / clip.duration * 100}%`, width: `${note.duration / clip.duration * 100}%`, top: `${(last - note.pitch) / pitches.length * 100}%` }} onClick={(event) => {
          event.stopPropagation();
          onPreview(note.pitch, note.velocity);
        }} onContextMenu={(event) => {
          if (props.mode === 'edit') {
            event.preventDefault();
            props.onChange({ ...clip, notes: clip.notes.filter((current) => current.id !== note.id) });
          }
        }} />)}
      </div>
    </div>
  );
}
