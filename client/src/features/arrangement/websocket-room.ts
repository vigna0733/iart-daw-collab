import {
  PROTOCOL_VERSION as v, createId, createTrackDraft, findTrack, isServerMessage,
  type ClientMessage, type Clip, type PresenceState, type Project, type RoomPlayback, type ServerLiveControlMessage,
  type ServerMessage, type SessionRole, type Track, type TrackDraft, type UserProfile,
} from '@iart/shared';
import type { ArrangementProject, RoomGateway, Timing, TrackColor, TrackSettingsPatch } from './contracts';

export interface RoomTicket {
  projectId: string;
  token: string;
  user: UserProfile;
  role: SessionRole;
  editorInvite?: string;
  viewerInvite?: string;
}

export interface ConnectionState {
  status: 'connecting' | 'ready' | 'reconnecting' | 'failed';
  message?: string;
}

type Request = Exclude<ClientMessage, { type: 'session:join' | 'presence:update' | 'ping' | 'live:control' }>;
type Response<K> = Extract<ServerMessage, { type: K }>;
type Pending = { type: ServerMessage['type']; resolve: (event: ServerMessage) => void; reject: (error: Error) => void; timer: number };
type SoundDraft = Partial<Pick<Track, 'instrument' | 'effects'>>;
const colors: TrackColor[] = ['amber', 'teal', 'lilac', 'rose'];

