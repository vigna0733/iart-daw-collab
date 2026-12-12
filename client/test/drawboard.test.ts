import { describe, expect, it } from "vitest";
import { createClip, createNote } from "@iart/shared";
import type { Clip, Note } from "@iart/shared";
import { createViewport, gridUnit } from "../src/features/pianoroll/grid";
import {
  applyStroke,
  cellAt,
  cellsFromNotes,
  cellsFromStroke,
  FIXED_VELOCITY,
  mergeRuns,
  scalePitchSet,
  snapToScale,
  strokeSpeed,
  velocityForStroke,
  type Cell,
  type MusicalKey,
  type StrokePoint,
  type StrokeOptions
} from "../src/features/drawboard/path";

/**
 * The draw board is a thin view over `path.ts`; these cases pin the contract
 * that the views rely on (docs/requirements.md §9–§10, NFR-4).
 *
 * Viewport geometry: 1/16 grid at PPQ 960 → 240 ticks per cell; at 0.25 px/tick
 * one cell is 60 px wide, and each pitch row is 14 px tall with 84 on top.
 */
const VIEWPORT = createViewport({
  ppq: 960,
  grid: 16,
  pxPerTick: 0.25,
  pxPerPitch: 14,
  highPitch: 84,
  lowPitch: 24,
  scrollTick: 0,
  scrollY: 0,
  width: 960,
  height: 480
});
const UNIT = gridUnit(VIEWPORT);

function options(overrides: Partial<StrokeOptions> = {}): StrokeOptions {
  return { viewport: VIEWPORT, tool: "free", ...overrides };
}

/** A pointer position at the centre of the given cell. */
function point(step: number, pitch: number, t = 0): StrokePoint {
  return { x: step * 60 + 30, y: (84 - pitch) * 14 + 7, t };
}

function emptyClip(duration = 1920): Clip {
  return createClip({ name: "Draw", start: 0, duration, notes: [] });
}

function cellList(...pairs: [number, number][]): Cell[] {
  return pairs.map(([step, pitch]) => ({ step, pitch }));
}

describe("cell mapping", () => {
  it("maps pointer pixels to the cell under the cursor", () => {
    expect(cellAt(VIEWPORT, 30, (84 - 60) * 14 + 7)).toEqual({ step: 0, pitch: 60 });
    expect(cellAt(VIEWPORT, 100, (84 - 60) * 14 + 7)).toEqual({ step: 1, pitch: 60 });
    expect(cellAt(VIEWPORT, 150, (84 - 60) * 14 + 7)).toEqual({ step: 2, pitch: 60 });
  });

  it("never returns a negative step", () => {
    expect(cellAt(VIEWPORT, -40, 100).step).toBe(0);
  });
});

describe("cellsFromStroke", () => {
  it("free fills every cell the path crosses", () => {
    const cells = cellsFromStroke([point(0, 60), point(3, 60)], options({ tool: "free" }));
    expect(cells).toEqual(cellList([0, 60], [1, 60], [2, 60], [3, 60]));
  });

  it("dots writes exactly one cell", () => {
    const cells = cellsFromStroke([point(2, 67), point(5, 70)], options({ tool: "dots" }));
    expect(cells).toEqual(cellList([2, 67]));
  });

  it("line interpolates between the endpoints", () => {
    const cells = cellsFromStroke([point(0, 60), point(2, 64)], options({ tool: "line" }));
    expect(cells).toEqual(cellList([0, 60], [1, 62], [2, 64]));
  });

  it("steps only writes the cells the pointer actually enters", () => {
    const path = [point(0, 60), point(2, 60), point(2, 64)];
    const cells = cellsFromStroke(path, options({ tool: "steps" }));
    expect(cells).toEqual(cellList([0, 60], [2, 60], [2, 64]));
  });

  it("distinguishes line from steps on the same gesture", () => {
    const path = [point(0, 60), point(2, 60), point(2, 64)];
    const line = cellsFromStroke(path, options({ tool: "line" }));
    const steps = cellsFromStroke(path, options({ tool: "steps" }));
    expect(line).not.toEqual(steps);
  });

  it("returns nothing for an empty gesture", () => {
    expect(cellsFromStroke([], options())).toEqual([]);
  });
});

describe("cellsFromNotes / mergeRuns", () => {
  it("merges consecutive cells into one run per pitch", () => {
    const runs = mergeRuns(cellList([0, 60], [1, 60], [2, 60], [4, 60], [0, 62]));
    expect(runs).toEqual([
      { pitch: 60, startStep: 0, lengthSteps: 3 },
      { pitch: 62, startStep: 0, lengthSteps: 1 },
      { pitch: 60, startStep: 4, lengthSteps: 1 }
    ]);
  });

  it("round-trips notes through cells without changing the shape", () => {
    const notes: Note[] = [
      createNote({ pitch: 60, start: 0, duration: UNIT * 4 }),
      createNote({ pitch: 64, start: UNIT * 2, duration: UNIT * 3 })
    ];
    const runs = mergeRuns(cellsFromNotes(notes, UNIT));
    expect(runs).toEqual([
      { pitch: 60, startStep: 0, lengthSteps: 4 },
      { pitch: 64, startStep: 2, lengthSteps: 3 }
    ]);
  });
});

