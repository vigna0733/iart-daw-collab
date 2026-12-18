import type { Clip, GridDivision, Note, TimeSignature } from "@iart/shared";
import {
  barUnit,
  beatUnit,
  createViewport,
  gridUnit,
  hitTestNote,
  isBlackKey,
  KEYBOARD_WIDTH,
  noteToRect,
  pitchName,
  pitchToY,
  scrollYForPitch,
  snapToGrid,
  tickToX,
  xToTick,
  yToPitch,
  zoomAt,
  scrollBy,
  type NoteRect,
  type PianoRollViewport
} from "./grid";
import {
  addNote,
  deleteNote,
  moveNote,
  resizeNote,
  setVelocity,
  updateNote,
  type EditContext
} from "./commands";
import { EditHistory } from "./undoStack";

export interface PianoRollOptions {
  clip: Clip;
  ppq: number;
  grid: GridDivision;
  timeSignature?: TimeSignature;
  readonly?: boolean;
  /** Called after a committed edit with the new, validated clip. */
  onChange?: (clip: Clip) => void;
  /**
   * Audio audition (E's `previewNote`). Fired when the keyboard lane is
   * played, when a note is grabbed, when a note is created, and whenever a
   * dragged note crosses into another pitch row.
   */
  onPreview?: (pitch: number, velocity: number) => void;
}

export interface PianoRollHandle {
  destroy(): void;
  setClip(clip: Clip): void;
  setReadonly(readonly: boolean): void;
  getClip(): Clip;
}

type DragMode = "none" | "move" | "resize" | "velocity";

interface DragState {
  mode: DragMode;
  noteId: string;
  pointerId: number;
  originX: number;
  originY: number;
  originStart: number;
  originDuration: number;
  originPitch: number;
  originVelocity: number;
}

const DEFAULT_VELOCITY = 100;
/** Fraction of the keyboard lane a black key covers, leaving the white cap. */
const BLACK_KEY_RATIO = 0.62;
const THEME = {
  canvasBg: "#191c24",
  blackRow: "#20242e",
  whiteRow: "#1b1e26",
  lineLight: "#2a2f3a",
  lineMedium: "#3b4252",
  lineStrong: "#545d70",
  note: "#4f8cff",
  noteHi: "#8fc0ff",
  noteSelected: "#ffd166",
  noteBorder: "#0b0d12",
  text: "#e6e8ee",
  muted: "#8b93a7",
  accent: "#8fc0ff",
  keyboardBg: "#101318",
  whiteKey: "#dfe4ee",
  whiteKeyActive: "#ffffff",
  blackKey: "#171a21",
  blackKeyActive: "#3d4a63",
  keyEdge: "#0b0d12",
  keySeparator: "#b4bccc",
  keyLabel: "#2b3240",
  keyLabelActive: "#0b0d12"
};

const STYLE_ID = "pianoroll-styles";

const CSS = `
.pr-root{display:flex;flex-direction:column;background:#12141a;color:${THEME.text};font:13px system-ui,sans-serif;height:100%;outline:none;}
.pr-toolbar{display:flex;align-items:center;gap:8px;padding:8px 10px;background:#171a22;border-bottom:1px solid #2a2f3a;}
.pr-toolbar button{background:#232838;color:${THEME.text};border:1px solid #3b4252;border-radius:6px;padding:4px 10px;cursor:pointer;font:inherit;}
.pr-toolbar button:hover:not(:disabled){background:#2c3346;}
.pr-toolbar button:disabled{opacity:.45;cursor:default;}
.pr-toolbar .pr-title{font-weight:600;margin-right:auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.pr-toolbar .pr-hint{color:${THEME.muted};font-size:12px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.pr-toolbar .pr-pitch{min-width:38px;padding:2px 6px;border-radius:5px;background:#232838;border:1px solid #3b4252;color:${THEME.accent};font-weight:600;font-variant-numeric:tabular-nums;text-align:center;}
.pr-toolbar .pr-pitch:empty{visibility:hidden;}
.pr-canvas{display:block;flex:1;width:100%;height:100%;min-height:240px;cursor:default;touch-action:none;}
.pr-root.pr-readonly .pr-canvas{cursor:not-allowed;}
.pr-root.pr-readonly .pr-toolbar .pr-hint::after{content:" · 只读";color:${THEME.accent};}
`;

