import {
  SEQUENCER_OCTAVES,
  SEQUENCER_STEPS,
  applySequencerDraw,
  currentJamRoot,
  midiToNoteName,
  sequencerDegreeLabel,
  sequencerScaleNotes
} from "@iart/shared";
import type {
  SequencerDrawPoint,
  SequencerMelodicTrackId,
  SequencerState,
  SequencerStep
} from "@iart/shared";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";

export interface StepPianoRollProps {
  track: SequencerMelodicTrackId;
  state: SequencerState;
  steps: readonly SequencerStep[];
  /** Playhead column (0–15) or -1 when stopped. */
  currentStep: number;
  /** True only for the member who holds the lane's seat. */
  controlling: boolean;
  /** Called once per committed click or freehand stroke. */
  onChange(nextSteps: SequencerStep[]): void;
  /** Lane label (e.g. `laneLabel(track)`) used inside aria labels. */
  label: string;
}

/** Pointer travel (px) before a press turns from a click into a freehand stroke. */
const DRAG_THRESHOLD_PX = 4;

interface DrawStroke {
  pointerId: number;
  points: SequencerDrawPoint[];
  startStep: number;
  startMidi: number;
  startX: number;
  startY: number;
  moved: boolean;
  previewed: boolean;
}

interface RollRow {
  midi: number;
  degree: string;
  noteName: string;
  inMode: boolean;
  isTonic: boolean;
}

interface RollCellPoint {
  step: number;
  midi: number;
}

function stepsEqual(a: readonly SequencerStep[], b: readonly SequencerStep[]): boolean {
  if (a.length !== b.length) return false;
  for (let index = 0; index < a.length; index += 1) {
    const left = a[index];
    const right = b[index];
    if (!left || !right) return false;
    if (left.active !== right.active || left.vel !== right.vel) return false;
    if (left.notes.length !== right.notes.length) return false;
    for (let note = 0; note < left.notes.length; note += 1) {
      if (left.notes[note] !== right.notes[note]) return false;
    }
  }
  return true;
}

/**
 * Resolve the roll cell under a viewport point. The grid keeps pointer capture
 * while drawing, so `document.elementFromPoint` is what tells us which cell the
 * stroke is over. Cells from other lanes are ignored.
 */
function cellAtPoint(
  clientX: number,
  clientY: number,
  grid: HTMLElement | null
): RollCellPoint | null {
  if (!grid) return null;
  const element = document.elementFromPoint(clientX, clientY);
  if (!(element instanceof Element)) return null;
  const cell = element.closest<HTMLElement>("[data-step][data-midi]");
  if (!cell || !grid.contains(cell)) return null;
  const step = Number(cell.dataset.step);
  const midi = Number(cell.dataset.midi);
  if (!Number.isInteger(step) || step < 0 || step >= SEQUENCER_STEPS) return null;
  if (!Number.isInteger(midi)) return null;
  return { step, midi };
}

/**
 * v3.1 step piano roll (melodic lanes): a mode-constrained grid of 16 step
 * columns × allowed note rows. Clicking a cell toggles/writes the step note
 * (chords store the root → triad); dragging across cells paints a freehand
 * stroke that is interpolated and thinned by the lane's Density stride via
 * `applySequencerDraw`. Read-only lanes still render the full pattern, chord
 * tones and playhead.
 */
