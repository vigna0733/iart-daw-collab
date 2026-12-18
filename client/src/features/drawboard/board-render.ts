import type { Clip, ClipStroke } from "@iart/shared";
import type { EditorTransport } from "../arrangement/contracts";
import {
  barUnit,
  beatUnit,
  isBlackKey,
  noteToRect,
  pitchName,
  pitchToY,
  tickToX,
  xToTick,
  type NoteRect,
  type PianoRollViewport
} from "../pianoroll/grid";
import {
  cellsFromNotes,
  drumZoneIndex,
  DRUM_ZONES,
  mergeRuns,
  strokeChains,
  strokeCoversRun,
  type Cell,
  type DrawTool,
  type MusicalKey,
  type StrokePoint
} from "./path";
import type { DrawTheme } from "./theme";

/**
 * Canvas painting for the draw board.
 *
 * Everything here reads a `BoardFrame` snapshot of the editor state and draws;
 * it never mutates editor state, so the interaction code in `DrawBoard.ts` keeps
 * owning gestures, undo and validation. Called once per dirty frame.
 */

export type RenderMode = "blocks" | "strokes" | "both";

export interface Flash {
  pitch: number;
  start: number;
  at: number;
}

export interface BoardFrame {
  ctx: CanvasRenderingContext2D;
  viewport: PianoRollViewport;
  theme: DrawTheme;
  clip: Clip;
  drumMode: boolean;
  renderMode: RenderMode;
  hoverPitch: number | null;
  projectKey: MusicalKey | null;
  snapEnabled: boolean;
  keyPitches: ReadonlySet<number>;
  transport: EditorTransport | null;
  flashes: readonly Flash[];
  stroke: readonly StrokePoint[] | null;
  previewCells: readonly Cell[];
  tool: DrawTool;
  /** Grid unit of the current density, in ticks. */
  unitTicks: number;
}

function yForPitch(pitch: number, viewport: PianoRollViewport, drumMode: boolean): number {
  if (drumMode) {
    const band = viewport.height / DRUM_ZONES.length;
    return drumZoneIndex(pitch) * band + band / 2;
  }
  return pitchToY(pitch, viewport) + viewport.pxPerPitch / 2;
}

