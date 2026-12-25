import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { FormEvent } from "react";
import { isJamPresetId, type JamPresetId } from "@iart/shared";
import { createJamEngine } from "../../audio/jam";
import { LocalJamRoom } from "./local-jam-room";
import { SequencerPage } from "./SequencerPage";
import { requestJamTicket, WebSocketJamRoom, type JamTicket } from "./websocket-jam-room";
import "./jam.css";

const ticketKey = "iart-jam-ticket";

function requestedPreset(): "random" | JamPresetId | undefined {
  const value = new URLSearchParams(window.location.search).get("preset");
  return value === "random" || isJamPresetId(value) ? value : undefined;
}

function readTicket(): JamTicket | undefined {
  try {
    const saved = JSON.parse(sessionStorage.getItem(ticketKey) ?? "null") as JamTicket | null;
    if (saved?.projectId && saved.token && saved.user?.name) return saved;
  } catch {
    /* A browser without storage can still join a room. */
  }
  return undefined;
}

function persist(ticket: JamTicket | undefined): void {
  try {
    if (ticket) sessionStorage.setItem(ticketKey, JSON.stringify(ticket));
    else sessionStorage.removeItem(ticketKey);
  } catch {
    /* Keep the current session in memory. */
  }
}

function ConnectedJam({
  gateway,
  ticket,
  engine,
  onLeave
}: {
  gateway: WebSocketJamRoom;
  ticket: JamTicket;
  engine: ReturnType<typeof createJamEngine>;
  onLeave(): void;
}) {
  const connection = useSyncExternalStore(gateway.subscribe, gateway.getConnection);
  const hasState = useSyncExternalStore(gateway.subscribe, gateway.hasState);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    gateway.open();
    return () => gateway.close();
  }, [gateway]);

  function leave() {
    setLeaving(true);
    gateway.close();
    onLeave();
  }

  return (
    <div className="jam-workbench">
      <section className="jam-room-bar" aria-label="房间信息">
        <span className="jam-room-status" role="status">
          {connection.status === "ready"
            ? "已连接"
            : connection.status === "failed"
              ? "加入失败"
              : connection.status === "reconnecting"
                ? "正在重连"
                : "正在加入"}{" "}
          · {ticket.user.name}
        </span>
        <label>
          房间 ID
          <input
            className="jam-input"
            readOnly
            value={ticket.projectId}
            onFocus={(event) => event.currentTarget.select()}
          />
        </label>
        {ticket.editorInvite && (
          <label>
            编辑邀请码
            <input
              className="jam-input"
              readOnly
              value={ticket.editorInvite}
              onFocus={(event) => event.currentTarget.select()}
            />
          </label>
        )}
        {ticket.viewerInvite && (
          <label>
            只读邀请码
            <input
              className="jam-input"
              readOnly
              value={ticket.viewerInvite}
              onFocus={(event) => event.currentTarget.select()}
            />
          </label>
        )}
        <button type="button" className="jam-btn" disabled={leaving} onClick={leave}>
          离开房间
        </button>
        {connection.status === "failed" && connection.message && (
          <span className="jam-error" role="alert">
            {connection.message}
          </span>
        )}
      </section>
      {hasState ? (
        <SequencerPage room={gateway} engine={engine} />
      ) : (
        <div className="jam-connecting" role="status">
          {connection.status === "failed"
            ? connection.message ?? "无法加入房间。"
            : "正在加入音序器房间…"}
        </div>
      )}
    </div>
  );
}

export function JamWorkbench() {
  const [ticket, setTicket] = useState<JamTicket | undefined>(() => readTicket());
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const preset = requestedPreset();
  // Velvet Dusk opens by default; `?preset=midnight-chrome` selects the trap
  // preset and `?preset=random` restores fully generative starting points.
  const localRoom = useMemo(() => {
    return new LocalJamRoom(
      preset === "random" ? { preset: null } : preset ? { preset } : {}
    );
  }, [preset]);
  const engine = useMemo(() => createJamEngine(), []);
  const gateway = useMemo(
    () => (ticket ? new WebSocketJamRoom(ticket) : undefined),
    [ticket]
  );

  useEffect(() => () => engine.dispose(), [engine]);

  async function enter(event: FormEvent<HTMLFormElement>, action: "create" | "join") {
    event.preventDefault();
    if (pending) return;
    const values = new FormData(event.currentTarget);
    const field = (name: string) => String(values.get(name) ?? "").trim();
    const userName = field("userName");
    setPending(true);
    setError("");
    try {
      const joined =
        action === "create"
          ? await requestJamTicket("/rooms", {
              name: field("name"),
              userName,
              kind: "jam",
              ...(preset ? { preset } : {})
            })
          : await requestJamTicket(`/rooms/${encodeURIComponent(field("roomId"))}/join`, {
              invite: field("invite"),
              userName
            });
      persist(joined);
      setTicket(joined);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "无法加入协作房间。");
    } finally {
      setPending(false);
    }
  }

  if (ticket && gateway) {
    return (
      <ConnectedJam
        gateway={gateway}
        ticket={ticket}
        engine={engine}
        onLeave={() => {
          persist(undefined);
          setTicket(undefined);
        }}
      />
    );
  }

  return (
    <div className="jam-workbench">
      <details className="jam-room-entry">
        <summary>协作房间 · 与朋友一起即兴（当前为本地自动演奏）</summary>
        <div className="jam-room-forms">
          <form onSubmit={(event) => void enter(event, "create")} aria-label="创建房间">
            <label>
              房间名称
              <input className="jam-input" name="name" required maxLength={80} />
            </label>
            <label>
              昵称
              <input className="jam-input" name="userName" required maxLength={80} />
            </label>
            <button type="submit" className="jam-btn" disabled={pending}>
              创建房间
            </button>
          </form>
          <form onSubmit={(event) => void enter(event, "join")} aria-label="加入房间">
            <label>
              房间 ID
              <input className="jam-input" name="roomId" required />
            </label>
            <label>
              邀请码
              <input className="jam-input" name="invite" required />
            </label>
            <label>
              昵称
              <input className="jam-input" name="userName" required maxLength={80} />
            </label>
            <button type="submit" className="jam-btn" disabled={pending}>
              加入房间
            </button>
          </form>
          {error && (
            <span className="jam-error" role="alert">
              {error}
            </span>
          )}
        </div>
      </details>
      <SequencerPage room={localRoom} engine={engine} />
    </div>
  );
}