export function StepPianoRoll({
  track,
  state,
  steps,
  currentStep,
  controlling,
  onChange,
  label
}: StepPianoRollProps) {
  const isChord = track === "chords";
  const rootPc = currentJamRoot(state);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const strokeRef = useRef<DrawStroke | null>(null);
  const [previewSteps, setPreviewSteps] = useState<SequencerStep[] | null>(null);

  // Allowed note rows: the lane's mode-constrained octave pool, plus every
  // active pitch already stored on the lane. Seated lanes keep their notes when
  // the host changes key/scale or harmonic drift moves the root, so stored
  // pitches must never vanish from the grid; they are marked `inMode: false`.
  const rows = useMemo<RollRow[]>(() => {
    const pool = sequencerScaleNotes(rootPc, state.scale, SEQUENCER_OCTAVES[track]);
    const allowed = new Set(pool);
    const pitches = new Set(pool);
    for (const step of steps) {
      if (!step.active) continue;
      for (const note of step.notes) pitches.add(note);
    }
    return [...pitches]
      .sort((a, b) => b - a)
      .map((midi) => {
        const degree = sequencerDegreeLabel(rootPc, state.scale, midi);
        return {
          midi,
          degree,
          noteName: midiToNoteName(midi),
          inMode: allowed.has(midi),
          isTonic: degree.startsWith("1[")
        };
      });
  }, [rootPc, state.scale, track, steps]);

  // A stale preview is dropped when the lane changes underneath us (e.g. a
  // room broadcast rolled back an optimistic edit) while no stroke is active,
  // or when the seat is lost mid-stroke.
  useEffect(() => {
    if (!controlling) {
      strokeRef.current = null;
      if (previewSteps !== null) setPreviewSteps(null);
      return;
    }
    if (strokeRef.current === null && previewSteps !== null) setPreviewSteps(null);
  }, [controlling, steps, previewSteps]);

  const displaySteps = previewSteps ?? steps;
  const dragging = previewSteps !== null;

  function commit(next: SequencerStep[]): void {
    if (!stepsEqual(next, steps)) onChange(next);
  }

  function toggleCell(stepIndex: number, midi: number): void {
    if (!controlling) return;
    commit(applySequencerDraw(track, state, steps, [{ step: stepIndex, midi }], { toggle: true }));
  }

  function handleCellPointerDown(
    event: ReactPointerEvent<HTMLButtonElement>,
    stepIndex: number,
    midi: number
  ): void {
    if (!controlling || strokeRef.current !== null) return;
    if (event.isPrimary === false) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const grid = gridRef.current;
    if (!grid) return;
    try {
      grid.setPointerCapture(event.pointerId);
    } catch {
      /* Pointer capture is best effort; taps still bubble to the grid. */
    }
    strokeRef.current = {
      pointerId: event.pointerId,
      points: [{ step: stepIndex, midi }],
      startStep: stepIndex,
      startMidi: midi,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
      previewed: false
    };
  }

  function handleGridPointerMove(event: ReactPointerEvent<HTMLDivElement>): void {
    const stroke = strokeRef.current;
    if (!stroke || stroke.pointerId !== event.pointerId) return;
    if (
      !stroke.moved &&
      Math.hypot(event.clientX - stroke.startX, event.clientY - stroke.startY) > DRAG_THRESHOLD_PX
    ) {
      stroke.moved = true;
    }
    let pointsChanged = false;
    const cell = cellAtPoint(event.clientX, event.clientY, gridRef.current);
    if (cell) {
      const last = stroke.points[stroke.points.length - 1];
      if (!last) {
        stroke.points.push({ step: cell.step, midi: cell.midi });
        stroke.moved = true;
        pointsChanged = true;
      } else if (last.step === cell.step) {
        // Vertical movement inside the same column updates that column's pitch.
        if (last.midi !== cell.midi) {
          last.midi = cell.midi;
          stroke.moved = true;
          pointsChanged = true;
        }
      } else {
        // A new column: append; applySequencerDraw interpolates the gap.
        stroke.points.push({ step: cell.step, midi: cell.midi });
        stroke.moved = true;
        pointsChanged = true;
      }
    }
    if (!stroke.moved) return;
    if (!stroke.previewed || pointsChanged) {
      stroke.previewed = true;
      setPreviewSteps(applySequencerDraw(track, state, steps, stroke.points));
    }
  }

  function finishStroke(event: ReactPointerEvent<HTMLDivElement>, cancelled: boolean): void {
    const stroke = strokeRef.current;
    if (!stroke || stroke.pointerId !== event.pointerId) return;
    strokeRef.current = null;
    setPreviewSteps(null);
    const grid = gridRef.current;
    if (grid) {
      try {
        if (grid.hasPointerCapture(event.pointerId)) grid.releasePointerCapture(event.pointerId);
      } catch {
        /* The pointer may already be gone. */
      }
    }
    if (cancelled || !controlling) return;
    const next = stroke.moved
      ? applySequencerDraw(track, state, steps, stroke.points)
      : applySequencerDraw(track, state, steps, [{ step: stroke.startStep, midi: stroke.startMidi }], {
          toggle: true
        });
    commit(next);
  }

  function handleLostCapture(event: ReactPointerEvent<HTMLDivElement>): void {
    const stroke = strokeRef.current;
    if (!stroke || stroke.pointerId !== event.pointerId) return;
    // Capture was lost without a pointerup (alt-tab, element removal, …): abort.
    strokeRef.current = null;
    setPreviewSteps(null);
  }

  return (
    <div
      className={`jam-roll${controlling ? " is-controlling" : " is-readonly"}${dragging ? " is-dragging" : ""}`}
      data-jam-roll=""
      data-track={track}
    >
      <div
        ref={gridRef}
        className="jam-roll-grid"
        role="group"
        aria-label={`${label} 钢琴卷帘：16 步 × ${rows.length} 个音高`}
        onPointerMove={controlling ? handleGridPointerMove : undefined}
        onPointerUp={controlling ? (event) => finishStroke(event, false) : undefined}
        onPointerCancel={controlling ? (event) => finishStroke(event, true) : undefined}
        onLostPointerCapture={controlling ? handleLostCapture : undefined}
        onContextMenu={controlling ? (event) => event.preventDefault() : undefined}
      >
        <div className="jam-roll-corner" aria-hidden="true">
          音 / 步
        </div>
        {displaySteps.map((step, stepIndex) => {
          const isCurrent = currentStep === stepIndex;
          const root = step.active ? step.notes[0] : undefined;
          const noteText = root !== undefined ? sequencerDegreeLabel(rootPc, state.scale, root) : "·";
          const noteName = root !== undefined ? midiToNoteName(root) : "";
          return (
            <Fragment key={`head-${stepIndex}`}>
              {stepIndex > 0 && stepIndex % 4 === 0 ? (
                <span className="jam-roll-gap" aria-hidden="true" />
              ) : null}
              <div
                className={`jam-roll-headcell${root !== undefined ? " is-active" : ""}${isCurrent ? " is-current" : ""}`}
                aria-hidden="true"
                title={
                  root !== undefined
                    ? `第 ${stepIndex + 1} 步 · ${isChord ? "和弦根音" : "音符"} ${noteName}（${noteText}）`
                    : `第 ${stepIndex + 1} 步 · 空`
                }
              >
                <span className="jam-roll-stepnum">{stepIndex + 1}</span>
                <span className="jam-roll-headnote">{noteText}</span>
              </div>
            </Fragment>
          );
        })}

        {rows.map((row) => (
          <Fragment key={`row-${row.midi}`}>
            <div
              className={`jam-roll-rowlabel${row.isTonic ? " is-tonic" : ""}${row.inMode ? "" : " is-out-of-mode"}`}
              aria-hidden="true"
              title={
                row.inMode
                  ? row.noteName
                  : `${row.noteName} · 不在当前调式内，点击将吸附到最近调式音`
              }
            >
              {row.degree}
            </div>
            {displaySteps.map((step, stepIndex) => {
              const isCurrent = currentStep === stepIndex;
              const isRoot = step.active && step.notes[0] === row.midi;
              const isChordTone =
                isChord && step.active && !isRoot && step.notes.slice(1).includes(row.midi);
              const cellClass = `jam-roll-cell${isRoot ? " is-root" : ""}${isChordTone ? " is-chord-tone" : ""}${isCurrent ? " is-current" : ""}${row.inMode ? "" : " is-out-of-mode"}`;
              const stateParts: string[] = [];
              if (isRoot) stateParts.push(isChord ? "当前和弦根音" : "当前音符");
              else if (isChordTone) stateParts.push("和弦音");
              if (isCurrent) stateParts.push("播放中");
              if (!row.inMode) stateParts.push("不在当前调式内，点击将吸附到最近调式音");
              const baseTitle = [
                `第 ${stepIndex + 1} 步`,
                `${row.noteName}（${row.degree}）`,
                ...stateParts
              ].join(" · ");
              const actionLabel = isChord
                ? `设为和弦根音 ${row.noteName} (${row.degree})`
                : `设为 ${row.noteName} (${row.degree})`;
              const ariaLabel = `${label} 第 ${stepIndex + 1} 步：${actionLabel}`;
              const gestureHint = isChord
                ? "点按选和弦根音 · 按住拖动写和弦进行"
                : "点按落音 · 按住拖动绘制";
              const title = controlling
                ? `${baseTitle} · ${isRoot ? "再点取消 · " : ""}${gestureHint}`
                : baseTitle;
              let readText: string | undefined;
              if (isRoot) {
                readText = isChord
                  ? `${label} 第 ${stepIndex + 1} 步：和弦 ${step.notes
                      .map((note) => midiToNoteName(note))
                      .join(" + ")}，根音 ${row.noteName}（${row.degree}）`
                  : `${label} 第 ${stepIndex + 1} 步：音符 ${row.noteName}（${row.degree}）`;
              } else if (isChordTone) {
                readText = `${label} 第 ${stepIndex + 1} 步：和弦音 ${row.noteName}（${row.degree}）`;
              }
              const readLabel =
                readText === undefined ? undefined : isCurrent ? `${readText}，播放中` : readText;
              const marked = isRoot || isChordTone;
              return (
                <Fragment key={`cell-${row.midi}-${stepIndex}`}>
                  {stepIndex > 0 && stepIndex % 4 === 0 ? (
                    <span className="jam-roll-gap" aria-hidden="true" />
                  ) : null}
                  {controlling ? (
                    <button
                      type="button"
                      className={cellClass}
                      data-step={stepIndex}
                      data-midi={row.midi}
                      aria-label={ariaLabel}
                      title={title}
                      onPointerDown={(event) => handleCellPointerDown(event, stepIndex, row.midi)}
                      onClick={(event) => {
                        // Pointer clicks are committed by the pointer handlers;
                        // only keyboard / assistive activation lands here.
                        if (event.detail !== 0) return;
                        toggleCell(stepIndex, row.midi);
                      }}
                    />
                  ) : (
                    <div
                      className={cellClass}
                      title={title}
                      role={marked ? "img" : undefined}
                      aria-label={marked ? readLabel : undefined}
                      aria-hidden={marked ? undefined : true}
                    />
                  )}
                </Fragment>
              );
            })}
          </Fragment>
        ))}
      </div>
    </div>
  );
}
