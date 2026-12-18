import {
  commitTrack,
  createClip,
  createNote,
  createProject,
  createTrack,
  ticksPerBar,
  type InstrumentRef,
  type MusicalKey,
  type Project,
  type Track
} from "@iart/shared";
import { describe, expect, it } from "vitest";
import { createViewport, type PianoRollViewport } from "../src/features/pianoroll/grid";
import {
  DEFAULT_PROGRESSIONS,
  inferBarHarmony,
  modePitchClasses,
  type BarHarmony,
  type HarmonyOptions
} from "../src/features/drawboard/harmony";
import { randomPattern } from "../src/features/drawboard/random";
import { createSeed } from "../src/demo/project";

const PPQ = 960;
const BAR = ticksPerBar({ numerator: 4, denominator: 4 }, PPQ);
const KEY: MusicalKey = { root: 2, mode: "dorian" };
const TIMING: HarmonyOptions = { key: KEY, timeSignature: { numerator: 4, denominator: 4 }, ppq: PPQ };
const VIEWPORT: PianoRollViewport = createViewport({ ppq: PPQ, grid: 16 });

function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function pc(value: number): number {
  return ((value % 12) + 12) % 12;
}

/** The demo vamp roots: Dm7 Dm7 G7 G7 Am7 Em7 Dm7 Dm7, played as low bass notes. */
function bassTrack(): Track {
  const roots = [38, 38, 43, 43, 45, 40, 38, 38];
  const notes = roots.flatMap((pitch, bar) => [
    createNote({ id: `b${bar}`, pitch, start: bar * BAR, duration: BAR, velocity: 90 })
  ]);
  const track = createTrack({
    id: "bass",
    name: "Bass",
    ownerId: "u1",
    instrument: { kind: "synth", preset: "electric-bass" }
  });
  return commitTrack(track, { clips: [createClip({ id: "bass-clip", name: "bass", start: 0, duration: 8 * BAR, notes })] }, "u1");
}

function drumTrack(): Track {
  const notes = [
    createNote({ id: "k", pitch: 36, start: 0, duration: 240, velocity: 100 }),
    createNote({ id: "s", pitch: 38, start: 960, duration: 240, velocity: 90 }),
    createNote({ id: "h", pitch: 42, start: 1920, duration: 240, velocity: 80 })
  ];
  const track = createTrack({
    id: "drums",
    name: "Drums",
    ownerId: "u1",
    instrument: { kind: "synth", preset: "drums" }
  });
  return commitTrack(track, { clips: [createClip({ id: "drum-clip", name: "drums", start: 0, duration: BAR, notes })] }, "u1");
}

function editClip(bars: number) {
  return createClip({ id: "lead-clip", name: "lead", start: 0, duration: bars * BAR, notes: [] });
}

function chordTrack(track: Track): Pick<Track, "id" | "instrument" | "content"> {
  return { id: track.id, instrument: track.instrument, content: track.content };
}

