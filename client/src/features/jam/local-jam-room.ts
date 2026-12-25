import {
  advanceSequencerBar,
  canControlJamGlobal,
  canControlJamTrack,
  canJoinJamTrack,
  createJamPresetState,
  createSequencerState,
  DEFAULT_JAM_PRESET_ID,
  isSequencerTrackId,
  jamBarSeconds,
  patchSequencerGlobal,
  patchSequencerTrack,
  randomizeSequencer,
  type PresenceState,
  type JamPresetId,
  type SequencerGlobalPatch,
  type SequencerRandomizeScope,
  type SequencerState,
  type SequencerTrackId,
  type SequencerTrackPatch,
  type SessionRole,
  type UserProfile
} from "@iart/shared";
import type { JamConnectionState, JamRoom } from "./jam-room";

const LOCAL_USER: UserProfile = { id: "local-member", name: "本地乐手" };

export interface LocalJamRoomOptions {
  name?: string;
  userName?: string;
  random?: () => number;
  /** Factory preset to open with; `null` restores fully random generation. */
  preset?: JamPresetId | null;
}

/**
 * Solo jam room: plays immediately without a server. The same bar clock the
 * server runs for shared rooms evolves unclaimed lanes here, so joining a lane
 * freezes its auto-evolution exactly like in a collaborative room.
 */
export class LocalJamRoom implements JamRoom {
  readonly self: UserProfile;
  readonly role: SessionRole = "editor";
  readonly ownerId: string;
  private state: SequencerState;
  private readonly random: () => number;
  private readonly listeners = new Set<() => void>();
  private readonly members: PresenceState[];
  private connection: JamConnectionState = { status: "ready" };
  private timer: ReturnType<typeof setTimeout> | undefined;
  private opened = false;
  private playing = false;

  constructor(options: LocalJamRoomOptions = {}) {
    this.self = { ...LOCAL_USER, name: options.userName?.trim() || LOCAL_USER.name };
    this.ownerId = this.self.id;
    this.random = options.random ?? Math.random;
    this.state =
      options.preset === null
        ? createSequencerState({ name: options.name, random: this.random })
        : createJamPresetState(
            options.preset ?? DEFAULT_JAM_PRESET_ID,
            options.name
          );
    this.members = [{ user: this.self, role: "editor", lastSeen: Date.now() }];
  }

  getState = (): SequencerState => this.state;

  getConnection = (): JamConnectionState => this.connection;

  getMembers = (): PresenceState[] => this.members;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private emit(): void {
    this.listeners.forEach((listener) => listener());
  }

  /**
   * How far ahead of the audio bar line the room ticks. The engine schedules
   * steps ~120 ms ahead and defers auto-lane pattern changes to the next bar,
   * so ticking ~250 ms before the bar line lets the new patterns land exactly
   * on that bar instead of one bar late.
   */
  private static readonly BAR_TICK_LEAD_MS = 250;

  private clearTimer(): void {
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
  }

  private schedule(delayMs?: number): void {
    if (!this.opened || !this.playing) return;
    this.clearTimer();
    const barMs = Math.max(200, jamBarSeconds(this.state.bpm) * 1000);
    const delay =
      delayMs ?? Math.max(100, barMs - LocalJamRoom.BAR_TICK_LEAD_MS);
    this.timer = setTimeout(() => {
      this.timer = undefined;
      if (!this.opened || !this.playing) return;
      // Emit every bar so the UI's drift countdown and bar readout stay live.
      const { state } = advanceSequencerBar(this.state, this.random);
      this.state = state;
      this.emit();
      this.schedule(Math.max(200, jamBarSeconds(state.bpm) * 1000));
    }, delay);
  }

  open(): void {
    if (this.opened) return;
    this.opened = true;
    if (this.playing) {
      this.schedule();
    }
  }

  close(): void {
    this.opened = false;
    this.clearTimer();
  }

  setPlaying(playing: boolean): void {
    if (this.playing === playing) return;
    this.playing = playing;
    if (!this.opened) return;
    if (playing) {
      this.schedule();
    } else {
      this.clearTimer();
    }
  }

  /** Test helper: runs one bar boundary immediately. */
  advanceBarForTest(): void {
    const wasOpen = this.opened;
    const wasPlaying = this.playing;
    this.clearTimer();
    const { state, changed } = advanceSequencerBar(this.state, this.random);
    this.state = state;
    if (changed) this.emit();
    this.opened = wasOpen;
    this.playing = wasPlaying;
    if (wasOpen && wasPlaying) {
      this.schedule(Math.max(200, jamBarSeconds(state.bpm) * 1000));
    }
  }

  private touch(next: SequencerState): void {
    this.state = next;
    this.emit();
  }

  private bumpSeat(track: SequencerTrackId, userId: string | null): void {
    this.state = {
      ...this.state,
      revision: this.state.revision + 1,
      seats: { ...this.state.seats, [track]: userId }
    };
  }

  async joinTrack(track: SequencerTrackId): Promise<void> {
    if (!isSequencerTrackId(track)) throw new Error("未知轨道。");
    if (!canJoinJamTrack(this.state, track, this.self.id)) {
      throw new Error("该轨正由其他成员操控。");
    }
    if (this.state.seats[track] === this.self.id) return;
    this.bumpSeat(track, this.self.id);
    this.emit();
  }

  async leaveTrack(track: SequencerTrackId): Promise<void> {
    if (!isSequencerTrackId(track)) throw new Error("未知轨道。");
    if (this.state.seats[track] !== this.self.id) {
      throw new Error("当前未操控该轨。");
    }
    this.bumpSeat(track, null);
    this.emit();
  }

  async updateTrack(track: SequencerTrackId, patch: SequencerTrackPatch): Promise<void> {
    if (!canControlJamTrack(this.state, track, this.self.id)) {
      const isHost = canControlJamGlobal(this.self.id, this.ownerId);
      const keys = Object.keys(patch);
      const muteOnly = keys.length > 0 && keys.every((key) => key === "muted");
      if (!(isHost && muteOnly)) {
        throw new Error("请先加入此轨再操控。");
      }
    }
    this.touch(patchSequencerTrack(this.state, track, patch));
  }

  async updateGlobal(patch: SequencerGlobalPatch): Promise<void> {
    if (!canControlJamGlobal(this.self.id, this.ownerId)) {
      throw new Error("只有房主可以调整全局设置。");
    }
    const previousBpm = this.state.bpm;
    this.touch(patchSequencerGlobal(this.state, patch, this.random));
    if (this.state.bpm !== previousBpm && this.opened && this.playing) {
      this.schedule();
    }
  }

  async randomize(scope: SequencerRandomizeScope): Promise<void> {
    if (scope === "auto" || scope === "all") {
      if (!canControlJamGlobal(this.self.id, this.ownerId)) {
        throw new Error("只有房主可以随机生成轨道。");
      }
    } else if (!isSequencerTrackId(scope)) {
      throw new Error("未知随机范围。");
    } else if (
      this.state.seats[scope] !== null &&
      this.state.seats[scope] !== this.self.id &&
      !canControlJamGlobal(this.self.id, this.ownerId)
    ) {
      throw new Error("该轨正由其他成员操控。");
    }
    this.touch(randomizeSequencer(this.state, this.random, scope));
  }
}

export function createLocalJamRoom(options: LocalJamRoomOptions = {}): LocalJamRoom {
  return new LocalJamRoom(options);
}
