import { useEffect, useRef } from 'react';
import type { PianoRollProps } from '../arrangement/contracts';
import { mountDrawBoard, type DrawBoardHandle } from './DrawBoard';

/**
 * React adapter around the v2 draw board.
 *
 * Mirrors `PianoRollView` so the editor stays swappable through `PianoRollProps`:
 * the board owns rendering, tools and its undo stack, the parent stays the
 * source of truth, and only an externally replaced clip is pushed back in (that
 * resets the editor history, hence the identity check).
 */
export function DrawBoardView(props: PianoRollProps) {
  const host = useRef<HTMLDivElement>(null);
  const board = useRef<DrawBoardHandle | null>(null);
  const latest = useRef(props);
  latest.current = props;

  const { ppq, grid, timeSignature } = props.timing;
  const clipId = props.clip.id;

  useEffect(() => {
    const container = host.current;
    if (!container) return;
    const handle = mountDrawBoard(container, {
      clip: latest.current.clip,
      ppq: latest.current.timing.ppq,
      grid: latest.current.timing.grid,
      timeSignature: latest.current.timing.timeSignature,
      color: latest.current.color,
      readonly: latest.current.mode === 'readonly',
      key: latest.current.timing.key ?? null,
      instrument: latest.current.instrument,
      rhythm: latest.current.timing.rhythm ?? null,
      harmony: latest.current.harmony ?? null,
      transport: latest.current.transport,
      onChange: (next) => {
        const current = latest.current;
        if (current.mode === 'edit') current.onChange(next);
      },
      onPreview: (pitch, velocity) => latest.current.onPreview(pitch, velocity)
    });
    board.current = handle;
    return () => {
      handle.destroy();
      board.current = null;
    };
  }, [clipId, ppq, grid, timeSignature.numerator, timeSignature.denominator]);

  useEffect(() => {
    const handle = board.current;
    if (!handle) return;
    if (handle.getClip() !== props.clip) handle.setClip(props.clip);
    handle.setReadonly(props.mode === 'readonly');
    // The key lives on the project; the transport bar may change it while the
    // editor stays mounted (keeping the undo stack intact).
    handle.setKey(props.timing.key ?? null);
    handle.setInstrument(props.instrument);
    handle.setRhythm(props.timing.rhythm ?? null);
    handle.setHarmony(props.harmony ?? null);
  }, [props.clip, props.mode, props.timing.key, props.timing.rhythm, props.instrument, props.harmony]);

  const transport = props.transport;
  useEffect(() => {
    const handle = board.current;
    if (!handle) return;
    handle.setTransport(transport ?? null);
  }, [transport?.tick, transport?.playing, transport?.canPlay]);

  useEffect(() => {
    const handle = board.current;
    if (!handle) return;
    handle.setTransport(transport ?? null);
  }, [transport]);

  return <div className="drawboard-host" ref={host} />;
}
