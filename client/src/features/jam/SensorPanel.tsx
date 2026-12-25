import {
  BASS_INSTRUMENTS,
  CHORD_INSTRUMENTS,
  MELODY_INSTRUMENTS,
  SEQUENCER_MELODIC_TRACKS,
  SEQUENCER_OCTAVES,
  currentJamRoot,
  midiToNoteName,
  sequencerDegreeLabel,
  sequencerScaleNotes,
  type SequencerMelodicTrackId,
  type SequencerState
} from "@iart/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import type {
  JamEngine,
  JamLiveFx,
  JamSensorNoteProvider
} from "../../audio/jam-types";
import type { JamRoom } from "./jam-room";
import { laneLabel } from "./jam-meta";
import {
  SensorGestureTracker,
  sensorNoteForLane,
  sensorSidechainValue
} from "./sensor";
import {
  attachSensorEvents,
  requestSensorAccess,
  type SensorEventHandle
} from "./sensor-device";
import "./sensor.css";

type SidechainTarget = "lofi" | "wobble" | "vinyl";

const SIDECHAIN_OPTIONS: readonly { value: SidechainTarget; label: string }[] = [
  { value: "lofi", label: "Lo-fi" },
  { value: "wobble", label: "Wobble" },
  { value: "vinyl", label: "Vinyl" }
];

const SIDECHAIN_LABELS: Record<SidechainTarget, string> = {
  lofi: "Lo-fi",
  wobble: "Wobble",
  vinyl: "Vinyl"
};

const INSTRUMENT_CATALOGS: Record<SequencerMelodicTrackId, Record<string, string>> = {
  melody: MELODY_INSTRUMENTS,
  chords: CHORD_INSTRUMENTS,
  bass: BASS_INSTRUMENTS
};

interface SensorTelemetry {
  note: number | null;
  noteName: string | null;
  degree: string | null;
  pitch: number;
  sidechain: number;
  active: boolean;
  target: SidechainTarget;
  value: number;
  calibrated: boolean;
  hasOrientation: boolean;
  hasMotion: boolean;
}

