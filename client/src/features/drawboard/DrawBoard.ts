import type { Clip, GridDivision, TimeSignature } from "@iart/shared";
import type { TrackColor } from "../arrangement/contracts";
import { deleteNote } from "../pianoroll/commands";
import { EditHistory } from "../pianoroll/undoStack";
import {
  barUnit,
  beatUnit,
  createViewport,
  gridUnit,
  hitTestNote,
  isBlackKey,
  noteToRect,
  pitchName,
  pitchToY,
  scrollBy,
  scrollYForPitch,
  tickToX,
  xToTick,
  yToPitch,
  zoomAt,
  type NoteRect,
  type PianoRollViewport
} from "../pianoroll/grid";
import {
  applyStroke,
  cellsFromStroke,
  FIXED_VELOCITY,
  keyLabel,
  mergeRuns,
  scalePitchSet,
  snapToScale,
  strokeSpeed,
  velocityForStroke,
  type Cell,
  type DrawTool,
  type MusicalKey,
  type StrokePoint
} from "./path";
import { drawTheme, type DrawTheme } from "./theme";

/**
 * v2 draw board: an imperative canvas editor where a stroke **is** the music.
 *
 * Same contract as the piano roll (`client/src/features/drawboard/DrawBoard` is
 * mounted by `DrawBoardView`, which implements `PianoRollProps`):
 * - every write goes through `applyStroke` → `validateClip`;
 * - one pointer gesture = one undo step = one `onChange` on pointer up;
 * - `onPreview` is throttled to 50 ms per pitch so drawing does not machine-gun
 *   the instrument;
 * - `destroy()` releases every listener, observer and animation frame.
 *
 * Pixel → tick/pitch conversion is delegated to `features/pianoroll/grid.ts`;
 * this file intentionally contains no zoom or scroll mathematics of its own.
 */

export interface DrawBoardOptions {
  clip: Clip;
  ppq: number;
  grid: GridDivision;
  timeSignature?: TimeSignature;
  readonly?: boolean;
  /** Track colour; the canvas never picks an instrument (FR-10). */
  color?: TrackColor;
  onChange?: (clip: Clip) => void;
  onPreview?: (pitch: number, velocity: number) => void;
  /** Project key (from `Project.key`); new notes snap into it when present. */
  key?: MusicalKey | null;
}

export interface DrawBoardHandle {
  destroy(): void;
  setClip(clip: Clip): void;
  setReadonly(readonly: boolean): void;
  getClip(): Clip;
  setTool(tool: DrawTool): void;
  getTool(): DrawTool;
  /** Project key changed elsewhere (transport bar). */
  setKey(key: MusicalKey | null): void;
}

const STYLE_ID = "drawboard-styles";

const CSS = `
.db-root{display:flex;flex-direction:column;background:#151821;color:#e7e9ef;font:13px system-ui,-apple-system,"Segoe UI",sans-serif;height:100%;outline:none;}
.db-toolbar{display:flex;align-items:center;flex-wrap:wrap;gap:6px;padding:7px 10px;background:#171b24;border-bottom:1px solid #2a3140;}
.db-title{font-weight:600;margin-right:6px;max-width:38%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.db-group{display:flex;align-items:center;gap:4px;padding:2px;border:1px solid #2c3444;border-radius:8px;background:#121620;}
.db-btn{background:transparent;color:#cfd5e2;border:1px solid transparent;border-radius:6px;padding:3px 9px;font:inherit;cursor:pointer;line-height:1.3;}
.db-btn:hover:not(:disabled){background:#242c3b;}
.db-btn[aria-pressed="true"],.db-btn.active{background:#2f3a4f;border-color:#4a5872;color:#fff;}
.db-btn:disabled{opacity:.4;cursor:default;}
.db-select{background:#121620;color:#cfd5e2;border:1px solid #2c3444;border-radius:6px;padding:3px 6px;font:inherit;}
.db-select:disabled{opacity:.4;}
.db-pitch{min-width:40px;padding:2px 6px;border-radius:5px;background:#232c3b;border:1px solid #37445a;color:#ffd68a;font-weight:600;font-variant-numeric:tabular-nums;text-align:center;}
.db-pitch:empty{visibility:hidden;}
.db-hint{color:#7d8698;font-size:12px;margin-left:auto;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.db-key{font-size:11px;color:#9fb0c9;padding:0 4px;white-space:nowrap;}
.db-canvas{display:block;flex:1;width:100%;height:100%;min-height:240px;touch-action:none;cursor:crosshair;}
.db-root.db-readonly .db-canvas{cursor:not-allowed;}
.db-root.db-readonly .db-hint::after{content:" · 只读";color:#ffd68a;}
.db-legend{display:flex;align-items:center;gap:6px;color:#7d8698;font-size:12px;}
.db-swatch{width:10px;height:10px;border-radius:3px;display:inline-block;}
`;

