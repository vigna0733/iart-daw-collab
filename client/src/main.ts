import {
  formatBarBeatTick,
  snapshotEndTick,
  type InstrumentRef,
  type TrackEffects
} from "@iart/shared";
import { createAudioEngine } from "./audio/engine.js";
import { SYNTH_PRESETS } from "./audio/presets.js";
import { SAMPLER_DEFINITIONS } from "./audio/sampler.js";
import { createDemoSnapshot } from "./demo.js";

const snapshot = createDemoSnapshot();
const engine = createAudioEngine();
engine.loadSnapshot(snapshot);

// Dev harness hook: allows manual poking from the browser console.
declare global {
  interface Window {
    __audioEngine?: typeof engine;
  }
}
window.__audioEngine = engine;

const endTick = snapshotEndTick(snapshot);

function must<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error(`missing element #${id}`);
  }
  return element as T;
}

const positionEl = must<HTMLSpanElement>("position");
const statusEl = must<HTMLSpanElement>("status");
const seekEl = must<HTMLInputElement>("seek");
const mixerEl = must<HTMLDivElement>("mixer");

seekEl.max = String(endTick);
seekEl.step = "1";

function renderPosition(tick: number): void {
  positionEl.textContent = `${formatBarBeatTick(
    tick,
    snapshot.timeSignature,
    snapshot.ppq
  )}  ·  tick ${Math.round(tick)}`;
  seekEl.value = String(Math.round(tick));
}

engine.onPosition(renderPosition);
engine.onEnded(() => {
  statusEl.textContent = "播放结束";
});

const instrumentOptions: Array<{
  value: string;
  label: string;
  ref: InstrumentRef;
}> = [
  ...Object.values(SYNTH_PRESETS).map((preset) => ({
    value: `synth:${preset.id}`,
    label: `Synth · ${preset.label}`,
    ref: { kind: "synth" as const, preset: preset.id }
  })),
  ...Object.values(SAMPLER_DEFINITIONS).map((definition) => ({
    value: `sampler:${definition.id}`,
    label: `Sample · ${definition.label}`,
    ref: { kind: "sampler" as const, preset: definition.id }
  }))
];

