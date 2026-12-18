import type { RoomTicket } from './websocket-room';

const ticketKey = 'iart-collaboration-ticket';

export function readTicket(): RoomTicket | undefined {
  try {
    const saved = JSON.parse(sessionStorage.getItem(ticketKey) ?? 'null') as RoomTicket | null;
    if (saved?.projectId && saved.token && saved.user?.name) return saved;
  } catch { /* A browser without storage can still join a room. */ }
}

export function persist(ticket: RoomTicket | undefined) {
  try {
    if (ticket) sessionStorage.setItem(ticketKey, JSON.stringify(ticket));
    else sessionStorage.removeItem(ticketKey);
  } catch { /* Keep the current session in memory. */ }
}
