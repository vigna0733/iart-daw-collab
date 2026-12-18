import { useEffect, useRef } from 'react';
import type { PianoRollProps } from '../arrangement/contracts';
import { mountPianoRoll, type PianoRollHandle } from './PianoRoll';

/**
 * React adapter around D group's canvas piano roll.
 *
 * The editor owns rendering, commands and its undo stack. The parent remains
 * the source of truth: edits are emitted through `onChange`, and only an
 * externally replaced clip is pushed back with `setClip` (which would reset
 * the editor history).
 */
export function PianoRollView(props: PianoRollProps) {
  const host = useRef<HTMLDivElement>(null);
  const roll = useRef<PianoRollHandle | null>(null);
  const latest = useRef(props);
  latest.current = props;

  const { ppq, grid, timeSignature } = props.timing;
  const clipId = props.clip.id;

  useEffect(() => {
    const container = host.current;
    if (!container) return;
    const handle = mountPianoRoll(container, {
      clip: latest.current.clip,
      ppq: latest.current.timing.ppq,
      grid: latest.current.timing.grid,
      timeSignature: latest.current.timing.timeSignature,
      readonly: latest.current.mode === 'readonly',
      onChange: (next) => {
        const current = latest.current;
        if (current.mode === 'edit') current.onChange(next);
      },
      onPreview: (pitch, velocity) => latest.current.onPreview(pitch, velocity)
    });
    roll.current = handle;
    return () => {
      handle.destroy();
      roll.current = null;
    };
  }, [clipId, ppq, grid, timeSignature.numerator, timeSignature.denominator]);

  useEffect(() => {
    const handle = roll.current;
    if (!handle) return;
    if (handle.getClip() !== props.clip) handle.setClip(props.clip);
    handle.setReadonly(props.mode === 'readonly');
  }, [props.clip, props.mode]);

  return <div className="piano-roll-host" ref={host} />;
}
