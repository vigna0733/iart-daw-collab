/**
 * Runtime validation shared by the client, server and tests.
 *
 * Validation never throws: it collects issues with stable codes and JSON
 * paths so the UI/server can map them to user-facing messages.
 */

import {
  MAX_CLIP_STROKES,
  MAX_STROKE_POINTS,
  PPQ,
  SCHEMA_VERSION,
  type Clip,
  type GridDivision,
  type Note,
  type PlaybackSnapshot,
  type Project,
  type TimeSignature,
  type Track,
  type TrackContent,
  type TrackDraft,
  type TrackEffects
} from "./model.js";
import { isMusicalKey } from "./scale.js";
import { isLoopBars, isProjectRhythm } from "./rhythm.js";

export type ValidationErrorCode =
  | "INVALID_TYPE"
  | "REQUIRED"
  | "INVALID_ID"
  | "INVALID_NAME"
  | "INVALID_NUMBER"
  | "NOT_INTEGER"
  | "OUT_OF_RANGE"
  | "NOT_GRID_ALIGNED"
  | "NOTE_OUT_OF_CLIP"
  | "DUPLICATE_ID"
  | "INVALID_REVISION"
  | "INVALID_TIME_SIGNATURE"
  | "INVALID_GRID"
  | "INVALID_PPQ"
  | "INVALID_INSTRUMENT"
  | "INVALID_MIXER"
  | "INVALID_EFFECTS"
  | "INVALID_SCHEMA"
  | "INVALID_TIMESTAMP"
  | "INVALID_KEY"
  | "INVALID_STROKE"
  | "INVALID_RHYTHM"
  | "INVALID_LOOP_BARS";

export interface ValidationIssue {
  code: ValidationErrorCode;
  /** JSON path such as `tracks[0].content.clips[2].notes[1]`. */
  path: string;
  message: string;
}

export type ValidationResult =
  | { ok: true; errors: [] }
  | { ok: false; errors: ValidationIssue[] };

export interface ContentValidationOptions {
  ppq?: number;
  grid?: GridDivision;
  requireStartAligned?: boolean;
  path?: string;
}

export interface NoteValidationOptions extends ContentValidationOptions {
  /** When set, the note must end inside the clip. */
  clipDuration?: number;
}

export interface TrackValidationOptions extends ContentValidationOptions {
  path?: string;
}

const GRID_DIVISIONS: readonly GridDivision[] = [1, 2, 4, 8, 16, 32];

class Collector {
  readonly errors: ValidationIssue[] = [];

  add(code: ValidationErrorCode, path: string, message: string): void {
    this.errors.push({ code, path, message });
  }

