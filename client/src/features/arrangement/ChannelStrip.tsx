import { createTrackEffects } from '@iart/shared';
import type { InstrumentRef, MixerState, TrackEffects } from '@iart/shared';
import { RotateCcw, SlidersHorizontal, Volume2 } from 'lucide-react';
import { useState } from 'react';
import type { CSSProperties } from 'react';
import type { ArrangementTrack } from './contracts';
import { instrumentFromValue, instrumentGroups, instrumentOptions, instrumentValue } from './project-view';

interface Props {
  track: ArrangementTrack;
  onMix(patch: Partial<MixerState>): void;
  onInstrument(instrument: InstrumentRef): void;
  onEffects(effects: TrackEffects): void;
}

function panLabel(pan: number) {
  if (Math.abs(pan) < 0.02) return 'C';
  return `${pan < 0 ? 'L' : 'R'}${Math.round(Math.abs(pan) * 100)}`;
}

interface EffectSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  disabled: boolean;
  onChange(value: number): void;
}

function EffectSlider({ label, value, min, max, step, display, disabled, onChange }: EffectSliderProps) {
  return (
    <label className="fx-field">
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} disabled={disabled}
        aria-label={label} onChange={(event) => onChange(Number(event.target.value))} />
      <output>{display}</output>
    </label>
  );
}

/**
 * Channel strip for one track: sound selection, local volume/pan, and the
 * per-track insert effects exposed by the E-stage engine.
 */
export function ChannelStrip({ track, onMix, onInstrument, onEffects }: Props) {
  const [fxOpen, setFxOpen] = useState(false);
  const editable = track.canEdit;
  const mixerLocked = track.canMix === false;
  const current = instrumentValue(track.instrument);
  const known = instrumentOptions.some((option) => option.value === current);
  const effects = track.effects;

  function update(next: {
    chorus?: Partial<TrackEffects['chorus']>;
    delay?: Partial<TrackEffects['delay']>;
    reverb?: Partial<TrackEffects['reverb']>;
  }) {
    onEffects({
      chorus: { ...effects.chorus, ...next.chorus },
      delay: { ...effects.delay, ...next.delay },
      reverb: { ...effects.reverb, ...next.reverb }
    });
  }

  const percent = (value: number) => `${Math.round(value * 100)}%`;

  return (
    <section className={`channel-strip color-${track.color}`} aria-label={`${track.name} 音色与混音`}>
      <div className="channel-heading">
        <span className="channel-hint"><SlidersHorizontal size={15} /></span>
        <div>
          <strong>{track.name}</strong>
          <small>{editable ? '音色与效果可编辑' : mixerLocked ? '只读音轨' : '只读音轨 · 可调监听混音'}</small>
        </div>
      </div>

      <label className="channel-field">
        <span>音色</span>
        <select value={current} disabled={!editable} aria-label={`${track.name} 音色`}
          onChange={(event) => {
            const instrument = instrumentFromValue(event.target.value);
            if (instrument) onInstrument(instrument);
          }}>
          {!known && <option value={current}>{track.instrument.preset}</option>}
          {instrumentGroups.map((group) => (
            <optgroup label={group.label} key={group.label}>
              {group.items.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </optgroup>
          ))}
        </select>
      </label>

      <label className="channel-slider">
        <Volume2 size={12} />
        <span>音量</span>
        <input type="range" min={0} max={1} step={0.01} value={track.mixer.volume}
          disabled={mixerLocked}
          style={{ '--volume': `${track.mixer.volume * 100}%` } as CSSProperties}
          aria-label={`${track.name} 音量`}
          onChange={(event) => onMix({ volume: Number(event.target.value) })} />
        <output>{percent(track.mixer.volume)}</output>
      </label>

      <label className="channel-slider">
        <span>声相</span>
        <input type="range" min={-1} max={1} step={0.01} value={track.mixer.pan}
          disabled={mixerLocked}
          aria-label={`${track.name} 声相`}
          onChange={(event) => onMix({ pan: Number(event.target.value) })} />
        <output>{panLabel(track.mixer.pan)}</output>
      </label>

      <button type="button" className={`channel-fx-toggle${fxOpen ? ' is-open' : ''}`} aria-expanded={fxOpen}
        onClick={() => setFxOpen(!fxOpen)}>
        <SlidersHorizontal size={13} />效果
      </button>

      {fxOpen && (
        <div className="channel-fx">
          <div className="channel-fx-head">
            <span>插入效果</span>
            <button type="button" className="channel-fx-reset" disabled={!editable}
              onClick={() => onEffects(createTrackEffects())}>
              <RotateCcw size={12} />干声
            </button>
          </div>
          <EffectSlider label="合唱" value={effects.chorus.mix} min={0} max={1} step={0.01}
            display={percent(effects.chorus.mix)} disabled={!editable}
            onChange={(mix) => update({ chorus: { mix } })} />
          <EffectSlider label="延迟量" value={effects.delay.mix} min={0} max={1} step={0.01}
            display={percent(effects.delay.mix)} disabled={!editable}
            onChange={(mix) => update({ delay: { mix } })} />
          <EffectSlider label="延迟时间" value={effects.delay.time} min={0.05} max={1} step={0.01}
            display={`${Math.round(effects.delay.time * 1000)}ms`} disabled={!editable}
            onChange={(time) => update({ delay: { time } })} />
          <EffectSlider label="反馈" value={effects.delay.feedback} min={0} max={0.85} step={0.01}
            display={percent(effects.delay.feedback)} disabled={!editable}
            onChange={(feedback) => update({ delay: { feedback } })} />
          <EffectSlider label="混响" value={effects.reverb.mix} min={0} max={1} step={0.01}
            display={percent(effects.reverb.mix)} disabled={!editable}
            onChange={(mix) => update({ reverb: { mix } })} />
        </div>
      )}
    </section>
  );
}
