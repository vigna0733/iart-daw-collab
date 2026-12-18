import { validateClip } from "@iart/shared";
import type { Clip, GridDivision, InstrumentRef, Note, ProjectRhythm, TimeSignature } from "@iart/shared";
import type { EditorTransport, TrackColor } from "../arrangement/contracts";
import { deleteNote } from "../pianoroll/commands";
import { EditHistory } from "../pianoroll/undoStack";
import {
  createViewport,
  gridUnit,
  hitTestNote,
  pitchName,
  scrollBy,
  scrollYForPitch,
  xToTick,
  yToPitch,
  zoomAt,
  type PianoRollViewport
} from "../pianoroll/grid";
import { drawBoard, type RenderMode } from "./board-render";
import { clamp, element, ensureStyles } from "./board-dom";
import {
  applyStroke,
  appendStroke,
  availableDensities,
  cellsFromStroke,
  drumPitchForY,
  drumZoneIndex,
  DRUM_ZONES,
  FIXED_VELOCITY,
  defaultRandomStyle,
  gridForDensity,
  isDrumTrack,
  keyLabel,
  RANDOM_DENSITIES,
  randomPattern,
  randomStyleOptions,
  removeStrokesAt,
  scalePitchSet,
  snapToScale,
  strokeFromPoints,
  strokeSpeed,
  velocityForStroke,
  type Cell,
  type Density,
  type DrawTool,
  type MusicalKey,
  type RandomDensity,
  type RandomStyle,
  type StrokePoint
} from "./path";
import type { BarHarmony } from "./harmony";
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
  /** Project rhythm (v2.17): the drum groove source for the random generator. */
  rhythm?: ProjectRhythm | null;
  /** Per-bar chord context inferred from the other tracks (v2.18). */
  harmony?: readonly BarHarmony[] | null;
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
  setRhythm(rhythm: ProjectRhythm | null): void;
  setHarmony(harmony: readonly BarHarmony[] | null): void;
  setTransport(transport: EditorTransport | null): void;
}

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
  let activeInstrument: InstrumentRef | undefined = options.instrument;
  let projectRhythm: ProjectRhythm | null = options.rhythm ?? null;
  let barHarmony: readonly BarHarmony[] | null = options.harmony ?? null;
  let randomStyle: RandomStyle = defaultRandomStyle(drumMode, activeInstrument);
  let randomDensity: RandomDensity = "medium";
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
  const randomStyleSelect = element("select", "db-select");
  randomStyleSelect.title = "随机风格：按乐器与调式生成不同乐句（可撤销）";
  randomStyleSelect.setAttribute("aria-label", "随机风格");
  const randomDensitySelect = element("select", "db-select");
  randomDensitySelect.title = "随机密度：稀疏 / 适中 / 密集";
  randomDensitySelect.setAttribute("aria-label", "随机密度");
  for (const option of RANDOM_DENSITIES) {
    const node = document.createElement("option");
    node.value = option.id;
    node.textContent = option.label;
    randomDensitySelect.append(node);
  }
  randomDensitySelect.value = randomDensity;
  randomDensitySelect.addEventListener("change", () => {
    randomDensity = (randomDensitySelect.value as RandomDensity) || "medium";
  });
  randomStyleSelect.addEventListener("change", () => {
    randomStyle = (randomStyleSelect.value as RandomStyle) || defaultRandomStyle(drumMode, activeInstrument);
  });
  function syncRandomStyles(): void {
    const optionsList = randomStyleOptions(drumMode);
    randomStyleSelect.textContent = "";
    for (const option of optionsList) {
      const node = document.createElement("option");
      node.value = option.id;
      node.textContent = option.label;
      randomStyleSelect.append(node);
    }
    if (!optionsList.some((option) => option.id === randomStyle)) {
      randomStyle = defaultRandomStyle(drumMode, activeInstrument);
    }
    randomStyleSelect.value = randomStyle;
  }
  syncRandomStyles();
  const randomButton = element("button", "db-btn", "随机");
  randomButton.type = "button";
  randomButton.title = "按所选风格与密度生成（可撤销）";
  editGroup.append(clearButton, randomStyleSelect, randomDensitySelect, randomButton);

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

  function render(): void {
    if (!context2d) {
      return;
    }
    drawBoard({
      ctx: context2d,
      viewport,
      theme,
      clip,
      drumMode,
      renderMode,
      hoverPitch,
      projectKey,
      snapEnabled,
      keyPitches,
      transport,
      flashes,
      stroke,
      previewCells,
      tool,
      unitTicks: unit()
    });

    pitchReadout.textContent =
      hoverPitch === null
        ? ""
        : drumMode
          ? (DRUM_ZONES[drumZoneIndex(hoverPitch)]?.label ?? "")
          : pitchName(hoverPitch);
    undoButton.disabled = readonly || !history.canUndo();
    redoButton.disabled = readonly || !history.canRedo();
    clearButton.disabled = readonly || (clip.notes.length === 0 && (clip.strokes?.length ?? 0) === 0);
    randomStyleSelect.disabled = readonly;
    randomDensitySelect.disabled = readonly;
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
    const previousInstrument = activeInstrument;
    const previousDefault = defaultRandomStyle(wasDrum, previousInstrument);
    activeInstrument = next;
    drumMode = isDrumTrack(next);
    // Follow the instrument's recommended style unless the user picked one.
    if (randomStyle === previousDefault) {
      randomStyle = defaultRandomStyle(drumMode, activeInstrument);
    }
    syncRandomStyles();
    if (wasDrum !== drumMode) {
      stroke = null;
      previewCells = [];
      hoverPitch = null;
    }
    render();
  }

  function setRhythm(next: ProjectRhythm | null): void {
    projectRhythm = next;
  }

  function setHarmony(next: readonly BarHarmony[] | null): void {
    barHarmony = next;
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
      drum: drumMode,
      instrument: activeInstrument,
      rhythm: projectRhythm,
      harmony: barHarmony,
      style: randomStyle,
      density: randomDensity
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
      auditionAt.clear();
      pointerId = null;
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
    setRhythm,
    setHarmony,
    setTransport
  };
}