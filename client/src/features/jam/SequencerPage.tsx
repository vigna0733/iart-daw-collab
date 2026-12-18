import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  HARMONIC_PROGRESSION_IDS,
  NOTE_NAMES,
  SEQUENCER_DRUM_TRACKS,
  SEQUENCER_MELODIC_TRACKS,
  SEQUENCER_SCALES,
  SEQUENCER_TRACKS,
  canControlJamGlobal,
  canControlJamTrack,
  currentJamRoot
} from "@iart/shared";
import type {
  SequencerGlobalPatch,
  SequencerTrackId,
  SequencerTrackPatch
} from "@iart/shared";
import type { JamEngine, JamStutterMode } from "../../audio/jam-types";
import type { JamConnectionState, JamRoom } from "./jam-room";
import { JamSlider } from "./JamSlider";
import {
  DIGIT_LANES,
  PROGRESSION_LABELS,
  SCALE_LABELS,
  TRACK_FIELD_LABELS,
  errorMessage,
  laneLabel
} from "./jam-meta";
import type { TrackNumericField } from "./jam-meta";
import { DrumTrackRow, MelodicTrackRow } from "./SequencerTrackRow";
import "./jam.css";

export interface SequencerPageProps {
  room: JamRoom;
  engine: JamEngine;
}

type TrackValueKey = `${SequencerTrackId}:${TrackNumericField}`;
type GlobalValueKey =
  | "bpm"
  | "wobble"
  | "lofi"
  | "vinyl"
  | "drumBusRev"
  | "drumBusDly"
  | "drumBusLp";

const PATTERN_BAR_OPTIONS: readonly number[] = [0, 2, 4, 8, 16];
const HARMONIC_BAR_OPTIONS: readonly number[] = [0, 4, 8, 16, 32];
const THROTTLE_MS = 70;
const NOTICE_MS = 4500;
const HOST_ONLY_TITLE = "仅房主可调";
const STUTTER_MODES: readonly { mode: JamStutterMode; label: string; key: string }[] = [
  { mode: "1x", label: "⌇ 1×", key: "Z" },
  { mode: "2x", label: "⌇⌇ 2×", key: "X" }
];

const CONNECTION_LABELS: Record<JamConnectionState["status"], string> = {
  connecting: "连接中",
  ready: "已连接",
  reconnecting: "重连中",
  failed: "连接失败"
};

interface ThrottleEntry {
  timer: number | null;
  pending: number | null;
  last: number;
}

/**
 * Leading + trailing throttle for continuous slider drags. The first change in
 * a window is sent immediately, later changes are coalesced to the latest
 * value at most once per `delay` ms, and `flush` sends the pending value right
 * away (pointer up / key up / blur). Pending values are flushed on unmount.
 */
function useNumberThrottle<K extends string>(
  send: (key: K, value: number) => void,
  delay: number
): { queue(key: K, value: number): void; flush(key: K): void } {
  const sendRef = useRef(send);
  useEffect(() => {
    sendRef.current = send;
  }, [send]);

  const entriesRef = useRef(new Map<string, ThrottleEntry>());

  const flush = useCallback((key: K) => {
    const entry = entriesRef.current.get(key);
    if (!entry) return;
    if (entry.timer !== null) {
      window.clearTimeout(entry.timer);
      entry.timer = null;
    }
    if (entry.pending !== null) {
      const value = entry.pending;
      entry.pending = null;
      entry.last = Date.now();
      sendRef.current(key, value);
    }
  }, []);

  const queue = useCallback(
    (key: K, value: number) => {
      const entries = entriesRef.current;
      let entry = entries.get(key);
      if (!entry) {
        entry = { timer: null, pending: null, last: 0 };
        entries.set(key, entry);
      }
      const record: ThrottleEntry = entry;
      const now = Date.now();
      if (record.timer === null && now - record.last >= delay) {
        record.last = now;
        sendRef.current(key, value);
        return;
      }
      record.pending = value;
      if (record.timer === null) {
        record.timer = window.setTimeout(() => {
          record.timer = null;
          if (record.pending !== null) {
            const pendingValue = record.pending;
            record.pending = null;
            record.last = Date.now();
            sendRef.current(key, pendingValue);
          }
        }, Math.max(16, delay - (now - record.last)));
      }
    },
    [delay]
  );

  useEffect(() => {
    const entries = entriesRef.current;
    return () => {
      for (const [key, entry] of entries) {
        if (entry.timer !== null) window.clearTimeout(entry.timer);
        if (entry.pending !== null) {
          sendRef.current(key as K, entry.pending);
          entry.pending = null;
        }
      }
      entries.clear();
    };
  }, []);

  return { queue, flush };
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA";
}

