import { BEAT_STYLES, DEFAULT_RHYTHM, PITCH_CLASS_NAMES, SCALE_GROUPS, SCALE_LABELS, STYLE_SWING, keyValue, parseKeyValue, ticksToSeconds } from '@iart/shared';
import type { BeatStyle, GridDivision, ProjectRhythm } from '@iart/shared';
import { Drum, Grid2X2, Music2, Pause, Play, Repeat, Rewind, Square, Timer } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ArrangementProject, PlaybackPosition, Timing } from './contracts';
import { positionLabel } from './project-view';

interface Props {
  project: ArrangementProject;
  position: PlaybackPosition;
  playbackTiming?: Timing;
  pending: boolean;
  canPlay: boolean;
  onPlayPause(): void;
  onStop(): void;
  onRewind(): void;
  onTiming(timing: Timing): void;
}

const availableMeters = ['2/4', '3/4', '4/4', '5/4', '6/8', '7/8', '9/8', '12/8'];

export function Transport({ project, position, playbackTiming, pending, canPlay, onPlayPause, onStop, onRewind, onTiming }: Props) {
  const timing: Timing = { bpm: project.bpm, timeSignature: project.timeSignature, grid: project.grid, ppq: project.ppq, key: project.key, rhythm: project.rhythm, loopBars: project.loopBars };
  const heardTiming = playbackTiming ?? timing;
  const meter = `${timing.timeSignature.numerator}/${timing.timeSignature.denominator}`;
  const meters = availableMeters.includes(meter) ? availableMeters : [meter, ...availableMeters];
  const [bpm, setBpm] = useState(String(timing.bpm));
  useEffect(() => setBpm(String(timing.bpm)), [timing.bpm]);
  const playing = position.state === 'playing';
  const timingLocked = !project.canEditTiming || pending || position.state !== 'stopped';
  const elapsed = Math.floor(ticksToSeconds(position.tick, heardTiming.bpm, heardTiming.ppq) * 100);
  const minutes = String(Math.floor(elapsed / 6000)).padStart(2, '0');
  const seconds = ((elapsed % 6000) / 100).toFixed(2).padStart(5, '0');

  function applyBpm() {
    const value = Number(bpm.trim());
    if (timingLocked || !bpm.trim() || !Number.isFinite(value) || value <= 0) {
      setBpm(String(timing.bpm));
      return;
    }
    setBpm(String(timing.bpm));
    if (value !== timing.bpm) onTiming({ ...timing, bpm: value });
  }

  // v2.15: synthesised beat groove (style / Busy / Fills / Swing) + loop length.
  const rhythm: ProjectRhythm = timing.rhythm ?? DEFAULT_RHYTHM;
  const rhythmDisabled = timingLocked || rhythm.style === 'none';
  const taps = useRef<number[]>([]);
  function updateRhythm(patch: Partial<ProjectRhythm>) {
    onTiming({ ...timing, rhythm: { ...rhythm, ...patch } });
  }
  function changeBeat(style: BeatStyle) {
    // Like the reference: picking a style applies its default swing when set.
    const swing = STYLE_SWING[style] ?? rhythm.swing;
    onTiming({ ...timing, rhythm: { ...rhythm, style, swing } });
  }
  function tap() {
    if (timingLocked) return;
    const now = performance.now();
    const recent = taps.current.filter((time) => now - time < 2500);
    recent.push(now);
    taps.current = recent.slice(-6);
    if (recent.length >= 2) {
      const average = (recent[recent.length - 1]! - recent[0]!) / (recent.length - 1);
      if (average > 0) {
        const value = Math.min(240, Math.max(30, Math.round(60000 / average)));
        if (value !== timing.bpm) onTiming({ ...timing, bpm: value });
      }
    }
  }

  return (
    <section className="transport" aria-label="传输控制">
      <div className="transport-buttons">
        <button type="button" className="icon-button transport-side" onClick={onRewind} aria-label="回到开头" title="回到开头" disabled={pending}><Rewind size={17} /></button>
        <button type="button" className={`play-button ${playing ? 'is-playing' : ''}`} onClick={onPlayPause} aria-label={playing ? '暂停' : position.state === 'paused' ? '继续播放' : '播放'} title={playing ? '暂停（空格）' : '播放（空格）'} disabled={pending || !canPlay}>
          <span className="play-icon">{playing ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}</span>
          <span className="play-text">{playing ? '暂停' : position.state === 'paused' ? '继续' : '播放'}</span>
        </button>
        <button type="button" className="icon-button transport-side" onClick={onStop} aria-label="停止" title="停止" disabled={pending}><Square size={15} /></button>
      </div>
      <div className="time-display" aria-label="播放位置">
        <span className="musical-time">{positionLabel(position.tick, heardTiming)}</span>
        <span className="elapsed-time">{minutes}:{seconds}</span>
      </div>
      <div className="transport-fields">
        <label className="transport-field" title="停止后可修改曲速">
          <Timer size={16} aria-hidden="true" />
          <span className="field-text"><span>BPM</span><input aria-label="曲速 BPM" type="number" min={0} step="any" value={bpm} disabled={timingLocked} onChange={(event) => setBpm(event.target.value)} onBlur={applyBpm} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }} /></span>
        </label>
        <label className="transport-field" title="停止后可修改拍号">
          <span className="field-text"><span>拍号</span>
            <select aria-label="拍号" value={meter} disabled={timingLocked} onChange={(event) => {
              const [numerator, denominator] = event.target.value.split('/').map(Number);
              if (!numerator || !denominator) return;
              onTiming({ ...timing, timeSignature: { numerator, denominator: denominator as GridDivision } });
            }}>
              {meters.map((option) => <option key={option}>{option}</option>)}
            </select>
          </span>
        </label>
        <label className="transport-field" title="停止后可修改调式；画谱板会把新画出的音符吸附到调式内">
          <Music2 size={15} aria-hidden="true" />
          <span className="field-text"><span>调式</span>
            <select aria-label="调式" value={timing.key ? keyValue(timing.key) : ''} disabled={timingLocked} onChange={(event) => {
              onTiming({ ...timing, key: parseKeyValue(event.target.value) });
            }}>
              <option value="">自由（不限制）</option>
              {SCALE_GROUPS.map((group) => (
                <optgroup key={group.label} label={group.label}>
                  {group.modes.map((mode) =>
                    PITCH_CLASS_NAMES.map((name, root) => (
                      <option key={`${root}:${mode}`} value={`${root}:${mode}`}>{name} {SCALE_LABELS[mode]}</option>
                    ))
                  )}
                </optgroup>
              ))}
            </select>
          </span>
        </label>
        <label className="transport-field grid-field">
          <Grid2X2 size={15} aria-hidden="true" />
          <span className="field-text"><span>网格吸附</span>
            <select aria-label="网格吸附" value={timing.grid} disabled={timingLocked} onChange={(event) => onTiming({ ...timing, grid: Number(event.target.value) as GridDivision })}>
              {[1, 2, 4, 8, 16, 32].map((grid) => <option value={grid} key={grid}>1/{grid}</option>)}
            </select>
          </span>
        </label>
      </div>
      <div className="transport-rhythm" aria-label="节拍与循环">
        <label className="transport-field rhythm-field" title="停止后可修改节拍风格；合成鼓组会按风格自动打鼓">
          <Drum size={15} aria-hidden="true" />
          <span className="field-text"><span>节拍</span>
            <select aria-label="节拍风格" value={rhythm.style} disabled={timingLocked} onChange={(event) => changeBeat(event.target.value as BeatStyle)}>
              {BEAT_STYLES.map((style) => <option key={style.id} value={style.id}>{style.label}</option>)}
            </select>
          </span>
        </label>
        <button type="button" className="toggle-chip" aria-pressed={rhythm.busy} disabled={rhythmDisabled} title="Busy：更密的鼓点" onClick={() => updateRhythm({ busy: !rhythm.busy })}>Busy</button>
        <button type="button" className="toggle-chip" aria-pressed={rhythm.fills} disabled={rhythmDisabled} title="Fills：每 4 小节最后一拍加花" onClick={() => updateRhythm({ fills: !rhythm.fills })}>Fills</button>
        <label className="transport-field swing-field" title="Swing：把反拍十六分音符往后推（0–60%）">
          <span className="field-text"><span>Swing</span>
            <span className="swing-row">
              <input aria-label="Swing" type="range" min={0} max={60} step={1} value={Math.round(rhythm.swing * 100)} disabled={rhythmDisabled} onChange={(event) => updateRhythm({ swing: Number(event.target.value) / 100 })} />
              <output>{Math.round(rhythm.swing * 100)}%</output>
            </span>
          </span>
        </label>
        <label className="transport-field loop-field" title="循环：重复前 4 或 8 小节直到停止">
          <Repeat size={15} aria-hidden="true" />
          <span className="field-text"><span>循环</span>
            <select aria-label="循环小节" value={timing.loopBars ?? 0} disabled={timingLocked} onChange={(event) => {
              const value = Number(event.target.value);
              onTiming({ ...timing, loopBars: value === 4 || value === 8 ? value : null });
            }}>
              <option value={0}>不循环</option>
              <option value={4}>4 小节</option>
              <option value={8}>8 小节</option>
            </select>
          </span>
        </label>
        <button type="button" className="toggle-chip tap-button" disabled={timingLocked} title="Tap：按节奏连点两三下测速" onClick={tap}>Tap 测速</button>
      </div>
      <div className="transport-status"><span className={playing ? 'state-dot active' : 'state-dot'} />{pending ? '正在读取快照' : playing ? '播放中' : position.state === 'paused' ? '已暂停' : '已停止'}</div>
    </section>
  );
}
