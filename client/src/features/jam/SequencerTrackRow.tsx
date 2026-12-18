import {
  BASS_INSTRUMENTS,
  CHORD_INSTRUMENTS,
  DEFAULT_STEP_VELOCITY,
  MELODY_INSTRUMENTS,
  SEQUENCER_OCTAVES,
  canControlJamTrack,
  currentJamRoot,
  midiToNoteName,
  sequencerChordFromRoot,
  sequencerDegreeLabel,
  sequencerScaleNotes
} from "@iart/shared";
import type {
  SequencerDrumTrackId,
  SequencerMelodicTrackId,
  SequencerState,
  SequencerStep,
  SequencerTrackId,
  SequencerTrackPatch
} from "@iart/shared";
import { Fragment } from "react";
import type { CSSProperties } from "react";
import { JamSlider } from "./JamSlider";
import { DRUM_INDEX, LANE_COLORS, MELODIC_INDEX, laneLabel } from "./jam-meta";
import type { TrackNumericField } from "./jam-meta";

export interface TrackRowProps {
  state: SequencerState;
  currentStep: number;
  selfId: string;
  isHost: boolean;
  memberName(userId: string): string;
  onSeat(track: SequencerTrackId): void;
  onMute(track: SequencerTrackId, next: boolean): void;
  onRandomize(track: SequencerTrackId): void;
  onPatch(track: SequencerTrackId, patch: SequencerTrackPatch, hint: string): void;
  onSlider(track: SequencerTrackId, field: TrackNumericField, value: number): void;
  onSliderCommit(track: SequencerTrackId, field: TrackNumericField): void;
}

const INSTRUMENT_OPTIONS: Record<
  SequencerMelodicTrackId,
  readonly { value: string; label: string }[]
> = {
  melody: Object.entries(MELODY_INSTRUMENTS).map(([value, label]) => ({ value, label })),
  chords: Object.entries(CHORD_INSTRUMENTS).map(([value, label]) => ({ value, label })),
  bass: Object.entries(BASS_INSTRUMENTS).map(([value, label]) => ({ value, label }))
};

type SeatState = "auto" | "self" | "other";

function seatStateOf(seat: string | null, selfId: string): SeatState {
  if (seat === null) return "auto";
  return seat === selfId ? "self" : "other";
}

interface LaneHeaderProps {
  track: SequencerTrackId;
  index: number;
  state: SequencerState;
  selfId: string;
  isHost: boolean;
  controlling: boolean;
  memberName(userId: string): string;
  onSeat(track: SequencerTrackId): void;
  onMute(track: SequencerTrackId, next: boolean): void;
  onRandomize(track: SequencerTrackId): void;
}

/** Name, seat badge, join/leave, mute and per-lane randomize for one lane. */
function LaneHeader({
  track,
  index,
  state,
  selfId,
  isHost,
  controlling,
  memberName,
  onSeat,
  onMute,
  onRandomize
}: LaneHeaderProps) {
  const label = laneLabel(track);
  const seat = state.seats[track];
  const muted = state.tracks[track].muted;
  const canMute = controlling || isHost;
  const seatState = seatStateOf(seat, selfId);
  const holderName = seat !== null ? memberName(seat) : "";
  const seatText =
    seatState === "auto" ? "自动生成" : seatState === "self" ? "你 操控中" : `由 ${holderName} 操控中`;
  const action = seatState === "self" ? "leave" : seatState === "auto" ? "join" : "locked";
  const actionText =
    seatState === "self" ? "离开操控" : seatState === "auto" ? "加入操控" : `由 ${holderName} 操控`;
  const drift = state.drift;
  const driftText = drift.frozen
    ? "演化已冻结"
    : drift.patternBars > 0
      ? `每 ${drift.patternBars} 小节演化`
      : "不自动演化";
  return (
    <div className="jam-lane-head">
      <div className="jam-lane-id">
        <span className="jam-lane-index" aria-hidden="true">
          {index}
        </span>
        <h2 className="jam-lane-name">{label}</h2>
        <span
          className="jam-lane-seat"
          data-state={seatState}
          title={
            seatState === "auto"
              ? `未认领：由房间自动生成（${driftText}）`
              : seatState === "self"
                ? "你正在操控这条音轨"
                : `由 ${holderName} 操控中`
          }
        >
          {seatText}
        </span>
        {seatState === "auto" && <span className="jam-lane-drift">{driftText}</span>}
      </div>
      <div className="jam-lane-actions">
        <button
          type="button"
          className="jam-btn jam-seat-btn"
          data-action={action}
          disabled={action === "locked"}
          title={
            action === "leave"
              ? "交还控制器，让房间重新自动生成这条音轨"
              : action === "join"
                ? "接管这条音轨的步进与参数编辑权限"
                : `${holderName} 正在操控这条音轨`
          }
          onClick={(event) => {
            if (event.detail > 0) event.currentTarget.blur();
            onSeat(track);
          }}
        >
          {actionText}
        </button>
        <button
          type="button"
          className="jam-btn jam-mute-btn"
          aria-pressed={muted}
          aria-label={`${label} ${muted ? "取消静音" : "静音"}`}
          disabled={!canMute}
          title={canMute ? (muted ? "取消静音" : "静音") : "加入操控或由房主操作"}
          onClick={(event) => {
            if (event.detail > 0) event.currentTarget.blur();
            onMute(track, !muted);
          }}
        >
          M
        </button>
        {controlling && (
          <button
            type="button"
            className="jam-btn jam-mini-btn"
            aria-label={`随机 ${label}`}
            title="随机生成这条音轨的步进"
            onClick={(event) => {
              if (event.detail > 0) event.currentTarget.blur();
              onRandomize(track);
            }}
          >
            随机
          </button>
        )}
      </div>
    </div>
  );
}

