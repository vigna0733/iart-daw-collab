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
 * Starts a context inside the user gesture before any heavy graph construction:
 * plays the silent warm-up buffer and invokes `resume()` synchronously. Returns
 * the pending resume promise (or null when already running) so the caller can
 * await `awaitAudioContextRunning` after building the audio graph.
 */
export function primeAudioContext(ctx: AudioContext): Promise<void> | null {
  warmUpAudioContext(ctx);
  if ((ctx.state as string) === "running") {
    return null;
  }
  if (typeof ctx.resume !== "function") {
    return null;
  }
  try {
    return Promise.resolve(ctx.resume()).catch(() => undefined);
  } catch {
    return Promise.resolve();
  }
}

/**
 * Waits for a previously primed/running context and verifies the state. Throws
 * a user-readable error when the browser still blocks audio (for example when
 * the call did not happen inside a touch/click gesture).
 */
export async function awaitAudioContextRunning(
  ctx: AudioContext,
  resumePromise?: Promise<void> | null,
  timeoutMs = 1800
): Promise<void> {
  const currentState = (): string => ctx.state;
  if (currentState() === "running") {
    return;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const waiting =
      resumePromise ??
      (typeof ctx.resume === "function"
        ? Promise.resolve(ctx.resume()).catch(() => undefined)
        : Promise.resolve());
    const timeout = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, timeoutMs);
    });
    await Promise.race([waiting, timeout]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
  if (currentState() !== "running") {
    throw new Error("浏览器阻止了音频播放，请再点一次播放按钮重试。");
  }
}

/**
 * Resumes a suspended/interrupted context and verifies it is actually running.
 * Throws a user-readable error when the browser still blocks audio so the UI
 * can ask the user to tap Play again.
 */
export async function resumeAudioContext(
  ctx: AudioContext,
  timeoutMs = 1800
): Promise<void> {
  warmUpAudioContext(ctx);
  if ((ctx.state as string) === "running") {
    return;
  }
  const resumePromise =
    typeof ctx.resume === "function"
      ? Promise.resolve(ctx.resume()).catch(() => undefined)
      : null;
  await awaitAudioContextRunning(ctx, resumePromise, timeoutMs);
}

/**
 * Mobile browsers (especially Android WebViews and older phones) struggle with
 * long stereo convolution reverbs. Keep the reverb character but cap impulse
 * lengths on phones so the audio render thread can keep up; desktop/offline
 * rendering stays bit-for-bit unchanged.
 */
export const MOBILE_MAX_REVERB_SECONDS = 1.8;

const MOBILE_USER_AGENT = /Android|iPhone|iPad|iPod|Mobile/i;

export function isMobileUserAgent(userAgent: string): boolean {
  return MOBILE_USER_AGENT.test(userAgent);
}

export function isMobileAudioEnvironment(): boolean {
  if (typeof navigator === "undefined") {
    return false;
  }
  return isMobileUserAgent(navigator.userAgent ?? "");
}

export function capReverbSecondsForMobile(
  seconds: number,
  mobile: boolean = isMobileAudioEnvironment()
): number {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 1;
  return mobile ? Math.min(safe, MOBILE_MAX_REVERB_SECONDS) : safe;
}
