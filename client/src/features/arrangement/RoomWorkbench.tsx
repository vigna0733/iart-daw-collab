import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { FormEvent } from 'react';
import { ArrangementPage } from './ArrangementPage';
import type { ArrangementPageProps } from './contracts';
import { requestRoom, WebSocketRoomGateway } from './websocket-room';
import type { RoomTicket } from './websocket-room';
import './room-workbench.css';

const ticketKey = 'iart-collaboration-ticket';

function readTicket(): RoomTicket | undefined {
  try {
    const saved = JSON.parse(sessionStorage.getItem(ticketKey) ?? 'null') as RoomTicket | null;
    if (saved?.projectId && saved.token && saved.user?.name) return saved;
  } catch { /* A browser without storage can still join a room. */ }
}

function persist(ticket: RoomTicket | undefined) {
  try {
    if (ticket) sessionStorage.setItem(ticketKey, JSON.stringify(ticket));
    else sessionStorage.removeItem(ticketKey);
  } catch { /* Keep the current session in memory. */ }
}

type WorkbenchProps = Omit<ArrangementPageProps, 'room'>;

function ConnectedWorkbench({ gateway, ticket, onLeave, audio, PianoRoll }: WorkbenchProps & {
  gateway: WebSocketRoomGateway; ticket: RoomTicket; onLeave(): void;
}) {
  const state = useSyncExternalStore(gateway.subscribe, gateway.getConnection);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    gateway.open();
    return () => gateway.close();
  }, [gateway]);

  async function leave() {
    setLeaving(true);
    const active = gateway.playback.getState();
    try {
      if (active?.snapshot.requestedBy === ticket.user.id && state.status === 'ready') {
        await gateway.playback.transition('stop', active.snapshot.id, 0);
      }
    } finally { onLeave(); }
  }

  return <>
    <section className="room-bar" aria-label="房间信息">
      <span role="status">{state.status === 'ready' ? '已连接' : state.status === 'failed' ? '加入失败' : state.status === 'reconnecting' ? '正在重连' : '正在加入'} · {ticket.user.name}</span>
      <label>房间 ID <input readOnly value={ticket.projectId} onFocus={(event) => event.currentTarget.select()} /></label>
      {ticket.editorInvite && <label>编辑邀请码 <input readOnly value={ticket.editorInvite} onFocus={(event) => event.currentTarget.select()} /></label>}
      {ticket.viewerInvite && <label>只读邀请码 <input readOnly value={ticket.viewerInvite} onFocus={(event) => event.currentTarget.select()} /></label>}
      <button type="button" className="secondary-button" disabled={leaving} onClick={() => void leave().catch(() => {})}>离开房间</button>
      {state.message && <span role="alert">{state.message}</span>}
    </section>
    {gateway.hasProject() && <ArrangementPage key={ticket.projectId} room={gateway} audio={audio} PianoRoll={PianoRoll} />}
  </>;
}

export function RoomWorkbench({ demoRoom, audio, PianoRoll, openLocal, importError }: WorkbenchProps & {
  demoRoom: ArrangementPageProps['room'];
  openLocal?: boolean;
  importError?: string;
}) {
  const [ticket, setTicket] = useState(() => openLocal ? undefined : readTicket());
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const gateway = useMemo(() => ticket ? new WebSocketRoomGateway(ticket) : undefined, [ticket]);

  useEffect(() => {
    if (openLocal) persist(undefined);
  }, [openLocal]);

  async function enter(event: FormEvent<HTMLFormElement>, action: 'create' | 'join') {
    event.preventDefault();
    if (pending) return;
    const values = new FormData(event.currentTarget);
    const field = (name: string) => String(values.get(name) ?? '').trim();
    const userName = field('userName');
    setPending(true);
    setError('');
    try {
      const joined = action === 'create'
        ? await requestRoom('/rooms', { name: field('name'), userName })
        : await requestRoom(`/rooms/${encodeURIComponent(field('roomId'))}/join`, { invite: field('invite'), userName });
      persist(joined);
      setTicket(joined);
    } catch (error) {
      setError(error instanceof Error ? error.message : '无法加入协作房间。');
    } finally { setPending(false); }
  }

  if (ticket && gateway) {
    return <><ConnectedWorkbench gateway={gateway} ticket={ticket} audio={audio} PianoRoll={PianoRoll} onLeave={() => {
      persist(undefined);
      setTicket(undefined);
    }} />{importError && <p className="notice error" role="alert">{importError}</p>}</>;
  }

  return <>
    <details className="room-entry">
      <summary>协作房间</summary>
      <div className="room-forms">
        <form onSubmit={(event) => void enter(event, 'create')} aria-label="创建房间">
          <label>工程名称<input name="name" required maxLength={80} /></label>
          <label>昵称<input name="userName" required maxLength={80} /></label>
          <button type="submit" className="secondary-button" disabled={pending}>创建房间</button>
        </form>
        <form onSubmit={(event) => void enter(event, 'join')} aria-label="加入房间">
          <label>房间 ID<input name="roomId" required /></label>
          <label>邀请码<input name="invite" required /></label>
          <label>昵称<input name="userName" required maxLength={80} /></label>
          <button type="submit" className="secondary-button" disabled={pending}>加入房间</button>
        </form>
        {error && <span role="alert">{error}</span>}
      </div>
    </details>
    <ArrangementPage room={demoRoom} audio={audio} PianoRoll={PianoRoll} allowShare initialError={importError} />
  </>;
}