function noteTooltip(
  rootPc: number,
  scale: SequencerState["scale"],
  step: SequencerStep,
  isChord: boolean
): string {
  const first = step.notes[0];
  if (!step.active || first === undefined) return "空";
  if (isChord) {
    return `和弦 ${step.notes.map((note) => midiToNoteName(note)).join(" + ")}`;
  }
  return `音符 ${midiToNoteName(first)} · ${sequencerDegreeLabel(rootPc, scale, first)}`;
}

function sliderPercent(value: number): number {
  return Math.round(value * 100);
}

export function MelodicTrackRow({
  track,
  state,
  currentStep,
  selfId,
  isHost,
  memberName,
  onSeat,
  onMute,
  onRandomize,
  onPatch,
  onSlider,
  onSliderCommit
}: TrackRowProps & { track: SequencerMelodicTrackId }) {
  const label = laneLabel(track);
  const trackState = state.tracks[track];
  const steps = state.patterns[track];
  const controlling = canControlJamTrack(state, track, selfId);
  const rootPc = currentJamRoot(state);
  const scaleNotes = sequencerScaleNotes(rootPc, state.scale, SEQUENCER_OCTAVES[track]);
  const seatState = seatStateOf(state.seats[track], selfId);
  const isChord = track === "chords";

  function handleStepNote(stepIndex: number, raw: string): void {
    if (!controlling) return;
    const current = steps[stepIndex];
    if (!current) return;
    let nextStep: SequencerStep;
    if (raw === "") {
      nextStep = { active: false, notes: [], vel: current.vel };
    } else {
      const midi = Number(raw);
      if (!Number.isFinite(midi)) return;
      nextStep = {
        active: true,
        notes: isChord ? sequencerChordFromRoot(scaleNotes, midi) : [midi],
        vel: current.vel > 0 ? current.vel : DEFAULT_STEP_VELOCITY[track]
      };
    }
    const nextSteps = steps.map((step, index) => (index === stepIndex ? nextStep : step));
    onPatch(track, { steps: nextSteps }, `调整 ${label} 步进`);
  }

  const readonlyHint = "加入操控后可编辑";

  return (
    <article
      className={`jam-lane jam-lane--melodic${controlling ? " is-controlling" : " is-readonly"}${trackState.muted ? " is-muted" : ""}`}
      data-track={track}
      data-seat={seatState}
      style={{ "--lane-color": LANE_COLORS[track] } as CSSProperties}
      aria-label={`${label} 音轨`}
    >
      <LaneHeader
        track={track}
        index={MELODIC_INDEX[track]}
        state={state}
        selfId={selfId}
        isHost={isHost}
        controlling={controlling}
        memberName={memberName}
        onSeat={onSeat}
        onMute={onMute}
        onRandomize={onRandomize}
      />

      <div className="jam-lane-controls">
        <JamSlider
          label="Level"
          value={sliderPercent(trackState.level)}
          ariaLabel={`${label} Level 音量`}
          title={controlling ? "音量 Level（0–100）" : readonlyHint}
          display={String(sliderPercent(trackState.level))}
          disabled={!controlling}
          onChange={(value) => onSlider(track, "level", value / 100)}
          onCommit={() => onSliderCommit(track, "level")}
        />
        <JamSlider
          label="Density"
          value={sliderPercent(trackState.density)}
          ariaLabel={`${label} Density 密度`}
          title={controlling ? "自动生成的音符密度（0–100）" : readonlyHint}
          display={String(sliderPercent(trackState.density))}
          disabled={!controlling}
          onChange={(value) => onSlider(track, "density", value / 100)}
          onCommit={() => onSliderCommit(track, "density")}
        />
        <JamSlider
          label="LP"
          value={Math.round(trackState.lpVal)}
          ariaLabel={`${label} LP 低通`}
          title={controlling ? "低通滤波（0–100）" : readonlyHint}
          disabled={!controlling}
          onChange={(value) => onSlider(track, "lpVal", value)}
          onCommit={() => onSliderCommit(track, "lpVal")}
        />
        <JamSlider
          label="Rev"
          value={Math.round(trackState.revVal)}
          ariaLabel={`${label} Rev 混响`}
          title={controlling ? "混响量（0–100）" : readonlyHint}
          disabled={!controlling}
          onChange={(value) => onSlider(track, "revVal", value)}
          onCommit={() => onSliderCommit(track, "revVal")}
        />
        <JamSlider
          label="Dly"
          value={Math.round(trackState.dlyVal)}
          ariaLabel={`${label} Dly 延迟`}
          title={controlling ? "延迟量（0–100）" : readonlyHint}
          disabled={!controlling}
          onChange={(value) => onSlider(track, "dlyVal", value)}
          onCommit={() => onSliderCommit(track, "dlyVal")}
        />
        {track !== "bass" && (
          <JamSlider
            label="Spread"
            value={Math.round(trackState.spreadVal)}
            ariaLabel={`${label} Spread 声场`}
            title={controlling ? "立体声声场（0–100）" : readonlyHint}
            disabled={!controlling}
            onChange={(value) => onSlider(track, "spreadVal", value)}
            onCommit={() => onSliderCommit(track, "spreadVal")}
          />
        )}
        <label
          className="jam-select-field jam-instrument-field"
          title={controlling ? "音色（Instrument）" : readonlyHint}
        >
          <span>音色</span>
          <select
            value={state.instruments[track]}
            disabled={!controlling}
            aria-label={`${label} 音色`}
            onChange={(event) =>
              onPatch(track, { instrument: event.target.value }, `调整 ${label} 音色`)
            }
          >
            {INSTRUMENT_OPTIONS[track].map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="jam-steps-wrap">
        <div className="jam-steps jam-steps--melodic" role="group" aria-label={`${label} 16 步音序`}>
          {steps.map((step, stepIndex) => {
            const isCurrent = currentStep === stepIndex;
            const first = step.notes[0];
            const hasNote = step.active && first !== undefined;
            const value = hasNote ? String(first) : "";
            const extra =
              hasNote && first !== undefined && !scaleNotes.includes(first) ? first : undefined;
            const noteText = noteTooltip(rootPc, state.scale, step, isChord);
            const tip = `第 ${stepIndex + 1} 步 · ${noteText}${isCurrent ? " · 播放中" : ""}`;
            const cellClass = `jam-step jam-step--melodic${step.active ? " is-active" : ""}${isCurrent ? " is-current" : ""}${controlling ? "" : " is-readonly"}`;
            return (
              <Fragment key={stepIndex}>
                {stepIndex > 0 && stepIndex % 4 === 0 ? (
                  <span className="jam-beat-gap" aria-hidden="true" />
                ) : null}
                <div
                  className={cellClass}
                  title={tip}
                  role={controlling ? undefined : "img"}
                  aria-label={
                    controlling
                      ? undefined
                      : `${label} 第 ${stepIndex + 1} 步：${noteText}${isCurrent ? "（播放中）" : ""}`
                  }
                >
                  {controlling ? (
                    <select
                      className="jam-step-select"
                      value={value}
                      aria-label={`${label} 第 ${stepIndex + 1} 步：${noteText}`}
                      title={tip}
                      onChange={(event) => handleStepNote(stepIndex, event.target.value)}
                    >
                      <option value="">—</option>
                      {extra !== undefined && (
                        <option value={String(extra)}>
                          {sequencerDegreeLabel(rootPc, state.scale, extra)}
                        </option>
                      )}
                      {scaleNotes.map((midi) => (
                        <option key={midi} value={String(midi)} title={midiToNoteName(midi)}>
                          {sequencerDegreeLabel(rootPc, state.scale, midi)}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="jam-step-static" aria-hidden="true">
                      {hasNote && first !== undefined
                        ? sequencerDegreeLabel(rootPc, state.scale, first)
                        : ""}
                    </span>
                  )}
                </div>
              </Fragment>
            );
          })}
        </div>
      </div>
    </article>
  );
}

export function DrumTrackRow({
  track,
  state,
  currentStep,
  selfId,
  isHost,
  memberName,
  onSeat,
  onMute,
  onRandomize,
  onPatch,
  onSlider,
  onSliderCommit
}: TrackRowProps & { track: SequencerDrumTrackId }) {
  const label = laneLabel(track);
  const trackState = state.tracks[track];
  const steps = state.patterns[track];
  const controlling = canControlJamTrack(state, track, selfId);
  const seatState = seatStateOf(state.seats[track], selfId);
  const readonlyHint = "加入操控后可编辑";

  function handleToggle(stepIndex: number): void {
    if (!controlling) return;
    const current = steps[stepIndex];
    if (!current) return;
    const nextStep: SequencerStep = {
      active: !current.active,
      notes: [],
      vel: current.vel > 0 ? current.vel : DEFAULT_STEP_VELOCITY[track]
    };
    const nextSteps = steps.map((step, index) => (index === stepIndex ? nextStep : step));
    onPatch(track, { steps: nextSteps }, `调整 ${label} 鼓点`);
  }

  return (
    <article
      className={`jam-lane jam-lane--drum${controlling ? " is-controlling" : " is-readonly"}${trackState.muted ? " is-muted" : ""}`}
      data-track={track}
      data-seat={seatState}
      style={{ "--lane-color": LANE_COLORS[track] } as CSSProperties}
      aria-label={`${label} 鼓轨`}
    >
      <LaneHeader
        track={track}
        index={DRUM_INDEX[track]}
        state={state}
        selfId={selfId}
        isHost={isHost}
        controlling={controlling}
        memberName={memberName}
        onSeat={onSeat}
        onMute={onMute}
        onRandomize={onRandomize}
      />

      <div className="jam-lane-controls jam-lane-controls--drum">
        <JamSlider
          label="Level"
          value={sliderPercent(trackState.level)}
          ariaLabel={`${label} Level 音量`}
          title={controlling ? "音量 Level（0–100）" : readonlyHint}
          display={String(sliderPercent(trackState.level))}
          disabled={!controlling}
          onChange={(value) => onSlider(track, "level", value / 100)}
          onCommit={() => onSliderCommit(track, "level")}
        />
        <JamSlider
          label="Density"
          value={sliderPercent(trackState.density)}
          ariaLabel={`${label} Density 密度`}
          title={controlling ? "自动生成的鼓点密度（0–100）" : readonlyHint}
          display={String(sliderPercent(trackState.density))}
          disabled={!controlling}
          onChange={(value) => onSlider(track, "density", value / 100)}
          onCommit={() => onSliderCommit(track, "density")}
        />
      </div>

      <div className="jam-steps-wrap">
        <div className="jam-steps jam-steps--drum" role="group" aria-label={`${label} 16 步鼓点`}>
          {steps.map((step, stepIndex) => {
            const isCurrent = currentStep === stepIndex;
            const tip = `${label} 第 ${stepIndex + 1} 步 · ${step.active ? "开" : "关"}${isCurrent ? " · 播放中" : ""}`;
            const cellClass = `jam-step jam-step--drum${step.active ? " is-active" : ""}${isCurrent ? " is-current" : ""}`;
            return (
              <Fragment key={stepIndex}>
                {stepIndex > 0 && stepIndex % 4 === 0 ? (
                  <span className="jam-beat-gap" aria-hidden="true" />
                ) : null}
                <button
                  type="button"
                  className={cellClass}
                  disabled={!controlling}
                  aria-pressed={step.active}
                  aria-label={`${label} 第 ${stepIndex + 1} 步：${step.active ? "开" : "关"}`}
                  title={controlling ? tip : `${tip} · ${readonlyHint}`}
                  onClick={() => handleToggle(stepIndex)}
                >
                  <span className="jam-step-dot" aria-hidden="true" />
                </button>
              </Fragment>
            );
          })}
        </div>
      </div>
    </article>
  );
}
