import type { TrackColor } from "../arrangement/contracts";

/**
 * Draw-board palette.
 *
 * The canvas colour represents the **track** (FR-10), never the instrument, so
 * the theme is derived from `TrackColor` and the editor exposes no sound picker.
 * Values keep the same dark workbench surface as the piano roll so the editor
 * panel does not flash when switching editors.
 */
export interface DrawTheme {
  canvasBg: string;
  rowWhite: string;
  rowBlack: string;
  rowAccent: string;
  lineLight: string;
  lineMedium: string;
  lineStrong: string;
  note: string;
  noteHi: string;
  noteEdge: string;
  stroke: string;
  erase: string;
  text: string;
  muted: string;
  accent: string;
  clipEnd: string;
  label: string;
}

interface TrackPalette {
  note: string;
  noteHi: string;
  stroke: string;
  accent: string;
  rowAccent: string;
}

const TRACK_PALETTES: Record<TrackColor, TrackPalette> = {
  amber: {
    note: "#d99a2b",
    noteHi: "#f6cf82",
    stroke: "#ffc861",
    accent: "#ffd68a",
    rowAccent: "rgba(217, 154, 43, 0.10)"
  },
  teal: {
    note: "#2f9c8f",
    noteHi: "#7fd8cb",
    stroke: "#5fe0cd",
    accent: "#8ff0e2",
    rowAccent: "rgba(47, 156, 143, 0.10)"
  },
  lilac: {
    note: "#8a7ad4",
    noteHi: "#c3b7f6",
    stroke: "#b9a8ff",
    accent: "#d3c6ff",
    rowAccent: "rgba(138, 122, 212, 0.10)"
  },
  rose: {
    note: "#cc5f7d",
    noteHi: "#f4a3b8",
    stroke: "#ff8fae",
    accent: "#ffb3c6",
    rowAccent: "rgba(204, 95, 125, 0.10)"
  }
};

export function drawTheme(color: TrackColor = "amber"): DrawTheme {
  const palette = TRACK_PALETTES[color];
  return {
    canvasBg: "#151821",
    rowWhite: "#1b1f29",
    rowBlack: "#202532",
    rowAccent: palette.rowAccent,
    lineLight: "#262c38",
    lineMedium: "#38404f",
    lineStrong: "#525d72",
    note: palette.note,
    noteHi: palette.noteHi,
    noteEdge: "#0c0f16",
    stroke: palette.stroke,
    erase: "#ff6b81",
    text: "#e7e9ef",
    muted: "#8b93a7",
    accent: palette.accent,
    clipEnd: "rgba(9, 11, 16, 0.55)",
    label: "#5c6578"
  };
}
