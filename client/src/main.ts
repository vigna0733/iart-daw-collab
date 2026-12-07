import { formatBarBeatTick, snapshotEndTick } from "@iart/shared";
import { createAudioEngine } from "./audio/engine.js";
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

for (const track of snapshot.tracks) {
  const row = document.createElement("div");
  row.className = "track";

  const name = document.createElement("span");
  name.className = "track-name";
  name.textContent = track.name;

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

  row.append(name, volume, pan, value);
  mixerEl.append(row);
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
