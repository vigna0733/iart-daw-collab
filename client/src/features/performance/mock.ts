import { PROTOCOL_VERSION, type ClientLiveControlMessage, type ServerLiveControlMessage } from "@iart/shared";
import type { Mix } from "./mapping";

export const FRAME_MS = 50;

// F adapter stand-in: forwards the newest live value without storing history.
export class LocalLiveChannel {
  connected = true;
  private seq = 0;
  private lastReceived = new Map<string, number>();

  constructor(private userId: string, private apply: (frame: ServerLiveControlMessage) => void) {}

  send(trackId: string, mix: Mix) {
    if (!this.connected) return;
    const message: ClientLiveControlMessage = {
      v: PROTOCOL_VERSION, type: "live:control", trackId, seq: ++this.seq,
      pan: mix.pan, volume: mix.volume, sentAt: Date.now()
    };
    this.receive({ ...message, userId: this.userId, serverTime: Date.now() });
  }

  receive(frame: ServerLiveControlMessage) {
    if (!this.connected || frame.seq <= (this.lastReceived.get(frame.userId) ?? -1)) return;
    this.lastReceived.set(frame.userId, frame.seq);
    this.apply(frame);
  }
}
