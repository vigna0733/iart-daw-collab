import { describe, expect, it } from "vitest";
import { createClip, createNote } from "@iart/shared";
import type { Clip } from "@iart/shared";
import {
  createViewport,
  gridUnit,
  hitTestNote,
  noteToRect,
  snapToGrid,
  tickToX,
  xToTick,
  zoomAt
} from "../src/features/pianoroll/grid";
import {
  addNote,
  deleteNote,
  moveNote,
  resizeNote,
  setVelocity,
  updateNote
} from "../src/features/pianoroll/commands";
import { EditHistory } from "../src/features/pianoroll/undoStack";

const CONTEXT = { ppq: 960, grid: 16 as const };

function emptyClip(): Clip {
  // 1920 ticks = 2 bars at 120 BPM in 4/4.
  return createClip({ name: "Test", start: 0, duration: 1920, notes: [] });
}

describe("grid math", () => {
  it("computes one grid unit as ticks", () => {
    const viewport = createViewport({ ppq: 960, grid: 16 });
    expect(gridUnit(viewport)).toBe(240);
  });

  it("round-trips tick and pixel positions", () => {
    const viewport = createViewport({
      ppq: 960,
      grid: 16,
      pxPerTick: 0.5,
      scrollTick: 480
    });
    expect(tickToX(480, viewport)).toBe(0);
    expect(xToTick(0, viewport)).toBe(480);
    expect(xToTick(tickToX(1234, viewport), viewport)).toBeCloseTo(1234);
  });

  it("snaps a tick to the nearest grid line", () => {
    const viewport = createViewport({ ppq: 960, grid: 16 });
    expect(snapToGrid(100, viewport)).toBe(0);
    expect(snapToGrid(200, viewport)).toBe(240);
    expect(snapToGrid(500, viewport)).toBe(480);
  });

  it("hit-tests a note body and its resize edge", () => {
    const viewport = createViewport({ ppq: 960, grid: 16, pxPerTick: 0.5 });
    const note = createNote({ pitch: 60, start: 0, duration: 480 });
    const rect = noteToRect(note, viewport);

    expect(hitTestNote([note], rect.x + 10, rect.y + 2, viewport)?.edge).toBe(
      "body"
    );
    expect(
      hitTestNote([note], rect.x + rect.w - 2, rect.y + 2, viewport)?.edge
    ).toBe("resize");
    expect(hitTestNote([note], rect.x - 20, rect.y + 2, viewport)).toBeNull();
  });

  it("keeps the anchor tick stable while zooming", () => {
    const viewport = createViewport({
      ppq: 960,
      grid: 16,
      pxPerTick: 0.5,
      scrollTick: 0
    });
    const anchorX = 300;
    const before = xToTick(anchorX, viewport);
    const zoomed = zoomAt(viewport, 2, anchorX);
    expect(xToTick(anchorX, zoomed)).toBeCloseTo(before);
  });
});

describe("clip commands", () => {
  it("adds a grid-aligned note without mutating the input clip", () => {
    const clip = emptyClip();
    const result = addNote(clip, { pitch: 60, start: 240, duration: 240 }, CONTEXT);

    expect(result.ok).toBe(true);
    expect(result.clip.notes).toHaveLength(1);
    expect(clip.notes).toHaveLength(0);
  });

  it("rejects a note whose duration is not grid aligned", () => {
    const result = addNote(
      emptyClip(),
      { pitch: 60, start: 240, duration: 100 },
      CONTEXT
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors[0]?.code).toBe("NOT_GRID_ALIGNED");
    }
  });

  it("rejects a note that overflows the clip", () => {
    const result = addNote(
      emptyClip(),
      { pitch: 60, start: 1920, duration: 240 },
      CONTEXT
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.some((issue) => issue.code === "NOTE_OUT_OF_CLIP")).toBe(
        true
      );
    }
  });

  it("moves, resizes, changes velocity and deletes a note", () => {
    const base = addNote(
      emptyClip(),
      { pitch: 60, start: 0, duration: 240 },
      CONTEXT
    );
    expect(base.ok).toBe(true);
    if (!base.ok) {
      return;
    }
    const noteId = base.clip.notes[0]?.id;
    expect(noteId).toBeDefined();
    if (!noteId) {
      return;
    }

    const moved = moveNote(base.clip, noteId, 480, CONTEXT);
    expect(moved.ok).toBe(true);
    expect(moved.clip.notes[0]?.start).toBe(480);

    const resized = resizeNote(moved.clip, noteId, 480, CONTEXT);
    expect(resized.ok).toBe(true);
    expect(resized.clip.notes[0]?.duration).toBe(480);

    const velocity = setVelocity(resized.clip, noteId, 64, CONTEXT);
    expect(velocity.ok).toBe(true);
    expect(velocity.clip.notes[0]?.velocity).toBe(64);

    const updated = updateNote(velocity.clip, noteId, { pitch: 72 }, CONTEXT);
    expect(updated.ok).toBe(true);
    expect(updated.clip.notes[0]?.pitch).toBe(72);

    const deleted = deleteNote(updated.clip, noteId);
    expect(deleted.notes).toHaveLength(0);
  });

  it("rejects an invalid move (start not aligned)", () => {
    const base = addNote(
      emptyClip(),
      { pitch: 60, start: 240, duration: 240 },
      CONTEXT
    );
    if (!base.ok) {
      throw new Error("setup failed");
    }
    const noteId = base.clip.notes[0]?.id ?? "";
    const moved = moveNote(base.clip, noteId, 100, CONTEXT);
    expect(moved.ok).toBe(false);
  });
});

describe("EditHistory", () => {
  it("undoes and redoes snapshots", () => {
    const history = new EditHistory("a");
    history.push("b");
    history.push("c");

    expect(history.current()).toBe("c");
    expect(history.canUndo()).toBe(true);
    expect(history.undo()).toBe("b");
    expect(history.undo()).toBe("a");
    expect(history.undo()).toBeNull();
    expect(history.canUndo()).toBe(false);
    expect(history.redo()).toBe("b");
  });

  it("drops the redo branch after a new push", () => {
    const history = new EditHistory(0);
    history.push(1);
    history.undo();
    history.push(2);

    expect(history.canRedo()).toBe(false);
    expect(history.redo()).toBeNull();
  });

  it("resets to a new present", () => {
    const history = new EditHistory("a");
    history.push("b");
    history.reset("z");

    expect(history.current()).toBe("z");
    expect(history.canUndo()).toBe(false);
    expect(history.canRedo()).toBe(false);
  });
});