export async function requestRoom(path: string, payload: object): Promise<RoomTicket> {
  const response = await fetch(`/api/collab${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.message ?? '无法访问协作服务，请确认后端已启动。');
  return data as RoomTicket;
}

export class WebSocketRoomGateway implements RoomGateway {
  private socket?: WebSocket;
  private liveSeq = 0;

  sendLive(snapshotId: string, trackId: string, mix: Pick<Track['mixer'], 'volume' | 'pan'>) {
    const socket = this.socket;
    const active = this.active;
    if (this.status.status !== 'ready' || !socket || socket.readyState !== WebSocket.OPEN ||
        socket.bufferedAmount > 16384 || active?.state !== 'playing' || active.snapshot.id !== snapshotId ||
        !active.snapshot.tracks.some(track => track.trackId === trackId) ||
        this.ticket.role === 'viewer' || !this.project ||
        findTrack(this.project, trackId)?.ownerId !== this.ticket.user.id) return;

    const frame: ClientMessage = {
      v, type: 'live:control', snapshotId, trackId, seq: ++this.liveSeq,
      volume: mix.volume, pan: mix.pan, sentAt: Date.now(),
    };
    socket.send(JSON.stringify(frame));
  }
  private disposed = false;
  private retryTimer?: number;
  private joinTimer?: number;
  private retryCount = 0;
  private status: ConnectionState = { status: 'connecting' };
  private project?: Project;
  private view?: ArrangementProject;
  private ownerId = '';
  private members: PresenceState[] = [];
  private active: RoomPlayback | null = null;
  private readonly listeners = new Set<() => void>();
  private readonly liveListeners = new Set<(message: ServerLiveControlMessage) => void>();
  private readonly pending = new Map<string, Pending>();
  private readonly drafts = new Map<string, TrackDraft>();
  private readonly lastSaved = new Map<string, TrackDraft>();
  private readonly soundDrafts = new Map<string, SoundDraft>();
  private readonly trackQueue = new Map<string, Promise<unknown>>();

  constructor(private readonly ticket: RoomTicket) {}

  readonly playback = {
    selfId: () => this.ticket.user.id,
    getState: () => this.active,
    transition: async (action: 'pause' | 'resume' | 'stop', snapshotId: string, tick: number) => {
      if (action === 'stop') await this.request({ v, type: 'play:stop', snapshotId }, 'play:stopped');
      else await this.request({ v, type: action === 'pause' ? 'play:pause' : 'play:resume', snapshotId, positionTick: tick }, 'play:state');
    },
    subscribeLive: (listener: (message: ServerLiveControlMessage) => void) => {
      this.liveListeners.add(listener);
      return () => { this.liveListeners.delete(listener); };
    },
  };

  private updateView() {
    const project = this.project;
    if (!project) return;
    const editor = this.ticket.role === 'editor';
    const names = new Map(this.members.map((member) => [member.user.id, member.user.name]));
    this.view = {
      ...project, bars: 8, memberName: this.ticket.user.name,
      sessionLabel: this.status.status === 'ready' ? '协作房间' : '正在重连',
      canEditTiming: editor && this.ticket.user.id === this.ownerId,
      canAddTracks: editor && this.status.status === 'ready',
      tracks: project.tracks.map((track, i) => {
        const canEdit = editor && track.ownerId === this.ticket.user.id;
        const sound = canEdit ? this.soundDrafts.get(track.id) : undefined;
        return {
          ...track, ...sound, color: colors[i % colors.length] ?? 'amber',
          canEdit, canMix: canEdit, hasSoundDraft: !!sound,
          ownerName: canEdit ? this.ticket.user.name : names.get(track.ownerId) ?? '协作者',
          draft: canEdit ? this.drafts.get(track.id) : undefined,
        };
      }),
    };
  }

  getConnection = () => this.status;
  hasProject = () => this.view !== undefined;
  getProject = () => {
    if (!this.view) throw new Error('尚未加入房间。');
    return this.view;
  };
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private notify() {
    this.updateView();
    this.listeners.forEach((listener) => listener());
  }

  open() {
    if (this.disposed || this.socket) return;
    const address = new URL('/ws', window.location.href);
    address.protocol = address.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(address);
    this.socket = socket;
    const join: ClientMessage = { v, type: 'session:join', projectId: this.ticket.projectId, token: this.ticket.token };
    this.joinTimer = window.setTimeout(() => socket.close(), 8000);
    socket.addEventListener('open', () => socket.send(JSON.stringify(join)));
    socket.addEventListener('message', (message) => {
      if (this.socket !== socket || this.disposed || typeof message.data !== 'string') return;
      let data: unknown;
      try { data = JSON.parse(message.data); } catch { return; }
      if (isServerMessage(data)) this.receive(data);
    });
    socket.addEventListener('close', () => {
      if (this.socket !== socket || this.disposed) return;
      this.socket = undefined;
      window.clearTimeout(this.joinTimer);
      this.rejectPending('连接中断，请重连后重试。');
      if (this.status.status === 'failed') return;
      this.status = { status: 'reconnecting' };
      this.notify();
      const wait = Math.min(4000, 400 * 2 ** this.retryCount++);
      this.retryTimer = window.setTimeout(() => this.open(), wait);
    });
  }

  close() {
    this.disposed = true;
    window.clearTimeout(this.joinTimer);
    window.clearTimeout(this.retryTimer);
    this.rejectPending('已离开房间。');
    this.socket?.close();
    this.socket = undefined;
  }

  private rejectPending(message: string) {
    for (const pending of this.pending.values()) {
      window.clearTimeout(pending.timer);
      pending.reject(new Error(message));
    }
    this.pending.clear();
  }

  private receive(event: ServerMessage) {
    if (event.type === 'live:control') {
      if (this.active?.state === 'playing' && this.active.snapshot.id === event.snapshotId) {
        this.liveListeners.forEach((listener) => listener(event));
      }
      return;
    }
    if (event.type === 'session:joined') {
      window.clearTimeout(this.joinTimer);
      this.retryCount = 0;
      this.status = { status: 'ready' };
      this.project = event.project;
      this.ownerId = event.ownerId;
      this.members = event.members;
      this.active = event.playback;
      for (const id of this.drafts.keys()) {
        if (!findTrack(event.project, id)) {
          this.drafts.delete(id);
          this.lastSaved.delete(id);
          this.soundDrafts.delete(id);
        }
      }
      for (const draft of event.drafts) {
        if (!this.drafts.has(draft.trackId)) {
          this.drafts.set(draft.trackId, draft);
          this.lastSaved.set(draft.trackId, draft);
        }
      }
      this.notify();
      for (const [id, draft] of this.drafts) {
        if (draft !== this.lastSaved.get(id) && findTrack(event.project, id)?.revision === draft.baseRevision) {
          void this.enqueue(id, () => this.flushDraft(id)).catch(() => {
            // Keep the local draft if the new connection is interrupted too.
          });
        }
      }
      return;
    }
    const id = 'requestId' in event ? event.requestId : undefined;
    const pending = id ? this.pending.get(id) : undefined;
    if (event.type === 'error') {
      if (id && pending) {
        this.pending.delete(id);
        window.clearTimeout(pending.timer);
        pending.reject(new Error(event.code === 'REVISION_CONFLICT' ? '提交版本已变更，现有草稿已保留。' : event.message));
      } else if (event.requestType === 'session:join') {
        this.status = { status: 'failed', message: event.message };
        this.notify();
        this.socket?.close();
      }
      return;
    }
    if (pending && pending.type !== event.type) return;
    this.updateState(event);
    if (id && pending) {
      this.pending.delete(id);
      window.clearTimeout(pending.timer);
      pending.resolve(event);
    }
  }

  private updateState(event: ServerMessage) {
    const project = this.project;
    if (!project) return;
    switch (event.type) {
      case 'presence:state': this.members = event.members; break;
      case 'project:updated': {
        const next = { ...project, bpm: event.bpm, grid: event.grid, timeSignature: event.timeSignature, updatedAt: event.updatedAt };
        if (event.key === null) delete next.key;
        else if (event.key !== undefined) next.key = event.key;
        if (event.rhythm === null) delete next.rhythm;
        else if (event.rhythm !== undefined) next.rhythm = event.rhythm;
        if (event.loopBars === null) delete next.loopBars;
        else if (event.loopBars !== undefined) next.loopBars = event.loopBars;
        this.project = next;
        break;
      }
      case 'track:added':
        if (!findTrack(project, event.track.id)) this.project = { ...project, tracks: [...project.tracks, event.track] };
        break;
      case 'track:removed':
        this.project = { ...project, tracks: project.tracks.filter((track) => track.id !== event.trackId) };
        this.drafts.delete(event.trackId);
        this.lastSaved.delete(event.trackId);
        this.soundDrafts.delete(event.trackId);
        break;
      case 'track:committed':
        this.replaceTrack(event.trackId, (track) => event.revision <= track.revision ? track : {
          ...track, content: event.content, revision: event.revision, instrument: event.instrument,
          effects: event.effects, committedAt: event.committedAt, committedBy: event.committedBy,
        });
        break;
      case 'track:mixed': this.replaceTrack(event.trackId, (track) => ({ ...track, mixer: event.mixer })); break;
      case 'play:snapshot': this.active = { snapshot: event.snapshot, state: 'playing', positionTick: event.snapshot.startTick }; break;
      case 'play:state':
        if (this.active?.snapshot.id === event.snapshotId) this.active = { ...this.active, state: event.state, positionTick: event.positionTick };
        break;
      case 'play:stopped': if (this.active?.snapshot.id === event.snapshotId) this.active = null; break;
      default: return;
    }
    this.notify();
  }

  private replaceTrack(id: string, modify: (track: Track) => Track) {
    if (!this.project) return;
    this.project = { ...this.project, tracks: this.project.tracks.map((track) => track.id === id ? modify(track) : track) };
  }

  private async request<K extends ServerMessage['type']>(message: Request, type: K): Promise<Response<K>> {
    const socket = this.socket;
    if (!socket || this.status.status !== 'ready' || socket.readyState !== WebSocket.OPEN) throw new Error('协作房间尚未连接。');
    const requestId = createId('request');
    const event = await new Promise<ServerMessage>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.pending.delete(requestId);
        reject(new Error('等待服务器确认超时。'));
        socket.close();
      }, 5000);
      this.pending.set(requestId, { type, resolve, reject, timer });
      try { socket.send(JSON.stringify({ ...message, requestId })); }
      catch (error) { window.clearTimeout(timer); this.pending.delete(requestId); reject(error); }
    });
    return event as Response<K>;
  }

  private track(id: string) {
    const track = this.project && findTrack(this.project, id);
    if (!track) throw new Error('找不到音轨。');
    return track;
  }

  private enqueue<T>(id: string, operation: () => Promise<T>) {
    const next = (this.trackQueue.get(id) ?? Promise.resolve()).catch(() => {}).then(operation);
    this.trackQueue.set(id, next);
    const cleanup = () => { if (this.trackQueue.get(id) === next) this.trackQueue.delete(id); };
    void next.then(cleanup, cleanup);
    return next;
  }

  private writeDraft(id: string, edit: (clips: Clip[]) => Clip[]) {
    const draft = this.drafts.get(id) ?? createTrackDraft(this.track(id));
    this.drafts.set(id, { ...draft, content: { clips: edit(draft.content.clips) }, updatedAt: Date.now() });
    this.notify();
    return this.enqueue(id, () => this.flushDraft(id));
  }

  private async flushDraft(id: string) {
    const latest = this.drafts.get(id);
    if (!latest || this.lastSaved.get(id) === latest) return;
    await this.request({ v, type: 'track:draft', trackId: id, baseRevision: latest.baseRevision, content: latest.content }, 'track:draft:saved');
    this.lastSaved.set(id, latest);
  }

  async setTiming(timing: Timing) {
    await this.request({ v, type: 'project:update', bpm: timing.bpm, timeSignature: timing.timeSignature, grid: timing.grid, key: timing.key ?? null, rhythm: timing.rhythm ?? null, loopBars: timing.loopBars ?? null }, 'project:updated');
  }

  async addTrack() {
    const count = (this.project?.tracks.length ?? 0) + 1;
    const added = await this.request({ v, type: 'track:add', name: `新音轨 ${String(count).padStart(2, '0')}` }, 'track:added');
    return added.track.id;
  }

  async removeTrack(trackId: string) {
    await this.enqueue(trackId, () => this.request({ v, type: 'track:remove', trackId }, 'track:removed'));
  }

  async updateTrackSettings(trackId: string, patch: TrackSettingsPatch) {
    const { instrument, effects, ...mixer } = patch;
    if (instrument || effects) {
      if (!this.drafts.has(trackId)) this.drafts.set(trackId, createTrackDraft(this.track(trackId)));
      this.soundDrafts.set(trackId, { ...this.soundDrafts.get(trackId), ...(instrument && { instrument }), ...(effects && { effects }) });
      this.notify();
    }
    if (Object.keys(mixer).length > 0) await this.request({ v, type: 'track:mix', trackId, mixer }, 'track:mixed');
  }

  async saveClip(trackId: string, clip: Clip) {
    await this.writeDraft(trackId, (clips) => clips.some((item) => item.id === clip.id)
      ? clips.map((item) => item.id === clip.id ? clip : item) : [...clips, clip]);
  }

  async removeClip(trackId: string, clipId: string) {
    await this.writeDraft(trackId, (clips) => clips.filter((clip) => clip.id !== clipId));
  }

  commitTrack(trackId: string) {
    return this.enqueue(trackId, async () => {
      const draft = this.drafts.get(trackId) ?? createTrackDraft(this.track(trackId));
      const sound = this.soundDrafts.get(trackId);
      const ack = await this.request({ v, type: 'track:commit', trackId, baseRevision: draft.baseRevision,
        content: draft.content, ...sound }, 'track:committed');
      const latest = this.drafts.get(trackId);
      if (latest === draft) this.drafts.delete(trackId);
      else if (latest?.baseRevision === draft.baseRevision) this.drafts.set(trackId, { ...latest, baseRevision: ack.revision });
      if (this.soundDrafts.get(trackId) === sound) this.soundDrafts.delete(trackId);
      this.lastSaved.delete(trackId);
      this.notify();
      return this.track(trackId);
    });
  }

  async requestPlayback(startTick: number) {
    return (await this.request({ v, type: 'play:request', startTick }, 'play:snapshot')).snapshot;
  }
}