describe("applyStroke: writing", () => {
  it("turns a four-cell horizontal stroke into exactly one note", () => {
    const clip = emptyClip();
    const cells = cellList([0, 60], [1, 60], [2, 60], [3, 60]);
    const result = applyStroke(clip, cells, options({ velocity: 96 }));
    expect(result.ok).toBe(true);
    expect(result.clip.notes).toHaveLength(1);
    const [note] = result.clip.notes;
    expect(note).toMatchObject({ pitch: 60, start: 0, duration: UNIT * 4, velocity: 96 });
  });

  it("clamps writes to the clip length", () => {
    const clip = emptyClip(UNIT * 4);
    const cells = cellList([0, 60], [1, 60], [2, 60], [3, 60], [4, 60], [5, 60]);
    const result = applyStroke(clip, cells, options());
    expect(result.ok).toBe(true);
    expect(result.clip.notes).toHaveLength(1);
    expect(result.clip.notes[0]?.duration).toBe(UNIT * 4);
  });

  it("validates every write it produces", () => {
    const clip = emptyClip();
    const result = applyStroke(clip, cellList([0, 60]), options());
    expect(result.ok).toBe(true);
    for (const note of result.clip.notes) {
      expect(note.duration % UNIT).toBe(0);
      expect(note.start % UNIT).toBe(0);
    }
  });
});

describe("applyStroke: overlap (FR-4)", () => {
  function clipWithNote(): Clip {
    return createClip({
      name: "Overlap",
      start: 0,
      duration: UNIT * 8,
      notes: [createNote({ id: "note_keep", pitch: 60, start: 0, duration: UNIT * 4 })]
    });
  }

  it("splits a middle overlap into two notes with no zero-length fragment", () => {
    const clip = clipWithNote();
    const result = applyStroke(clip, cellList([1, 60], [2, 60]), options({ velocity: 80 }));
    expect(result.ok).toBe(true);
    const shape = result.clip.notes
      .map((note) => [note.start, note.duration])
      .sort((left, right) => (left[0] ?? 0) - (right[0] ?? 0));
    expect(shape).toEqual([
      [0, UNIT],
      [UNIT, UNIT * 2],
      [UNIT * 3, UNIT]
    ]);
  });

  it("keeps the original id on the first surviving piece", () => {
    const clip = clipWithNote();
    const result = applyStroke(clip, cellList([2, 60], [3, 60]), options());
    expect(result.ok).toBe(true);
    expect(result.clip.notes[0]?.id).toBe("note_keep");
  });

  it("drops a remnant shorter than one grid unit", () => {
    const clip = createClip({
      name: "Edge",
      start: 0,
      duration: UNIT * 8,
      notes: [createNote({ pitch: 60, start: 0, duration: UNIT * 2 })]
    });
    // Covers all but the last cell of the note.
    const result = applyStroke(clip, cellList([0, 60], [1, 60]), options());
    expect(result.ok).toBe(true);
    expect(result.clip.notes.map((note) => note.pitch)).toEqual([60]);
    expect(result.clip.notes[0]?.start).toBe(0);
    expect(result.clip.notes[0]?.duration).toBe(UNIT * 2);
  });
});

describe("applyStroke: erase (FR-3)", () => {
  it("deletes a touched note whole instead of leaving fragments", () => {
    const clip = createClip({
      name: "Erase",
      start: 0,
      duration: UNIT * 8,
      notes: [
        createNote({ pitch: 60, start: 0, duration: UNIT * 4 }),
        createNote({ pitch: 64, start: 0, duration: UNIT * 2 })
      ]
    });
    const result = applyStroke(clip, cellList([2, 60]), options({ tool: "erase" }));
    expect(result.ok).toBe(true);
    expect(result.clip.notes.map((note) => note.pitch)).toEqual([64]);
  });

  it("erasing empty space is not an edit", () => {
    const clip = createClip({
      name: "Erase",
      start: 0,
      duration: UNIT * 8,
      notes: [createNote({ pitch: 60, start: 0, duration: UNIT * 2 })]
    });
    const result = applyStroke(clip, cellList([5, 72]), options({ tool: "erase" }));
    expect(result.ok).toBe(true);
    expect(result.clip).toBe(clip);
  });
});

describe("velocity mapping (FR-5)", () => {
  it("stays inside 40–120 and grows with speed", () => {
    const slow = velocityForStroke(0, false);
    const medium = velocityForStroke(1, false);
    const fast = velocityForStroke(50, false);
    expect(slow).toBe(40);
    expect(medium).toBeGreaterThan(slow);
    expect(fast).toBe(120);
  });

  it("ignores the gesture in fixed mode", () => {
    expect(velocityForStroke(0, true)).toBe(FIXED_VELOCITY);
    expect(velocityForStroke(99, true)).toBe(FIXED_VELOCITY);
  });

  it("measures pointer speed from the stroke", () => {
    const speed = strokeSpeed([{ x: 0, y: 0, t: 0 }, { x: 100, y: 0, t: 100 }]);
    expect(speed).toBeCloseTo(1);
    expect(strokeSpeed([{ x: 0, y: 0, t: 0 }])).toBe(0);
  });
});

describe("scale snap (FR-6)", () => {
  const cMajor: MusicalKey = { root: 0, mode: "major" };

  it("keeps every pitch inside the scale", () => {
    const legal = scalePitchSet(cMajor);
    for (let pitch = 48; pitch <= 72; pitch += 1) {
      expect(legal.has(snapToScale(pitch, cMajor))).toBe(true);
    }
  });

  it("leaves the pitch alone when no scale is selected", () => {
    expect(snapToScale(61, null)).toBe(61);
  });
});
