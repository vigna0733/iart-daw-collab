import { describe, expect, it } from "vitest";
import { BEAT_PART_PITCH, createClip, createNote, MAX_CLIP_STROKES } from "@iart/shared";
import type { Clip, ClipStroke, Note } from "@iart/shared";
import { createViewport, gridUnit } from "../src/features/pianoroll/grid";
import {
  applyStroke,
  appendStroke,
  availableDensities,
  cellAt,
  cellsFromNotes,
  cellsFromStroke,
  chainRuns,
  DRUM_ZONES,
  drumPitchForY,
  drumZoneIndex,
  FIXED_VELOCITY,
  gridForDensity,
  isDrumTrack,
  mergeRuns,
  randomPattern,
  removeStrokesAt,
  scalePitchSet,
  snapToScale,
  strokeChains,
  strokeCoversRun,
  strokeFromPoints,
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
    // Step 2 is entered twice (once at 60, once at 64): one voice, so the two
    // heights average to 62 instead of producing a chord.
    expect(cells).toEqual(cellList([0, 60], [2, 62]));
  });

  it("collapses a vertical stroke to one note per step", () => {
    const vertical = [
      { x: 30, y: (84 - 60) * 14 + 7, t: 0 },
      { x: 30, y: (84 - 72) * 14 + 7, t: 80 }
    ];
    const cells = cellsFromStroke(vertical, options({ tool: "free" }));
    expect(cells).toEqual(cellList([0, 66]));

    const result = applyStroke(emptyClip(), cells, options({ velocity: 100 }));
    expect(result.ok).toBe(true);
    expect(result.clip.notes).toHaveLength(1);
    expect(result.clip.notes[0]?.pitch).toBe(66);
  });

  it("still lets the eraser cover several rows in one step", () => {
    const vertical = [
      { x: 30, y: (84 - 60) * 14 + 7, t: 0 },
      { x: 30, y: (84 - 72) * 14 + 7, t: 80 }
    ];
    const cells = cellsFromStroke(vertical, options({ tool: "erase" }));
    expect(cells.length).toBeGreaterThan(1);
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

describe("x density (notes per beat)", () => {
  it("maps notes per beat onto grid divisions", () => {
    expect(gridForDensity(1)).toBe(4);
    expect(gridForDensity(2)).toBe(8);
    expect(gridForDensity(4)).toBe(16);
  });

  it("never offers a density finer than the project grid", () => {
    expect(availableDensities(16)).toEqual([1, 2, 4]);
    expect(availableDensities(8)).toEqual([1, 2]);
    expect(availableDensities(4)).toEqual([1]);
  });

  it("writes one cell per beat at density 1", () => {
    const coarse = createViewport({ ...VIEWPORT, grid: gridForDensity(1) });
    expect(gridUnit(coarse)).toBe(960);
    const cells = cellsFromStroke(
      [point(0, 60), { x: 500, y: (84 - 60) * 14 + 7, t: 100 }],
      { viewport: coarse, tool: "free" }
    );
    expect(cells.map((cell) => cell.step)).toEqual([0, 1, 2]);
  });
});

describe("stroke memory (v2.5)", () => {
  it("samples a gesture into clip-local points", () => {
    const stroke = strokeFromPoints([point(0, 60), point(2, 64)], {
      viewport: VIEWPORT,
      tool: "line",
      clipDuration: 1920
    });
    expect(stroke.tool).toBe("line");
    expect(stroke.points).toHaveLength(2);
    expect(stroke.points[0]?.tick).toBeCloseTo(120);
    expect(stroke.points[1]?.tick).toBeCloseTo(600);
    // Cell centres sit half a row above the integer pitch, and the stroke keeps
    // that fractional height so the line runs through the note blocks.
    expect(stroke.points[0]?.pitch).toBeCloseTo(59.5);
  });

  it("keeps one point for a dot and maps drums to pads", () => {
    const dot = strokeFromPoints([point(1, 60)], {
      viewport: VIEWPORT,
      tool: "dots",
      clipDuration: 1920
    });
    expect(dot.points).toHaveLength(1);
    const drum = strokeFromPoints([{ x: 30, y: 470, t: 0 }], {
      viewport: VIEWPORT,
      tool: "free",
      drum: true,
      clipDuration: 1920
    });
    expect([36, 38, 42]).toContain(drum.points[0]?.pitch);
  });

  it("removes gestures that pass through erased cells", () => {
    const hit: ClipStroke = {
      id: "hit",
      tool: "free",
      points: [{ tick: 0, pitch: 60 }]
    };
    const other: ClipStroke = {
      id: "other",
      tool: "free",
      points: [{ tick: 0, pitch: 64 }]
    };
    const left = removeStrokesAt([hit, other], [{ step: 0, pitch: 60 }], UNIT);
    expect(left.map((stroke) => stroke.id)).toEqual(["other"]);
  });

  it("caps stored gestures per clip", () => {
    let strokes: ClipStroke[] = [];
    for (let index = 0; index < MAX_CLIP_STROKES + 3; index += 1) {
      strokes = appendStroke(strokes, {
        id: `s${index}`,
        tool: "free",
        points: [{ tick: 0, pitch: 60 }]
      });
    }
    expect(strokes).toHaveLength(MAX_CLIP_STROKES);
    expect(strokes[0]?.id).toBe("s3");
  });

  it("knows which runs a stored gesture already covers", () => {
    const stroke: ClipStroke = {
      id: "s",
      tool: "free",
      points: [{ tick: 240, pitch: 60 }]
    };
    expect(
      strokeCoversRun(stroke, { pitch: 60, startStep: 0, lengthSteps: 2 }, UNIT)
    ).toBe(true);
    expect(
      strokeCoversRun(stroke, { pitch: 62, startStep: 0, lengthSteps: 2 }, UNIT)
    ).toBe(false);
  });
});

describe("stroke reconstruction", () => {
  function run(pitch: number, startStep: number, lengthSteps: number) {
    return { pitch, startStep, lengthSteps };
  }

  it("chains a monophonic melody into one line", () => {
    const chains = chainRuns([run(60, 0, 2), run(64, 2, 2), run(60, 4, 1)]);
    expect(chains).toHaveLength(1);
    expect(chains[0]?.map((item) => item.pitch)).toEqual([60, 64, 60]);
  });

  it("keeps chord notes on separate lines", () => {
    const chains = chainRuns([run(60, 0, 2), run(64, 0, 2), run(60, 2, 2)]);
    expect(chains.map((chain) => chain.length)).toEqual([2, 1]);
  });

  it("refuses to guess when a chord continues into a chord", () => {
    const chains = chainRuns([
      run(60, 0, 2),
      run(64, 0, 2),
      run(60, 2, 2),
      run(64, 2, 2)
    ]);
    expect(chains.map((chain) => chain.length)).toEqual([1, 1, 1, 1]);
  });

  it("reconstructs chains from notes end to end", () => {
    const notes = [
      createNote({ pitch: 60, start: 0, duration: UNIT }),
      createNote({ pitch: 62, start: UNIT, duration: UNIT }),
      createNote({ pitch: 48, start: 0, duration: UNIT * 2 })
    ];
    const chains = strokeChains(notes, UNIT);
    expect(chains.map((chain) => chain.map((item) => item.pitch))).toEqual([
      [48],
      [60, 62]
    ]);
  });
});

describe("coarse density on a fine clip", () => {
  const coarse = createViewport({ ...VIEWPORT, grid: gridForDensity(1) });

  it("cuts finer notes at the cell boundary instead of rounding their steps", () => {
    const clip = createClip({
      name: "Coarse",
      start: 0,
      duration: 1920,
      notes: [
        createNote({ id: "a", pitch: 60, start: 240, duration: 240 }),
        createNote({ id: "b", pitch: 60, start: 960, duration: 240 })
      ]
    });
    const result = applyStroke(clip, [{ step: 0, pitch: 60 }], {
      viewport: coarse,
      tool: "free",
      velocity: 100,
      projectGrid: 16
    });
    expect(result.ok).toBe(true);
    expect(
      result.clip.notes.map((note) => [note.start, note.duration])
    ).toEqual([
      [0, 960],
      [960, 240]
    ]);
  });

  it("keeps the untouched half of a long note", () => {
    const clip = createClip({
      name: "Long",
      start: 0,
      duration: 1920,
      notes: [createNote({ id: "long", pitch: 62, start: 0, duration: 1920 })]
    });
    const result = applyStroke(clip, [{ step: 0, pitch: 62 }], {
      viewport: coarse,
      tool: "free",
      velocity: 100,
      projectGrid: 16
    });
    expect(result.ok).toBe(true);
    expect(
      result.clip.notes.map((note) => [note.start, note.duration])
    ).toEqual([
      [0, 960],
      [960, 960]
    ]);
  });
});

describe("drum zones", () => {
  it("detects drum tracks", () => {
    expect(isDrumTrack({ kind: "sampler", preset: "drums-cc0" })).toBe(true);
    expect(isDrumTrack({ kind: "synth", preset: "drums" })).toBe(true);
    expect(isDrumTrack({ kind: "sampler", preset: "piano" })).toBe(false);
    expect(isDrumTrack({ kind: "synth", preset: "basic-saw" })).toBe(false);
    expect(isDrumTrack(undefined)).toBe(false);
  });

  it("maps the vertical thirds to hat/snare/kick", () => {
    expect(drumPitchForY(0, 300)).toBe(DRUM_ZONES[0]?.pitch);
    expect(drumPitchForY(150, 300)).toBe(DRUM_ZONES[1]?.pitch);
    expect(drumPitchForY(299, 300)).toBe(DRUM_ZONES[2]?.pitch);
    expect(drumZoneIndex(42)).toBe(0);
    expect(drumZoneIndex(38)).toBe(1);
    expect(drumZoneIndex(36)).toBe(2);
  });

  it("uses drum pitches when the board is in drum mode", () => {
    expect(cellAt(VIEWPORT, 30, 470, null, true).pitch).toBe(36);
    expect(cellAt(VIEWPORT, 30, 10, null, true).pitch).toBe(42);
  });
});

describe("surprise generator", () => {
  function sequence(values: number[]): () => number {
    let index = 0;
    return () => values[index++ % values.length] ?? 0;
  }

  it("keeps every generated note on the grid and inside the clip", () => {
    const clip = emptyClip(UNIT * 8);
    const notes = randomPattern({
      clip,
      viewport: VIEWPORT,
      random: sequence([0.5, 0.1, 0.9, 0.2, 0.6])
    });
    expect(notes.length).toBeGreaterThan(0);
    for (const note of notes) {
      expect(note.start % UNIT).toBe(0);
      expect(note.duration % UNIT).toBe(0);
      expect(note.start + note.duration).toBeLessThanOrEqual(clip.duration);
    }
  });

  it("stays inside the project key", () => {
    const clip = emptyClip(UNIT * 8);
    const key: MusicalKey = { root: 5, mode: "blues" };
    const legal = scalePitchSet(key);
    const notes = randomPattern({
      clip,
      viewport: VIEWPORT,
      key,
      random: sequence([0.3, 0.2, 0.7, 0.9, 0.4])
    });
    expect(notes.length).toBeGreaterThan(0);
    for (const note of notes) {
      expect(legal.has(note.pitch)).toBe(true);
    }
  });

  it("uses the synthesised drum kit on drum tracks", () => {
    const clip = emptyClip(UNIT * 8);
    const allowed = new Set(Object.values(BEAT_PART_PITCH));
    const notes = randomPattern({
      clip,
      viewport: VIEWPORT,
      drum: true,
      random: sequence([0.6, 0.1, 0.2, 0.7, 0.9])
    });
    expect(notes.length).toBeGreaterThan(0);
    for (const note of notes) {
      expect(allowed.has(note.pitch)).toBe(true);
    }
  });
});
