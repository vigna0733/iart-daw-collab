import { validateClip } from "@iart/shared";
import type { Clip, ClipStroke, GridDivision, InstrumentRef, Note, TimeSignature } from "@iart/shared";
import type { EditorTransport, TrackColor } from "../arrangement/contracts";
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
  appendStroke,
  availableDensities,
  cellsFromNotes,
  cellsFromStroke,
  drumPitchForY,
  drumZoneIndex,
  DRUM_ZONES,
  FIXED_VELOCITY,
  gridForDensity,
  isDrumTrack,
  keyLabel,
  mergeRuns,
  randomPattern,
  removeStrokesAt,
  scalePitchSet,
  snapToScale,
  strokeChains,
  strokeCoversRun,
  strokeFromPoints,
  strokeSpeed,
  velocityForStroke,
  type Cell,
  type Density,
  type DrawTool,
  type MusicalKey,
  type StrokePoint
} from "./path";
import { drawTheme, type DrawTheme } from "./theme";

/**
 * v2 draw board: an imperative canvas editor where a stroke **is** the music.
 *
 * Same contract as the piano roll, mounted by `DrawBoardView`:
 * - every write goes through `applyStroke` → `validateClip`;
 * - one pointer gesture = one undo step = one `onChange` on pointer up;
 * - `onPreview` is throttled to 50 ms per pitch;
 * - `destroy()` releases every listener, observer and animation frame.
 *
 * The board follows the reference "draw a song" layout: x is *notes per beat*
 * (1/2/4), y is the project key (or kick/snare/hat on drum tracks). Pixel math
 * still comes from `features/pianoroll/grid.ts`; this file only owns rendering
 * decisions and editor state.
 */

export interface DrawBoardOptions {
  clip: Clip;
  ppq: number;
  grid: GridDivision;
  timeSignature?: TimeSignature;
  readonly?: boolean;
  /** Track colour; the canvas never picks an instrument. */
  color?: TrackColor;
  onChange?: (clip: Clip) => void;
  onPreview?: (pitch: number, velocity: number) => void;
  /** Project key; new notes snap into it when present. */
  key?: MusicalKey | null;
  /** Owning track's sound; drum tracks switch to kick/snare/hat zones. */
  instrument?: InstrumentRef;
  /** Audition transport supplied by the workbench. */
  transport?: EditorTransport;
}

export interface DrawBoardHandle {
  destroy(): void;
  setClip(clip: Clip): void;
  setReadonly(readonly: boolean): void;
  getClip(): Clip;
  setTool(tool: DrawTool): void;
  getTool(): DrawTool;
  setKey(key: MusicalKey | null): void;
  setInstrument(instrument?: InstrumentRef): void;
  setTransport(transport: EditorTransport | null): void;
}

type RenderMode = "blocks" | "strokes" | "both";

const STYLE_ID = "drawboard-styles";

const CSS = `
.db-root{display:flex;flex-direction:column;background:#151821;color:#e7e9ef;font:13px system-ui,-apple-system,"Segoe UI",sans-serif;height:100%;outline:none;}
.db-toolbar{display:flex;align-items:center;flex-wrap:wrap;gap:6px;padding:7px 10px;background:#171b24;border-bottom:1px solid #2a3140;}
.db-title{font-weight:600;margin-right:6px;max-width:30%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.db-group{display:flex;align-items:center;gap:4px;padding:2px;border:1px solid #2c3444;border-radius:8px;background:#121620;}
.db-btn{background:transparent;color:#cfd5e2;border:1px solid transparent;border-radius:6px;padding:3px 9px;font:inherit;cursor:pointer;line-height:1.3;white-space:nowrap;}
.db-btn:hover:not(:disabled){background:#242c3b;}
.db-btn[aria-pressed="true"],.db-btn.active{background:#2f3a4f;border-color:#4a5872;color:#fff;}
.db-btn:disabled{opacity:.4;cursor:default;}
.db-select{background:#121620;color:#cfd5e2;border:1px solid #2c3444;border-radius:6px;padding:3px 6px;font:inherit;}
.db-pitch{min-width:40px;padding:2px 6px;border-radius:5px;background:#232c3b;border:1px solid #37445a;color:#ffd68a;font-weight:600;font-variant-numeric:tabular-nums;text-align:center;}
.db-pitch:empty{visibility:hidden;}
.db-key{font-size:11px;color:#9fb0c9;padding:0 4px;white-space:nowrap;}
.db-hint{color:#7d8698;font-size:12px;margin-left:auto;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.db-canvas{display:block;flex:1;width:100%;height:100%;min-height:240px;touch-action:none;cursor:crosshair;}
.db-root.db-readonly .db-canvas{cursor:not-allowed;}
.db-root.db-readonly .db-hint::after{content:" · 只读";color:#ffd68a;}
`;

