import type { CSSProperties } from "react";

export interface JamSliderProps {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  display?: string;
  ariaLabel: string;
  title?: string;
  disabled?: boolean;
  onChange(value: number): void;
  /** Fired when the gesture ends (pointer up / key up / blur) so throttled writes can flush. */
  onCommit?(): void;
}

/**
 * Compact pill-shaped slider used by the jam workbench. The fill colour is
 * inherited from the surrounding lane (`--lane-color`) or the yellow accent
 * for global controls.
 */
export function JamSlider({
  label,
  value,
  min = 0,
  max = 100,
  step = 1,
  display,
  ariaLabel,
  title,
  disabled = false,
  onChange,
  onCommit
}: JamSliderProps) {
  const range = max - min;
  const percent = range > 0 ? Math.min(100, Math.max(0, ((value - min) / range) * 100)) : 0;
  return (
    <label className={`jam-slider${disabled ? " is-disabled" : ""}`} title={title}>
      <span className="jam-slider-label">{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={ariaLabel}
        title={title}
        disabled={disabled}
        style={{ "--fill": `${percent}%` } as CSSProperties}
        onChange={(event) => onChange(Number(event.target.value))}
        onPointerUp={onCommit}
        onKeyUp={onCommit}
        onBlur={onCommit}
      />
      <output className="jam-slider-value">{display ?? String(Math.round(value))}</output>
    </label>
  );
}