describe("bar harmony inference (v2.18)", () => {
  it("reads the chord roots and qualities from the other tracks (demo vamp)", () => {
    const clip = editClip(8);
    const tracks = [bassTrack(), drumTrack()];
    const harmony = inferBarHarmony(tracks, "lead", clip, TIMING);
    expect(harmony).toHaveLength(8);
    expect(harmony.map((bar) => bar.rootPc)).toEqual([2, 2, 7, 7, 9, 4, 2, 2]);
    // Dm7, G7, Am7, Em7 are diatonic sevenths of D Dorian.
    expect(harmony[0]?.chordPcs).toEqual([2, 5, 9, 0]);
    expect(harmony[2]?.chordPcs).toEqual([7, 11, 2, 5]);
    expect(harmony[4]?.chordPcs).toEqual([9, 0, 4, 7]);
    expect(harmony[5]?.chordPcs).toEqual([4, 7, 11, 2]);
    // Avoid tones: C over G7, F over Am7, F+C over Em7.
    expect(harmony[2]?.avoidPcs).toContain(0);
    expect(harmony[4]?.avoidPcs).toContain(5);
    expect(harmony[5]?.avoidPcs).toEqual(expect.arrayContaining([5, 0]));
    // Every pitch class stays inside the project mode.
    const mode = modePitchClasses(KEY);
    for (const bar of harmony) {
      for (const tone of [...bar.chordPcs, ...bar.strongPcs]) {
        expect(mode).toContain(tone);
      }
    }
  });

  it("falls back to a diatonic progression when nothing else plays, ignoring drums", () => {
    const harmony = inferBarHarmony([drumTrack()], "lead", editClip(4), TIMING);
    const progression = DEFAULT_PROGRESSIONS.dorian!;
    expect(harmony.map((bar) => bar.rootPc)).toEqual(
      progression.map((degree) => pc(KEY.root + [0, 2, 3, 5, 7, 9, 10][degree]!))
    );
  });

  it("returns no constraints for pentatonic, blues or missing keys", () => {
    const clip = editClip(4);
    expect(inferBarHarmony([bassTrack()], "lead", clip, { ...TIMING, key: { root: 0, mode: "pentatonic" } })).toEqual([]);
    expect(inferBarHarmony([bassTrack()], "lead", clip, { ...TIMING, key: { root: 5, mode: "blues" } })).toEqual([]);
    expect(inferBarHarmony([bassTrack()], "lead", clip, { ...TIMING, key: null })).toEqual([]);
  });

  it("re-targets generated lines to the current bar's harmony", () => {
    const clip = editClip(8);
    const harmony = inferBarHarmony([bassTrack(), drumTrack()], "lead", clip, TIMING);
    for (const style of ["melody", "jazz", "blues", "bass", "arp", "pad"] as const) {
      const notes = randomPattern({
        clip,
        viewport: VIEWPORT,
        key: KEY,
        instrument: { kind: "synth", preset: "vibes" },
        style,
        density: "medium",
        harmony,
        random: seeded(17)
      });
      expect(notes.length, style).toBeGreaterThan(0);
      for (const note of notes) {
        const bar = Math.min(harmony.length - 1, Math.floor(note.start / BAR));
        const chord = harmony[bar]!;
        const pitchClass = pc(note.pitch);
        expect(chord.avoidPcs.includes(pitchClass), `${style} avoid ${pitchClass}`).toBe(false);
        if (note.start % 960 === 0 || note.duration >= 960) {
          expect(chord.strongPcs.includes(pitchClass), `${style} strong ${pitchClass}`).toBe(true);
        }
      }
    }
  });

  it("makes the bass follow the inferred chord roots", () => {
    const clip = editClip(8);
    const harmony = inferBarHarmony([bassTrack()], "lead", clip, TIMING);
    const notes = randomPattern({
      clip,
      viewport: VIEWPORT,
      key: KEY,
      instrument: { kind: "synth", preset: "electric-bass" },
      style: "bass",
      density: "sparse",
      harmony,
      random: seeded(2)
    });
    const downbeat = new Map<number, number>();
    for (const note of notes) {
      if (note.start % BAR === 0) {
        downbeat.set(Math.floor(note.start / BAR), pc(note.pitch));
      }
    }
    harmony.forEach((bar, index) => {
      expect(downbeat.get(index), `bar ${index}`).toBe(bar.rootPc);
    });
  });

  it("spells the current chord in arps and pad voicings", () => {
    const clip = editClip(4);
    const harmony = inferBarHarmony([bassTrack()], "lead", clip, TIMING);
    for (const style of ["arp", "pad"] as const) {
      const notes = randomPattern({
        clip,
        viewport: VIEWPORT,
        key: KEY,
        instrument: { kind: "synth", preset: style === "pad" ? "warm-pad" : "rhodes" },
        style,
        density: "medium",
        harmony,
        random: seeded(2)
      });
      expect(notes.length, style).toBeGreaterThan(0);
      for (const note of notes) {
        const bar = Math.min(harmony.length - 1, Math.floor(note.start / BAR));
        expect(harmony[bar]!.chordPcs, `${style} ${note.pitch}`).toContain(pc(note.pitch));
      }
      if (style === "pad") {
        const atStart = notes.filter((note) => note.start === 0);
        expect(new Set(atStart.map((note) => pc(note.pitch))).size).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it("reads the D Dorian Sketch vamp from the actual demo tracks", () => {
    const project = createSeed().project;
    const options: HarmonyOptions = { key: project.key, timeSignature: project.timeSignature, ppq: project.ppq };
    const keys = project.tracks.find((track) => track.id === "keys")!;
    const firstHalf = keys.content.clips.find((clip) => clip.start === 0)!;
    const secondHalf = keys.content.clips.find((clip) => clip.start === 4 * BAR)!;
    // Dm7 Dm7 G7 G7 | Am7 Em7 Dm7 Dm7
    expect(inferBarHarmony(project.tracks, "keys", firstHalf, options).map((bar) => bar.rootPc)).toEqual([2, 2, 7, 7]);
    expect(inferBarHarmony(project.tracks, "keys", secondHalf, options).map((bar) => bar.rootPc)).toEqual([9, 4, 2, 2]);
    // Generating the bass itself: the other pitched track is the comping
    // voicing, so the root follows what is actually sounding (bar 1 is a Dm7
    // voicing with F in the bass), and the drum pitches (36/38/42) are ignored.
    const bass = project.tracks.find((track) => track.id === "bass")!;
    const inferredFromComp = inferBarHarmony(project.tracks, "bass", bass.content.clips[0]!, options);
    expect(inferredFromComp.map((bar) => bar.rootPc)).toEqual([2, 5, 7, 7]);
    for (const bar of inferredFromComp) {
      expect(modePitchClasses(KEY)).toContain(bar.rootPc);
    }
  });

  it("keeps harmony data self-consistent", () => {
    const harmony: readonly BarHarmony[] = inferBarHarmony([bassTrack()], "lead", editClip(8), TIMING);
    for (const bar of harmony) {
      for (const pcValue of bar.avoidPcs) {
        expect(bar.strongPcs).not.toContain(pcValue);
        expect(bar.scalePcs).toContain(pcValue);
      }
    }
  });
});

// Keep the shared Project factory referenced so the helper type imports stay checked.
void createProject;
