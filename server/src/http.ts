import type { IncomingMessage, ServerResponse } from "node:http";
import { DEFAULT_JAM_PRESET_ID, isJamPresetId } from "@iart/shared";
import { createMember, createRoom, issueSession, label, record, RequestError, requireInput, type JamPresetChoice, type Room } from "./rooms.js";

function send(res: ServerResponse, status: number, body: object) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

async function json(req: IncomingMessage) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const part of req.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
    size += part.length;
    requireInput(size <= 8192, "Request body exceeds 8 KiB");
    chunks.push(part);
  }
  let value: unknown;
  try { value = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { throw new RequestError("VALIDATION_FAILED", "Expected a JSON body"); }
  requireInput(record(value), "Expected a JSON object");
  return value;
}

export async function handleHttp(rooms: Map<string, Room>, req: IncomingMessage, res: ServerResponse) {
  try {
    if (req.method === "GET" && req.url === "/health") return send(res, 200, { ok: true });
    if (req.method === "POST" && req.url === "/rooms") {
      const body = await json(req);
      requireInput(body.kind === undefined || body.kind === "daw" || body.kind === "jam", "kind must be daw or jam");
      requireInput(
        body.preset === undefined || body.preset === "random" || isJamPresetId(body.preset),
        "preset must be a registered jam preset or random"
      );
      const kind = body.kind === "jam" ? "jam" : "daw";
      const preset: JamPresetChoice =
        body.preset === "random" || isJamPresetId(body.preset) ? body.preset : DEFAULT_JAM_PRESET_ID;
      const owner = createMember(label(body.userName, "userName"));
      const room = createRoom(label(body.name, "name"), owner, kind, preset);
      rooms.set(room.project.id, room);
      return send(res, 201, { ...issueSession(room, owner, "editor"), editorInvite: room.editorInvite, viewerInvite: room.viewerInvite });
    }
    const match = req.method === "POST" ? /^\/rooms\/([\w-]+)\/(join|performer)$/.exec(req.url ?? "") : null;
    const room = match?.[1] ? rooms.get(match[1]) : undefined;
    if (!room) throw new RequestError("NOT_FOUND", "Room or route not found");
    if (match?.[2] === "performer") {
      const token = /^Bearer (\S+)$/.exec(req.headers.authorization ?? "")?.[1];
      const session = token ? room.sessions.get(token) : undefined;
      if (!session) throw new RequestError("UNAUTHORIZED", "Room credential required");
      if (session.role !== "editor") throw new RequestError("FORBIDDEN", "Editor access is required");
      return send(res, 201, issueSession(room, session.user, "performer"));
    }
    const body = await json(req);
    const role = body.invite === room.editorInvite ? "editor" : body.invite === room.viewerInvite ? "viewer" : undefined;
    if (!role) throw new RequestError("FORBIDDEN", "Invalid room invite");
    return send(res, 201, issueSession(room, createMember(label(body.userName, "userName")), role));
  } catch (error) {
    if (error instanceof RequestError) {
      const status = { NOT_FOUND: 404, UNAUTHORIZED: 401, FORBIDDEN: 403, VALIDATION_FAILED: 400, REVISION_CONFLICT: 409 }[error.code];
      send(res, status, { code: error.code, message: error.message });
      return;
    }
    send(res, 500, { code: "INTERNAL", message: "Room request failed" });
  }
}
