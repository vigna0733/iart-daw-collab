import { createAudioEngine } from "../../audio";
import { createDemoSnapshot } from "../../demo";
import { mapPose, smoothMix, type Mix, type Pose } from "./mapping";
import { FRAME_MS, LocalLiveChannel } from "./mock";

function element<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}
const engine = createAudioEngine();
const snapshot = createDemoSnapshot();
engine.loadSnapshot(snapshot);
// The local demo project assigns all five tracks to demo_user_1.
// In a room this list comes from session:joined.project and the signed-in user.
const owned = snapshot.tracks;
const track = element<HTMLSelectElement>("track");
for (const item of owned) track.add(new Option(item.name, item.trackId));
const play = element<HTMLButtonElement>("play");
const transport = element("transport");
const sensor = element("sensor");
const enable = element<HTMLButtonElement>("enable");
const calibrate = element<HTMLButtonElement>("calibrate");
const pan = element<HTMLInputElement>("pan");
const volume = element<HTMLInputElement>("volume");
const mixes = new Map(owned.map(item => [item.trackId, { pan: item.mixer.pan, volume: item.mixer.volume }]));
let current = mixes.get(track.value)!;
let target = current;
let neutral = current;
let zero: Pose | undefined;
let pose: Pose | undefined;
let watching = false;
let sensorTimer: number | undefined;
let sensorRequest = 0;
let sending: number | undefined;
let retry: number | undefined;

function showMix(mix: Mix) {
  pan.value = String(mix.pan);
  volume.value = String(mix.volume);
  element("pan-value").textContent = mix.pan.toFixed(2);
  element("volume-value").textContent = Math.round(mix.volume * 100) + "%";
}
function eligible(id: string) {
  return !document.hidden && engine.isPlaying() && mixes.has(id)
    && engine.getSnapshot()?.tracks.some(item => item.trackId === id);
}
const channel = new LocalLiveChannel("demo_user_1", frame => {
  if (!eligible(frame.trackId)) return;
  engine.setTrackMix(frame.trackId, { pan: frame.pan, volume: frame.volume });
  element("frame").textContent = "已接收 #" + frame.seq;
});

function tick() {
  if (document.hidden) return;
  if (zero && pose) {
    target = mapPose(pose, zero, neutral);
    current = smoothMix(current, target);
    showMix(current);
  } else {
    current = target;
  }
  mixes.set(track.value, current);
  if (eligible(track.value)) channel.send(track.value, current);
}

function markZero() {
  zero = pose;
  neutral = current;
  target = current;
}
calibrate.onclick = markZero;
track.onchange = () => {
  current = mixes.get(track.value)!;
  markZero();
  showMix(current);
};

function manual(message: string) {
  ++sensorRequest;
  watching = false;
  window.removeEventListener("deviceorientation", orientation);
  clearTimeout(sensorTimer);
  pose = zero = undefined;
  target = current;
  enable.disabled = false;
  calibrate.disabled = true;
  sensor.textContent = message;
}
function changeSlider() {
  const values = { pan: pan.valueAsNumber, volume: volume.valueAsNumber };
  manual("当前使用手动滑杆。");
  current = target = values;
  mixes.set(track.value, current);
  showMix(current);
}
pan.oninput = volume.oninput = changeSlider;

function awaitReading() {
  clearTimeout(sensorTimer);
  sensorTimer = window.setTimeout(() => manual("未收到有效姿态，可使用滑杆或重新启用传感器。"), 2500);
}
function orientation(event: DeviceOrientationEvent) {
  if (event.alpha === null || event.beta === null ||
      !Number.isFinite(event.alpha) || !Number.isFinite(event.beta)) return;
  pose = { heading: event.alpha, pitch: event.beta };
  if (!zero) {
    markZero();
    calibrate.disabled = false;
    sensor.textContent = "已标定，可转动设备或重新标定。";
  }
  clearTimeout(sensorTimer);
}
enable.onclick = async () => {
  const request = ++sensorRequest;
  enable.disabled = true;
  try {
    const api = window.DeviceOrientationEvent as (typeof DeviceOrientationEvent & {
      requestPermission?: () => Promise<string>
    }) | undefined;
    if (!api || !window.isSecureContext) {
      manual("设备未提供安全的姿态访问，可使用手动滑杆。");
      return;
    }
    const permission = api.requestPermission ? await api.requestPermission() : "granted";
    if (request !== sensorRequest) return;
    if (permission !== "granted") {
      manual("未获得传感器权限，可使用手动滑杆。");
      return;
    }
    watching = true;
    sensor.textContent = "请保持自然握姿，等候首次有效读数。";
    window.addEventListener("deviceorientation", orientation);
    awaitReading();
  } catch {
    if (request === sensorRequest) manual("传感器授权失败，可使用手动滑杆。");
  }
};

function stopped() {
  play.textContent = "播放五轨演示";
  transport.textContent = "已停止";
}
engine.onEnded(stopped);
play.onclick = async () => {
  if (engine.isPlaying()) {
    engine.stop();
    stopped();
    return;
  }
  play.disabled = true;
  transport.textContent = "正在加载音源…";
  try {
    await engine.play(0);
    if (engine.isPlaying()) {
      play.textContent = "停止播放";
      transport.textContent = "播放中";
    } else stopped();
  } catch {
    stopped();
    transport.textContent = "播放失败，请重试";
  } finally {
    play.disabled = false;
  }
};

function connect() {
  clearTimeout(retry);
  channel.connected = navigator.onLine;
  element("connection").textContent = channel.connected ? "本地模拟 · 已连接" : "本地模拟 · 离线";
}
function disconnect() {
  clearTimeout(retry);
  channel.connected = false;
  element("connection").textContent = "本地模拟 · 等待重连";
  retry = window.setTimeout(connect, 1000);
}
element("drop").onclick = disconnect;
window.addEventListener("offline", disconnect);
window.addEventListener("online", connect);
document.addEventListener("visibilitychange", () => {
  clearInterval(sending);
  if (document.hidden) {
    engine.stop();
    stopped();
    clearTimeout(sensorTimer);
    window.removeEventListener("deviceorientation", orientation);
    if (!watching) manual("当前使用手动滑杆。");
    pose = zero = undefined;
    calibrate.disabled = true;
  } else {
    if (watching) {
      sensor.textContent = "已返回，请保持握姿以重新标定。";
      window.addEventListener("deviceorientation", orientation);
      awaitReading();
    }
    connect();
    sending = window.setInterval(tick, FRAME_MS);
  }
});
showMix(current);
connect();
sending = window.setInterval(tick, FRAME_MS);
