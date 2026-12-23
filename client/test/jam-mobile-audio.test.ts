import { describe, expect, it, vi } from "vitest";
import {
  MOBILE_MAX_REVERB_SECONDS,
  awaitAudioContextRunning,
  capReverbSecondsForMobile,
  createStereoPannerCompat,
  isMobileUserAgent,
  primeAudioContext,
  resumeAudioContext,
  warmUpAudioContext
} from "../src/audio/audio-compat";
import { createJamEngine } from "../src/audio/jam";

interface FakePanner {
  pan: {
    value: number;
    setTargetAtTime: ReturnType<typeof vi.fn>;
  };
}

function fakeContext(options: {
  withPanner?: boolean;
  state?: "running" | "suspended" | "closed";
  resumeTo?: "running" | "suspended";
  resumeRejects?: boolean;
} = {}) {
  const counters = { warmUps: 0, resumes: 0 };
  const destination = {};
  const panner: FakePanner = {
    pan: {
      value: 0,
      setTargetAtTime: vi.fn((value: number) => {
        panner.pan.value = value;
      })
    }
  };
  const ctx: Record<string, unknown> = {
    sampleRate: 44100,
    currentTime: 0,
    destination,
    state: options.state ?? "running",
    createGain: () => ({ gain: { value: 1, setTargetAtTime: vi.fn() }, connect: vi.fn() }),
    createBuffer: () => ({}),
    createBufferSource: () => ({
      buffer: null,
      connect: vi.fn(),
      start: vi.fn(() => {
        counters.warmUps += 1;
      })
    }),
    resume: vi.fn(() => {
      counters.resumes += 1;
      if (options.resumeRejects) {
        return Promise.reject(new Error("blocked"));
      }
      if (options.resumeTo) {
        ctx.state = options.resumeTo;
      }
      return Promise.resolve();
    })
  };
  if (options.withPanner !== false) {
    ctx.createStereoPanner = () => panner;
  }
  return { ctx: ctx as unknown as AudioContext, counters, panner };
}

describe("mobile Web Audio compatibility", () => {
  it("uses native stereo panners when available and falls back to mono gain", () => {
    const native = fakeContext({ withPanner: true });
    const nativeCompat = createStereoPannerCompat(native.ctx);
    expect(nativeCompat.node).toBe(native.panner);
    nativeCompat.setPan(0.6);
    expect(native.panner.pan.value).toBeCloseTo(0.6);
    nativeCompat.setPan(-0.25, 1, 0.02);
    expect(native.panner.pan.setTargetAtTime).toHaveBeenCalledWith(-0.25, 1, 0.02);

    const fallback = fakeContext({ withPanner: false });
    const mono = createStereoPannerCompat(fallback.ctx as unknown as BaseAudioContext);
    expect(mono.node).not.toBe(fallback.panner);
    expect(() => mono.setPan(0.8)).not.toThrow();
    expect(() => mono.setPan(-1, 1, 0.02)).not.toThrow();
  });

  it("warm-up plays a silent buffer and running contexts need no resume", async () => {
    const { ctx, counters } = fakeContext({ state: "running" });
    warmUpAudioContext(ctx as unknown as BaseAudioContext);
    expect(counters.warmUps).toBe(1);

    await resumeAudioContext(ctx);
    expect(counters.resumes).toBe(0);
    expect(counters.warmUps).toBe(2);
  });

  it("resumes suspended contexts and rejects when the browser still blocks audio", async () => {
    const unlocked = fakeContext({ state: "suspended", resumeTo: "running" });
    await expect(resumeAudioContext(unlocked.ctx)).resolves.toBeUndefined();
    expect(unlocked.counters.resumes).toBe(1);

    const blocked = fakeContext({ state: "suspended", resumeTo: "suspended" });
    await expect(resumeAudioContext(blocked.ctx, 5)).rejects.toThrow(
      "浏览器阻止了音频播放"
    );

    const rejected = fakeContext({ state: "suspended", resumeRejects: true });
    await expect(resumeAudioContext(rejected.ctx, 5)).rejects.toThrow(
      "浏览器阻止了音频播放"
    );
  });

  it("primes audio inside the gesture before awaiting the graph-ready state", async () => {
    const unlocked = fakeContext({ state: "suspended", resumeTo: "running" });
    const resumePromise = primeAudioContext(unlocked.ctx);
    expect(resumePromise).toBeInstanceOf(Promise);
    expect(unlocked.counters.warmUps).toBe(1);
    expect(unlocked.counters.resumes).toBe(1);
    await expect(awaitAudioContextRunning(unlocked.ctx, resumePromise, 20)).resolves.toBeUndefined();

    const alreadyRunning = fakeContext({ state: "running" });
    expect(primeAudioContext(alreadyRunning.ctx)).toBeNull();
    expect(alreadyRunning.counters.resumes).toBe(0);

    const blocked = fakeContext({ state: "suspended", resumeTo: "suspended" });
    const blockedPromise = primeAudioContext(blocked.ctx);
    await expect(
      awaitAudioContextRunning(blocked.ctx, blockedPromise, 5)
    ).rejects.toThrow("浏览器阻止了音频播放");
  });

  it("caps reverb impulse lengths only on mobile user agents", () => {
    const androidChrome =
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";
    const iphone =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148";
    const windows =
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36";
    expect(isMobileUserAgent(androidChrome)).toBe(true);
    expect(isMobileUserAgent(iphone)).toBe(true);
    expect(isMobileUserAgent(windows)).toBe(false);

    expect(MOBILE_MAX_REVERB_SECONDS).toBe(1.8);
    expect(capReverbSecondsForMobile(9, true)).toBe(1.8);
    expect(capReverbSecondsForMobile(9, false)).toBe(9);
    expect(capReverbSecondsForMobile(1.2, true)).toBe(1.2);
    expect(capReverbSecondsForMobile(Number.NaN, true)).toBe(1);
  });

  it("exposes audio-state, live FX, sensor overlay and probe hooks on the jam engine", () => {
    const engine = createJamEngine();
    expect(engine.getAudioState?.()).toBe("off");
    expect(typeof engine.probeAudio).toBe("function");
    expect(() => engine.setLiveFx?.({ lofi: 0.4 })).not.toThrow();
    expect(() => engine.setLiveFx?.(null)).not.toThrow();
    expect(() => engine.setSensorNoteProvider?.(() => null)).not.toThrow();
    expect(() => engine.setSensorNoteProvider?.(null)).not.toThrow();
    engine.dispose();
  });
});
