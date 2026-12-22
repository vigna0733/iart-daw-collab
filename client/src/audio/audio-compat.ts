/**
 * Small Web Audio compatibility helpers for mobile browsers.
 *
 * - Some older Safari / Android WebView builds lack `AudioContext.createStereoPanner`;
 *   the rest of the engine can fall back to a plain mono gain node without
 *   failing graph construction (which previously left the whole page silent).
 * - Mobile browsers also require a real user gesture to start an AudioContext;
 *   `warmUpAudioContext` plays a one-sample silent buffer and
 *   `resumeAudioContext` waits (with a timeout) for the context to run.
 */

export interface StereoPannerCompat {
  readonly node: AudioNode;
  /**
   * Sets the stereo position (-1..1). When `when` + `timeConstant` are given,
   * the native panner smooths the move like `setTargetAtTime`.
   */
  setPan(value: number, when?: number, timeConstant?: number): void;
}

function clampPan(value: number): number {
  return Math.max(-1, Math.min(1, Number.isFinite(value) ? value : 0));
}

export function createStereoPannerCompat(ctx: BaseAudioContext): StereoPannerCompat {
  if (typeof ctx.createStereoPanner === "function") {
    const panner = ctx.createStereoPanner();
    return {
      node: panner,
      setPan(value: number, when?: number, timeConstant?: number): void {
        const pan = clampPan(value);
        if (when !== undefined && timeConstant !== undefined) {
          panner.pan.setTargetAtTime(pan, Math.max(when, ctx.currentTime), timeConstant);
        } else {
          panner.pan.value = pan;
        }
      }
    };
  }
  // Old Safari / WebView fallback: keep audio alive, just skip stereo panning.
  const mono = ctx.createGain();
  return {
    node: mono,
    setPan(): void {
      // Panning unavailable; the channel stays centered.
    }
  };
}

/**
 * Plays a one-sample silent buffer on the destination. iOS Safari needs some
 * source to start inside (or immediately after) a user gesture before later
 * scheduled sources become audible; browsers without Web Audio internals just
 * ignore failures here.
 */
export function warmUpAudioContext(ctx: BaseAudioContext): void {
  try {
    const buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.start(0);
  } catch {
    // Warm-up is best-effort only.
  }
}

/**
 * Resumes a suspended/interrupted context and verifies it is actually running.
 * Throws a user-readable error when the browser still blocks audio (for
 * example when the call did not happen inside a touch/click gesture) so the UI
 * can ask the user to tap Play again.
 */
export async function resumeAudioContext(
  ctx: AudioContext,
  timeoutMs = 1800
): Promise<void> {
  const currentState = (): string => ctx.state;
  warmUpAudioContext(ctx);
  if (currentState() === "running") {
    return;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    if (typeof ctx.resume === "function") {
      const timeout = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
      });
      await Promise.race([ctx.resume().catch(() => undefined), timeout]);
    }
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
  if (currentState() !== "running") {
    throw new Error("浏览器阻止了音频播放，请再点一次播放按钮重试。");
  }
}