export interface SensorPanelProps {
  room: JamRoom;
  engine: JamEngine;
  state: SequencerState;
  playing: boolean;
  startPlayback(): Promise<void>;
  reportError(message: string): void;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function SensorMeter({
  label,
  value,
  percent
}: {
  label: string;
  value: number;
  percent?: number;
}) {
  const clamped = Math.max(-1, Math.min(1, value));
  const left = clamped >= 0 ? 50 : 50 + clamped * 50;
  const width = Math.abs(clamped) * 50;
  return (
    <div className="jam-sensor-meter" aria-label={`${label}${percent !== undefined ? ` ${percent}%` : ""}`}>
      <span className="jam-sensor-meter-label">{label}</span>
      <div className="jam-sensor-meter-track" aria-hidden="true">
        <span className="jam-sensor-meter-zero" />
        <span
          className="jam-sensor-meter-fill"
          style={{ left: `${left}%`, width: `${width}%` }}
        />
      </div>
      {percent !== undefined ? (
        <span className="jam-sensor-meter-value">{percent}%</span>
      ) : null}
    </div>
  );
}

/**
 * "体感指挥" panel (v3.5): a live-only overlay on the currently controlled
 * melodic lane. Step timing always follows the master 16-step clock (the
 * engine samples the provider on each scheduled step); notes are NEVER written
 * into SequencerState.patterns. Up/down waves (tilt + vertical motion) pick the
 * current in-mode note, left/right controls a local sidechain FX (Lo-fi by
 * default), and a quick flick cycles the lane's instrument in catalog order.
 */
export function SensorPanel({
  room,
  engine,
  state,
  playing,
  startPlayback,
  reportError
}: SensorPanelProps) {
  const controlledTracks = SEQUENCER_MELODIC_TRACKS.filter(
    (track) => state.seats[track] === room.self.id
  );
  const controlledKey = controlledTracks.join(",");
  const [targetTrack, setTargetTrack] = useState<SequencerMelodicTrackId | null>(
    () => controlledTracks[0] ?? null
  );
  const [sidechainTarget, setSidechainTarget] = useState<SidechainTarget>("lofi");
  const [enabled, setEnabled] = useState(false);
  const [enabling, setEnabling] = useState(false);
  const [telemetry, setTelemetry] = useState<SensorTelemetry | null>(null);
  const [permissionNote, setPermissionNote] = useState<string | null>(null);
  const [sensorError, setSensorError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const trackerRef = useRef<SensorGestureTracker | null>(null);
  const eventHandleRef = useRef<SensorEventHandle | null>(null);
  const enabledRef = useRef(false);
  const stateRef = useRef(state);
  stateRef.current = state;
  const targetRef = useRef<SequencerMelodicTrackId | null>(targetTrack);
  targetRef.current = targetTrack;
  const sidechainTargetRef = useRef<SidechainTarget>(sidechainTarget);
  sidechainTargetRef.current = sidechainTarget;
  const startPlaybackRef = useRef(startPlayback);
  startPlaybackRef.current = startPlayback;
  const reportErrorRef = useRef(reportError);
  reportErrorRef.current = reportError;
  const cyclingRef = useRef(false);
  const attemptRef = useRef(0);
  const noticeTimerRef = useRef<number | null>(null);
  const dataTimerRef = useRef<number | null>(null);
  const orientationCountRef = useRef(0);
  const motionCountRef = useRef(0);
  const cycleInstrumentRef = useRef<() => void>(() => undefined);

  const clearNotice = useCallback((): void => {
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
  }, []);

  const showNotice = useCallback((message: string): void => {
    setNotice(message);
    clearNotice();
    noticeTimerRef.current = window.setTimeout(() => {
      noticeTimerRef.current = null;
      setNotice(null);
    }, 2600);
  }, [clearNotice]);

  const cycleInstrument = useCallback((): void => {
    const lane = targetRef.current;
    const currentState = stateRef.current;
    if (!lane || !enabledRef.current) {
      return;
    }
    if (currentState.seats[lane] !== room.self.id || cyclingRef.current) {
      return;
    }
    const catalog = INSTRUMENT_CATALOGS[lane];
    const keys = Object.keys(catalog);
    if (keys.length === 0) {
      return;
    }
    const current = currentState.instruments[lane];
    const index = keys.indexOf(current);
    const next = keys[(index + 1) % keys.length];
    if (!next) {
      return;
    }
    cyclingRef.current = true;
    void room
      .updateTrack(lane, { instrument: next })
      .then(() => {
        if (enabledRef.current) {
          showNotice(
            `甩动切音色：${laneLabel(lane)} ${catalog[current] ?? current} → ${
              catalog[next] ?? next
            }`
          );
        }
      })
      .catch((error: unknown) => {
        reportErrorRef.current(`体感切音色失败：${errorMessage(error)}`);
      })
      .finally(() => {
        cyclingRef.current = false;
      });
  }, [room, showNotice]);
  cycleInstrumentRef.current = cycleInstrument;

  const stopSensor = useCallback((): void => {
    attemptRef.current += 1;
    enabledRef.current = false;
    engine.setSensorNoteProvider?.(null);
    engine.setLiveFx?.(null);
    eventHandleRef.current?.stop();
    eventHandleRef.current = null;
    trackerRef.current = null;
    if (dataTimerRef.current !== null) {
      window.clearTimeout(dataTimerRef.current);
      dataTimerRef.current = null;
    }
    clearNotice();
    cyclingRef.current = false;
  }, [clearNotice, engine]);

  const disableSensor = useCallback((): void => {
    stopSensor();
    setEnabled(false);
    setEnabling(false);
    setTelemetry(null);
    setPermissionNote(null);
    setSensorError(null);
    setNotice(null);
  }, [stopSensor]);

  // Keep the target on a lane the member still controls.
  useEffect(() => {
    if (targetTrack !== null && controlledTracks.includes(targetTrack)) {
      return;
    }
    setTargetTrack(controlledTracks[0] ?? null);
    // controlledTracks is derived from controlledKey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controlledKey, targetTrack]);

  // Leaving the only controlled melodic lane turns the overlay off.
  useEffect(() => {
    if (!enabled || controlledTracks.length > 0) {
      return;
    }
    stopSensor();
    setEnabled(false);
    setEnabling(false);
    setTelemetry(null);
    setPermissionNote(null);
    setNotice(null);
    setSensorError("操控的音高轨已空出，体感模式已关闭。");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, controlledKey, stopSensor]);

  // Clean up listeners/FX/provider on unmount.
  useEffect(() => {
    return () => {
      stopSensor();
    };
  }, [stopSensor]);

  // Live telemetry + local sidechain FX while the sensor is on. 11 Hz keeps
  // React renders cheap while the engine samples the provider at step time.
  useEffect(() => {
    if (!enabled) {
      return;
    }
    const timer = window.setInterval(() => {
      const tracker = trackerRef.current;
      const lane = targetRef.current;
      const currentState = stateRef.current;
      if (!enabledRef.current || !tracker || !lane) {
        return;
      }
      const snap = tracker.sample(performance.now());
      const root = currentJamRoot(currentState);
      const pool = sequencerScaleNotes(root, currentState.scale, SEQUENCER_OCTAVES[lane]);
      const note = sensorNoteForLane(pool, snap.pitch);
      const target = sidechainTargetRef.current;
      const base = currentState.fx[target];
      const value = sensorSidechainValue(base, snap.sidechain);
      const overlay: JamLiveFx =
        target === "lofi"
          ? { lofi: value }
          : target === "wobble"
            ? { wobble: value }
            : { vinyl: value };
      engine.setLiveFx?.(overlay);
      const next: SensorTelemetry = {
        note,
        noteName: note === null ? null : midiToNoteName(note),
        degree: note === null ? null : sequencerDegreeLabel(root, currentState.scale, note),
        pitch: snap.pitch,
        sidechain: snap.sidechain,
        active: snap.active,
        target,
        value,
        calibrated: snap.calibrated,
        hasOrientation: snap.hasOrientation,
        hasMotion: snap.hasMotion
      };
      setTelemetry((previous) => {
        if (
          previous &&
          previous.note === next.note &&
          previous.target === next.target &&
          previous.active === next.active &&
          previous.calibrated === next.calibrated &&
          previous.hasOrientation === next.hasOrientation &&
          previous.hasMotion === next.hasMotion &&
          Math.abs(previous.pitch - next.pitch) < 0.02 &&
          Math.abs(previous.sidechain - next.sidechain) < 0.03 &&
          Math.abs(previous.value - next.value) < 0.01
        ) {
          return previous;
        }
        return next;
      });
    }, 90);
    return () => window.clearInterval(timer);
  }, [enabled, engine]);

  const enableSensor = async (): Promise<void> => {
    if (enabled || enabling) {
      return;
    }
    const lane = targetTrack ?? controlledTracks[0] ?? null;
    if (!lane) {
      setSensorError("先加入一条音高轨的操控（MELODY / CHORDS / BASS）。");
      return;
    }
    // DeviceOrientation/DeviceMotion are restricted to secure contexts on
    // modern mobile browsers. On a plain HTTP LAN origin (WeChat, Quark,
    // Android Chrome) the APIs are missing or silent, so tell the user exactly
    // what is required instead of claiming the browser lacks sensors.
    if (typeof window !== "undefined" && window.isSecureContext === false) {
      setSensorError(
        "当前页面不是安全上下文（HTTP）：手机浏览器只在 HTTPS 或 localhost 下提供体感传感器。请改用本机 HTTPS 入口 https://电脑局域网IP:5173/（并按 docs/lan-https.md 信任本地 CA）；也可执行 adb reverse tcp:5173 tcp:5173 后手机访问 http://localhost:5173/，或在安卓 Chrome 将该地址加入受信任来源。"
      );
      return;
    }
    setTargetTrack(lane);
    setEnabling(true);
    setSensorError(null);
    setPermissionNote(null);
    setNotice(null);

    // Start audio + sensor permission prompts synchronously inside the click.
    const attempt = ++attemptRef.current;
    const accessPromise = requestSensorAccess();
    if (!playing) {
      void startPlaybackRef.current();
    }

    let tracker = trackerRef.current;
    if (!tracker) {
      tracker = new SensorGestureTracker();
      trackerRef.current = tracker;
    }
    orientationCountRef.current = 0;
    motionCountRef.current = 0;

    const access = await accessPromise;
    if (attempt !== attemptRef.current) {
      // Disabled or unmounted while the permission prompt was open.
      return;
    }
    if (!access.secureContext) {
      trackerRef.current = null;
      setEnabling(false);
      setSensorError(
        "当前页面不是安全环境（需要 HTTPS 或 localhost），手机浏览器不会提供体感传感器。"
      );
      return;
    }
    if (access.orientation === "denied" && access.motion === "denied") {
      trackerRef.current = null;
      setEnabling(false);
      setSensorError("未获得体感权限。请在浏览器设置中允许动作与方向访问后重试。");
      return;
    }
    if (access.orientation === "unsupported" && access.motion === "unsupported") {
      trackerRef.current = null;
      setEnabling(false);
      setSensorError("当前浏览器不支持体感传感器（DeviceOrientation / DeviceMotion）。");
      return;
    }

    const notes: string[] = [];
    if (access.orientation === "denied") {
      notes.push("未授权方向传感器（倾斜控制不可用）");
    }
    if (access.motion === "denied") {
      notes.push("未授权运动传感器（甩动切音色不可用）");
    }
    if (access.orientation === "unsupported") {
      notes.push("该浏览器不支持方向传感器");
    }
    if (access.motion === "unsupported") {
      notes.push("该浏览器不支持运动传感器");
    }

    eventHandleRef.current = attachSensorEvents({
      onOrientation(beta, gamma, timeMs) {
        orientationCountRef.current += 1;
        trackerRef.current?.feedOrientation(beta, gamma, timeMs);
      },
      onMotion(sample) {
        motionCountRef.current += 1;
        const flicked = trackerRef.current?.feedMotion(sample) ?? false;
        if (flicked) {
          cycleInstrumentRef.current();
        }
      }
    });

    enabledRef.current = true;
    const provider: JamSensorNoteProvider = () => {
      if (!enabledRef.current) {
        return null;
      }
      const activeTracker = trackerRef.current;
      const activeLane = targetRef.current;
      const currentState = stateRef.current;
      if (!activeTracker || !activeLane || currentState.seats[activeLane] !== room.self.id) {
        return null;
      }
      const snap = activeTracker.sample(performance.now());
      if (!snap.active) {
        return null;
      }
      const pool = sequencerScaleNotes(
        currentJamRoot(currentState),
        currentState.scale,
        SEQUENCER_OCTAVES[activeLane]
      );
      const note = sensorNoteForLane(pool, snap.pitch);
      if (note === null) {
        return null;
      }
      return {
        track: activeLane,
        note,
        velocity: 0.82,
        durationSteps: 2
      };
    };
    engine.setSensorNoteProvider?.(provider);

    setEnabling(false);
    setEnabled(true);
    setPermissionNote(notes.length > 0 ? notes.join("；") : null);

    // Warn once if the page is not allowed to receive sensor events (often
    // an insecure HTTP origin on mobile).
    dataTimerRef.current = window.setTimeout(() => {
      dataTimerRef.current = null;
      if (!enabledRef.current) {
        return;
      }
      if (orientationCountRef.current === 0 && motionCountRef.current === 0) {
        setPermissionNote(
          "尚未收到体感数据：多数手机浏览器需要 HTTPS 安全连接，或该设备/浏览器不支持传感器。"
        );
      }
    }, 1600);
  };

  const handleSidechainChange = (next: SidechainTarget): void => {
    setSidechainTarget(next);
    sidechainTargetRef.current = next;
  };

  const handleTargetChange = (next: SequencerMelodicTrackId): void => {
    setTargetTrack(next);
    targetRef.current = next;
  };

  return (
    <section className="jam-panel jam-sensor" aria-label="体感指挥">
      <header className="jam-sensor-head">
        <div className="jam-sensor-title">
          <h2 className="jam-panel-title">SENSOR 体感指挥</h2>
          <p className="jam-panel-note">挥动手机实时叠加音符（不写入步进）</p>
        </div>
        <button
          type="button"
          className={`jam-sensor-btn jam-sensor-toggle${enabled ? " is-active" : ""}`}
          aria-pressed={enabled}
          disabled={enabling || (!enabled && controlledTracks.length === 0)}
          onClick={() => {
            if (enabled) {
              disableSensor();
            } else {
              void enableSensor();
            }
          }}
        >
          {enabling ? "请求权限…" : enabled ? "关闭体感" : "开启体感"}
        </button>
      </header>

      {controlledTracks.length === 0 ? (
        <p className="jam-sensor-hint">
          先加入一条音高轨的操控（MELODY / CHORDS / BASS），体感演奏会叠加在该轨上。
        </p>
      ) : (
        <div className="jam-sensor-body">
          <div className="jam-sensor-row">
            <label className="jam-sensor-field">
              <span>目标轨</span>
              <select
                value={targetTrack ?? ""}
                aria-label="体感目标音轨"
                disabled={enabled || controlledTracks.length <= 1}
                onChange={(event) =>
                  handleTargetChange(event.target.value as SequencerMelodicTrackId)
                }
              >
                {controlledTracks.map((track) => (
                  <option key={track} value={track}>
                    {laneLabel(track)}
                  </option>
                ))}
              </select>
            </label>
            <label className="jam-sensor-field">
              <span>侧链目标</span>
              <select
                value={sidechainTarget}
                aria-label="体感侧链目标"
                onChange={(event) =>
                  handleSidechainChange(event.target.value as SidechainTarget)
                }
              >
                {SIDECHAIN_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="jam-sensor-btn jam-sensor-calibrate"
              disabled={!enabled}
              onClick={() => {
                trackerRef.current?.calibrate();
                if (enabledRef.current) {
                  showNotice("已把当前姿势校准为中性位置");
                }
              }}
            >
              校准中性
            </button>
          </div>

          {enabled && telemetry ? (
            <div className="jam-sensor-live">
              <div className="jam-sensor-readout">
                <span className="jam-sensor-label">当前音符</span>
                <strong className="jam-sensor-pitch-name">
                  {telemetry.noteName ?? "—"}
                </strong>
                <span className="jam-sensor-degree">{telemetry.degree ?? ""}</span>
                <span
                  className={`jam-sensor-activity${telemetry.active ? " is-active" : ""}`}
                >
                  {telemetry.active ? "采样中" : "静止/休止"}
                </span>
              </div>
              <div className="jam-sensor-meters">
                <SensorMeter label="音高" value={telemetry.pitch} />
                <SensorMeter
                  label={`侧链 ${SIDECHAIN_LABELS[telemetry.target]}`}
                  value={telemetry.sidechain}
                  percent={Math.round(telemetry.value * 100)}
                />
              </div>
            </div>
          ) : null}

          {enabled ? (
            <p className="jam-sensor-hint">
              上下挥/倾斜 → 音高（跟随总轨每步采样，停住即休止） · 左右挥/倾斜 → 侧链（默认 Lo-fi） ·
              快速甩动 → 切到下一个音色{!playing ? " · 点播放后开始发声" : ""}
            </p>
          ) : (
            <p className="jam-sensor-hint">
              上下挥/倾斜控制音高，左右控制侧链，快速甩动切换音色；只叠加实时演奏、不改写步进。
              体感需要设备授权与安全环境（HTTPS 或 localhost）；HTTP 局域网下手机浏览器不会开放传感器。
            </p>
          )}

          {sensorError ? (
            <p className="jam-sensor-error" role="alert">
              {sensorError}
            </p>
          ) : null}
          {permissionNote ? (
            <p className="jam-sensor-note" role="status">
              {permissionNote}
            </p>
          ) : null}
          {notice ? (
            <p className="jam-sensor-notice" role="status">
              {notice}
            </p>
          ) : null}
        </div>
      )}
    </section>
  );
}
