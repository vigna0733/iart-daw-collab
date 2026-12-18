import {
  PROTOCOL_VERSION as v,
  canControlJamGlobal,
  canControlJamTrack,
  createId,
  isServerMessage,
  patchSequencerGlobal,
  patchSequencerTrack,
  type ClientMessage,
  type PresenceState,
  type SequencerGlobalPatch,
  type SequencerRandomizeScope,
  type SequencerState,
  type SequencerTrackId,
  type SequencerTrackPatch,
  type ServerMessage,
  type SessionRole,
  type UserProfile
} from "@iart/shared";
import type { JamConnectionState, JamRoom } from "./jam-room";

export interface JamTicket {
  projectId: string;
  token: string;
  user: UserProfile;
  role: SessionRole;
  editorInvite?: string;
  viewerInvite?: string;
}

export async function requestJamTicket(path: string, payload: object): Promise<JamTicket> {
  const response = await fetch(`/api/collab${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  const data = (await response.json().catch(() => null)) as
    | (JamTicket & { message?: string })
    | null;
  if (!response.ok || !data) {
    throw new Error(data?.message ?? "无法访问协作服务，请确认后端已启动。");
  }
  return data;
}

interface Pending {
  resolve: () => void;
  reject: (error: Error) => void;
  timer: number;
}

/**
 * WebSocket transport for a v3 jam room. Mutations are applied optimistically
 * through the shared patch functions so controls feel immediate; the server's
 * `jam:state` remains authoritative and rolls a failed optimistic edit back.
 */
export class WebSocketJamRoom implements JamRoom {
  readonly self: UserProfile;
  readonly role: SessionRole;
  ownerId = "";
  private state?: SequencerState;
  private lastServerState?: SequencerState;
  private members: PresenceState[] = [];
  private connection: JamConnectionState = { status: "connecting" };
  private socket?: WebSocket;
  private closed = true;
  private retryTimer?: number;
  private joinTimer?: number;
  private retryCount = 0;
  private readonly listeners = new Set<() => void>();
  private readonly pending = new Map<string, Pending>();

  constructor(private readonly ticket: JamTicket) {
    this.self = ticket.user;
    this.role = ticket.role;
  }

  hasState = (): boolean => this.state !== undefined;

  getState = (): SequencerState => {
    if (!this.state) throw new Error("尚未加入音序器房间。");
    return this.state;
  };

  getConnection = (): JamConnectionState => this.connection;

  getMembers = (): PresenceState[] => this.members;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private notify(): void {
    this.listeners.forEach((listener) => listener());
  }

  open(): void {
    if (!this.closed) return;
    this.closed = false;
    this.connect();
  }

  close(): void {
    this.closed = true;
    window.clearTimeout(this.joinTimer);
    window.clearTimeout(this.retryTimer);
    this.rejectPending("已离开房间。");
    this.socket?.close();
    this.socket = undefined;
  }

  private rejectPending(message: string): void {
    for (const pending of this.pending.values()) {
      window.clearTimeout(pending.timer);
      pending.reject(new Error(message));
    }
    this.pending.clear();
  }

  private connect(): void {
    if (this.closed || this.socket) return;
    if (this.connection.status !== "connecting") {
      this.connection = { status: "connecting" };
      this.notify();
    }
    const address = new URL("/ws", window.location.href);
    address.protocol = address.protocol === "https:" ? "wss:" : "ws:";
    const socket = new WebSocket(address);
    this.socket = socket;
    this.joinTimer = window.setTimeout(() => socket.close(), 8000);
    socket.addEventListener("open", () => {
      const join: ClientMessage = {
        v,
        type: "session:join",
        projectId: this.ticket.projectId,
        token: this.ticket.token
      };
      socket.send(JSON.stringify(join));
    });
    socket.addEventListener("message", (message) => {
      if (this.socket !== socket || this.closed || typeof message.data !== "string") return;
      let data: unknown;
      try {
        data = JSON.parse(message.data);
      } catch {
        return;
      }
      if (isServerMessage(data)) this.receive(data);
    });
    socket.addEventListener("close", () => {
      if (this.socket !== socket || this.closed) return;
      this.socket = undefined;
      window.clearTimeout(this.joinTimer);
      this.rejectPending("连接中断，请重试。");
      if (this.connection.status === "failed") return;
      this.connection = { status: "reconnecting" };
      this.notify();
      const wait = Math.min(4000, 400 * 2 ** this.retryCount++);
      this.retryTimer = window.setTimeout(() => this.connect(), wait);
    });
  }

  private receive(event: ServerMessage): void {
    if (event.type === "live:control") return;
    if (event.type === "session:joined") {
      window.clearTimeout(this.joinTimer);
      this.retryCount = 0;
      if (event.roomKind !== "jam" || !event.sequencer) {
        this.connection = {
          status: "failed",
          message: "该房间是旧版工作台房间，不是音序器房间。"
        };
        this.notify();
        this.socket?.close();
        return;
      }
      this.ownerId = event.ownerId;
      this.members = event.members;
      this.state = event.sequencer;
      this.lastServerState = event.sequencer;
      this.connection = { status: "ready" };
      this.notify();
      return;
    }
    if (event.type === "presence:state") {
      this.members = event.members;
      this.notify();
      return;
    }
    if (event.type === "jam:state") {
      this.state = event.state;
      this.lastServerState = event.state;
      this.notify();
      const id = event.requestId;
      if (id) this.resolvePending(id);
      return;
    }
    if (event.type === "error") {
      const id = event.requestId;
      if (id) {
        const pending = this.pending.get(id);
        if (pending) {
          this.pending.delete(id);
          window.clearTimeout(pending.timer);
          if (this.lastServerState) {
            this.state = this.lastServerState;
            this.notify();
          }
          pending.reject(new Error(event.message));
        }
        return;
      }
      if (event.requestType === "session:join") {
        this.connection = { status: "failed", message: event.message };
        this.notify();
        this.socket?.close();
      }
    }
  }

  private resolvePending(id: string): void {
    const pending = this.pending.get(id);
    if (!pending) return;
    this.pending.delete(id);
    window.clearTimeout(pending.timer);
    pending.resolve();
  }

  private request(message: ClientMessage): Promise<void> {
    const socket = this.socket;
    if (!socket || this.connection.status !== "ready" || socket.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error("协作房间尚未连接。"));
    }
    const requestId = createId("jam");
    return new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.pending.delete(requestId);
        reject(new Error("等待服务器确认超时。"));
      }, 5000);
      this.pending.set(requestId, { resolve, reject, timer });
      try {
        socket.send(JSON.stringify({ ...message, requestId }));
      } catch (error) {
        window.clearTimeout(timer);
        this.pending.delete(requestId);
        reject(error instanceof Error ? error : new Error("发送失败。"));
      }
    });
  }

  async joinTrack(track: SequencerTrackId): Promise<void> {
    await this.request({ v, type: "jam:join", track });
  }

  async leaveTrack(track: SequencerTrackId): Promise<void> {
    await this.request({ v, type: "jam:leave", track });
  }

  async updateTrack(track: SequencerTrackId, patch: SequencerTrackPatch): Promise<void> {
    const current = this.state;
    if (!current) throw new Error("协作房间尚未连接。");
    if (!canControlJamTrack(current, track, this.self.id)) {
      const isHost = canControlJamGlobal(this.self.id, this.ownerId);
      const keys = Object.keys(patch);
      const muteOnly = keys.length > 0 && keys.every((key) => key === "muted");
      if (!(isHost && muteOnly)) {
        throw new Error("请先加入此轨再操控。");
      }
    }
    let optimistic: SequencerState;
    try {
      optimistic = patchSequencerTrack(current, track, patch);
    } catch (error) {
      throw error instanceof Error ? error : new Error("无效的轨道参数。");
    }
    this.state = optimistic;
    this.notify();
    await this.request({ v, type: "jam:track", track, patch });
  }

  async updateGlobal(patch: SequencerGlobalPatch): Promise<void> {
    if (!this.state) throw new Error("协作房间尚未连接。");
    if (!canControlJamGlobal(this.self.id, this.ownerId)) {
      throw new Error("只有房主可以调整全局设置。");
    }
    // Validate locally first so obviously invalid values never hit the wire.
    patchSequencerGlobal(this.state, patch, Math.random);
    await this.request({ v, type: "jam:global", patch });
  }

  async randomize(scope: SequencerRandomizeScope): Promise<void> {
    if (!this.state) throw new Error("协作房间尚未连接。");
    if (scope === "auto" || scope === "all") {
      if (!canControlJamGlobal(this.self.id, this.ownerId)) {
        throw new Error("只有房主可以随机生成轨道。");
      }
    } else if (
      this.state.seats[scope] !== null &&
      this.state.seats[scope] !== this.self.id &&
      !canControlJamGlobal(this.self.id, this.ownerId)
    ) {
      throw new Error("该轨正由其他成员操控。");
    }
    await this.request({ v, type: "jam:randomize", scope });
  }
}
