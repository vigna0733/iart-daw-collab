import { createClip, createNote } from "@iart/shared";
import { mountDrawBoard } from "./features/drawboard/DrawBoard";

/**
 * M4 performance harness (NFR-1: a 200-note clip must keep ≥ 50 fps while
 * dragging on desktop Chrome).
 *
 * It mounts the real editor with 200 notes and no stored strokes (so the
 * fallback renderer runs), then plays a scripted drag while a fake transport
 * advances the playhead every frame. Frame intervals are collected with rAF
 * and reported as p50 / p95 / max plus the implied fps.
 *
 * This page is a measurement tool, not part of the product; open it at
 * `/drawboard-perf.html` while `pnpm dev` is running.
 */

const BAR = 3840;
const NOTES = 200;
const FRAMES = 300;

const container = document.getElementById("app");
if (!container) {
  throw new Error("#app element not found");
}

const clip = createClip({
  name: `Perf · ${NOTES} notes`,
  start: 0,
  duration: BAR * 8,
  notes: Array.from({ length: NOTES }, (_, index) =>
    createNote({
      pitch: 48 + ((index * 5) % 29),
      start: (index % 128) * 240,
      duration: 240,
      velocity: 80 + (index % 40)
    })
  )
});

const transport = {
  tick: 0,
  playing: true,
  canPlay: true,
  onPlay() {},
  onPause() {},
  onStop() {}
};

const handle = mountDrawBoard(container, {
  clip,
  ppq: 960,
  grid: 16,
  color: "amber",
  key: { root: 5, mode: "blues" },
  transport
});

const overlay = document.createElement("div");
overlay.style.cssText = [
  "position:fixed",
  "top:10px",
  "right:10px",
  "z-index:9",
  "padding:10px 12px",
  "border-radius:8px",
  "background:rgba(12,16,24,.92)",
  "border:1px solid #3a4660",
  "color:#e7e9ef",
  'font:12px/1.5 system-ui,sans-serif',
  "white-space:pre",
  "min-width:210px"
].join(";");
overlay.textContent = "准备测量…";
document.body.appendChild(overlay);

const canvasElement = container.querySelector("canvas");
if (!canvasElement) {
  throw new Error("draw board canvas missing");
}
const canvas: HTMLCanvasElement = canvasElement as HTMLCanvasElement;

function percentile(sorted: number[], ratio: number): number {
  if (sorted.length === 0) {
    return 0;
  }
  const index = Math.min(
    sorted.length - 1,
    Math.max(0, Math.round((sorted.length - 1) * ratio))
  );
  return sorted[index] ?? 0;
}

function format(summary: { frames: number; fps: number; p50: number; p95: number; max: number }): string {
  return [
    `${NOTES} 音符 · ${summary.frames} 帧`,
    `平均 ${summary.fps.toFixed(1)} fps`,
    `p50 ${summary.p50.toFixed(1)} ms`,
    `p95 ${summary.p95.toFixed(1)} ms`,
    `max ${summary.max.toFixed(1)} ms`,
    summary.fps >= 50 ? "✅ ≥ 50fps" : "❌ < 50fps"
  ].join("\n");
}

function measure(): void {
  const rect = canvas.getBoundingClientRect();
  const frames: number[] = [];
  let last = 0;
  let frame = 0;
  let dragging = false;

  function pointer(type: string, x: number, y: number): void {
    canvas.dispatchEvent(
      new PointerEvent(type, {
        pointerId: 1,
        pointerType: "mouse",
        button: type === "pointerup" ? 0 : 0,
        buttons: type === "pointerup" ? 0 : 1,
        clientX: rect.left + x,
        clientY: rect.top + y,
        bubbles: true
      })
    );
  }

  function stop(): void {
    if (dragging) {
      dragging = false;
      pointer("pointerup", rect.width - 12, rect.height / 2);
    }
    const sorted = [...frames].sort((left, right) => left - right);
    const total = frames.reduce((sum, delta) => sum + delta, 0);
    const summary = {
      frames: frames.length,
      fps: total > 0 ? (frames.length * 1000) / total : 0,
      p50: percentile(sorted, 0.5),
      p95: percentile(sorted, 0.95),
      max: sorted[sorted.length - 1] ?? 0
    };
    overlay.textContent = format(summary);
    console.table(summary);
  }

  function step(now: number): void {
    if (last > 0 && frame > 2) {
      frames.push(now - last);
    }
    last = now;

    // Keep the playhead and note flashes alive during the measurement.
    transport.tick = (transport.tick + 480) % clip.duration;
    handle.setTransport({ ...transport });

    const progress = Math.min(1, frame / (FRAMES * 0.8));
    const x = 12 + progress * (rect.width - 24);
    const y = rect.height * (0.5 + Math.sin(frame / 9) * 0.32);
    if (!dragging) {
      dragging = true;
      pointer("pointerdown", x, y);
    } else {
      pointer("pointermove", x, y);
    }

    frame += 1;
    if (frame >= FRAMES) {
      stop();
      return;
    }
    requestAnimationFrame(step);
  }

  overlay.textContent = "测量中…拖动 + 播放指针";
  requestAnimationFrame(step);
}

// Wait one frame so the board has measured its canvas.
requestAnimationFrame(() => requestAnimationFrame(measure));

// Expose for console re-runs.
(window as unknown as { perf: { measure(): void; handle: typeof handle } }).perf = {
  measure,
  handle
};