function withCurrentOption(options: readonly number[], current: number): number[] {
  return options.includes(current) ? [...options] : [...options, current].sort((a, b) => a - b);
}

/** Bars remaining until the next drift tick; `null` when drift is disabled. */
function barsUntil(bar: number, every: number): number | null {
  if (every <= 0) return null;
  const rest = bar % every;
  return rest === 0 ? every : every - rest;
}

export function SequencerPage({ room, engine }: SequencerPageProps) {
  const state = useSyncExternalStore(room.subscribe, room.getState);
  const connection = useSyncExternalStore(room.subscribe, room.getConnection);
  const members = room.getMembers();
  const selfId = room.self.id;
  const selfName = room.self.name.trim().length > 0 ? room.self.name : "我";
  const isHost = canControlJamGlobal(selfId, room.ownerId);
  const roleLabel =
    room.role === "editor" ? "编辑者" : room.role === "performer" ? "演奏者" : "观看者";

  const [playing, setPlaying] = useState<boolean>(() => engine.isPlaying());
  const [currentStep, setCurrentStep] = useState<number>(-1);
  const [notice, setNotice] = useState<string>("");
  const [stutterMode, setStutterMode] = useState<JamStutterMode | null>(null);
  // Presence updates notify the room without changing state/connection; this
  // tick keeps seat-holder names fresh even when nothing else changed.
  const [, setPresenceTick] = useState(0);

  const stoppedByUserRef = useRef(false);
  const startingRef = useRef(false);
  const noticeTimerRef = useRef<number | null>(null);
  const stutterKeyRef = useRef<string | null>(null);
  const stutterKeyboardRef = useRef<JamStutterMode | null>(null);
  const stutterPointerRef = useRef<JamStutterMode | null>(null);

  const reportError = useCallback((message: string) => {
    setNotice(message);
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => {
      noticeTimerRef.current = null;
      setNotice("");
    }, NOTICE_MS);
  }, []);

  /* ------------------------------------------------------------ transport */

  const startPlayback = useCallback(async (): Promise<void> => {
    if (startingRef.current) return;
    startingRef.current = true;
    try {
      await engine.play();
      stoppedByUserRef.current = false;
      setPlaying(true);
      // `engine.play()` resets its stutter state, so re-apply a held stutter.
      const held = stutterKeyboardRef.current ?? stutterPointerRef.current;
      if (held !== null) engine.setStutter(held);
    } catch (error: unknown) {
      reportError(`无法开始演奏：${errorMessage(error)}`);
    } finally {
      startingRef.current = false;
    }
  }, [engine, reportError]);

  const stopPlayback = useCallback(() => {
    engine.stop();
    stoppedByUserRef.current = true;
    setPlaying(false);
    setCurrentStep(-1);
  }, [engine]);

  const togglePlayback = useCallback(() => {
    if (playing) stopPlayback();
    else void startPlayback();
  }, [playing, startPlayback, stopPlayback]);

  /* ---------------------------------------------------------- room writes */

  const sendTrackPatch = useCallback(
    (track: SequencerTrackId, patch: SequencerTrackPatch, hint: string) => {
      void room.updateTrack(track, patch).catch((error: unknown) => {
        reportError(`${hint}失败：${errorMessage(error)}`);
      });
    },
    [room, reportError]
  );

  const sendGlobal = useCallback(
    (patch: SequencerGlobalPatch, hint: string) => {
      void room.updateGlobal(patch).catch((error: unknown) => {
        reportError(`${hint}失败：${errorMessage(error)}`);
      });
    },
    [room, reportError]
  );

  const { queue: queueTrackValue, flush: flushTrackValue } = useNumberThrottle<TrackValueKey>(
    (key, value) => {
      const [trackPart, fieldPart] = key.split(":");
      if (!trackPart || !fieldPart) return;
      const track = trackPart as SequencerTrackId;
      const field = fieldPart as TrackNumericField;
      let patch: SequencerTrackPatch;
      switch (field) {
        case "level":
          patch = { level: value };
          break;
        case "density":
          patch = { density: value };
          break;
        case "lpVal":
          patch = { lpVal: value };
          break;
        case "revVal":
          patch = { revVal: value };
          break;
        case "dlyVal":
          patch = { dlyVal: value };
          break;
        case "spreadVal":
          patch = { spreadVal: value };
          break;
        default:
          return;
      }
      sendTrackPatch(track, patch, `调整 ${laneLabel(track)} ${TRACK_FIELD_LABELS[field]}`);
    },
    THROTTLE_MS
  );

  const { queue: queueGlobalValue, flush: flushGlobalValue } = useNumberThrottle<GlobalValueKey>(
    (key, value) => {
      if (!isHost) return;
      switch (key) {
        case "bpm":
          sendGlobal({ bpm: Math.round(value) }, "调整速度");
          break;
        case "wobble":
          sendGlobal({ fx: { wobble: value } }, "调整 Tape Wobble");
          break;
        case "lofi":
          sendGlobal({ fx: { lofi: value } }, "调整低通");
          break;
        case "vinyl":
          sendGlobal({ fx: { vinyl: value } }, "调整噪声");
          break;
        case "drumBusRev":
          sendGlobal({ drumBus: { revVal: value } }, "调整鼓组混响");
          break;
        case "drumBusDly":
          sendGlobal({ drumBus: { dlyVal: value } }, "调整鼓组延迟");
          break;
        case "drumBusLp":
          sendGlobal({ drumBus: { lpVal: value } }, "调整鼓组低通");
          break;
      }
    },
    THROTTLE_MS
  );

  const onTrackSlider = useCallback(
    (track: SequencerTrackId, field: TrackNumericField, value: number) => {
      queueTrackValue(`${track}:${field}`, value);
    },
    [queueTrackValue]
  );

  const onTrackSliderCommit = useCallback(
    (track: SequencerTrackId, field: TrackNumericField) => {
      flushTrackValue(`${track}:${field}`);
    },
    [flushTrackValue]
  );

  const memberName = useCallback(
    (userId: string): string => {
      const member = members.find((item) => item.user.id === userId);
      const name = member?.user.name.trim() ?? "";
      return name.length > 0 ? name : "其他成员";
    },
    [members]
  );

  const handleSeat = useCallback(
    (track: SequencerTrackId) => {
      const seat = state.seats[track];
      const label = laneLabel(track);
      if (seat === selfId) {
        void room
          .leaveTrack(track)
          .catch((error: unknown) => reportError(`离开 ${label} 失败：${errorMessage(error)}`));
      } else if (seat === null) {
        void room
          .joinTrack(track)
          .catch((error: unknown) => reportError(`加入 ${label} 失败：${errorMessage(error)}`));
      }
    },
    [room, state, selfId, reportError]
  );

  const handleMuteButton = useCallback(
    (track: SequencerTrackId, next: boolean) => {
      if (!(isHost || canControlJamTrack(state, track, selfId))) return;
      sendTrackPatch(
        track,
        { muted: next },
        next ? `静音 ${laneLabel(track)}` : `取消静音 ${laneLabel(track)}`
      );
    },
    [state, selfId, isHost, sendTrackPatch]
  );

  const randomizeTrack = useCallback(
    (track: SequencerTrackId) => {
      if (!canControlJamTrack(state, track, selfId)) return;
      void room
        .randomize(track)
        .catch((error: unknown) => reportError(`随机 ${laneLabel(track)} 失败：${errorMessage(error)}`));
    },
    [room, state, selfId, reportError]
  );

  const randomizeAuto = useCallback(() => {
    if (!isHost) return;
    void room
      .randomize("auto")
      .catch((error: unknown) => reportError(`随机自动轨失败：${errorMessage(error)}`));
  }, [room, isHost, reportError]);

  const randomizeAll = useCallback(() => {
    if (!isHost) return;
    if (!window.confirm("随机全部会重写所有音轨（包括成员正在操控的音轨），确定继续？")) return;
    void room
      .randomize("all")
      .catch((error: unknown) => reportError(`随机全部失败：${errorMessage(error)}`));
  }, [room, isHost, reportError]);

  /* ------------------------------------------------------- keyboard muting */

  const setMutedTracks = useCallback(
    (tracks: readonly SequencerTrackId[], muted: boolean) => {
      for (const track of tracks) {
        if (!(isHost || canControlJamTrack(state, track, selfId))) continue;
        if (state.tracks[track].muted === muted) continue;
        sendTrackPatch(
          track,
          { muted },
          muted ? `静音 ${laneLabel(track)}` : `取消静音 ${laneLabel(track)}`
        );
      }
    },
    [state, selfId, isHost, sendTrackPatch]
  );

  const handleMuteDigit = useCallback(
    (digit: number) => {
      const slot = DIGIT_LANES[digit];
      if (!slot) return;
      const mutable = slot.lanes.filter(
        (track) => isHost || canControlJamTrack(state, track, selfId)
      );
      if (mutable.length === 0) return;
      // Drums as a group: if every mutable drum is muted, unmute them; else mute them.
      const allMuted = mutable.every((track) => state.tracks[track].muted);
      setMutedTracks(mutable, !allMuted);
    },
    [state, selfId, isHost, setMutedTracks]
  );

  const handleSoloDigit = useCallback(
    (digit: number) => {
      if (!isHost) return;
      const slot = DIGIT_LANES[digit];
      if (!slot) return;
      const target = new Set<SequencerTrackId>(slot.lanes);
      const alreadySoloed = SEQUENCER_TRACKS.every((track) =>
        target.has(track) ? !state.tracks[track].muted : state.tracks[track].muted
      );
      if (alreadySoloed) {
        setMutedTracks(SEQUENCER_TRACKS, false);
        return;
      }
      for (const track of SEQUENCER_TRACKS) {
        const muted = !target.has(track);
        if (state.tracks[track].muted === muted) continue;
        sendTrackPatch(
          track,
          { muted },
          muted ? `独奏静音 ${laneLabel(track)}` : `独奏 ${laneLabel(track)}`
        );
      }
    },
    [state, isHost, setMutedTracks, sendTrackPatch]
  );

  const handleUnmuteAll = useCallback(() => {
    if (!isHost) return;
    setMutedTracks(SEQUENCER_TRACKS, false);
  }, [isHost, setMutedTracks]);

  /* ------------------------------------------------------------ stutter */

  const applyStutter = useCallback(() => {
    const mode = stutterKeyboardRef.current ?? stutterPointerRef.current;
    setStutterMode(mode);
    engine.setStutter(mode);
  }, [engine]);

  const handleStutterDown = useCallback(
    (mode: JamStutterMode) => {
      stutterPointerRef.current = mode;
      applyStutter();
    },
    [applyStutter]
  );

  const handleStutterUp = useCallback(
    (mode: JamStutterMode) => {
      if (stutterPointerRef.current !== mode) return;
      stutterPointerRef.current = null;
      applyStutter();
    },
    [applyStutter]
  );

  /* ------------------------------------------------------------- effects */

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
        noticeTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    room.open();
    return () => room.close();
  }, [room]);

  // Local solo rooms only evolve while the transport runs (modal-16 parity);
  // remote rooms ignore this and keep their authoritative server clock.
  useEffect(() => {
    room.setPlaying?.(playing);
  }, [room, playing]);

  useEffect(
    () => room.subscribe(() => setPresenceTick((tick) => (tick + 1) % 1_000_000)),
    [room]
  );

  useEffect(() => {
    engine.setState(state);
  }, [engine, state]);

  useEffect(() => {
    engine.setStepListener(setCurrentStep);
    return () => {
      engine.setStepListener(null);
      engine.setStutter(null);
      stutterKeyRef.current = null;
      stutterKeyboardRef.current = null;
      stutterPointerRef.current = null;
    };
  }, [engine]);

  // First user gesture starts the loop (unless the user explicitly stopped it).
  // The transport button is excluded: it starts/stops from its own click handler.
  useEffect(() => {
    if (playing || stoppedByUserRef.current) return;
    const onGesture = (event: Event) => {
      if (stoppedByUserRef.current) return;
      if (
        event.type === "pointerdown" &&
        event.target instanceof Element &&
        event.target.closest("[data-jam-play]") !== null
      ) {
        return;
      }
      void startPlayback();
    };
    document.addEventListener("pointerdown", onGesture, true);
    document.addEventListener("keydown", onGesture, true);
    return () => {
      document.removeEventListener("pointerdown", onGesture, true);
      document.removeEventListener("keydown", onGesture, true);
    };
  }, [playing, startPlayback]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (isEditableTarget(event.target)) return;
      if (event.code === "Space") {
        event.preventDefault();
        if (event.repeat) return;
        togglePlayback();
        return;
      }
      if (event.code === "KeyZ" || event.code === "KeyX") {
        if (event.repeat) return;
        stutterKeyRef.current = event.code;
        stutterKeyboardRef.current = event.code === "KeyZ" ? "1x" : "2x";
        applyStutter();
        return;
      }
      const match = /^Digit([0-9])$/.exec(event.code);
      if (!match) return;
      if (event.repeat) return;
      const digitText = match[1];
      if (digitText === undefined) return;
      const digit = Number(digitText);
      if (!Number.isInteger(digit)) return;
      if (event.shiftKey) {
        handleSoloDigit(digit);
      } else if (digit === 0) {
        handleUnmuteAll();
      } else {
        handleMuteDigit(digit);
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code !== "KeyZ" && event.code !== "KeyX") return;
      if (stutterKeyRef.current !== event.code) return;
      stutterKeyRef.current = null;
      stutterKeyboardRef.current = null;
      applyStutter();
    };
    const onWindowBlur = () => {
      if (
        stutterKeyRef.current === null &&
        stutterKeyboardRef.current === null &&
        stutterPointerRef.current === null
      ) {
        return;
      }
      stutterKeyRef.current = null;
      stutterKeyboardRef.current = null;
      stutterPointerRef.current = null;
      applyStutter();
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onWindowBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onWindowBlur);
    };
  }, [togglePlayback, applyStutter, handleMuteDigit, handleSoloDigit, handleUnmuteAll]);

  /* ------------------------------------------------------------- derived */

  const rootPc = currentJamRoot(state);
  const stepReadout = currentStep >= 0 ? `${String(currentStep + 1).padStart(2, "0")}/16` : "--/16";
  const patternOptions = withCurrentOption(PATTERN_BAR_OPTIONS, state.drift.patternBars);
  const harmonicOptions = withCurrentOption(HARMONIC_BAR_OPTIONS, state.drift.harmonicBars);
  const barsToPattern = state.drift.frozen ? null : barsUntil(state.bar, state.drift.patternBars);
  const barsToHarmonic = state.drift.frozen
    ? null
    : barsUntil(state.bar, state.drift.harmonicBars);

  return (
    <div className="jam-page">
      <header className="jam-header">
        <div className="jam-brand">
          <span className="jam-brand-mark" aria-hidden="true">
            16
          </span>
          <div className="jam-brand-text">
            <h1 className="jam-title">MODAL·16 JAM</h1>
            <p className="jam-song" title={state.name}>
              {state.name}
            </p>
          </div>
        </div>
        <div className="jam-identity">
          <span
            className="jam-conn"
            data-status={connection.status}
            title={connection.message ?? "房间连接状态"}
          >
            <i aria-hidden="true" />
            {CONNECTION_LABELS[connection.status]}
          </span>
          <span className="jam-self" title={`会话角色：${roleLabel}`}>
            {selfName} · {isHost ? "房主" : "成员"}
          </span>
          <span className="jam-role">{roleLabel}</span>
        </div>
        <div className="jam-transport">
          <button
            type="button"
            data-jam-play=""
            className={`jam-play${playing ? " is-playing" : ""}`}
            aria-label={playing ? "停止演奏" : "开始演奏"}
            onClick={(event) => {
              if (event.detail > 0) event.currentTarget.blur();
              togglePlayback();
            }}
          >
            {playing ? "■ 停止" : "▶ 开始演奏"}
          </button>
          <span className="jam-step-readout" aria-hidden="true">
            STEP <strong>{stepReadout}</strong> · BAR {state.bar}
          </span>
          <span className="jam-transport-hint">
            {playing
              ? "空格播放/停止 · Z/X 卡顿"
              : stoppedByUserRef.current
                ? "空格或点击 ▶ 开始演奏"
                : "点击任意处开始演奏 · 空格播放/停止"}
          </span>
        </div>
      </header>

      {connection.status === "reconnecting" || connection.status === "failed" ? (
        <div className="jam-banner" role="status">
          <strong>{connection.status === "failed" ? "连接失败" : "正在重连"}</strong>
          <span>
            {connection.message ??
              (connection.status === "failed"
                ? "无法连接到房间，当前显示的是最后一次同步的状态。"
                : "与房间的连接暂时中断，恢复后会自动同步。")}
          </span>
        </div>
      ) : null}

      {notice ? (
        <div className="jam-toast" role="alert">
          {notice}
        </div>
      ) : null}

      <section className="jam-global" aria-label="全局控制">
        <div className="jam-panel">
          <div className="jam-panel-head">
            <h2 className="jam-panel-title">TRANSPORT 走带</h2>
            <span className="jam-panel-note">
              {state.bpm} BPM · {SCALE_LABELS[state.scale]}
            </span>
          </div>
          <JamSlider
            label="BPM"
            value={state.bpm}
            min={50}
            max={160}
            step={1}
            display={String(state.bpm)}
            ariaLabel="BPM 速度"
            title={isHost ? "速度 50–160 BPM" : HOST_ONLY_TITLE}
            disabled={!isHost}
            onChange={(value) => queueGlobalValue("bpm", value)}
            onCommit={() => flushGlobalValue("bpm")}
          />
          <div className="jam-select-row">
            <label className="jam-select-field">
              <span>Key 主音</span>
              <select
                value={state.key}
                disabled={!isHost}
                title={isHost ? "调式主音（Key）" : HOST_ONLY_TITLE}
                aria-label="主音 Key"
                onChange={(event) => {
                  const value = Number(event.target.value);
                  if (Number.isInteger(value) && value >= 0 && value <= 11) {
                    sendGlobal({ key: value }, "调整主音");
                  }
                }}
              >
                {NOTE_NAMES.map((name, index) => (
                  <option key={name} value={index}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label className="jam-select-field">
              <span>Scale 音阶</span>
              <select
                value={state.scale}
                disabled={!isHost}
                title={isHost ? "音阶（Scale）" : HOST_ONLY_TITLE}
                aria-label="音阶 Scale"
                onChange={(event) => {
                  const next = SEQUENCER_SCALES.find((scale) => scale === event.target.value);
                  if (next) sendGlobal({ scale: next }, "调整音阶");
                }}
              >
                {SEQUENCER_SCALES.map((scale) => (
                  <option key={scale} value={scale}>
                    {SCALE_LABELS[scale]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="jam-root-line">
            当前根音 <strong>{NOTE_NAMES[rootPc] ?? "C"}</strong> · 主音{" "}
            {NOTE_NAMES[state.key] ?? "C"} · {isHost ? "你是房主，可调全局控制" : "全局控制仅房主可调"}
          </p>
        </div>

        <div className="jam-panel">
          <div className="jam-panel-head">
            <h2 className="jam-panel-title">DRIFT 演化</h2>
            <span className="jam-panel-note">{state.drift.frozen ? "已冻结" : "自动演化"}</span>
          </div>
          <button
            type="button"
            className={`jam-btn jam-freeze-btn${state.drift.frozen ? " is-frozen" : ""}`}
            disabled={!isHost}
            aria-label={state.drift.frozen ? "恢复未认领音轨的自动演化" : "冻结未认领音轨的自动演化"}
            title={
              isHost
                ? state.drift.frozen
                  ? "恢复自动演化"
                  : "冻结未认领音轨的自动演化"
                : HOST_ONLY_TITLE
            }
            onClick={(event) => {
              if (event.detail > 0) event.currentTarget.blur();
              sendGlobal(
                { drift: { frozen: !state.drift.frozen } },
                state.drift.frozen ? "恢复演化" : "冻结演化"
              );
            }}
          >
            {state.drift.frozen ? "◈ 演化" : "❄ 冻结"}
          </button>
          <div className="jam-select-row">
            <label className="jam-select-field">
              <span>图案频率</span>
              <select
                value={state.drift.patternBars}
                disabled={!isHost}
                title={isHost ? "未认领音轨的图案演化频率" : HOST_ONLY_TITLE}
                aria-label="图案演化频率"
                onChange={(event) => {
                  const value = Number(event.target.value);
                  if (Number.isInteger(value)) sendGlobal({ drift: { patternBars: value } }, "调整图案演化频率");
                }}
              >
                {patternOptions.map((bars) => (
                  <option key={bars} value={bars}>
                    {bars === 0 ? "关" : `每 ${bars} 小节`}
                  </option>
                ))}
              </select>
            </label>
            <label className="jam-select-field">
              <span>和声频率</span>
              <select
                value={state.drift.harmonicBars}
                disabled={!isHost}
                title={isHost ? "未认领音轨的和声演化频率" : HOST_ONLY_TITLE}
                aria-label="和声演化频率"
                onChange={(event) => {
                  const value = Number(event.target.value);
                  if (Number.isInteger(value)) sendGlobal({ drift: { harmonicBars: value } }, "调整和声演化频率");
                }}
              >
                {harmonicOptions.map((bars) => (
                  <option key={bars} value={bars}>
                    {bars === 0 ? "关" : `每 ${bars} 小节`}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="jam-select-field">
            <span>和声进行</span>
            <select
              value={state.drift.progression}
              disabled={!isHost}
              title={isHost ? "和声进行的根音走向" : HOST_ONLY_TITLE}
              aria-label="和声进行"
              onChange={(event) => {
                const next = HARMONIC_PROGRESSION_IDS.find((id) => id === event.target.value);
                if (next) sendGlobal({ drift: { progression: next } }, "切换和声进行");
              }}
            >
              {HARMONIC_PROGRESSION_IDS.map((id) => (
                <option key={id} value={id}>
                  {PROGRESSION_LABELS[id]}
                </option>
              ))}
            </select>
          </label>
          <p className="jam-drift-count">
            {state.drift.frozen
              ? "演化已冻结：未认领的音轨保持当前模式。"
              : `图案演化：${barsToPattern === null ? "关闭" : `${barsToPattern} 小节后`} · 和声演化：${
                  barsToHarmonic === null ? "关闭" : `${barsToHarmonic} 小节后`
                }`}
          </p>
          <div className="jam-random-row">
            <button
              type="button"
              className="jam-btn jam-random-primary"
              disabled={!isHost}
              title={isHost ? "为所有未认领的音轨重新生成模式" : HOST_ONLY_TITLE}
              onClick={(event) => {
                if (event.detail > 0) event.currentTarget.blur();
                randomizeAuto();
              }}
            >
              ⟳ 随机自动轨
            </button>
            <button
              type="button"
              className="jam-btn jam-mini-btn"
              disabled={!isHost}
              title={isHost ? "重新生成全部音轨（会覆盖成员操控的音轨）" : HOST_ONLY_TITLE}
              onClick={(event) => {
                if (event.detail > 0) event.currentTarget.blur();
                randomizeAll();
              }}
            >
              随机全部…
            </button>
          </div>
        </div>

        <div className="jam-panel">
          <div className="jam-panel-head">
            <h2 className="jam-panel-title">FX 效果</h2>
            <span className="jam-panel-note">仅房主可调全局效果</span>
          </div>
          <JamSlider
            label="Wobble"
            value={Math.round(state.fx.wobble * 100)}
            display={`${Math.round(state.fx.wobble * 100)}%`}
            ariaLabel="Tape Wobble 磁带抖动"
            title={isHost ? "Tape Wobble 磁带抖动（0–100%）" : HOST_ONLY_TITLE}
            disabled={!isHost}
            onChange={(value) => queueGlobalValue("wobble", value / 100)}
            onCommit={() => flushGlobalValue("wobble")}
          />
          <JamSlider
            label="Lofi"
            value={Math.round(state.fx.lofi * 100)}
            display={`${Math.round(state.fx.lofi * 100)}%`}
            ariaLabel="Lofi 低通"
            title={isHost ? "Lofi 低通（0–100%）" : HOST_ONLY_TITLE}
            disabled={!isHost}
            onChange={(value) => queueGlobalValue("lofi", value / 100)}
            onCommit={() => flushGlobalValue("lofi")}
          />
          <JamSlider
            label="Vinyl"
            value={Math.round(state.fx.vinyl * 100)}
            display={`${Math.round(state.fx.vinyl * 100)}%`}
            ariaLabel="Vinyl 噪声"
            title={isHost ? "Vinyl 噪声（0–100%）" : HOST_ONLY_TITLE}
            disabled={!isHost}
            onChange={(value) => queueGlobalValue("vinyl", value / 100)}
            onCommit={() => flushGlobalValue("vinyl")}
          />
          <div className="jam-stutter" role="group" aria-label="卡顿 Stutter（按住生效）">
            <span className="jam-stutter-label">Stutter 卡顿</span>
            {STUTTER_MODES.map(({ mode, label, key }) => (
              <button
                key={mode}
                type="button"
                className={`jam-btn jam-hold-btn${stutterMode === mode ? " is-held" : ""}`}
                aria-label={`按住 ${mode === "1x" ? "1 倍" : "2 倍"}卡顿（${key} 键）`}
                title={`按住：${mode === "1x" ? "单步循环 1×" : "双倍速循环 2×"}（${key} 键）`}
                onPointerDown={(event) => {
                  event.preventDefault();
                  handleStutterDown(mode);
                }}
                onPointerUp={() => handleStutterUp(mode)}
                onPointerLeave={() => handleStutterUp(mode)}
                onPointerCancel={() => handleStutterUp(mode)}
                onContextMenu={(event) => event.preventDefault()}
              >
                {label}
              </button>
            ))}
            <span className="jam-stutter-hint">按住生效 · 松开停止</span>
          </div>
        </div>
      </section>

      <div className="jam-lanes">
        {SEQUENCER_MELODIC_TRACKS.map((track) => (
          <MelodicTrackRow
            key={track}
            track={track}
            state={state}
            currentStep={currentStep}
            selfId={selfId}
            isHost={isHost}
            memberName={memberName}
            onSeat={handleSeat}
            onMute={handleMuteButton}
            onRandomize={randomizeTrack}
            onPatch={sendTrackPatch}
            onSlider={onTrackSlider}
            onSliderCommit={onTrackSliderCommit}
          />
        ))}

        <section className="jam-drums" aria-label="鼓组">
          <header className="jam-drums-head">
            <div className="jam-drums-title">
              <span className="jam-lane-index" aria-hidden="true">
                4
              </span>
              <h2>DRUMS 鼓组</h2>
              <span className="jam-drums-note">5 条鼓轨 · 各自可加入操控</span>
            </div>
            <div className="jam-drum-bus" role="group" aria-label="鼓组总线效果">
              <span className="jam-drum-bus-title">鼓组总线</span>
              <JamSlider
                label="Rev"
                value={Math.round(state.drumBus.revVal)}
                ariaLabel="鼓组总线混响"
                title={isHost ? "鼓组总线混响（0–100）" : HOST_ONLY_TITLE}
                disabled={!isHost}
                onChange={(value) => queueGlobalValue("drumBusRev", value)}
                onCommit={() => flushGlobalValue("drumBusRev")}
              />
              <JamSlider
                label="Dly"
                value={Math.round(state.drumBus.dlyVal)}
                ariaLabel="鼓组总线延迟"
                title={isHost ? "鼓组总线延迟（0–100）" : HOST_ONLY_TITLE}
                disabled={!isHost}
                onChange={(value) => queueGlobalValue("drumBusDly", value)}
                onCommit={() => flushGlobalValue("drumBusDly")}
              />
              <JamSlider
                label="LP"
                value={Math.round(state.drumBus.lpVal)}
                ariaLabel="鼓组总线低通"
                title={isHost ? "鼓组总线低通（0–100）" : HOST_ONLY_TITLE}
                disabled={!isHost}
                onChange={(value) => queueGlobalValue("drumBusLp", value)}
                onCommit={() => flushGlobalValue("drumBusLp")}
              />
            </div>
          </header>
          {SEQUENCER_DRUM_TRACKS.map((track) => (
            <DrumTrackRow
              key={track}
              track={track}
              state={state}
              currentStep={currentStep}
              selfId={selfId}
              isHost={isHost}
              memberName={memberName}
              onSeat={handleSeat}
              onMute={handleMuteButton}
              onRandomize={randomizeTrack}
              onPatch={sendTrackPatch}
              onSlider={onTrackSlider}
              onSliderCommit={onTrackSliderCommit}
            />
          ))}
        </section>
      </div>

      <footer className="jam-hints" aria-label="快捷键">
        <span className="jam-hint-lead">点击任意处开始演奏 · 空格播放/停止</span>
        <span className="jam-hint">
          <kbd>1</kbd>–<kbd>3</kbd> 静音 旋律 / 和弦 / 贝斯
        </span>
        <span className="jam-hint">
          <kbd>4</kbd> 鼓组静音
        </span>
        <span className="jam-hint">
          <kbd>5</kbd>–<kbd>9</kbd> 单条鼓轨静音
        </span>
        <span className="jam-hint">
          <kbd>Shift</kbd>+数字 独奏（房主）
        </span>
        <span className="jam-hint">
          <kbd>0</kbd> 取消全部静音（房主）
        </span>
        <span className="jam-hint">
          <kbd>Z</kbd> / <kbd>X</kbd> 按住卡顿 1× / 2×
        </span>
        <span className="jam-hint">静音键需先加入操控，或由房主操作</span>
        <span className="jam-hint">加入操控后可在音高网格上点按落音 · 按住拖动绘制</span>
      </footer>
    </div>
  );
}