const TOOLS: { id: DrawTool; label: string; hint: string; key: string }[] = [
  { id: "free", label: "自由", hint: "沿轨迹连续写入", key: "1" },
  { id: "line", label: "直线", hint: "两点之间插值", key: "2" },
  { id: "steps", label: "阶梯", hint: "只写落入的格子", key: "3" },
  { id: "dots", label: "点", hint: "单击写一格", key: "4" },
  { id: "erase", label: "橡皮", hint: "整音删除", key: "5" }
];

const RENDER_LABELS: Record<RenderMode, string> = {
  blocks: "音符块",
  strokes: "笔迹",
  both: "叠加"
};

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
  let renderMode: RenderMode = "blocks";
  let drumMode = isDrumTrack(options.instrument);
  let projectKey: MusicalKey | null = options.key ?? null;
  let snapEnabled = projectKey !== null;
  let keyPitches: ReadonlySet<number> = projectKey ? scalePitchSet(projectKey) : new Set<number>();
  let transport: EditorTransport | null = options.transport ?? null;
  let flashes: { pitch: number; start: number; at: number }[] = [];
  let lastPlayTick = transport?.tick ?? 0;

  const densities = availableDensities(options.grid);
  let density: Density = densities.includes(2) ? 2 : (densities[0] ?? 1);

  const theme: DrawTheme = drawTheme(options.color ?? "amber");

  let viewport: PianoRollViewport = createViewport({
    ppq: options.ppq,
    grid: gridForDensity(density),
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
  let flashFrame: number | null = null;

  const root = element("div", "db-root");
  root.tabIndex = 0;

  const toolbar = element("div", "db-toolbar");
  const title = element("span", "db-title", clip.name || "片段");
  const pitchReadout = element("span", "db-pitch");
  pitchReadout.title = "指针所在的行";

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

  const editGroup = element("div", "db-group");
  const clearButton = element("button", "db-btn", "清空");
  clearButton.type = "button";
  clearButton.title = "清空本片段的音符（可撤销）";
  const randomButton = element("button", "db-btn", "随机");
  randomButton.type = "button";
  randomButton.title = "在调式内随机生成一笔（可撤销）";
  editGroup.append(clearButton, randomButton);

  const densitySelect = element("select", "db-select");
  densitySelect.title = "每拍的音符数（横向分辨率）";
  for (const option of densities) {
    const node = document.createElement("option");
    node.value = String(option);
    node.textContent = `每拍 ${option} 个音`;
    densitySelect.append(node);
  }
  const renderButton = element("button", "db-btn", RENDER_LABELS[renderMode]);
  renderButton.type = "button";
  renderButton.title = "切换画布显示：音符块 / 笔迹 / 叠加";
  const viewGroup = element("div", "db-group");
  viewGroup.append(densitySelect, renderButton);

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

  const transportGroup = element("div", "db-group");
  const editorPlay = element("button", "db-btn", "▶");
  editorPlay.type = "button";
  editorPlay.title = "试听（含草稿，空格）";
  const editorPause = element("button", "db-btn", "❚❚");
  editorPause.type = "button";
  editorPause.title = "暂停试听（空格）";
  const editorStop = element("button", "db-btn", "■");
  editorStop.type = "button";
  editorStop.title = "停止试听";
  transportGroup.append(editorPlay, editorPause, editorStop);

  const zoomGroup = element("div", "db-group");
  const zoomOut = element("button", "db-btn", "－");
  zoomOut.type = "button";
  zoomOut.title = "缩小";
  const zoomIn = element("button", "db-btn", "＋");
  zoomIn.type = "button";
  zoomIn.title = "放大";
  zoomGroup.append(zoomOut, zoomIn);

  const hint = element("span", "db-hint", "画线即写音符 · 1–5 切工具 · 空格试听 · Ctrl+Z 撤销");

  toolbar.append(
    title,
    pitchReadout,
    toolGroup,
    historyGroup,
    editGroup,
    viewGroup,
    velocityButton,
    keyGroup,
    transportGroup,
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
    if (drumMode) {
      // Drums are short hits; no need for the per-pitch throttle.
      options.onPreview?.(pitch, velocity);
      return;
    }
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

  /** What new notes snap to right now; `null` = free semitones. */
  function snapTarget(): MusicalKey | null {
    return drumMode || !snapEnabled ? null : projectKey;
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

  /** Vertical centre of a pitch row (or of a drum band). */
  function yForPitch(pitch: number): number {
    if (drumMode) {
      const band = viewport.height / DRUM_ZONES.length;
      return drumZoneIndex(pitch) * band + band / 2;
    }
    return pitchToY(pitch, viewport) + viewport.pxPerPitch / 2;
  }

  function noteRectFor(note: Note): NoteRect {
    const x = tickToX(note.start, viewport);
    const w = Math.max(2, note.duration * viewport.pxPerTick);
    if (drumMode) {
      const band = viewport.height / DRUM_ZONES.length;
      const h = Math.max(6, band * 0.42);
      return { x, y: drumZoneIndex(note.pitch) * band + band * 0.29, w, h };
    }
    return noteToRect(note, viewport);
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

  function renderPitchRows(ctx: CanvasRenderingContext2D): void {
    const width = viewport.width;
    const height = viewport.height;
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
        // Dim rows the stroke cannot reach and mark the tonic.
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
  }

  function renderDrumRows(ctx: CanvasRenderingContext2D): void {
    const width = viewport.width;
    const height = viewport.height;
    const band = height / DRUM_ZONES.length;
    DRUM_ZONES.forEach((zone, index) => {
      const y = index * band;
      ctx.fillStyle = index === 1 ? theme.rowBlack : theme.rowWhite;
      ctx.fillRect(0, y, width, band);
      if (hoverPitch !== null && drumZoneIndex(hoverPitch) === index) {
        ctx.fillStyle = theme.rowAccent;
        ctx.fillRect(0, y, width, band);
      }
      ctx.strokeStyle = theme.lineMedium;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, y + band);
      ctx.lineTo(width, y + band);
      ctx.stroke();
      ctx.fillStyle = theme.label;
      ctx.font = "600 11px system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(zone.label, 6, y + band / 2);
    });
  }

  function renderGridLines(ctx: CanvasRenderingContext2D): void {
    const width = viewport.width;
    const height = viewport.height;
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
  }

  function renderClipEnd(ctx: CanvasRenderingContext2D): void {
    const width = viewport.width;
    const height = viewport.height;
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
  }

  function activeFlashKeys(now: number): Set<string> {
    const keys = new Set<string>();
    for (const flash of flashes) {
      if (now - flash.at < 460) {
        keys.add(`${flash.pitch}:${flash.start}`);
      }
    }
    return keys;
  }

  function renderNotesAsBlocks(ctx: CanvasRenderingContext2D, glowing: Set<string>): void {
    const now = performance.now();
    for (const note of clip.notes) {
      const rect = noteRectFor(note);
      if (rect.x + rect.w < 0 || rect.x > viewport.width || rect.y + rect.h < 0 || rect.y > viewport.height) {
        continue;
      }
      const lit = glowing.has(`${note.pitch}:${note.start}`);
      ctx.save();
      ctx.globalAlpha = lit ? 1 : clamp(0.45 + (note.velocity / 127) * 0.55, 0.35, 1);
      ctx.beginPath();
      drawRoundedRect(ctx, rect, Math.min(4, rect.h / 2));
      ctx.fillStyle = lit ? theme.noteHi : note.velocity >= 96 ? theme.noteHi : theme.note;
      ctx.fill();
      if (lit) {
        ctx.shadowColor = theme.stroke;
        ctx.shadowBlur = 14;
        ctx.strokeStyle = theme.stroke;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.restore();
      ctx.strokeStyle = theme.noteEdge;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    void now;
  }

  function drawStrokePath(
    ctx: CanvasRenderingContext2D,
    color: string,
    alpha: number,
    lineWidth: number
  ): void {
    // One path per reconstructed gesture: a chord is several parallel lines, not
    // one line that jumps between its notes.
    const chains = strokeChains(clip.notes, unit())
      .map((chain) => chain.filter((run) => run.startStep * unit() < clip.duration))
      .filter((chain) => chain.length > 0);
    if (chains.length === 0) {
      return;
    }
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    for (const chain of chains) {
      ctx.beginPath();
      let previousY: number | null = null;
      for (const run of chain) {
        const x0 = tickToX(run.startStep * unit(), viewport);
        const x1 = tickToX((run.startStep + run.lengthSteps) * unit(), viewport);
        const y = yForPitch(run.pitch);
        if (previousY === null) {
          ctx.moveTo(x0, y);
        } else {
          ctx.lineTo(x0, previousY);
        }
        ctx.lineTo(x1, y);
        previousY = y;
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  /** Draws the stored gestures exactly as the author's hand moved. */
  function drawSavedStrokes(
    ctx: CanvasRenderingContext2D,
    strokes: readonly ClipStroke[],
    alpha: number,
    lineWidth: number
  ): void {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = theme.stroke;
    ctx.fillStyle = theme.stroke;
    ctx.lineWidth = lineWidth;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    for (const stroke of strokes) {
      const points = stroke.points;
      if (points.length === 0) {
        continue;
      }
      if (points.length === 1) {
        const point = points[0];
        if (!point) {
          continue;
        }
        ctx.beginPath();
        ctx.arc(
          tickToX(point.tick, viewport),
          yForPitch(point.pitch),
          lineWidth * 0.6,
          0,
          Math.PI * 2
        );
        ctx.fill();
        continue;
      }
      ctx.beginPath();
      let started = false;
      for (const point of points) {
        const x = tickToX(point.tick, viewport);
        const y = yForPitch(point.pitch);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  /** Notes no gesture covers (old clips, random patterns) stay visible. */
  function drawUncoveredRuns(
    ctx: CanvasRenderingContext2D,
    strokes: readonly ClipStroke[],
    alpha: number,
    lineWidth: number
  ): void {
    const runs = mergeRuns(cellsFromNotes(clip.notes, unit())).filter(
      (run) =>
        run.startStep * unit() < clip.duration &&
        !strokes.some((stroke) => strokeCoversRun(stroke, run, unit()))
    );
    if (runs.length === 0) {
      return;
    }
    ctx.save();
    ctx.globalAlpha = alpha * 0.85;
    ctx.strokeStyle = theme.stroke;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = "round";
    for (const run of runs) {
      const x0 = tickToX(run.startStep * unit(), viewport);
      const x1 = tickToX((run.startStep + run.lengthSteps) * unit(), viewport);
      const y = yForPitch(run.pitch);
      ctx.beginPath();
      ctx.moveTo(x0, y);
      ctx.lineTo(x1, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  /**
   * Live preview while the pointer is down: the hand itself, not the notes it
   * will write. Notes only appear on release (and the stored stroke keeps the
   * same line afterwards).
   */
  function renderPreview(ctx: CanvasRenderingContext2D): void {
    if (!stroke || stroke.length === 0) {
      return;
    }
    const color = tool === "erase" ? theme.erase : theme.stroke;
    const lineWidth = Math.max(
      3,
      Math.min(7, (drumMode ? viewport.height / 3 : viewport.pxPerPitch) * 0.28)
    );
    ctx.save();
    ctx.globalAlpha = tool === "erase" ? 0.65 : 0.95;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";

    if (tool === "dots") {
      const cell = previewCells[0];
      if (cell) {
        ctx.beginPath();
        ctx.arc(
          tickToX((cell.step + 0.5) * unit(), viewport),
          yForPitch(cell.pitch),
          lineWidth * 0.65,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }
    } else if (tool === "steps" && previewCells.length > 0) {
      // Stepped tool: show the staircase it is about to write.
      ctx.beginPath();
      let started = false;
      for (const cell of previewCells) {
        const x = tickToX((cell.step + 0.5) * unit(), viewport);
        const y = yForPitch(cell.pitch);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
    } else if (tool === "line") {
      const first = stroke[0];
      const last = stroke[stroke.length - 1] ?? first;
      if (first && last) {
        ctx.beginPath();
        ctx.moveTo(first.x, first.y);
        ctx.lineTo(last.x, last.y);
        ctx.stroke();
      }
    } else {
      // free / erase: the raw pointer path.
      const first = stroke[0];
      if (!first) {
        ctx.restore();
        return;
      }
      ctx.beginPath();
      ctx.moveTo(first.x, first.y);
      for (let index = 1; index < stroke.length; index += 1) {
        const point = stroke[index];
        if (point) {
          ctx.lineTo(point.x, point.y);
        }
      }
      ctx.stroke();
    }

    // A small pen tip so a single tap still reads as a stroke.
    const tip = stroke[stroke.length - 1];
    if (tip) {
      ctx.beginPath();
      ctx.arc(tip.x, tip.y, lineWidth * 0.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function renderPlayhead(ctx: CanvasRenderingContext2D): void {
    if (!transport) {
      return;
    }
    if (!transport.playing && transport.tick <= 0) {
      return;
    }
    const x = tickToX(transport.tick, viewport);
    if (x < -80 || x > viewport.width + 80) {
      return;
    }
    const height = viewport.height;
    const gradient = ctx.createLinearGradient(x - 70, 0, x, 0);
    gradient.addColorStop(0, "rgba(255,255,255,0)");
    gradient.addColorStop(1, "rgba(255,255,255,0.10)");
    ctx.fillStyle = gradient;
    ctx.fillRect(x - 70, 0, 70, height);
    ctx.fillStyle = "rgba(255,255,255,0.55)";
    ctx.fillRect(x, 0, 1.5, height);
    ctx.fillStyle = theme.stroke;
    ctx.beginPath();
    ctx.arc(x, 4, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  function renderFlashBlooms(ctx: CanvasRenderingContext2D): void {
    const now = performance.now();
    for (const flash of flashes) {
      const age = now - flash.at;
      if (age < 0 || age > 460) {
        continue;
      }
      const x = tickToX(flash.start, viewport);
      const y = yForPitch(flash.pitch);
      const radius = 6 + (age / 460) * 18;
      const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
      gradient.addColorStop(0, "rgba(255,255,255,0.35)");
      gradient.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function renderEmptyState(ctx: CanvasRenderingContext2D, glowing: Set<string>): void {
    if (clip.notes.length > 0 || readonly) {
      return;
    }
    void glowing;
    ctx.fillStyle = theme.muted;
    ctx.font = "600 15px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("画一条线，然后按播放", viewport.width / 2, viewport.height / 2);
    ctx.font = "12px system-ui, sans-serif";
    ctx.fillStyle = theme.label;
    ctx.fillText(
      drumMode ? "横向是时间 · 纵向是底鼓/军鼓/踩镲 · 松开即落成音符" : "横向是时间 · 纵向是音高 · 松开即落成音符",
      viewport.width / 2,
      viewport.height / 2 + 22
    );
    ctx.textAlign = "start";
    ctx.textBaseline = "alphabetic";
  }

  function render(): void {
    if (!context2d) {
      return;
    }
    const ctx = context2d;
    ctx.clearRect(0, 0, viewport.width, viewport.height);
    ctx.fillStyle = theme.canvasBg;
    ctx.fillRect(0, 0, viewport.width, viewport.height);

    if (drumMode) {
      renderDrumRows(ctx);
    } else {
      renderPitchRows(ctx);
    }
    renderGridLines(ctx);
    renderClipEnd(ctx);

    const glowing = activeFlashKeys(performance.now());
    if (renderMode !== "strokes") {
      renderNotesAsBlocks(ctx, glowing);
    }
    if (renderMode !== "blocks") {
      const alpha = renderMode === "both" ? 0.75 : 1;
      const lineWidth = Math.max(
        3,
        Math.min(7, (drumMode ? viewport.height / 3 : viewport.pxPerPitch) * 0.28)
      );
      const saved = clip.strokes ?? [];
      if (saved.length > 0) {
        // Stored gestures are the author's actual hand, chords included.
        drawSavedStrokes(ctx, saved, alpha, lineWidth);
        drawUncoveredRuns(ctx, saved, alpha, lineWidth);
      } else {
        drawStrokePath(ctx, theme.stroke, alpha, lineWidth);
      }
    }

    renderPreview(ctx);
    renderPlayhead(ctx);
    renderFlashBlooms(ctx);
    renderEmptyState(ctx, glowing);

    pitchReadout.textContent =
      hoverPitch === null
        ? ""
        : drumMode
          ? (DRUM_ZONES[drumZoneIndex(hoverPitch)]?.label ?? "")
          : pitchName(hoverPitch);
    undoButton.disabled = readonly || !history.canUndo();
    redoButton.disabled = readonly || !history.canRedo();
    clearButton.disabled = readonly || (clip.notes.length === 0 && (clip.strokes?.length ?? 0) === 0);
    randomButton.disabled = readonly;
    for (const entry of TOOLS) {
      toolButtons.get(entry.id)?.classList.toggle("active", entry.id === tool);
    }
    keyToggle.setAttribute("aria-pressed", String(snapEnabled && projectKey !== null));
    keyToggle.disabled = projectKey === null;
    keyBadge.textContent = projectKey ? keyLabel(projectKey) : drumMode ? "鼓组" : "自由音高";
    densitySelect.value = String(density);
    renderButton.textContent = RENDER_LABELS[renderMode];
    const audition = transport;
    editorPlay.disabled = !audition || !audition.canPlay || audition.playing;
    editorPause.disabled = !audition || !audition.playing;
    editorStop.disabled = !audition || (!audition.playing && audition.tick <= 0);
  }

  function setTool(next: DrawTool): void {
    if (readonly) {
      return;
    }
    tool = next;
    previewCells = [];
    render();
  }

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

  function setInstrument(next?: InstrumentRef): void {
    const wasDrum = drumMode;
    drumMode = isDrumTrack(next);
    if (wasDrum !== drumMode) {
      stroke = null;
      previewCells = [];
      hoverPitch = null;
    }
    render();
  }

  function ensureFlashLoop(): void {
    if (flashFrame !== null) {
      return;
    }
    flashFrame = requestAnimationFrame(function tick() {
      flashFrame = null;
      const now = performance.now();
      flashes = flashes.filter((flash) => now - flash.at < 460);
      render();
      if (flashes.length > 0) {
        flashFrame = requestAnimationFrame(tick);
      }
    });
  }

  function setTransport(next: EditorTransport | null): void {
    const wasPlaying = transport?.playing ?? false;
    // Resuming from a paused tick must not flash every note that already played.
    const from = wasPlaying ? lastPlayTick : next && next.tick > 0 ? next.tick - 1 : -1;
    transport = next;
    if (next?.playing) {
      const now = performance.now();
      for (const note of clip.notes) {
        if (note.start > from && note.start <= next.tick) {
          flashes.push({ pitch: note.pitch, start: note.start, at: now });
        }
      }
      lastPlayTick = next.tick;
      ensureFlashLoop();
    } else {
      lastPlayTick = next?.tick ?? 0;
    }
    render();
  }

  function strokeOptions() {
    return {
      viewport,
      tool,
      velocity: fixedVelocity ? FIXED_VELOCITY : previewVelocity(stroke ?? []),
      key: snapTarget(),
      drum: drumMode,
      projectGrid: options.grid
    };
  }

  function validate(next: Clip): boolean {
    const result = validateClip(next, {
      ppq: viewport.ppq,
      // Density may be coarser than the project grid; notes drawn earlier at a
      // finer grid must still be legal.
      grid: options.grid,
      clipDuration: clip.duration
    });
    return result.ok;
  }

  function commit(next: Clip): void {
    if (!validate(next)) {
      return;
    }
    history.push(next);
    clip = next;
    previewCells = [];
    stroke = null;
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
    if (readonly || event.button !== 0) {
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
    const unchanged = result.clip === clip;
    stroke = null;
    previewCells = [];
    if (!result.ok || unchanged) {
      render();
      return;
    }
    if (tool === "erase") {
      const remaining = removeStrokesAt(clip.strokes ?? [], cells, unit());
      commit({ ...result.clip, strokes: remaining.length > 0 ? remaining : undefined });
      return;
    }
    // Keep the hand that drew it: notes are the truth, this is the visible line.
    const saved = appendStroke(
      clip.strokes ?? [],
      strokeFromPoints(points, {
        viewport,
        tool,
        drum: drumMode,
        clipDuration: clip.duration
      })
    );
    commit({ ...result.clip, strokes: saved });
  }

  function cancelStroke(): void {
    stroke = null;
    previewCells = [];
    pointerId = null;
    render();
  }

  function onPointerDown(event: PointerEvent): void {
    root.focus();
    const point = localPoint(event);
    if (readonly) {
      hoverPitch = drumMode
        ? drumPitchForY(point.y, viewport.height)
        : snapToScale(yToPitch(point.y, viewport), snapTarget());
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
    const pitch = drumMode
      ? drumPitchForY(point.y, viewport.height)
      : snapToScale(yToPitch(point.y, viewport), snapTarget());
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

  function noteUnder(x: number, y: number): Note | null {
    if (!drumMode) {
      return hitTestNote(clip.notes, x, y, viewport)?.note ?? null;
    }
    const band = viewport.height / DRUM_ZONES.length;
    const index = clamp(Math.floor(y / band), 0, DRUM_ZONES.length - 1);
    const tick = xToTick(x, viewport);
    for (const note of clip.notes) {
      if (
        drumZoneIndex(note.pitch) === index &&
        tick >= note.start &&
        tick < note.start + note.duration
      ) {
        return note;
      }
    }
    return null;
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
    const note = noteUnder(point.x, point.y);
    if (!note) {
      return;
    }
    event.preventDefault();
    commit(deleteNote(clip, note.id));
  }

  function togglePlay(): void {
    if (!transport) {
      return;
    }
    if (transport.playing) {
      transport.onPause();
    } else {
      transport.onPlay();
    }
  }

  /** Typing in a form control must keep its own Space/undo behaviour. */
  function isTypingTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) {
      return false;
    }
    const tag = target.tagName;
    return (
      tag === "INPUT" ||
      tag === "SELECT" ||
      tag === "TEXTAREA" ||
      target.isContentEditable
    );
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (isTypingTarget(event.target)) {
      return;
    }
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
    if (event.code === "Space" && !mod && !event.altKey) {
      // Space is bound globally (like the reference board): the document
      // listener stops the page from scrolling and the focused button from
      // firing its own click on keyup.
      if (event.repeat) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      togglePlay();
      return;
    }
    if (readonly) {
      return;
    }
    if (event.key.toLowerCase() === "e" && !mod) {
      event.preventDefault();
      setTool("erase");
      return;
    }
    const match = TOOLS.find((entry) => entry.key === event.key && !mod);
    if (match) {
      event.preventDefault();
      setTool(match.id);
    }
  }

  undoButton.addEventListener("click", undo);
  redoButton.addEventListener("click", redo);
  clearButton.addEventListener("click", () => {
    if (clip.notes.length > 0 || (clip.strokes?.length ?? 0) > 0) {
      commit({ ...clip, notes: [], strokes: undefined });
    }
  });
  randomButton.addEventListener("click", () => {
    if (readonly) {
      return;
    }
    const notes = randomPattern({
      clip,
      viewport,
      key: snapTarget(),
      drum: drumMode
    });
    commit({ ...clip, notes, strokes: undefined });
  });
  densitySelect.addEventListener("change", () => {
    const next = Number(densitySelect.value) as Density;
    if (next !== density) {
      density = next;
      viewport = { ...viewport, grid: gridForDensity(density) };
      previewCells = stroke ? cellsFromStroke(stroke, strokeOptions()) : [];
      render();
    }
  });
  renderButton.addEventListener("click", () => {
    renderMode = renderMode === "blocks" ? "strokes" : renderMode === "strokes" ? "both" : "blocks";
    render();
  });
  editorPlay.addEventListener("click", () => transport?.onPlay());
  editorPause.addEventListener("click", () => transport?.onPause());
  editorStop.addEventListener("click", () => transport?.onStop());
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
  // Document-level so Space works without focusing the canvas, and so the
  // page/scroll default and button activation are suppressed (v2.7).
  if (typeof document !== "undefined") {
    document.addEventListener("keydown", onKeyDown, true);
  }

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
      if (flashFrame !== null) {
        cancelAnimationFrame(flashFrame);
        flashFrame = null;
      }
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerCancel);
      canvas.removeEventListener("pointerleave", onPointerLeave);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("contextmenu", onContextMenu);
      if (typeof document !== "undefined") {
        document.removeEventListener("keydown", onKeyDown, true);
      }
      stroke = null;
      previewCells = [];
      flashes = [];
      root.remove();
    },
    setClip(next: Clip): void {
      history.reset(next);
      clip = next;
      stroke = null;
      previewCells = [];
      pointerId = null;
      hoverPitch = null;
      flashes = [];
      lastPlayTick = transport?.tick ?? 0;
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
    setKey,
    setInstrument,
    setTransport
  };
}