  result(): ValidationResult {
    if (this.errors.length === 0) {
      return { ok: true, errors: [] };
    }
    return { ok: false, errors: this.errors };
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isGridDivision(value: unknown): value is GridDivision {
  return (
    typeof value === "number" &&
    (GRID_DIVISIONS as readonly number[]).includes(value)
  );
}

function isTimeSignature(value: unknown): value is TimeSignature {
  if (!isRecord(value)) {
    return false;
  }
  return (
    isInteger(value.numerator) &&
    value.numerator >= 1 &&
    value.numerator <= 32 &&
    isGridDivision(value.denominator)
  );
}

function validateEffects(
  value: unknown,
  path: string,
  collector: Collector
): void {
  if (!isRecord(value)) {
    collector.add("INVALID_EFFECTS", path, "effects must be an object");
    return;
  }

  const chorus = value.chorus;
  if (!isRecord(chorus)) {
    collector.add("INVALID_EFFECTS", `${path}.chorus`, "chorus must be an object");
  } else if (
    !isFiniteNumber(chorus.mix) ||
    chorus.mix < 0 ||
    chorus.mix > 1
  ) {
    collector.add(
      "INVALID_EFFECTS",
      `${path}.chorus.mix`,
      "chorus mix must be in [0, 1]"
    );
  }

  const delay = value.delay;
  if (!isRecord(delay)) {
    collector.add("INVALID_EFFECTS", `${path}.delay`, "delay must be an object");
  } else {
    if (!isFiniteNumber(delay.time) || delay.time < 0 || delay.time > 2) {
      collector.add(
        "INVALID_EFFECTS",
        `${path}.delay.time`,
        "delay time must be in [0, 2] seconds"
      );
    }
    if (
      !isFiniteNumber(delay.feedback) ||
      delay.feedback < 0 ||
      delay.feedback > 0.9
    ) {
      collector.add(
        "INVALID_EFFECTS",
        `${path}.delay.feedback`,
        "delay feedback must be in [0, 0.9]"
      );
    }
    if (!isFiniteNumber(delay.mix) || delay.mix < 0 || delay.mix > 1) {
      collector.add(
        "INVALID_EFFECTS",
        `${path}.delay.mix`,
        "delay mix must be in [0, 1]"
      );
    }
  }

  const reverb = value.reverb;
  if (!isRecord(reverb)) {
    collector.add("INVALID_EFFECTS", `${path}.reverb`, "reverb must be an object");
  } else if (
    !isFiniteNumber(reverb.mix) ||
    reverb.mix < 0 ||
    reverb.mix > 1
  ) {
    collector.add(
      "INVALID_EFFECTS",
      `${path}.reverb.mix`,
      "reverb mix must be in [0, 1]"
    );
  }
}

/** Resolves one grid unit and reports PPQ/grid problems on the collector. */
function resolveGridUnit(
  ppq: number,
  grid: GridDivision,
  collector: Collector,
  path: string
): number | null {
  if (!isInteger(ppq) || ppq <= 0) {
    collector.add(
      "INVALID_PPQ",
      path,
      `ppq must be a positive integer, got ${String(ppq)}`
    );
    return null;
  }
  const unit = (4 * ppq) / grid;
  if (!isInteger(unit) || unit <= 0) {
    collector.add(
      "INVALID_GRID",
      path,
      `ppq ${ppq} cannot represent grid 1/${grid} exactly`
    );
    return null;
  }
  return unit;
}

export function validateNote(
  note: Note,
  options: NoteValidationOptions = {}
): ValidationResult {
  const collector = new Collector();
  const path = options.path ?? "note";
  const ppq = options.ppq ?? PPQ;
  const grid = options.grid ?? 16;
  const requireStartAligned = options.requireStartAligned ?? true;

  if (!isRecord(note)) {
    collector.add("INVALID_TYPE", path, "note must be an object");
    return collector.result();
  }

  if (!isNonEmptyString(note.id)) {
    collector.add("INVALID_ID", `${path}.id`, "note id must be a non-empty string");
  }
  if (!isInteger(note.pitch) || note.pitch < 0 || note.pitch > 127) {
    collector.add(
      "OUT_OF_RANGE",
      `${path}.pitch`,
      `pitch must be an integer in [0, 127], got ${String(note.pitch)}`
    );
  }
  if (!isInteger(note.velocity) || note.velocity < 0 || note.velocity > 127) {
    collector.add(
      "OUT_OF_RANGE",
      `${path}.velocity`,
      `velocity must be an integer in [0, 127], got ${String(note.velocity)}`
    );
  }
  if (!isInteger(note.start) || note.start < 0) {
    collector.add(
      "OUT_OF_RANGE",
      `${path}.start`,
      `start must be a non-negative integer, got ${String(note.start)}`
    );
  }
  if (!isInteger(note.duration) || note.duration <= 0) {
    collector.add(
      "OUT_OF_RANGE",
      `${path}.duration`,
      `duration must be a positive integer, got ${String(note.duration)}`
    );
  }

  const unit = resolveGridUnit(ppq, grid, collector, `${path}.duration`);
  if (unit !== null) {
    if (isInteger(note.duration) && note.duration % unit !== 0) {
      collector.add(
        "NOT_GRID_ALIGNED",
        `${path}.duration`,
        `duration ${note.duration} is not a multiple of grid unit ${unit} ticks`
      );
    }
    if (
      requireStartAligned &&
      isInteger(note.start) &&
      note.start % unit !== 0
    ) {
      collector.add(
        "NOT_GRID_ALIGNED",
        `${path}.start`,
        `start ${note.start} is not aligned to grid unit ${unit} ticks`
      );
    }
  }

  if (
    options.clipDuration !== undefined &&
    isInteger(note.start) &&
    isInteger(note.duration) &&
    note.start + note.duration > options.clipDuration
  ) {
    collector.add(
      "NOTE_OUT_OF_CLIP",
      path,
      `note ends at ${note.start + note.duration}, clip is ${options.clipDuration} ticks long`
    );
  }

  return collector.result();
}

export function validateClip(
  clip: Clip,
  options: NoteValidationOptions = {}
): ValidationResult {
  const collector = new Collector();
  const path = options.path ?? "clip";
  const ppq = options.ppq ?? PPQ;
  const grid = options.grid ?? 16;
  const requireStartAligned = options.requireStartAligned ?? true;

  if (!isRecord(clip)) {
    collector.add("INVALID_TYPE", path, "clip must be an object");
    return collector.result();
  }

  if (!isNonEmptyString(clip.id)) {
    collector.add("INVALID_ID", `${path}.id`, "clip id must be a non-empty string");
  }
  if (!isNonEmptyString(clip.name)) {
    collector.add("INVALID_NAME", `${path}.name`, "clip name must not be empty");
  }
  if (!isInteger(clip.start) || clip.start < 0) {
    collector.add(
      "OUT_OF_RANGE",
      `${path}.start`,
      `clip start must be a non-negative integer, got ${String(clip.start)}`
    );
  }
  if (!isInteger(clip.duration) || clip.duration <= 0) {
    collector.add(
      "OUT_OF_RANGE",
      `${path}.duration`,
      `clip duration must be a positive integer, got ${String(clip.duration)}`
    );
  }

  const unit = resolveGridUnit(ppq, grid, collector, `${path}.duration`);
  if (unit !== null) {
    if (isInteger(clip.duration) && clip.duration % unit !== 0) {
      collector.add(
        "NOT_GRID_ALIGNED",
        `${path}.duration`,
        `clip duration ${clip.duration} is not a multiple of grid unit ${unit} ticks`
      );
    }
    if (
      requireStartAligned &&
      isInteger(clip.start) &&
      clip.start % unit !== 0
    ) {
      collector.add(
        "NOT_GRID_ALIGNED",
        `${path}.start`,
        `clip start ${clip.start} is not aligned to grid unit ${unit} ticks`
      );
    }
  }

  if (clip.color !== undefined && typeof clip.color !== "string") {
    collector.add("INVALID_TYPE", `${path}.color`, "clip color must be a string");
  }

  if (!Array.isArray(clip.notes)) {
    collector.add("INVALID_TYPE", `${path}.notes`, "clip notes must be an array");
    return collector.result();
  }

  const seenNoteIds = new Set<string>();
  const clipDuration =
    isInteger(clip.duration) && clip.duration > 0 ? clip.duration : undefined;

  clip.notes.forEach((note, index) => {
    const notePath = `${path}.notes[${index}]`;
    if (
      isRecord(note) &&
      isNonEmptyString(note.id)
    ) {
      if (seenNoteIds.has(note.id)) {
        collector.add(
          "DUPLICATE_ID",
          `${notePath}.id`,
          `duplicate note id "${note.id}" inside clip`
        );
      }
      seenNoteIds.add(note.id);
    }
    const result = validateNote(note, {
      ppq,
      grid,
      requireStartAligned,
      clipDuration,
      path: notePath
    });
    collector.errors.push(...result.errors);
  });

  // Hand-drawn strokes are a rendering hint (v2.5): notes stay the truth, but a
  // malformed stroke would still desync the board, so it is validated here.
  if (clip.strokes !== undefined) {
    if (!Array.isArray(clip.strokes)) {
      collector.add(
        "INVALID_TYPE",
        `${path}.strokes`,
        "clip strokes must be an array"
      );
    } else {
      if (clip.strokes.length > MAX_CLIP_STROKES) {
        collector.add(
          "INVALID_STROKE",
          `${path}.strokes`,
          `clip has more than ${MAX_CLIP_STROKES} strokes`
        );
      }
      const seenStrokeIds = new Set<string>();
      clip.strokes.forEach((stroke, index) => {
        const strokePath = `${path}.strokes[${index}]`;
        if (!isRecord(stroke)) {
          collector.add("INVALID_TYPE", strokePath, "stroke must be an object");
          return;
        }
        if (!isNonEmptyString(stroke.id)) {
          collector.add(
            "INVALID_ID",
            `${strokePath}.id`,
            "stroke id must be a non-empty string"
          );
        } else if (seenStrokeIds.has(stroke.id)) {
          collector.add(
            "DUPLICATE_ID",
            `${strokePath}.id`,
            `duplicate stroke id "${stroke.id}" inside clip`
          );
        } else {
          seenStrokeIds.add(stroke.id);
        }
        if (
          stroke.tool !== "free" &&
          stroke.tool !== "line" &&
          stroke.tool !== "steps" &&
          stroke.tool !== "dots"
        ) {
          collector.add(
            "INVALID_STROKE",
            `${strokePath}.tool`,
            "stroke tool must be free, line, steps or dots"
          );
        }
        if (!Array.isArray(stroke.points) || stroke.points.length === 0) {
          collector.add(
            "INVALID_STROKE",
            `${strokePath}.points`,
            "stroke needs at least one point"
          );
          return;
        }
        if (stroke.points.length > MAX_STROKE_POINTS) {
          collector.add(
            "INVALID_STROKE",
            `${strokePath}.points`,
            `stroke has more than ${MAX_STROKE_POINTS} points`
          );
        }
        stroke.points.forEach((point, pointIndex) => {
          const pointPath = `${strokePath}.points[${pointIndex}]`;
          if (!isRecord(point)) {
            collector.add(
              "INVALID_TYPE",
              pointPath,
              "stroke point must be an object"
            );
            return;
          }
          if (
            !isFiniteNumber(point.tick) ||
            point.tick < 0 ||
            (clipDuration !== undefined && point.tick > clipDuration)
          ) {
            collector.add(
              "INVALID_STROKE",
              `${pointPath}.tick`,
              "stroke tick must be inside the clip"
            );
          }
          if (
            !isFiniteNumber(point.pitch) ||
            point.pitch < 0 ||
            point.pitch > 127
          ) {
            collector.add(
              "OUT_OF_RANGE",
              `${pointPath}.pitch`,
              "stroke pitch must be in [0, 127]"
            );
          }
        });
      });
    }
  }

  return collector.result();
}

export function validateTrackContent(
  content: TrackContent,
  options: ContentValidationOptions = {}
): ValidationResult {
  const collector = new Collector();
  const path = options.path ?? "content";
  const ppq = options.ppq ?? PPQ;
  const grid = options.grid ?? 16;
  const requireStartAligned = options.requireStartAligned ?? true;

  if (!isRecord(content)) {
    collector.add("INVALID_TYPE", path, "content must be an object");
    return collector.result();
  }
  if (!Array.isArray(content.clips)) {
    collector.add("INVALID_TYPE", `${path}.clips`, "clips must be an array");
    return collector.result();
  }

  const seenClipIds = new Set<string>();
  const seenNoteIds = new Set<string>();

  content.clips.forEach((clip, index) => {
    const clipPath = `${path}.clips[${index}]`;
    if (isRecord(clip) && isNonEmptyString(clip.id)) {
      if (seenClipIds.has(clip.id)) {
        collector.add(
          "DUPLICATE_ID",
          `${clipPath}.id`,
          `duplicate clip id "${clip.id}"`
        );
      }
      seenClipIds.add(clip.id);

      if (Array.isArray(clip.notes)) {
        for (const note of clip.notes) {
          if (isRecord(note) && isNonEmptyString(note.id)) {
            if (seenNoteIds.has(note.id)) {
              collector.add(
                "DUPLICATE_ID",
                `${clipPath}.notes`,
                `duplicate note id "${note.id}" across clips`
              );
            }
            seenNoteIds.add(note.id);
          }
        }
      }
    }
    const result = validateClip(clip, {
      ppq,
      grid,
      requireStartAligned,
      path: clipPath
    });
    collector.errors.push(...result.errors);
  });

  return collector.result();
}

export function validateTrack(
  track: Track,
  options: TrackValidationOptions = {}
): ValidationResult {
  const collector = new Collector();
  const path = options.path ?? "track";
  const ppq = options.ppq ?? PPQ;
  const grid = options.grid ?? 16;

  if (!isRecord(track)) {
    collector.add("INVALID_TYPE", path, "track must be an object");
    return collector.result();
  }

  if (!isNonEmptyString(track.id)) {
    collector.add("INVALID_ID", `${path}.id`, "track id must be a non-empty string");
  }
  if (!isNonEmptyString(track.name)) {
    collector.add("INVALID_NAME", `${path}.name`, "track name must not be empty");
  }
  if (!isNonEmptyString(track.ownerId)) {
    collector.add(
      "INVALID_ID",
      `${path}.ownerId`,
      "track ownerId must be a non-empty string"
    );
  }
  if (!isInteger(track.revision) || track.revision < 0) {
    collector.add(
      "INVALID_REVISION",
      `${path}.revision`,
      `revision must be a non-negative integer, got ${String(track.revision)}`
    );
  }
  if (track.committedAt !== null && (!isFiniteNumber(track.committedAt) || track.committedAt < 0)) {
    collector.add(
      "INVALID_TIMESTAMP",
      `${path}.committedAt`,
      "committedAt must be null or a non-negative number"
    );
  }
  if (track.committedBy !== null && !isNonEmptyString(track.committedBy)) {
    collector.add(
      "INVALID_ID",
      `${path}.committedBy`,
      "committedBy must be null or a non-empty string"
    );
  }
  if (
    isInteger(track.revision) &&
    track.revision === 0 &&
    (track.committedAt !== null || track.committedBy !== null)
  ) {
    collector.add(
      "INVALID_REVISION",
      path,
      "revision 0 means never committed; committedAt/committedBy must be null"
    );
  }
  if (
    isInteger(track.revision) &&
    track.revision > 0 &&
    track.committedAt === null
  ) {
    collector.add(
      "INVALID_REVISION",
      `${path}.committedAt`,
      "committed tracks must have a committedAt timestamp"
    );
  }

  if (!isRecord(track.instrument)) {
    collector.add("INVALID_INSTRUMENT", `${path}.instrument`, "instrument must be an object");
  } else {
    if (track.instrument.kind !== "synth" && track.instrument.kind !== "sampler") {
      collector.add(
        "INVALID_INSTRUMENT",
        `${path}.instrument.kind`,
        `instrument kind must be "synth" or "sampler"`
      );
    }
    if (!isNonEmptyString(track.instrument.preset)) {
      collector.add(
        "INVALID_INSTRUMENT",
        `${path}.instrument.preset`,
        "instrument preset must be a non-empty string"
      );
    }
  }

  if (!isRecord(track.mixer)) {
    collector.add("INVALID_MIXER", `${path}.mixer`, "mixer must be an object");
  } else {
    if (!isFiniteNumber(track.mixer.volume) || track.mixer.volume < 0 || track.mixer.volume > 1) {
      collector.add(
        "INVALID_MIXER",
        `${path}.mixer.volume`,
        "mixer volume must be in [0, 1]"
      );
    }
    if (!isFiniteNumber(track.mixer.pan) || track.mixer.pan < -1 || track.mixer.pan > 1) {
      collector.add(
        "INVALID_MIXER",
        `${path}.mixer.pan`,
        "mixer pan must be in [-1, 1]"
      );
    }
    if (typeof track.mixer.muted !== "boolean") {
      collector.add("INVALID_MIXER", `${path}.mixer.muted`, "muted must be a boolean");
    }
    if (typeof track.mixer.soloed !== "boolean") {
      collector.add("INVALID_MIXER", `${path}.mixer.soloed`, "soloed must be a boolean");
    }
  }

  validateEffects(track.effects, `${path}.effects`, collector);

  if (!isRecord(track.content)) {
    collector.add("INVALID_TYPE", `${path}.content`, "content must be an object");
  } else {
    const result = validateTrackContent(track.content, {
      ppq,
      grid,
      requireStartAligned: options.requireStartAligned,
      path: `${path}.content`
    });
    collector.errors.push(...result.errors);
  }

  return collector.result();
}

export function validateTrackDraft(
  draft: TrackDraft,
  options: ContentValidationOptions = {}
): ValidationResult {
  const collector = new Collector();
  const path = options.path ?? "draft";

  if (!isRecord(draft)) {
    collector.add("INVALID_TYPE", path, "draft must be an object");
    return collector.result();
  }
  if (!isNonEmptyString(draft.trackId)) {
    collector.add("INVALID_ID", `${path}.trackId`, "trackId must be a non-empty string");
  }
  if (!isNonEmptyString(draft.ownerId)) {
    collector.add("INVALID_ID", `${path}.ownerId`, "ownerId must be a non-empty string");
  }
  if (!isInteger(draft.baseRevision) || draft.baseRevision < 0) {
    collector.add(
      "INVALID_REVISION",
      `${path}.baseRevision`,
      "baseRevision must be a non-negative integer"
    );
  }
  if (!isFiniteNumber(draft.updatedAt) || draft.updatedAt < 0) {
    collector.add(
      "INVALID_TIMESTAMP",
      `${path}.updatedAt`,
      "updatedAt must be a non-negative number"
    );
  }
  if (!isRecord(draft.content)) {
    collector.add("INVALID_TYPE", `${path}.content`, "content must be an object");
  } else {
    const result = validateTrackContent(draft.content, {
      ...options,
      path: `${path}.content`
    });
    collector.errors.push(...result.errors);
  }

  return collector.result();
}

export function validateProject(project: Project): ValidationResult {
  const collector = new Collector();
  const path = "project";

  if (!isRecord(project)) {
    collector.add("INVALID_TYPE", path, "project must be an object");
    return collector.result();
  }

  if (project.schemaVersion !== SCHEMA_VERSION) {
    collector.add(
      "INVALID_SCHEMA",
      `${path}.schemaVersion`,
      `expected schema version ${SCHEMA_VERSION}, got ${String(project.schemaVersion)}`
    );
  }
  if (!isNonEmptyString(project.id)) {
    collector.add("INVALID_ID", `${path}.id`, "project id must be a non-empty string");
  }
  if (!isNonEmptyString(project.name)) {
    collector.add("INVALID_NAME", `${path}.name`, "project name must not be empty");
  }
  if (!isFiniteNumber(project.bpm) || project.bpm <= 0 || project.bpm > 999) {
    collector.add(
      "OUT_OF_RANGE",
      `${path}.bpm`,
      `bpm must be in (0, 999], got ${String(project.bpm)}`
    );
  }
  if (!isTimeSignature(project.timeSignature)) {
    collector.add(
      "INVALID_TIME_SIGNATURE",
      `${path}.timeSignature`,
      "timeSignature must have numerator 1-32 and denominator 1/2/4/8/16/32"
    );
  }
  if (!isGridDivision(project.grid)) {
    collector.add(
      "INVALID_GRID",
      `${path}.grid`,
      "grid must be one of 1, 2, 4, 8, 16, 32"
    );
  }
  if (project.key !== undefined && !isMusicalKey(project.key)) {
    collector.add(
      "INVALID_KEY",
      `${path}.key`,
      "key must be { root: 0-11, mode: major|minor|pentatonic|blues }"
    );
  }
  if (project.rhythm !== undefined && !isProjectRhythm(project.rhythm)) {
    collector.add(
      "INVALID_RHYTHM",
      `${path}.rhythm`,
      "rhythm must be { style: none|pop|hiphop|rock|house|lofi|reggaeton|trap|bhangra, busy: boolean, fills: boolean, swing: 0..0.6 }"
    );
  }
  if (project.loopBars !== undefined && !isLoopBars(project.loopBars)) {
    collector.add(
      "INVALID_LOOP_BARS",
      `${path}.loopBars`,
      "loopBars must be 4 or 8 when present"
    );
  }

  const ppqValid = isInteger(project.ppq) && project.ppq > 0;
  if (!ppqValid) {
    collector.add(
      "INVALID_PPQ",
      `${path}.ppq`,
      `ppq must be a positive integer, got ${String(project.ppq)}`
    );
  }

  const gridValid = isGridDivision(project.grid);
  const unit =
    ppqValid && gridValid
      ? resolveGridUnit(project.ppq, project.grid, collector, `${path}.grid`)
      : null;

  if (!isFiniteNumber(project.createdAt) || project.createdAt < 0) {
    collector.add(
      "INVALID_TIMESTAMP",
      `${path}.createdAt`,
      "createdAt must be a non-negative number"
    );
  }
  if (!isFiniteNumber(project.updatedAt) || project.updatedAt < 0) {
    collector.add(
      "INVALID_TIMESTAMP",
      `${path}.updatedAt`,
      "updatedAt must be a non-negative number"
    );
  }

  if (!Array.isArray(project.tracks)) {
    collector.add("INVALID_TYPE", `${path}.tracks`, "tracks must be an array");
    return collector.result();
  }

  const seenTrackIds = new Set<string>();
  project.tracks.forEach((track, index) => {
    const trackPath = `${path}.tracks[${index}]`;
    if (isRecord(track) && isNonEmptyString(track.id)) {
      if (seenTrackIds.has(track.id)) {
        collector.add(
          "DUPLICATE_ID",
          `${trackPath}.id`,
          `duplicate track id "${track.id}"`
        );
      }
      seenTrackIds.add(track.id);
    }
    if (unit !== null && gridValid) {
      const result = validateTrack(track, {
        ppq: project.ppq,
        grid: project.grid,
        path: trackPath
      });
      collector.errors.push(...result.errors);
    }
  });

  return collector.result();
}

export function validatePlaybackSnapshot(
  snapshot: PlaybackSnapshot
): ValidationResult {
  const collector = new Collector();
  const path = "snapshot";

  if (!isRecord(snapshot)) {
    collector.add("INVALID_TYPE", path, "snapshot must be an object");
    return collector.result();
  }

  if (snapshot.schemaVersion !== SCHEMA_VERSION) {
    collector.add(
      "INVALID_SCHEMA",
      `${path}.schemaVersion`,
      `expected schema version ${SCHEMA_VERSION}, got ${String(snapshot.schemaVersion)}`
    );
  }
  if (!isNonEmptyString(snapshot.id)) {
    collector.add("INVALID_ID", `${path}.id`, "snapshot id must be a non-empty string");
  }
  if (!isNonEmptyString(snapshot.projectId)) {
    collector.add("INVALID_ID", `${path}.projectId`, "projectId must be a non-empty string");
  }
  if (!isNonEmptyString(snapshot.requestedBy)) {
    collector.add("INVALID_ID", `${path}.requestedBy`, "requestedBy must be a non-empty string");
  }
  if (!isFiniteNumber(snapshot.createdAt) || snapshot.createdAt < 0) {
    collector.add("INVALID_TIMESTAMP", `${path}.createdAt`, "createdAt must be a non-negative number");
  }
  if (!isInteger(snapshot.startTick) || snapshot.startTick < 0) {
    collector.add("OUT_OF_RANGE", `${path}.startTick`, "startTick must be a non-negative integer");
  }
  if (!isFiniteNumber(snapshot.bpm) || snapshot.bpm <= 0 || snapshot.bpm > 999) {
    collector.add("OUT_OF_RANGE", `${path}.bpm`, "bpm must be in (0, 999]");
  }
  if (!isTimeSignature(snapshot.timeSignature)) {
    collector.add("INVALID_TIME_SIGNATURE", `${path}.timeSignature`, "invalid time signature");
  }
  if (!isGridDivision(snapshot.grid)) {
    collector.add("INVALID_GRID", `${path}.grid`, "invalid grid division");
  }
  if (snapshot.rhythm !== undefined && !isProjectRhythm(snapshot.rhythm)) {
    collector.add(
      "INVALID_RHYTHM",
      `${path}.rhythm`,
      "rhythm must be { style, busy, fills, swing 0..0.6 }"
    );
  }
  if (snapshot.loopBars !== undefined && !isLoopBars(snapshot.loopBars)) {
    collector.add("INVALID_LOOP_BARS", `${path}.loopBars`, "loopBars must be 4 or 8 when present");
  }

  const ppqValid = isInteger(snapshot.ppq) && snapshot.ppq > 0;
  if (!ppqValid) {
    collector.add("INVALID_PPQ", `${path}.ppq`, "ppq must be a positive integer");
  }
  const gridValid = isGridDivision(snapshot.grid);
  const unit =
    ppqValid && gridValid
      ? resolveGridUnit(snapshot.ppq, snapshot.grid, collector, `${path}.grid`)
      : null;

  if (!Array.isArray(snapshot.tracks)) {
    collector.add("INVALID_TYPE", `${path}.tracks`, "tracks must be an array");
    return collector.result();
  }

  const seenTrackIds = new Set<string>();
  snapshot.tracks.forEach((track, index) => {
    const trackPath = `${path}.tracks[${index}]`;
    if (!isRecord(track)) {
      collector.add("INVALID_TYPE", trackPath, "snapshot track must be an object");
      return;
    }
    if (!isNonEmptyString(track.trackId)) {
      collector.add("INVALID_ID", `${trackPath}.trackId`, "trackId must be a non-empty string");
    } else {
      if (seenTrackIds.has(track.trackId)) {
        collector.add("DUPLICATE_ID", `${trackPath}.trackId`, `duplicate trackId "${track.trackId}"`);
      }
      seenTrackIds.add(track.trackId);
    }
    if (!isInteger(track.revision) || track.revision <= 0) {
      collector.add(
        "INVALID_REVISION",
        `${trackPath}.revision`,
        "snapshot tracks must reference a committed revision (> 0)"
      );
    }
    if (!isNonEmptyString(track.name)) {
      collector.add("INVALID_NAME", `${trackPath}.name`, "track name must not be empty");
    }
    if (!isRecord(track.instrument)) {
      collector.add("INVALID_INSTRUMENT", `${trackPath}.instrument`, "instrument must be an object");
    } else {
      if (track.instrument.kind !== "synth" && track.instrument.kind !== "sampler") {
        collector.add(
          "INVALID_INSTRUMENT",
          `${trackPath}.instrument.kind`,
          `instrument kind must be "synth" or "sampler"`
        );
      }
      if (!isNonEmptyString(track.instrument.preset)) {
        collector.add(
          "INVALID_INSTRUMENT",
          `${trackPath}.instrument.preset`,
          "instrument preset must be a non-empty string"
        );
      }
    }
    if (!isRecord(track.mixer)) {
      collector.add("INVALID_MIXER", `${trackPath}.mixer`, "mixer must be an object");
    } else {
      if (!isFiniteNumber(track.mixer.volume) || track.mixer.volume < 0 || track.mixer.volume > 1) {
        collector.add("INVALID_MIXER", `${trackPath}.mixer.volume`, "mixer volume must be in [0, 1]");
      }
      if (!isFiniteNumber(track.mixer.pan) || track.mixer.pan < -1 || track.mixer.pan > 1) {
        collector.add("INVALID_MIXER", `${trackPath}.mixer.pan`, "mixer pan must be in [-1, 1]");
      }
      if (typeof track.mixer.muted !== "boolean") {
        collector.add("INVALID_MIXER", `${trackPath}.mixer.muted`, "muted must be a boolean");
      }
      if (typeof track.mixer.soloed !== "boolean") {
        collector.add("INVALID_MIXER", `${trackPath}.mixer.soloed`, "soloed must be a boolean");
      }
    }
    validateEffects(track.effects, `${trackPath}.effects`, collector);
    if (unit !== null && gridValid) {
      const result = validateTrackContent(track.content, {
        ppq: snapshot.ppq,
        grid: snapshot.grid,
        path: `${trackPath}.content`
      });
      collector.errors.push(...result.errors);
    }
  });

  return collector.result();
}
