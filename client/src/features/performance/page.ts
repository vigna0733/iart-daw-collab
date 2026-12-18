import type { ServerLiveControlMessage } from "@iart/shared";
import { readTicket } from "../arrangement/room-ticket";
import { WebSocketRoomGateway } from "../arrangement/websocket-room";
import { createAudioEngine } from "../../audio";
import { createDemoSnapshot } from "../../demo";
import { mapPose, smoothMix, type Mix, type Pose } from "./mapping";
import { FRAME_MS, LocalLiveChannel } from "./mock";

function element<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}
const engine = createAudioEngine();
const roomMode = new URLSearchParams(location.search).has("room");
const ticket = roomMode ? readTicket() : undefined;
const room = ticket ? new WebSocketRoomGateway(ticket) : undefined;
const track = element<HTMLSelectElement>("track");
const hint = element("hint");
const play = element<HTMLButtonElement>("play");
const transport = element("transport");
const sensor = element("sensor");
const enable = element<HTMLButtonElement>("enable");
const calibrate = element<HTMLButtonElement>("calibrate");
const pan = element<HTMLInputElement>("pan");
const volume = element<HTMLInputElement>("volume");
const mixes = new Map<string, Mix>();
let current: Mix = { pan: 0, volume: 0.7 };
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
const received = new Map<string, number>();
function applyFrame(frame: ServerLiveControlMessage) {
  const source = frame.sourceId ?? frame.userId;
  if (room && frame.snapshotId !== engine.getSnapshot()?.id) return;
  if (frame.seq <= (received.get(source) ?? -1)) return;
  if (!eligible(frame.trackId)) return;
  received.set(source, frame.seq);
  engine.setTrackMix(frame.trackId, { pan: frame.pan, volume: frame.volume });
  element("frame").textContent = "已接收 #" + frame.seq;
}
const channel = new LocalLiveChannel("demo_user_1", applyFrame);

function tick() {
  if (document.hidden) return;
  if (zero && pose) {
    target = mapPose(pose, zero, neutral);
    current = smoothMix(current, target);
    showMix(current);
  } else {
    current = target;
  }
  if (!track.value) return;
  mixes.set(track.value, current);
  const snapshot = engine.getSnapshot();
  if (!snapshot || !eligible(track.value)) return;
  if (room) room.sendLive(snapshot.id, track.value, current);
  else channel.send(track.value, current);
}

function markZero() {
  zero = pose;
  neutral = current;
  target = current;
}
calibrate.onclick = markZero;
function selectTrack() {
  current = mixes.get(track.value)!;
  markZero();
  showMix(current);
}
track.onchange = selectTrack;

function populate(items: { trackId: string; name: string; mixer: Mix }[]) {
  const previous = track.value;
  track.replaceChildren();
  const saved = new Map(mixes);
  mixes.clear();
  for (const item of items) {
    track.add(new Option(item.name, item.trackId));
    mixes.set(item.trackId, saved.get(item.trackId) ?? { pan: item.mixer.pan, volume: item.mixer.volume });
  }
  if (mixes.has(previous)) track.value = previous;
  track.disabled = pan.disabled = volume.disabled = !items.length;
  if (items.length && previous !== track.value) selectTrack();
}

function refreshRoom() {
  if (!room || !ticket) return;
  const state = room.getConnection();
  const ready = state.status === "ready";
  element("connection").textContent = ready ? "房间 · 已连接" : state.message ?? "房间连接中…";
  if (!ready) {
    play.disabled = !engine.isPlaying();
    return;
  }
  const owned = room.getProject().tracks.filter(item => item.ownerId === ticket.user.id && item.revision > 0);
  if (engine.isPlaying()) {
    const active = room.playback.getState();
    if (active?.state === "playing" && active.snapshot.id === engine.getSnapshot()?.id &&
        owned.some(item => item.id === track.value)) return;
    engine.stop();
    stopped();
  }
  if (starting) return;
  const available = ticket.role === "viewer" ? [] : owned;
  populate(available.map(item => ({ ...item, trackId: item.id })));
  play.disabled = !available.length;
  hint.textContent = ticket.role === "viewer" ? "只读成员无法控制混音。" :
    available.length ? "" : "请返回工作站，先提交自己的音轨。";
}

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

let starting = false;
let generation = 0;
function stopped() {
  ++generation;
  const id = engine.getSnapshot()?.id;
  if (room && id && room.playback.getState()?.snapshot.id === id) {
    void room.playback.transition("stop", id, 0).catch(() => {});
  }
  play.textContent = roomMode ? "播放房间快照" : "播放五轨演示";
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
  const attempt = ++generation;
  starting = true;
  transport.textContent = "正在加载音源…";
  try {
    if (room && ticket) {
      await engine.unlock();
      if (attempt !== generation) return;
      const snapshot = await room.requestPlayback(0);
      if (attempt !== generation || document.hidden) {
        await room.playback.transition("stop", snapshot.id, 0);
        return;
      }
      engine.loadSnapshot(snapshot);
      received.clear();
      const owned = room.getProject().tracks.filter(item => item.ownerId === ticket.user.id);
      populate(snapshot.tracks.filter(item => owned.some(owner => owner.id === item.trackId)));
      if (!track.value) throw new Error("当前快照没有可控制的音轨。");
    }
    await engine.play(0);
    if (engine.isPlaying()) {
      play.textContent = "停止播放";
      transport.textContent = "播放中";
    } else stopped();
  } catch (error) {
    stopped();
    transport.textContent = error instanceof Error ? error.message : "播放失败，请重试";
  } finally {
    starting = false;
    play.disabled = false;
    refreshRoom();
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
if (roomMode) {
  element("drop").hidden = true;
  play.disabled = true;
  populate([]);
  stopped();
  element("connection").textContent = "未加入房间";
  if (room) {
    room.subscribe(refreshRoom);
    room.playback.subscribeLive(applyFrame);
    refreshRoom();
    room.open();
    window.addEventListener("pagehide", () => {
      if (engine.isPlaying() || starting) {
        engine.stop();
        stopped();
      }
      room.close();
    });
    window.addEventListener("pageshow", event => {
      if (event.persisted) location.reload();
    });
  } else hint.textContent = "请返回工作站，加入房间后从房间栏进入表演台。";
} else {
  const demo = createDemoSnapshot();
  engine.loadSnapshot(demo);
  populate(demo.tracks);
  element("drop").onclick = disconnect;
  window.addEventListener("offline", disconnect);
  window.addEventListener("online", connect);
  connect();
}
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
    if (!roomMode) connect();
    sending = window.setInterval(tick, FRAME_MS);
  }
});
showMix(current);
sending = window.setInterval(tick, FRAME_MS);