function ensureStyles(): void {
  if (typeof document === "undefined" || document.getElementById(STYLE_ID)) {
    return;
  }
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = CSS;
  document.head.appendChild(style);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Velocity → a colour between the base note colour and the highlight colour. */
function velocityColor(velocity: number): string {
  const ratio = clamp(velocity / 127, 0, 1);
  return ratio > 0.66 ? THEME.noteHi : ratio > 0.33 ? THEME.note : "#3f6fc7";
}

/**
 * Mounts a native-TS piano roll editor into `container`.
 *
 * This is the D-group view layer: it owns rendering and pointer interaction,
 * while all note mutations go through `commands.ts` (which validates every
 * write with `validateNote`). Playback / transport is C's job; D only exposes
 * `onChange` and `onPreview`.
 */
export function mountPianoRoll(
  container: HTMLElement,
  options: PianoRollOptions
): PianoRollHandle {
  ensureStyles();

  let clip: Clip = options.clip;
  let readonly = options.readonly ?? false;
  let preview: Clip | null = null;
  let selectedId: string | null = null;
  let drag: DragState | null = null;
  /** Pitch row under the pointer / being edited, highlighted in the keyboard. */
  let keyPitch: number | null = null;
  /** Pointer drag along the keyboard lane (glissando audition). */
  let keyDrag: { pointerId: number; pitch: number } | null = null;
  /** Last auditioned pitch, so a drag only retriggers when the row changes. */
  let auditionedPitch: number | null = null;
  /** Set once the user scrolls/zooms; stops the automatic vertical centring. */
  let viewPinned = false;

  const history = new EditHistory<Clip>(clip);
  let viewport = createViewport({
    ppq: options.ppq,
    grid: options.grid,
    timeSignature: options.timeSignature
  });

  const root = document.createElement("div");
  root.className = "pr-root";
  root.tabIndex = 0;

  const toolbar = document.createElement("div");
  toolbar.className = "pr-toolbar";

  const title = document.createElement("span");
  title.className = "pr-title";
  title.textContent = clip.name || "Clip";

  const undoButton = document.createElement("button");
  undoButton.type = "button";
  undoButton.textContent = "撤销";
  const redoButton = document.createElement("button");
  redoButton.type = "button";
  redoButton.textContent = "重做";
  const zoomOut = document.createElement("button");
  zoomOut.type = "button";
  zoomOut.textContent = "－";
  const zoomIn = document.createElement("button");
  zoomIn.type = "button";
  zoomIn.textContent = "＋";
  const pitchReadout = document.createElement("span");
  pitchReadout.className = "pr-pitch";
  pitchReadout.title = "指针所在的音";
  const hint = document.createElement("span");
  hint.className = "pr-hint";
  hint.textContent = "琴键试听 · 拖动音符 · 右缘改长度 · Alt 改力度 · 右键删除";

  toolbar.append(
    title,
    pitchReadout,
    undoButton,
    redoButton,
    zoomOut,
    zoomIn,
    hint
  );

  const canvas = document.createElement("canvas");
  canvas.className = "pr-canvas";

  root.append(toolbar, canvas);
  container.appendChild(root);

  const context2d = canvas.getContext("2d");

  const editContext: EditContext = {
    ppq: viewport.ppq,
    grid: viewport.grid
  };

  function currentClip(): Clip {
    return preview ?? clip;
  }

  function localPoint(event: MouseEvent): { x: number; y: number } {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  /** Canvas x → grid x (the keyboard lane is not part of the note grid). */
  function gridX(x: number): number {
    return x - KEYBOARD_WIDTH;
  }

  /**
   * Auditions a pitch through `onPreview` (E's `previewNote`). Repeated calls
   * with the same pitch are ignored so a drag does not machine-gun the
   * instrument; `force` retriggers on a fresh gesture.
   */
  function audition(pitch: number, velocity: number, force = false): void {
    if (!force && pitch === auditionedPitch) {
      return;
    }
    auditionedPitch = pitch;
    options.onPreview?.(pitch, velocity);
  }

  function syncViewportSize(): void {
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(1, Math.floor(rect.width));
    const height = Math.max(1, Math.floor(rect.height));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    if (context2d) {
      context2d.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    // The viewport only describes the note grid; the keyboard lane is extra.
    viewport = {
      ...viewport,
      width: Math.max(1, width - KEYBOARD_WIDTH),
      height
    };
  }

  function render(): void {
    if (!context2d) {
      return;
    }
    const width = viewport.width;
    const height = viewport.height;
    const ctx = context2d;

    ctx.clearRect(0, 0, width + KEYBOARD_WIDTH, height);
    ctx.fillStyle = THEME.canvasBg;
    ctx.fillRect(0, 0, width + KEYBOARD_WIDTH, height);

    // The note grid is drawn in its own coordinate space; the keyboard lane
    // owns the left edge and must not scroll horizontally with the grid.
    ctx.save();
    ctx.translate(KEYBOARD_WIDTH, 0);

    // Pitch rows (top = highest pitch).
    const topPitch = viewport.highPitch;
    const bottomPitch = viewport.lowPitch;
    for (let pitch = topPitch; pitch >= bottomPitch; pitch -= 1) {
      const y = pitchToY(pitch, viewport);
      if (y + viewport.pxPerPitch < 0 || y > height) {
        continue;
      }
      ctx.fillStyle = isBlackKey(pitch) ? THEME.blackRow : THEME.whiteRow;
      ctx.fillRect(0, y, width, viewport.pxPerPitch);
      ctx.strokeStyle = THEME.lineLight;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, y + viewport.pxPerPitch);
      ctx.lineTo(width, y + viewport.pxPerPitch);
      ctx.stroke();
    }

    // Vertical grid lines: bars strong, beats medium, subdivisions faint.
    const unit = gridUnit(viewport);
    const bar = barUnit(viewport);
    const beat = beatUnit(viewport);
    const firstTick = Math.floor(viewport.scrollTick / unit) * unit;
    const lastTick = xToTick(width, viewport);
    for (let tick = firstTick; tick <= lastTick; tick += unit) {
      const x = Math.round(tickToX(tick, viewport)) + 0.5;
      ctx.strokeStyle =
        tick % bar === 0
          ? THEME.lineStrong
          : tick % beat === 0
            ? THEME.lineMedium
            : THEME.lineLight;
      ctx.lineWidth = tick % bar === 0 ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }

    // Notes.
    const visible = currentClip();
    for (const note of visible.notes) {
      const rect = noteToRect(note, viewport);
      if (rect.x + rect.w < 0 || rect.x > width || rect.y + rect.h < 0 || rect.y > height) {
        continue;
      }
      drawNote(ctx, note, rect, note.id === selectedId);
    }

    ctx.restore();
    drawKeyboard(ctx);
    pitchReadout.textContent = keyPitch === null ? "" : pitchName(keyPitch);
  }

  /**
   * Draws the labelled piano keyboard pinned to the left edge. Every pitch row
   * gets a white key cap; black keys are painted inset on top, and C rows carry
   * their octave label so the pitch under the pointer is always readable.
   */
  function drawKeyboard(ctx: CanvasRenderingContext2D): void {
    const height = viewport.height;
    const keyHeight = viewport.pxPerPitch;

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, KEYBOARD_WIDTH, height);
    ctx.clip();
    ctx.fillStyle = THEME.keyboardBg;
    ctx.fillRect(0, 0, KEYBOARD_WIDTH, height);

    for (let pitch = viewport.highPitch; pitch >= viewport.lowPitch; pitch -= 1) {
      const y = pitchToY(pitch, viewport);
      if (y + keyHeight < 0 || y > height) {
        continue;
      }
      const active = pitch === keyPitch;

      ctx.fillStyle = active ? THEME.whiteKeyActive : THEME.whiteKey;
      ctx.fillRect(0, y, KEYBOARD_WIDTH, keyHeight);

      if (isBlackKey(pitch)) {
        const rect: NoteRect = {
          x: 0,
          y: y + 0.5,
          w: KEYBOARD_WIDTH * BLACK_KEY_RATIO,
          h: Math.max(1, keyHeight - 1)
        };
        ctx.beginPath();
        drawRoundedRect(ctx, rect, Math.min(3, keyHeight / 3));
        ctx.fillStyle = active ? THEME.blackKeyActive : THEME.blackKey;
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = active ? THEME.accent : THEME.keyEdge;
        ctx.stroke();
      }

      if (keyHeight >= 6) {
        ctx.strokeStyle = active ? THEME.accent : THEME.keySeparator;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, y + keyHeight - 0.5);
        ctx.lineTo(KEYBOARD_WIDTH, y + keyHeight - 0.5);
        ctx.stroke();
      }

      if (pitch % 12 === 0 && keyHeight >= 9) {
        ctx.fillStyle = active ? THEME.keyLabelActive : THEME.keyLabel;
        ctx.font = "600 10px system-ui, sans-serif";
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";
        ctx.fillText(pitchName(pitch), KEYBOARD_WIDTH - 6, y + keyHeight / 2 + 0.5);
      }
    }

    ctx.fillStyle = THEME.keyEdge;
    ctx.fillRect(KEYBOARD_WIDTH - 1, 0, 1, height);
    ctx.restore();
    ctx.textAlign = "start";
    ctx.textBaseline = "alphabetic";
  }

  function drawNote(
    ctx: CanvasRenderingContext2D,
    note: Note,
    rect: NoteRect,
    selected: boolean
  ): void {
    ctx.beginPath();
    const radius = Math.min(4, rect.h / 2);
    drawRoundedRect(ctx, rect, radius);
    ctx.fillStyle = selected ? THEME.noteSelected : velocityColor(note.velocity);
    ctx.fill();
    ctx.lineWidth = selected ? 2 : 1;
    ctx.strokeStyle = THEME.noteBorder;
    ctx.stroke();
    ctx.closePath();
  }

  function drawRoundedRect(
    ctx: CanvasRenderingContext2D,
    rect: NoteRect,
    radius: number
  ): void {
    const { x, y, w, h } = rect;
    const r = Math.min(radius, w / 2, h / 2);
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
  }

  function notifyChange(): void {
    options.onChange?.(clip);
  }

  /** Pushes a validated clip into history and notifies listeners. */
  function commit(next: Clip): void {
    history.push(next);
    clip = next;
    preview = null;
    title.textContent = clip.name || "Clip";
    render();
    notifyChange();
  }

  function beginDrag(hit: ReturnType<typeof hitTestNote>, event: PointerEvent): DragState | null {
    if (!hit) {
      return null;
    }
    const point = localPoint(event);
    return {
      mode: hit.edge === "resize" ? "resize" : "move",
      noteId: hit.note.id,
      pointerId: event.pointerId,
      originX: point.x,
      originY: point.y,
      originStart: hit.note.start,
      originDuration: hit.note.duration,
      originPitch: hit.note.pitch,
      originVelocity: hit.note.velocity
    };
  }

  function onPointerDown(event: PointerEvent): void {
    if (event.button !== 0) {
      return;
    }
    root.focus();
    const point = localPoint(event);

    // The keyboard lane auditions notes; it never edits the clip.
    if (point.x < KEYBOARD_WIDTH) {
      const pitch = yToPitch(point.y, viewport);
      keyPitch = pitch;
      keyDrag = { pointerId: event.pointerId, pitch };
      auditionedPitch = null;
      audition(pitch, DEFAULT_VELOCITY, true);
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch {
        // Synthetic pointers and some embedded browsers have no active capture.
      }
      render();
      return;
    }

    const clipped = currentClip();
    const hit = hitTestNote(
      clipped.notes,
      gridX(point.x),
      point.y,
      viewport
    );

    if (readonly) {
      if (hit) {
        keyPitch = hit.note.pitch;
        auditionedPitch = null;
        audition(hit.note.pitch, hit.note.velocity, true);
        render();
      }
      return;
    }

    if (hit) {
      selectedId = hit.note.id;
      keyPitch = hit.note.pitch;
      auditionedPitch = null;
      audition(hit.note.pitch, hit.note.velocity, true);
      if (event.altKey) {
        const state = beginDrag(hit, event);
        if (state) {
          drag = { ...state, mode: "velocity" };
        }
      } else {
        drag = beginDrag(hit, event);
      }
      if (drag) {
        try {
          canvas.setPointerCapture(event.pointerId);
        } catch {
          // Synthetic pointers and some embedded browsers have no active capture.
        }
        render();
      }
      return;
    }

    // Empty area: create a one-grid-unit note, then let the drag resize it.
    const start = snapToGrid(xToTick(gridX(point.x), viewport), viewport, "floor");
    const pitch = yToPitch(point.y, viewport);
    const result = addNote(
      clip,
      {
        pitch,
        start,
        duration: gridUnit(viewport),
        velocity: DEFAULT_VELOCITY
      },
      editContext
    );
    if (!result.ok) {
      return;
    }
    commit(result.clip);
    const created = result.clip.notes[result.clip.notes.length - 1];
    if (!created) {
      return;
    }
    selectedId = created.id;
    keyPitch = created.pitch;
    auditionedPitch = null;
    audition(created.pitch, created.velocity, true);
    drag = {
      mode: "resize",
      noteId: created.id,
      pointerId: event.pointerId,
      originX: point.x,
      originY: point.y,
      originStart: created.start,
      originDuration: created.duration,
      originPitch: created.pitch,
      originVelocity: created.velocity
    };
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic pointers and some embedded browsers have no active capture.
    }
    render();
  }

  function onPointerMove(event: PointerEvent): void {
    const point = localPoint(event);

    // Dragging along the keyboard glissandos: audition every new key.
    if (keyDrag) {
      if (event.pointerId !== keyDrag.pointerId) {
        return;
      }
      const pitch = yToPitch(point.y, viewport);
      if (pitch !== keyDrag.pitch) {
        keyDrag = { ...keyDrag, pitch };
        keyPitch = pitch;
        audition(pitch, DEFAULT_VELOCITY);
        render();
      }
      return;
    }

    if (!drag) {
      // Hover feedback: highlight the key row under the pointer.
      const pitch = yToPitch(point.y, viewport);
      if (pitch !== keyPitch) {
        keyPitch = pitch;
        render();
      }
      return;
    }
    if (readonly || drag.pointerId !== event.pointerId) {
      return;
    }

    const deltaTick = (point.x - drag.originX) / viewport.pxPerTick;
    const base = clip;

    if (drag.mode === "move") {
      const start = snapToGrid(drag.originStart + deltaTick, viewport, "nearest");
      const pitch = yToPitch(point.y, viewport);
      const result = updateNote(base, drag.noteId, { start, pitch }, editContext);
      if (result.ok) {
        preview = result.clip;
      }
      // Moving across rows plays the destination pitch, like dragging a note
      // in a hardware sequencer.
      keyPitch = pitch;
      audition(pitch, drag.originVelocity);
    } else if (drag.mode === "resize") {
      const minDuration = gridUnit(viewport);
      const duration = Math.max(
        minDuration,
        snapToGrid(drag.originDuration + deltaTick, viewport, "nearest")
      );
      const result = resizeNote(base, drag.noteId, duration, editContext);
      if (result.ok) {
        preview = result.clip;
      }
    } else if (drag.mode === "velocity") {
      const velocity = clamp(
        Math.round(drag.originVelocity + (drag.originY - point.y) * 1.2),
        0,
        127
      );
      const result = setVelocity(base, drag.noteId, velocity, editContext);
      if (result.ok) {
        preview = result.clip;
      }
    }

    render();
  }

  function endDrag(): void {
    if (!drag) {
      return;
    }
    const hadPreview = preview !== null && preview !== clip;
    if (hadPreview && preview) {
      const next = preview;
      preview = null;
      commit(next);
    } else {
      preview = null;
      render();
    }
    drag = null;
  }

  function onPointerUp(event: PointerEvent): void {
    if (keyDrag && keyDrag.pointerId === event.pointerId) {
      keyDrag = null;
    }
    if (drag && drag.pointerId === event.pointerId) {
      endDrag();
    }
  }

  function onPointerLeave(): void {
    if (drag || keyDrag) {
      return;
    }
    if (keyPitch !== null) {
      keyPitch = null;
      render();
    }
  }

  function onWheel(event: WheelEvent): void {
    event.preventDefault();
    viewPinned = true;
    const point = localPoint(event);
    const x = Math.min(viewport.width, Math.max(0, gridX(point.x)));
    if (event.ctrlKey || event.metaKey) {
      const factor = event.deltaY < 0 ? 1.12 : 1 / 1.12;
      viewport = zoomAt(viewport, factor, x);
    } else if (event.shiftKey) {
      viewport = scrollBy(viewport, 0, event.deltaY);
    } else {
      viewport = scrollBy(viewport, event.deltaY !== 0 ? event.deltaY : event.deltaX, 0);
    }
    render();
  }

  function onContextMenu(event: MouseEvent): void {
    if (readonly) {
      return;
    }
    const point = localPoint(event);
    if (point.x < KEYBOARD_WIDTH) {
      return;
    }
    const hit = hitTestNote(currentClip().notes, gridX(point.x), point.y, viewport);
    if (!hit) {
      return;
    }
    event.preventDefault();
    if (selectedId === hit.note.id) {
      selectedId = null;
    }
    commit(deleteNote(clip, hit.note.id));
  }

  function onKeyDown(event: KeyboardEvent): void {
    const mod = event.ctrlKey || event.metaKey;
    if (mod && event.key.toLowerCase() === "z") {
      event.preventDefault();
      const next = event.shiftKey ? history.redo() : history.undo();
      if (next) {
        preview = null;
        clip = next;
        selectedId = null;
        render();
        notifyChange();
      }
      return;
    }
    if (readonly) {
      return;
    }
    if ((event.key === "Delete" || event.key === "Backspace") && selectedId) {
      event.preventDefault();
      commit(deleteNote(clip, selectedId));
      selectedId = null;
      return;
    }
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      // Nudge the selected note by one grid unit.
      const direction = event.key === "ArrowLeft" ? -1 : 1;
      const note = currentClip().notes.find((item) => item.id === selectedId);
      if (!note) {
        return;
      }
      event.preventDefault();
      const start = clamp(note.start + direction * gridUnit(viewport), 0, Infinity);
      const result = moveNote(clip, note.id, start, editContext);
      if (result.ok) {
        commit(result.clip);
      }
    }
  }

  function zoom(factor: number): void {
    viewPinned = true;
    viewport = zoomAt(viewport, factor, viewport.width / 2);
    render();
  }

  undoButton.addEventListener("click", () => {
    const next = history.undo();
    if (next) {
      preview = null;
      clip = next;
      selectedId = null;
      render();
      notifyChange();
    }
  });
  redoButton.addEventListener("click", () => {
    const next = history.redo();
    if (next) {
      preview = null;
      clip = next;
      selectedId = null;
      render();
      notifyChange();
    }
  });
  zoomIn.addEventListener("click", () => zoom(1.25));
  zoomOut.addEventListener("click", () => zoom(1 / 1.25));

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerUp);
  canvas.addEventListener("pointerleave", onPointerLeave);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("contextmenu", onContextMenu);
  root.addEventListener("keydown", onKeyDown);

  let resizeFrame: number | null = null;

  /**
   * The default pitch range spans five octaves, taller than the editor panel.
   * Until the user scrolls, keep the clip's notes in the middle instead of
   * staring at the top of the range with an empty grid.
   */
  function centerView(): void {
    if (viewPinned || viewport.height < 48) {
      return;
    }
    const notes = clip.notes;
    if (notes.length === 0) {
      return;
    }
    const lowest = Math.min(...notes.map((note) => note.pitch));
    const highest = Math.max(...notes.map((note) => note.pitch));
    viewport = {
      ...viewport,
      scrollY: scrollYForPitch(viewport, (lowest + highest) / 2)
    };
  }

  const resizeObserver =
    typeof ResizeObserver === "undefined"
      ? null
      : new ResizeObserver(() => {
          if (resizeFrame !== null) {
            return;
          }
          // ResizeObserver callbacks that mutate the canvas can otherwise
          // report "loop completed with undelivered notifications".
          resizeFrame = requestAnimationFrame(() => {
            resizeFrame = null;
            syncViewportSize();
            centerView();
            render();
          });
        });
  resizeObserver?.observe(canvas);

  syncViewportSize();
  centerView();
  render();

  return {
    destroy() {
      resizeObserver?.disconnect();
      if (resizeFrame !== null) {
        cancelAnimationFrame(resizeFrame);
        resizeFrame = null;
      }
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerUp);
      canvas.removeEventListener("pointerleave", onPointerLeave);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("contextmenu", onContextMenu);
      root.removeEventListener("keydown", onKeyDown);
      root.remove();
      if (typeof document !== "undefined" && document.body.contains(container)) {
        // container is intentionally left in place; the caller owns it.
      }
    },
    setClip(next: Clip) {
      history.reset(next);
      clip = next;
      preview = null;
      selectedId = null;
      keyPitch = null;
      auditionedPitch = null;
      viewPinned = false;
      title.textContent = clip.name || "Clip";
      centerView();
      render();
    },
    setReadonly(value: boolean) {
      readonly = value;
      root.classList.toggle("pr-readonly", readonly);
      render();
    },
    getClip() {
      return clip;
    }
  };
}
