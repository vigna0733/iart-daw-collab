import {
  BEAT_PART_PITCH,
  SCALE_MODES,
  createClip,
  scalePitchSet,
  validateClip,
  type Clip,
  type InstrumentRef,
  type MusicalKey,
  type Note,
  type ProjectRhythm,
  type ScaleMode
} from "@iart/shared";
import { describe, expect, it } from "vitest";
import { createViewport, gridUnit, type PianoRollViewport } from "../src/features/pianoroll/grid";
import { PHRASE_CELLS, phraseCellsFor } from "../src/features/drawboard/phrases";
import {
  RANDOM_DENSITIES,
  RANDOM_STYLES,
  defaultRandomStyle,
  randomPattern,
  type RandomStyle
} from "../src/features/drawboard/random";

const BAR = 3840;
const VIEWPORT: PianoRollViewport = createViewport({ ppq: 960, grid: 16 });
const UNIT = gridUnit(VIEWPORT);

const PIANO: InstrumentRef = { kind: "synth", preset: "piano" };
const BASS: InstrumentRef = { kind: "synth", preset: "bass" };

function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function emptyClip(duration = 4 * BAR): Clip {
  return createClip({ name: "random", start: 0, duration, notes: [] });
}

function summary(notes: readonly Note[]): [number, number, number, number][] {
  return notes.map((note) => [note.start, note.duration, note.pitch, note.velocity]);
}

const DORIAN: MusicalKey = { root: 2, mode: "dorian" };
const MELODIC_STYLES: RandomStyle[] = ["melody", "bass", "arp", "pad", "jazz", "blues"];