function noteRectFor(note: { pitch: number; start: number; duration: number }, frame: BoardFrame): NoteRect {
  const x = tickToX(note.start, frame.viewport);
  const w = Math.max(2, note.duration * frame.viewport.pxPerTick);
  if (frame.drumMode) {
    const band = frame.viewport.height / DRUM_ZONES.length;
    const h = Math.max(6, band * 0.42);
    return { x, y: drumZoneIndex(note.pitch) * band + band * 0.29, w, h };
  }
  return noteToRect({ ...note, velocity: 100, id: "" }, frame.viewport);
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

function renderPitchRows(frame: BoardFrame): void {
  const { ctx, viewport, theme, hoverPitch, projectKey, snapEnabled, keyPitches } = frame;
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

function renderDrumRows(frame: BoardFrame): void {
  const { ctx, viewport, theme, hoverPitch } = frame;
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

function renderGridLines(frame: BoardFrame): void {
  const { ctx, viewport, theme } = frame;
  const width = viewport.width;
  const height = viewport.height;
  const bar = barUnit(viewport);
  const beat = beatUnit(viewport);
  const gridStep = frame.unitTicks;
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

function renderClipEnd(frame: BoardFrame): void {
  const { ctx, viewport, theme, clip } = frame;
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

function activeFlashKeys(flashes: readonly Flash[], now: number): Set<string> {
  const keys = new Set<string>();
  for (const flash of flashes) {
    if (now - flash.at < 460) {
      keys.add(`${flash.pitch}:${flash.start}`);
    }
  }
  return keys;
}

function renderNotesAsBlocks(frame: BoardFrame, glowing: Set<string>): void {
  const { ctx, clip, viewport, theme } = frame;
  for (const note of clip.notes) {
    const rect = noteRectFor(note, frame);
    if (rect.x + rect.w < 0 || rect.x > viewport.width || rect.y + rect.h < 0 || rect.y > viewport.height) {
      continue;
    }
    const lit = glowing.has(`${note.pitch}:${note.start}`);
    ctx.save();
    ctx.globalAlpha = lit ? 1 : Math.min(1, Math.max(0.35, 0.45 + (note.velocity / 127) * 0.55));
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
}

/** Fallback when a clip has no stored gestures: one path per reconstructed chain. */
function drawStrokePath(frame: BoardFrame, color: string, alpha: number, lineWidth: number): void {
  const { ctx, viewport, clip, unitTicks } = frame;
  const chains = strokeChains(clip.notes, unitTicks)
    .map((chain) => chain.filter((run) => run.startStep * unitTicks < clip.duration))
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
      const x0 = tickToX(run.startStep * unitTicks, viewport);
      const x1 = tickToX((run.startStep + run.lengthSteps) * unitTicks, viewport);
      const y = yForPitch(run.pitch, viewport, frame.drumMode);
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

/** Stored gestures are the author's actual hand, chords included. */
function drawSavedStrokes(
  frame: BoardFrame,
  strokes: readonly ClipStroke[],
  alpha: number,
  lineWidth: number
): void {
  const { ctx, viewport, theme } = frame;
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
        yForPitch(point.pitch, viewport, frame.drumMode),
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
      const y = yForPitch(point.pitch, viewport, frame.drumMode);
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
  frame: BoardFrame,
  strokes: readonly ClipStroke[],
  alpha: number,
  lineWidth: number
): void {
  const { ctx, viewport, theme, clip, unitTicks } = frame;
  const runs = mergeRuns(cellsFromNotes(clip.notes, unitTicks)).filter(
    (run) =>
      run.startStep * unitTicks < clip.duration &&
      !strokes.some((stroke) => strokeCoversRun(stroke, run, unitTicks))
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
    const x0 = tickToX(run.startStep * unitTicks, viewport);
    const x1 = tickToX((run.startStep + run.lengthSteps) * unitTicks, viewport);
    const y = yForPitch(run.pitch, viewport, frame.drumMode);
    ctx.beginPath();
    ctx.moveTo(x0, y);
    ctx.lineTo(x1, y);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Live preview while the pointer is down: the hand itself, not the notes it
 * will write. Notes only appear on release.
 */
function renderPreview(frame: BoardFrame): void {
  const { ctx, viewport, theme, stroke, previewCells, tool, unitTicks } = frame;
  if (!stroke || stroke.length === 0) {
    return;
  }
  const color = tool === "erase" ? theme.erase : theme.stroke;
  const lineWidth = Math.max(
    3,
    Math.min(7, (frame.drumMode ? viewport.height / 3 : viewport.pxPerPitch) * 0.28)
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
        tickToX((cell.step + 0.5) * unitTicks, viewport),
        yForPitch(cell.pitch, viewport, frame.drumMode),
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
      const x = tickToX((cell.step + 0.5) * unitTicks, viewport);
      const y = yForPitch(cell.pitch, viewport, frame.drumMode);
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

function renderPlayhead(frame: BoardFrame): void {
  const { ctx, viewport, theme, transport } = frame;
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

function renderFlashBlooms(frame: BoardFrame, now: number): void {
  const { ctx, viewport, flashes } = frame;
  for (const flash of flashes) {
    const age = now - flash.at;
    if (age < 0 || age > 460) {
      continue;
    }
    const x = tickToX(flash.start, viewport);
    const y = yForPitch(flash.pitch, viewport, frame.drumMode);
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

function renderEmptyState(frame: BoardFrame): void {
  const { ctx, viewport, theme, clip } = frame;
  if (clip.notes.length > 0) {
    return;
  }
  ctx.fillStyle = theme.muted;
  ctx.font = "600 15px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("画一条线，然后按播放", viewport.width / 2, viewport.height / 2);
  ctx.font = "12px system-ui, sans-serif";
  ctx.fillStyle = theme.label;
  ctx.fillText(
    frame.drumMode
      ? "横向是时间 · 纵向是底鼓/军鼓/踩镲 · 松开即落成音符"
      : "横向是时间 · 纵向是音高 · 松开即落成音符",
    viewport.width / 2,
    viewport.height / 2 + 22
  );
  ctx.textAlign = "start";
  ctx.textBaseline = "alphabetic";
}

/** Paints one frame. The caller owns timing (rAF) and toolbar state. */
export function drawBoard(frame: BoardFrame): void {
  const { ctx, viewport, theme, clip, renderMode, flashes } = frame;
  ctx.clearRect(0, 0, viewport.width, viewport.height);
  ctx.fillStyle = theme.canvasBg;
  ctx.fillRect(0, 0, viewport.width, viewport.height);

  if (frame.drumMode) {
    renderDrumRows(frame);
  } else {
    renderPitchRows(frame);
  }
  renderGridLines(frame);
  renderClipEnd(frame);

  const now = performance.now();
  const glowing = activeFlashKeys(flashes, now);
  if (renderMode !== "strokes") {
    renderNotesAsBlocks(frame, glowing);
  }
  if (renderMode !== "blocks") {
    const alpha = renderMode === "both" ? 0.75 : 1;
    const lineWidth = Math.max(
      3,
      Math.min(7, (frame.drumMode ? viewport.height / 3 : viewport.pxPerPitch) * 0.28)
    );
    const saved: readonly ClipStroke[] = clip.strokes ?? [];
    if (saved.length > 0) {
      drawSavedStrokes(frame, saved, alpha, lineWidth);
      drawUncoveredRuns(frame, saved, alpha, lineWidth);
    } else {
      drawStrokePath(frame, theme.stroke, alpha, lineWidth);
    }
  }

  renderPreview(frame);
  renderPlayhead(frame);
  renderFlashBlooms(frame, now);
  renderEmptyState(frame);
}
