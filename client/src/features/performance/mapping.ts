import type { MixerState } from "@iart/shared";

export type Mix = Pick<MixerState, "pan" | "volume">;
export interface Pose { pitch: number; heading: number }

function displacement(angle: number, zero: number): number {
  const delta = ((angle - zero + 540) % 360) - 180;
  return Math.sign(delta) * Math.min(1, Math.max(0, Math.abs(delta) - 3) / 42);
}

export function mapPose(pose: Pose, zero: Pose, neutral: Mix): Mix {
  return {
    pan: Math.max(-1, Math.min(1, neutral.pan + displacement(pose.pitch, zero.pitch))),
    volume: Math.max(0, Math.min(1, neutral.volume + displacement(pose.heading, zero.heading)))
  };
}

export function smoothMix(previous: Mix, target: Mix): Mix {
  return {
    pan: previous.pan + 0.22 * (target.pan - previous.pan),
    volume: previous.volume + 0.22 * (target.volume - previous.volume)
  };
}
