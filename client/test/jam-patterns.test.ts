import { describe, expect, it } from "vitest";
import {
  createSequencerState,
  type SequencerState,
  type SequencerStep,
  type SequencerTrackId
} from "@iart/shared";
import {
  planSequencerPatternSync,
  sequencerStepsEqual
} from "../src/audio/jam-patterns";

function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function cloneSteps(steps: readonly SequencerStep[]): SequencerStep[] {
  return steps.map((step) => ({ ...step, notes: [...step.notes] }));
}

function withModifiedPattern(
  state: SequencerState,
  track: SequencerTrackId,
  mutate: (steps: SequencerStep[]) => void
): SequencerState {
  const patterns = { ...state.patterns };
  const steps = cloneSteps(state.patterns[track]);
  mutate(steps);
  patterns[track] = steps;
  return { ...state, patterns, revision: state.revision + 1 };
}

describe("jam pattern sync planning (v3.2 bar-quantized evolution)", () => {
  it("compares steps deeply on active, velocity and note content", () => {
    const base = createSequencerState({ name: "Plan", random: seeded(1) });
    const steps = base.patterns.melody;
    const same = cloneSteps(steps);
    expect(sequencerStepsEqual(steps, same)).toBe(true);

    const differentLength = cloneSteps(steps).slice(0, 15);
    expect(sequencerStepsEqual(steps, differentLength)).toBe(false);

    const velocity = cloneSteps(steps);
    velocity[0] = { ...velocity[0]!, vel: velocity[0]!.vel + 0.01 };
    expect(sequencerStepsEqual(steps, velocity)).toBe(false);

    const notes = cloneSteps(steps);
    notes[0] = { ...notes[0]!, active: !notes[0]!.active, notes: [60] };
    expect(sequencerStepsEqual(steps, notes)).toBe(false);
  });

  it("defers auto-lane changes and applies seated-lane changes immediately", () => {
    const base = createSequencerState({ name: "Plan", random: seeded(2) });
    const planUnchanged = planSequencerPatternSync(base.patterns, base);
    for (const track of Object.keys(planUnchanged) as SequencerTrackId[]) {
      expect(planUnchanged[track]).toBe("unchanged");
    }

    // Auto lane: drift / RANDOM arrives mid-bar -> queue for the next bar.
    const autoChanged = withModifiedPattern(base, "melody", (steps) => {
      steps[0] = { active: !steps[0]!.active, notes: [60], vel: 0.7 };
    });
    expect(planSequencerPatternSync(base.patterns, autoChanged).melody).toBe("deferred");

    // Member-controlled lane: pattern edits stay immediate.
    const seated = { ...base, seats: { ...base.seats, chords: "user-a" } };
    const seatedChanged = withModifiedPattern(seated, "chords", (steps) => {
      steps[4] = { active: true, notes: [53, 57, 60], vel: 0.5 };
    });
    const seatedPlan = planSequencerPatternSync(seated.patterns, seatedChanged);
    expect(seatedPlan.chords).toBe("immediate");
    // Unrelated auto lanes stay unchanged in this message.
    expect(seatedPlan.melody).toBe("unchanged");
  });

  it("applies a pending auto-lane pattern immediately when a member claims the lane", () => {
    const base = createSequencerState({ name: "Plan", random: seeded(3) });
    const drifted = withModifiedPattern(base, "bass", (steps) => {
      steps[2] = { active: !steps[2]!.active, notes: [43], vel: 0.7 };
    });
    // Before joining, the drift change is auto (deferred).
    expect(planSequencerPatternSync(base.patterns, drifted).bass).toBe("deferred");
    // On join the shared state still carries that new pattern, but the lane is
    // now seated, so the engine must take it immediately and drop the queue.
    const joined: SequencerState = {
      ...drifted,
      seats: { ...drifted.seats, bass: "user-a" }
    };
    expect(planSequencerPatternSync(base.patterns, joined).bass).toBe("immediate");

    // Leaving the lane with no further pattern change keeps the sounding one.
    const left: SequencerState = { ...joined, seats: { ...joined.seats, bass: null } };
    const liveAfterJoin = joined.patterns;
    expect(planSequencerPatternSync(liveAfterJoin, left).bass).toBe("unchanged");
  });

  it("treats the host's randomize auto/all scopes by lane ownership", () => {
    const base = createSequencerState({ name: "Plan", random: seeded(4) });
    const seated: SequencerState = {
      ...base,
      seats: { ...base.seats, melody: "host", kick: null }
    };
    const randomized = withModifiedPattern(
      withModifiedPattern(seated, "melody", (steps) => {
        steps[0] = { active: true, notes: [72], vel: 0.6 };
      }),
      "kick",
      (steps) => {
        steps[8] = { ...steps[8]!, active: !steps[8]!.active };
      }
    );
    const plan = planSequencerPatternSync(seated.patterns, randomized);
    expect(plan.melody).toBe("immediate");
    expect(plan.kick).toBe("deferred");
  });
});