const TOOLS: { id: DrawTool; label: string; hint: string; key: string }[] = [
  { id: "free", label: "自由", hint: "沿轨迹连续写入", key: "1" },
  { id: "line", label: "直线", hint: "两点之间插值", key: "2" },
  { id: "steps", label: "阶梯", hint: "只写落入的格子", key: "3" },
  { id: "dots", label: "点", hint: "单击写一格", key: "4" },
  { id: "erase", label: "橡皮", hint: "整音删除", key: "5" }
];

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

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) {
    node.className = className;
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

export function mountDrawBoard(
  container: HTMLElement,
  options: DrawBoardOptions
): DrawBoardHandle {
  ensureStyles();

  let clip: Clip = options.clip;
  let readonly = options.readonly ?? false;
  let tool: DrawTool = "free";
  let fixedVelocity = false;
  // The key is a project setting; the editor only decides whether to snap into
  // it. A project with a key starts snapped so drawing "just works" (FR-6).
  let projectKey: MusicalKey | null = options.key ?? null;
  let snapEnabled = projectKey !== null;
  /** Cached pitch set of `projectKey`, rebuilt only when the key changes. */
  let keyPitches: ReadonlySet<number> = projectKey ? scalePitchSet(projectKey) : new Set<number>();
  const theme: DrawTheme = drawTheme(options.color ?? "amber");

  let viewport = createViewport({
    ppq: options.ppq,
    grid: options.grid,
    timeSignature: options.timeSignature
  });

  const history = new EditHistory<Clip>(clip);

  /** Cells produced by the gesture in flight; cleared on pointer up. */
  let stroke: StrokePoint[] | null = null;
  let previewCells: Cell[] = [];
  let pointerId: number | null = null;
  let hoverPitch: number | null = null;
  /** Last audition time per pitch: FR-7 caps a pitch at one preview per 50 ms. */
  const auditionAt = new Map<number, number>();
  let viewPinned = false;

  const root = element("div", "db-root");
  root.tabIndex = 0;

  const toolbar = element("div", "db-toolbar");
  const title = element("span", "db-title", clip.name || "片段");
  const pitchReadout = element("span", "db-pitch");
  pitchReadout.title = "指针所在的音";

  const toolGroup = element("div", "db-group");
  const toolButtons = new Map<DrawTool, HTMLButtonElement>();
  for (const entry of TOOLS) {
    const button = element("button", "db-btn", entry.label);
    button.type = "button";
    button.title = `${entry.hint}（${entry.key}）`;
    button.dataset.tool = entry.id;
    button.addEventListener("click", () => setTool(entry.id));
    toolGroup.append(button);
    toolButtons.set(entry.id, button);
  }

  const historyGroup = element("div", "db-group");
  const undoButton = element("button", "db-btn", "撤销");
  undoButton.type = "button";
  undoButton.title = "撤销上一笔（Ctrl+Z）";
  const redoButton = element("button", "db-btn", "重做");
  redoButton.type = "button";
  redoButton.title = "重做（Ctrl+Shift+Z）";
  historyGroup.append(undoButton, redoButton);

  const velocityButton = element("button", "db-btn", "固定力度");
  velocityButton.type = "button";
  velocityButton.title = "开启后所有音符力度恒为 100，关闭则按笔画速度映射 40–120";
  velocityButton.addEventListener("click", () => {
    fixedVelocity = !fixedVelocity;
    velocityButton.setAttribute("aria-pressed", String(fixedVelocity));
    render();
  });

  const keyToggle = element("button", "db-btn", "调式吸附");
  keyToggle.type = "button";
  keyToggle.title = "开启后新画的音符吸附到工程调式内；调式在传输栏设置";
  const keyBadge = element("span", "db-key");
  keyBadge.title = "工程调式";
  const keyGroup = element("div", "db-group");
  keyGroup.append(keyToggle, keyBadge);
  keyToggle.addEventListener("click", () => {
    snapEnabled = !snapEnabled;
    render();
  });

  const zoomGroup = element("div", "db-group");
  const zoomOut = element("button", "db-btn", "－");
  zoomOut.type = "button";
  zoomOut.title = "缩小";
  const zoomIn = element("button", "db-btn", "＋");
  zoomIn.type = "button";
  zoomIn.title = "放大";
  zoomGroup.append(zoomOut, zoomIn);

  const hint = element("span", "db-hint", "画线即写音符 · 1–5 切工具 · 拖动滚轮平移 · Ctrl+滚轮缩放");

  toolbar.append(
    title,
    pitchReadout,
    toolGroup,
    historyGroup,
    velocityButton,
    keyGroup,
    zoomGroup,
    hint
  );

  const canvas = element("canvas", "db-canvas");
  root.append(toolbar, canvas);
  container.appendChild(root);

  const context2d = canvas.getContext("2d");

  function currentClip(): Clip {
    return clip;
  }

  function unit(): number {
    return gridUnit(viewport);
  }

  function localPoint(event: { clientX: number; clientY: number }): { x: number; y: number } {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function audition(pitch: number, velocity: number, force = false): void {
    const now = performance.now();
    if (!force) {
      const last = auditionAt.get(pitch);
      if (last !== undefined && now - last < 50) {
        return;
      }
    }
    auditionAt.set(pitch, now);
    options.onPreview?.(pitch, velocity);
  }

  /** Velocity for the gesture in flight (FR-5). A dot click has no speed. */
  function previewVelocity(points: readonly StrokePoint[]): number {
    if (tool === "dots") {
      return FIXED_VELOCITY;
    }
    return velocityForStroke(strokeSpeed(points), fixedVelocity);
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

  function renderGrid(ctx: CanvasRenderingContext2D): void {
    const width = viewport.width;
    const height = viewport.height;

    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = theme.canvasBg;
    ctx.fillRect(0, 0, width, height);

    for (let pitch = viewport.highPitch; pitch >= viewport.lowPitch; pitch -= 1) {
      const y = pitchToY(pitch, viewport);
      if (y + viewport.pxPerPitch < 0 || y > height) {
        continue;
      }
      ctx.fillStyle = isBlackKey(pitch) ? theme.rowBlack : theme.rowWhite;
      ctx.fillRect(0, y, width, viewport.pxPerPitch);
      if (pitch === hoverPitch) {
        ctx.fillStyle = theme.rowAccent;
        ctx.fillRect(0, y, width, viewport.pxPerPitch);
      }
      if (projectKey && snapEnabled) {
        // Dim the rows the stroke cannot reach and mark the tonic, so "why did
        // it jump to that note" is visible instead of surprising.
        if (!keyPitches.has(pitch)) {
          ctx.fillStyle = "rgba(7, 9, 14, 0.42)";
          ctx.fillRect(0, y, width, viewport.pxPerPitch);
        } else if ((((pitch - projectKey.root) % 12) + 12) % 12 === 0) {
          ctx.globalAlpha = 0.55;
          ctx.fillStyle = theme.stroke;
          ctx.fillRect(0, y, 2, viewport.pxPerPitch);
          ctx.globalAlpha = 1;
        }
      }

      ctx.strokeStyle = theme.lineLight;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, y + viewport.pxPerPitch);
      ctx.lineTo(width, y + viewport.pxPerPitch);
      ctx.stroke();

      if (pitch % 12 === 0 && viewport.pxPerPitch >= 9) {
        ctx.fillStyle = theme.label;
        ctx.font = "600 10px system-ui, sans-serif";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(pitchName(pitch), 4, y + viewport.pxPerPitch / 2 + 0.5);
      }
    }

    const bar = barUnit(viewport);
    const beat = beatUnit(viewport);
    const gridStep = unit();
    const firstTick = Math.floor(viewport.scrollTick / gridStep) * gridStep;
    const lastTick = xToTick(width, viewport);
    for (let tick = firstTick; tick <= lastTick; tick += gridStep) {
      const x = Math.round(tickToX(tick, viewport)) + 0.5;
      const isBar = tick % bar === 0;
      const isBeat = tick % beat === 0;
      ctx.strokeStyle = isBar ? theme.lineStrong : isBeat ? theme.lineMedium : theme.lineLight;
      ctx.lineWidth = isBar ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }

    // Everything past the clip length is not editable; dim it (FR-2).
    const endX = tickToX(clip.duration, viewport);
    if (endX < width) {
      ctx.fillStyle = theme.clipEnd;
      ctx.fillRect(Math.max(0, endX), 0, width - Math.max(0, endX), height);
      ctx.strokeStyle = theme.lineStrong;
      ctx.beginPath();
      ctx.moveTo(Math.max(0, endX) + 0.5, 0);
      ctx.lineTo(Math.max(0, endX) + 0.5, height);
      ctx.stroke();
    }
    ctx.textAlign = "start";
    ctx.textBaseline = "alphabetic";
  }

  function drawNoteRuns(
    ctx: CanvasRenderingContext2D,
    cells: readonly Cell[],
    fill: string,
    outline: string,
    alpha: number
  ): void {
    ctx.save();
    ctx.globalAlpha = alpha;
    for (const run of mergeRuns(cells)) {
      const x = tickToX(run.startStep * unit(), viewport);
      const y = pitchToY(run.pitch, viewport);
      const w = Math.max(2, run.lengthSteps * unit() * viewport.pxPerTick);
      const h = Math.max(2, viewport.pxPerPitch - 1);
      if (x + w < 0 || x > viewport.width || y + h < 0 || y > viewport.height) {
        continue;
      }
      const rect: NoteRect = { x, y, w, h };
      ctx.beginPath();
      drawRoundedRect(ctx, rect, Math.min(4, h / 2));
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = outline;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.restore();
  }

  function renderNotes(ctx: CanvasRenderingContext2D): void {
    for (const note of currentClip().notes) {
      const rect = noteToRect(note, viewport);
      if (rect.x + rect.w < 0 || rect.x > viewport.width || rect.y + rect.h < 0 || rect.y > viewport.height) {
        continue;
      }
      ctx.save();
      ctx.globalAlpha = clamp(0.45 + (note.velocity / 127) * 0.55, 0.35, 1);
      ctx.beginPath();
      drawRoundedRect(ctx, rect, Math.min(4, rect.h / 2));
      ctx.fillStyle = note.velocity >= 96 ? theme.noteHi : theme.note;
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = theme.noteEdge;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  function renderPreview(ctx: CanvasRenderingContext2D): void {
    if (!stroke || previewCells.length === 0) {
      return;
    }
    if (tool === "erase") {
      drawNoteRuns(ctx, previewCells, theme.erase, theme.erase, 0.35);
      return;
    }
    const velocity = previewVelocity(stroke);
    ctx.save();
    ctx.globalAlpha = clamp(0.3 + (velocity / 127) * 0.4, 0.25, 0.75);
    drawNoteRuns(ctx, previewCells, theme.stroke, theme.stroke, 1);
    ctx.restore();
  }

  function renderEmptyState(ctx: CanvasRenderingContext2D): void {
    if (currentClip().notes.length > 0 || readonly) {
      return;
    }
    ctx.fillStyle = theme.muted;
    ctx.font = "600 15px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("在这里画一条线", viewport.width / 2, viewport.height / 2);
    ctx.font = "12px system-ui, sans-serif";
    ctx.fillStyle = theme.label;
    ctx.fillText("横向是时间 · 纵向是音高 · 松开即落成音符", viewport.width / 2, viewport.height / 2 + 22);
    ctx.textAlign = "start";
    ctx.textBaseline = "alphabetic";
  }

  function render(): void {
    if (!context2d) {
      return;
    }
    const ctx = context2d;
    renderGrid(ctx);
    renderNotes(ctx);
    renderPreview(ctx);
    renderEmptyState(ctx);

    pitchReadout.textContent = hoverPitch === null ? "" : pitchName(hoverPitch);
    undoButton.disabled = readonly || !history.canUndo();
    redoButton.disabled = readonly || !history.canRedo();
    for (const entry of TOOLS) {
      const button = toolButtons.get(entry.id);
      button?.classList.toggle("active", entry.id === tool);
    }
    keyToggle.setAttribute("aria-pressed", String(snapEnabled && projectKey !== null));
    keyToggle.disabled = projectKey === null;
    keyBadge.textContent = projectKey ? keyLabel(projectKey) : "自由音高";
  }

  function setTool(next: DrawTool): void {
    if (readonly) {
      return;
    }
    tool = next;
    previewCells = [];
    render();
  }

  /** Project key changed (transport bar); keeps the user's snap preference. */
  function setKey(next: MusicalKey | null): void {
    const hadKey = projectKey !== null;
    projectKey = next;
    keyPitches = next ? scalePitchSet(next) : new Set<number>();
    if (!hadKey && next) {
      snapEnabled = true;
    } else if (!next) {
      snapEnabled = false;
    }
    previewCells = stroke ? cellsFromStroke(stroke, strokeOptions()) : [];
    render();
  }

  /** What new notes snap to right now; `null` = free semitones. */
  function snapTarget(): MusicalKey | null {
    return snapEnabled ? projectKey : null;
  }

  function strokeOptions() {
    return {
      viewport,
      tool,
      velocity: fixedVelocity ? FIXED_VELOCITY : previewVelocity(stroke ?? []),
      key: snapTarget()
    };
  }

  function commit(next: Clip): void {
    history.push(next);
    clip = next;
    previewCells = [];
    stroke = null;
    root.classList.toggle("db-readonly", readonly);
    render();
    options.onChange?.(next);
  }

  function undo(): void {
    const next = history.undo();
    if (!next) {
      return;
    }
    clip = next;
    previewCells = [];
    stroke = null;
    render();
    options.onChange?.(next);
  }

  function redo(): void {
    const next = history.redo();
    if (!next) {
      return;
    }
    clip = next;
    previewCells = [];
    stroke = null;
    render();
    options.onChange?.(next);
  }

  function beginStroke(event: PointerEvent): void {
    if (readonly) {
      return;
    }
    if (event.button !== 0) {
      return;
    }
    const point = localPoint(event);
    stroke = [{ x: point.x, y: point.y, t: event.timeStamp }];
    pointerId = event.pointerId;
    auditionAt.clear();
    previewCells = cellsFromStroke(stroke, strokeOptions());
    const cell = previewCells[0];
    if (cell) {
      hoverPitch = cell.pitch;
      audition(cell.pitch, strokeOptions().velocity, true);
    }
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic pointers and embedded browsers may have no active capture.
    }
    render();
  }

  function extendStroke(event: PointerEvent): void {
    if (!stroke || pointerId !== event.pointerId) {
      return;
    }
    const point = localPoint(event);
    const previous = stroke[stroke.length - 1];
    if (previous && Math.abs(previous.x - point.x) < 0.5 && Math.abs(previous.y - point.y) < 0.5) {
      return;
    }
    stroke.push({ x: point.x, y: point.y, t: event.timeStamp });
    previewCells = cellsFromStroke(stroke, strokeOptions());
    const cell = previewCells[previewCells.length - 1];
    if (cell) {
      if (cell.pitch !== hoverPitch) {
        hoverPitch = cell.pitch;
      }
      audition(cell.pitch, strokeOptions().velocity);
    }
    render();
  }

  function endStroke(event: PointerEvent): void {
    if (!stroke || pointerId !== event.pointerId) {
      return;
    }
    const points = [...stroke, { ...localPoint(event), t: event.timeStamp }];
    const cells = cellsFromStroke(points, strokeOptions());
    pointerId = null;
    if (cells.length === 0) {
      stroke = null;
      previewCells = [];
      render();
      return;
    }
    const result = applyStroke(clip, cells, strokeOptions());
    if (!result.ok) {
      // Rejected writes never reach the document; the stroke just disappears.
      stroke = null;
      previewCells = [];
      render();
      return;
    }
    const unchanged = result.clip === clip;
    stroke = null;
    previewCells = [];
    if (unchanged) {
      render();
      return;
    }
    commit(result.clip);
  }

  function cancelStroke(): void {
    stroke = null;
    previewCells = [];
    pointerId = null;
    render();
  }

  function onPointerDown(event: PointerEvent): void {
    root.focus();
    if (readonly) {
      const point = localPoint(event);
      hoverPitch = snapToScale(yToPitch(point.y, viewport), snapTarget());
      render();
      return;
    }
    beginStroke(event);
  }

  function onPointerMove(event: PointerEvent): void {
    if (stroke) {
      extendStroke(event);
      return;
    }
    const point = localPoint(event);
    const pitch = snapToScale(yToPitch(point.y, viewport), snapTarget());
    if (pitch !== hoverPitch) {
      hoverPitch = pitch;
      render();
    }
  }

  function onPointerUp(event: PointerEvent): void {
    if (stroke && pointerId === event.pointerId) {
      endStroke(event);
    }
  }

  function onPointerCancel(event: PointerEvent): void {
    if (stroke && pointerId === event.pointerId) {
      cancelStroke();
    }
  }

  function onPointerLeave(): void {
    if (stroke) {
      return;
    }
    if (hoverPitch !== null) {
      hoverPitch = null;
      render();
    }
  }

  function onWheel(event: WheelEvent): void {
    event.preventDefault();
    viewPinned = true;
    const point = localPoint(event);
    const x = clamp(point.x, 0, viewport.width);
    if (event.ctrlKey || event.metaKey) {
      viewport = zoomAt(viewport, event.deltaY < 0 ? 1.12 : 1 / 1.12, x);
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
    commit(deleteNote(clip, hit.note.id));
  }

  function onKeyDown(event: KeyboardEvent): void {
    const mod = event.ctrlKey || event.metaKey;
    if (mod && event.key.toLowerCase() === "z") {
      event.preventDefault();
      if (event.shiftKey) {
        redo();
      } else {
        undo();
      }
      return;
    }
    if (readonly) {
      return;
    }
    const match = TOOLS.find((entry) => entry.key === event.key);
    if (match) {
      event.preventDefault();
      setTool(match.id);
    }
  }

  undoButton.addEventListener("click", undo);
  redoButton.addEventListener("click", redo);
  zoomIn.addEventListener("click", () => {
    viewPinned = true;
    viewport = zoomAt(viewport, 1.25, viewport.width / 2);
    render();
  });
  zoomOut.addEventListener("click", () => {
    viewPinned = true;
    viewport = zoomAt(viewport, 1 / 1.25, viewport.width / 2);
    render();
  });

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerCancel);
  canvas.addEventListener("pointerleave", onPointerLeave);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("contextmenu", onContextMenu);
  root.addEventListener("keydown", onKeyDown);

  let resizeFrame: number | null = null;

  function centerView(): void {
    if (viewPinned || viewport.height < 48) {
      return;
    }
    const notes = clip.notes;
    if (notes.length === 0) {
      return;
    }
    const pitches = notes.map((note) => note.pitch);
    const centre = (Math.min(...pitches) + Math.max(...pitches)) / 2;
    viewport = { ...viewport, scrollY: scrollYForPitch(viewport, centre) };
  }

  const resizeObserver =
    typeof ResizeObserver === "undefined"
      ? null
      : new ResizeObserver(() => {
          if (resizeFrame !== null) {
            return;
          }
          resizeFrame = requestAnimationFrame(() => {
            resizeFrame = null;
            syncViewportSize();
            centerView();
            render();
          });
        });
  resizeObserver?.observe(canvas);

  function setReadonly(value: boolean): void {
    readonly = value;
    root.classList.toggle("db-readonly", readonly);
    if (readonly) {
      stroke = null;
      previewCells = [];
      pointerId = null;
    }
    render();
  }

  syncViewportSize();
  centerView();
  setReadonly(readonly);

  return {
    destroy(): void {
      resizeObserver?.disconnect();
      if (resizeFrame !== null) {
        cancelAnimationFrame(resizeFrame);
        resizeFrame = null;
      }
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerCancel);
      canvas.removeEventListener("pointerleave", onPointerLeave);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("contextmenu", onContextMenu);
      root.removeEventListener("keydown", onKeyDown);
      stroke = null;
      previewCells = [];
      root.remove();
    },
    setClip(next: Clip): void {
      history.reset(next);
      clip = next;
      stroke = null;
      previewCells = [];
      pointerId = null;
      hoverPitch = null;
      auditionAt.clear();
      viewPinned = false;
      title.textContent = clip.name || "片段";
      centerView();
      render();
    },
    setReadonly,
    getClip(): Clip {
      return clip;
    },
    setTool,
    getTool(): DrawTool {
      return tool;
    },
    setKey
  };
}