describe("randomPattern v2.17 (instrument, mode and phrase aware)", () => {
  it("keeps every generated note on the grid, inside the clip and valid", () => {
    for (const style of MELODIC_STYLES) {
      for (const { id: density } of RANDOM_DENSITIES) {
        for (const [seed, instrument] of [[1, PIANO], [2, BASS], [3, { kind: "synth", preset: "flute" } as InstrumentRef]] as const) {
          const clip = emptyClip();
          const notes = randomPattern({
            clip,
            viewport: VIEWPORT,
            key: DORIAN,
            instrument,
            style,
            density,
            random: seeded(seed)
          });
          expect(notes.length, `${style}/${density}`).toBeGreaterThan(0);
          for (const note of notes) {
            expect(note.start % UNIT, `${style}/${density} start`).toBe(0);
            expect(note.duration % UNIT, `${style}/${density} duration`).toBe(0);
            expect(note.start + note.duration).toBeLessThanOrEqual(clip.duration);
            expect(note.pitch).toBeGreaterThanOrEqual(0);
            expect(note.pitch).toBeLessThanOrEqual(127);
            expect(note.velocity).toBeGreaterThanOrEqual(1);
            expect(note.velocity).toBeLessThanOrEqual(127);
          }
          const draft = createClip({ name: "draft", start: 0, duration: clip.duration, notes });
          expect(validateClip(draft).ok).toBe(true);
        }
      }
    }
  });

  it("stays inside the project's mode for every mode and style", () => {
    for (const mode of SCALE_MODES) {
      for (const style of MELODIC_STYLES) {
        const key: MusicalKey = { root: 2, mode: mode as ScaleMode };
        const legal = scalePitchSet(key);
        const notes = randomPattern({
          clip: emptyClip(2 * BAR),
          viewport: VIEWPORT,
          key,
          instrument: PIANO,
          style,
          density: "medium",
          random: seeded(11)
        });
        expect(notes.length, `${mode}/${style}`).toBeGreaterThan(0);
        for (const note of notes) {
          expect(legal.has(note.pitch), `${mode}/${style} pitch ${note.pitch}`).toBe(true);
        }
      }
    }
  });

  it("keeps each instrument inside its register", () => {
    const ranges: [string, number, number][] = [
      ["bass", 33, 55],
      ["flute", 60, 86],
      ["bell", 72, 96],
      ["chime", 72, 96],
      ["strings-cc0", 48, 72],
      ["guitar", 50, 76],
      ["piano", 52, 84],
      ["trumpet", 55, 79],
      ["marimba", 60, 86],
      ["choir", 48, 72],
      ["synth", 55, 79],
      ["soft-triangle", 60, 86],
      // modal-16 palette (v2.18)
      ["vibes", 60, 86],
      ["rhodes", 52, 84],
      ["wurly", 52, 84],
      ["kalimba", 60, 86],
      ["bells", 64, 92],
      ["mellotron", 60, 84],
      ["warm-pad", 48, 72],
      ["electric-bass", 33, 55]
    ];
    for (const [preset, low, high] of ranges) {
      for (const style of ["melody", "arp", "bass"] as RandomStyle[]) {
        const notes = randomPattern({
          clip: emptyClip(),
          viewport: VIEWPORT,
          key: DORIAN,
          instrument: { kind: "synth", preset },
          style,
          density: "dense",
          random: seeded(5)
        });
        expect(notes.length, `${preset}/${style}`).toBeGreaterThan(0);
        for (const note of notes) {
          expect(note.pitch, `${preset}/${style}`).toBeGreaterThanOrEqual(low);
          expect(note.pitch, `${preset}/${style}`).toBeLessThanOrEqual(high);
        }
      }
    }
  });

  it("makes dense sketches busier than sparse ones", () => {
    for (const style of ["bass", "arp", "pad"] as RandomStyle[]) {
      let sparse = 0;
      let dense = 0;
      for (const seed of [1, 2, 3, 4]) {
        sparse += randomPattern({
          clip: emptyClip(),
          viewport: VIEWPORT,
          key: DORIAN,
          instrument: PIANO,
          style,
          density: "sparse",
          random: seeded(seed)
        }).length;
        dense += randomPattern({
          clip: emptyClip(),
          viewport: VIEWPORT,
          key: DORIAN,
          instrument: PIANO,
          style,
          density: "dense",
          random: seeded(seed)
        }).length;
      }
      expect(dense, style).toBeGreaterThan(sparse);
    }
  });

  it("is deterministic for the same seed", () => {
    for (const style of MELODIC_STYLES) {
      const options = {
        clip: emptyClip(),
        viewport: VIEWPORT,
        key: DORIAN,
        instrument: PIANO,
        style,
        density: "medium" as const
      };
      const first = randomPattern({ ...options, random: seeded(42) });
      const second = randomPattern({ ...options, random: seeded(42) });
      expect(summary(first)).toEqual(summary(second));
    }
  });

  it("builds drum grooves from the project rhythm style and fills", () => {
    const rhythm: ProjectRhythm = { style: "jazz", busy: false, fills: true, swing: 0 };
    const clip = emptyClip();
    const notes = randomPattern({
      clip,
      viewport: VIEWPORT,
      drum: true,
      instrument: { kind: "synth", preset: "drums" },
      rhythm,
      density: "medium",
      random: seeded(9)
    });
    const allowed = new Set(Object.values(BEAT_PART_PITCH));
    for (const note of notes) {
      expect(allowed.has(note.pitch)).toBe(true);
    }
    const at = (pitch: number) => notes.filter((note) => note.pitch === pitch).map((note) => note.start);
    expect(at(42)).toEqual([
      0, 480, 960, 1440, 1920, 2400, 2880, 3360,
      3840, 4320, 4800, 5280, 5760, 6240, 6720, 7200,
      7680, 8160, 8640, 9120, 9600, 10080, 10560, 11040,
      11520, 12000, 12480, 12960, 13440, 13920
    ]);
    expect(at(36)).toContain(0);
    expect(at(36)).toContain(1920);
    expect(at(37)).toContain(960);
    // Bar 4 fill: tomHigh+kick, tomMid, tomLow, snare.
    expect(notes.some((note) => note.start === 14400 && note.pitch === 47)).toBe(true);
    expect(notes.some((note) => note.start === 14400 && note.pitch === 36)).toBe(true);
    expect(notes.some((note) => note.start === 14640 && note.pitch === 45)).toBe(true);
    expect(notes.some((note) => note.start === 14880 && note.pitch === 41)).toBe(true);
    expect(notes.some((note) => note.start === 15120 && note.pitch === 38)).toBe(true);

    // fill=false keeps the ordinary jazz ride through bar 4 (no toms).
    const plain = randomPattern({
      clip,
      viewport: VIEWPORT,
      drum: true,
      rhythm: { ...rhythm, fills: false },
      density: "medium",
      random: seeded(9)
    });
    expect(plain.some((note) => note.pitch === 45 || note.pitch === 41)).toBe(false);
  });

  it("maps the phrase library into every declared mode and handles other meters", () => {
    expect(phraseCellsFor("melody", "dorian").length).toBeGreaterThan(0);
    expect(phraseCellsFor("melody", "pentatonic").length).toBeGreaterThan(0);
    expect(phraseCellsFor("jazz", "major").length).toBeGreaterThan(0);
    expect(phraseCellsFor("blues", "blues").length).toBeGreaterThan(0);
    expect(phraseCellsFor("melody", "locrian").length).toBe(0);
    expect(phraseCellsFor("melody", null).length).toBe(0);

    const ids = new Set<string>();
    for (const cell of PHRASE_CELLS) {
      expect(ids.has(cell.id), cell.id).toBe(false);
      ids.add(cell.id);
      expect(cell.modes.length, cell.id).toBeGreaterThan(0);
      for (const event of cell.events) {
        expect(Number.isInteger(event.at), cell.id).toBe(true);
        expect(Number.isInteger(event.len), cell.id).toBe(true);
        expect(Number.isInteger(event.degree), cell.id).toBe(true);
        expect(event.at, cell.id).toBeGreaterThanOrEqual(0);
        expect(event.len, cell.id).toBeGreaterThan(0);
        expect(event.at + event.len, cell.id).toBeLessThanOrEqual(cell.bars * 16);
      }
    }

    for (const cell of PHRASE_CELLS) {
      for (const mode of cell.modes) {
        for (const root of [0, 2, 5, 9]) {
          const key: MusicalKey = { root, mode };
          const legal = scalePitchSet(key);
          const notes = randomPattern({
            clip: emptyClip(cell.bars * BAR),
            viewport: VIEWPORT,
            key,
            instrument: PIANO,
            style: cell.style,
            density: "medium",
            random: seeded(3)
          });
          expect(notes.length, `${cell.id}/${mode}/${root}`).toBeGreaterThan(0);
          for (const note of notes) {
            expect(legal.has(note.pitch), `${cell.id}/${mode}/${root}`).toBe(true);
          }
        }
      }
    }

    // 3/4 uses the algorithmic path (cells are 4/4); notes stay on 3/4 bars.
    const threeFour = createViewport({ ppq: 960, grid: 16, timeSignature: { numerator: 3, denominator: 4 } });
    const clip = createClip({ name: "waltz", start: 0, duration: 2 * 2880, notes: [] });
    const notes = randomPattern({
      clip,
      viewport: threeFour,
      key: { root: 2, mode: "dorian" },
      instrument: PIANO,
      style: "melody",
      density: "medium",
      random: seeded(4)
    });
    expect(notes.length).toBeGreaterThan(0);
    for (const note of notes) {
      expect(note.start % UNIT).toBe(0);
      expect(note.start + note.duration).toBeLessThanOrEqual(clip.duration);
    }
  });

  it("exposes the style picker entries for melodic and drum tracks", () => {
    expect(RANDOM_STYLES.map((style) => style.id)).toEqual([
      "melody",
      "bass",
      "arp",
      "pad",
      "jazz",
      "blues"
    ]);
    expect(RANDOM_DENSITIES.map((density) => density.id)).toEqual(["sparse", "medium", "dense"]);
  });

  it("recommends a style from the instrument", () => {
    expect(defaultRandomStyle(false, { kind: "synth", preset: "vibes" })).toBe("melody");
    expect(defaultRandomStyle(false, { kind: "synth", preset: "rhodes" })).toBe("melody");
    expect(defaultRandomStyle(false, { kind: "synth", preset: "electric-bass" })).toBe("bass");
    expect(defaultRandomStyle(false, { kind: "synth", preset: "bass" })).toBe("bass");
    expect(defaultRandomStyle(false, { kind: "synth", preset: "warm-pad" })).toBe("pad");
    expect(defaultRandomStyle(false, { kind: "synth", preset: "strings" })).toBe("pad");
    expect(defaultRandomStyle(true, { kind: "synth", preset: "drums" })).toBe("groove");
  });
});
