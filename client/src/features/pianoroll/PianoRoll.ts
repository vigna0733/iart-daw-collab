import type { Clip, GridDivision, Note, TimeSignature } from "@iart/shared";
import {
  barUnit,
  beatUnit,
  createViewport,
  gridUnit,
  hitTestNote,
  isBlackKey,
  noteToRect,
  pitchToY,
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
  /** Called when a note is inspected / previewed (e.g. audio audition). */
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
  accent: "#8fc0ff"
};

const STYLE_ID = "pianoroll-styles";

const CSS = `
.pr-root{display:flex;flex-direction:column;background:#12141a;color:${THEME.text};font:13px system-ui,sans-serif;height:100%;outline:none;}
.pr-toolbar{display:flex;align-items:center;gap:8px;padding:8px 10px;background:#171a22;border-bottom:1px solid #2a2f3a;}
.pr-toolbar button{background:#232838;color:${THEME.text};border:1px solid #3b4252;border-radius:6px;padding:4px 10px;cursor:pointer;font:inherit;}
.pr-toolbar button:hover:not(:disabled){background:#2c3346;}
.pr-toolbar button:disabled{opacity:.45;cursor:default;}
.pr-toolbar .pr-title{font-weight:600;margin-right:auto;}
.pr-toolbar .pr-hint{color:${THEME.muted};font-size:12px;}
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
  const hint = document.createElement("span");
  hint.className = "pr-hint";
  hint.textContent = "拖动音符 · 右缘改长度 · Alt 拖动改力度 · 右键删除 · Ctrl+滚轮缩放";

  toolbar.append(title, undoButton, redoButton, zoomOut, zoomIn, hint);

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
    viewport = { ...viewport, width, height };
  }

  function render(): void {
    if (!context2d) {
      return;
    }
    const width = viewport.width;
    const height = viewport.height;
    const ctx = context2d;

    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = THEME.canvasBg;
    ctx.fillRect(0, 0, width, height);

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
    const clipped = currentClip();
    const hit = hitTestNote(clipped.notes, point.x, point.y, viewport);

    if (readonly) {
      if (hit) {
        options.onPreview?.(hit.note.pitch, hit.note.velocity);
      }
      return;
    }

    if (hit) {
      selectedId = hit.note.id;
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
    const start = snapToGrid(xToTick(point.x, viewport), viewport, "floor");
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
    if (!drag || readonly || drag.pointerId !== event.pointerId) {
      return;
    }
    const point = localPoint(event);
    const deltaTick = (point.x - drag.originX) / viewport.pxPerTick;
    const base = clip;

    if (drag.mode === "move") {
      const start = snapToGrid(drag.originStart + deltaTick, viewport, "nearest");
      const pitch = yToPitch(point.y, viewport);
      const result = updateNote(base, drag.noteId, { start, pitch }, editContext);
      if (result.ok) {
        preview = result.clip;
      }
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
    if (drag && drag.pointerId === event.pointerId) {
      endDrag();
    }
  }

  function onWheel(event: WheelEvent): void {
    event.preventDefault();
    const point = localPoint(event);
    if (event.ctrlKey || event.metaKey) {
      const factor = event.deltaY < 0 ? 1.12 : 1 / 1.12;
      viewport = zoomAt(viewport, factor, point.x);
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
    const hit = hitTestNote(currentClip().notes, point.x, point.y, viewport);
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
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("contextmenu", onContextMenu);
  root.addEventListener("keydown", onKeyDown);

  let resizeFrame: number | null = null;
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
            render();
          });
        });
  resizeObserver?.observe(canvas);

  syncViewportSize();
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
      title.textContent = clip.name || "Clip";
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