for (const track of snapshot.tracks) {
  const row = document.createElement("div");
  row.className = "track";

  const name = document.createElement("span");
  name.className = "track-name";
  name.textContent = track.name;

  const switches = document.createElement("div");
  switches.className = "track-switches";

  const muteButton = document.createElement("button");
  muteButton.type = "button";
  muteButton.className = "ms-btn";
  muteButton.textContent = "M";
  muteButton.title = "静音";
  muteButton.classList.toggle("active", track.mixer.muted);
  muteButton.setAttribute("aria-pressed", String(track.mixer.muted));
  muteButton.addEventListener("click", () => {
    const muted = muteButton.classList.toggle("active");
    muteButton.setAttribute("aria-pressed", String(muted));
    engine.setTrackMuted(track.trackId, muted);
  });

  const soloButton = document.createElement("button");
  soloButton.type = "button";
  soloButton.className = "ms-btn";
  soloButton.textContent = "S";
  soloButton.title = "独奏";
  soloButton.classList.toggle("active", track.mixer.soloed);
  soloButton.setAttribute("aria-pressed", String(track.mixer.soloed));
  soloButton.addEventListener("click", () => {
    const soloed = soloButton.classList.toggle("active");
    soloButton.setAttribute("aria-pressed", String(soloed));
    engine.setTrackSoloed(track.trackId, soloed);
  });

  const fxButton = document.createElement("button");
  fxButton.type = "button";
  fxButton.className = "ms-btn fx-btn";
  fxButton.textContent = "FX";
  fxButton.title = "效果";
  fxButton.setAttribute("aria-expanded", "false");

  switches.append(muteButton, soloButton, fxButton);

  const effects: TrackEffects = {
    chorus: { ...track.effects.chorus },
    delay: { ...track.effects.delay },
    reverb: { ...track.effects.reverb }
  };
  fxButton.classList.toggle(
    "active",
    effects.chorus.mix > 0 ||
      effects.delay.mix > 0 ||
      effects.reverb.mix > 0
  );
  const fxPanel = document.createElement("div");
  fxPanel.className = "track-fx";
  fxPanel.hidden = true;

  const applyEffects = (): void => {
    engine.setTrackEffects(track.trackId, effects);
    const active =
      effects.chorus.mix > 0 ||
      effects.delay.mix > 0 ||
      effects.reverb.mix > 0;
    fxButton.classList.toggle("active", active);
  };

  const makeFxControl = (
    label: string,
    value: number,
    max: number,
    onChange: (next: number) => void
  ): HTMLLabelElement => {
    const wrapper = document.createElement("label");
    wrapper.className = "fx-control";
    const text = document.createElement("span");
    text.textContent = label;
    const input = document.createElement("input");
    input.type = "range";
    input.min = "0";
    input.max = String(max);
    input.step = "0.01";
    input.value = String(value);
    const output = document.createElement("span");
    output.className = "fx-value";
    output.textContent = value.toFixed(2);
    input.addEventListener("input", () => {
      const next = Number(input.value);
      output.textContent = next.toFixed(2);
      onChange(next);
    });
    wrapper.append(text, input, output);
    return wrapper;
  };

  fxPanel.append(
    makeFxControl("Chorus", effects.chorus.mix, 1, (value) => {
      effects.chorus.mix = value;
      applyEffects();
    }),
    makeFxControl("Delay", effects.delay.mix, 1, (value) => {
      effects.delay.mix = value;
      applyEffects();
    }),
    makeFxControl("Feedback", effects.delay.feedback, 0.85, (value) => {
      effects.delay.feedback = value;
      applyEffects();
    }),
    makeFxControl("Reverb", effects.reverb.mix, 1, (value) => {
      effects.reverb.mix = value;
      applyEffects();
    })
  );

  fxButton.addEventListener("click", () => {
    const open = fxPanel.hidden;
    fxPanel.hidden = !open;
    fxButton.setAttribute("aria-expanded", String(open));
  });

  const instrument = document.createElement("select");
  instrument.title = "音色";
  for (const option of instrumentOptions) {
    const element = document.createElement("option");
    element.value = option.value;
    element.textContent = option.label;
    instrument.append(element);
  }
  instrument.value = `${track.instrument.kind}:${track.instrument.preset}`;
  instrument.addEventListener("change", () => {
    const selected = instrumentOptions.find(
      (option) => option.value === instrument.value
    );
    if (!selected) {
      return;
    }
    statusEl.textContent = "切换音色 / 加载中…";
    engine
      .setTrackInstrument(track.trackId, selected.ref)
      .then(() => {
        statusEl.textContent = engine.isPlaying() ? "播放中" : "已切换";
      })
      .catch((error: unknown) => {
        console.error(error);
        statusEl.textContent = "音色切换失败";
      });
  });

  const volume = document.createElement("input");
  volume.type = "range";
  volume.min = "0";
  volume.max = "1";
  volume.step = "0.01";
  volume.value = String(track.mixer.volume);
  volume.title = "音量";

  const pan = document.createElement("input");
  pan.type = "range";
  pan.min = "-1";
  pan.max = "1";
  pan.step = "0.01";
  pan.value = String(track.mixer.pan);
  pan.title = "声相";

  const value = document.createElement("span");
  value.className = "track-value";
  const updateValue = (): void => {
    value.textContent = `vol ${Number(volume.value).toFixed(
      2
    )} · pan ${Number(pan.value).toFixed(2)}`;
  };
  updateValue();

  volume.addEventListener("input", () => {
    engine.setTrackMix(track.trackId, { volume: Number(volume.value) });
    updateValue();
  });
  pan.addEventListener("input", () => {
    engine.setTrackMix(track.trackId, { pan: Number(pan.value) });
    updateValue();
  });

  row.append(name, switches, instrument, volume, pan, value);
  const block = document.createElement("div");
  block.className = "track-block";
  block.append(row, fxPanel);
  mixerEl.append(block);
}

must<HTMLButtonElement>("play").addEventListener("click", () => {
  statusEl.textContent = "加载采样 / 启动中…";
  engine
    .play()
    .then(() => {
      statusEl.textContent = engine.isPlaying() ? "播放中" : "已停止";
    })
    .catch((error: unknown) => {
      console.error(error);
      statusEl.textContent = "无法播放（需要用户手势或浏览器不支持）";
    });
});

must<HTMLButtonElement>("pause").addEventListener("click", () => {
  engine.pause();
  statusEl.textContent = "已暂停";
});

must<HTMLButtonElement>("stop").addEventListener("click", () => {
  engine.stop();
  statusEl.textContent = "已停止";
});

must<HTMLButtonElement>("preview").addEventListener("click", () => {
  engine.previewNote("track_piano", 60, 100).catch((error: unknown) => {
    console.error(error);
  });
});

seekEl.addEventListener("input", () => {
  engine.seek(Number(seekEl.value));
});

statusEl.textContent = "就绪：点击播放创建 AudioContext";
