import { createClip, createNote } from "@iart/shared";
import type { Clip } from "@iart/shared";
import { mountPianoRoll } from "./features/pianoroll/PianoRoll";

/**
 * D-group dev harness. This page exists only to exercise the piano roll in a
 * browser; it is NOT the product UI and `client/src/main.ts` is intentionally
 * left untouched. Open it at `/pianoroll.html` while running `pnpm dev`.
 */
const demoClip: Clip = createClip({
  name: "D 组自测 · Lead",
  start: 0,
  duration: 7680,
  notes: [
    createNote({ pitch: 60, start: 0, duration: 480 }),
    createNote({ pitch: 63, start: 480, duration: 480 }),
    createNote({ pitch: 67, start: 960, duration: 960 }),
    createNote({ pitch: 72, start: 1920, duration: 480 }),
    createNote({ pitch: 70, start: 2400, duration: 480 }),
    createNote({ pitch: 76, start: 2880, duration: 1920 }),
    createNote({ pitch: 76, start: 5760, duration: 240, velocity: 60 }),
    createNote({ pitch: 74, start: 6240, duration: 480, velocity: 80 })
  ]
});

const container = document.getElementById("app");
if (!container) {
  throw new Error("#app element not found");
}

/** Tiny oscillator audition so the harness does not depend on sampler assets. */
let audio: AudioContext | null = null;
function preview(pitch: number, velocity: number): void {
  if (!audio) {
    audio = new AudioContext();
  }
  if (audio.state === "suspended") {
    void audio.resume();
  }
  const now = audio.currentTime;
  const oscillator = audio.createOscillator();
  const gain = audio.createGain();
  oscillator.type = "triangle";
  oscillator.frequency.value = 440 * 2 ** ((pitch - 69) / 12);
  const peak = Math.max(0.05, (velocity / 127) * 0.3);
  gain.gain.setValueAtTime(peak, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);
  oscillator.connect(gain).connect(audio.destination);
  oscillator.start(now);
  oscillator.stop(now + 0.35);
}

const handle = mountPianoRoll(container, {
  clip: demoClip,
  ppq: 960,
  grid: 16,
  onPreview: preview,
  onChange: (next) => {
    // Exposed for manual verification; the real integration is C's job.
    console.log(`[pianoroll] ${next.notes.length} notes`);
  }
});

// Handy for console experiments while testing.
(window as unknown as { pianoRoll: unknown }).pianoRoll = handle;
