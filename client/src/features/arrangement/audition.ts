import { createPlaybackSnapshot } from "@iart/shared";
import type { Clip, PlaybackSnapshot, Project, Track } from "@iart/shared";
import type { ArrangementProject } from "./contracts";

/**
 * Snapshot for the editor's audition (v2.7).
 *
 * It plays the project as it would sound **now**, except the edited track
 * carries the live clip (draft notes included) and a revision above zero so the
 * snapshot builder keeps it. Keeping every other track in the snapshot also
 * keeps their audio channels warm, so the next play does not re-parse samples.
 *
 * Scope: this returns a plain `PlaybackSnapshot`; it never touches the room —
 * no `play:request`, no broadcast, no revision bump on the server.
 */
export function buildAuditionSnapshot(
  project: ArrangementProject,
  targetTrackId: string,
  clip: Clip
): PlaybackSnapshot {
  const tracks: Track[] = project.tracks.map((item) =>
    item.id === targetTrackId
      ? {
          id: item.id,
          name: item.name,
          ownerId: item.ownerId,
          instrument: item.instrument,
          mixer: item.mixer,
          effects: item.effects,
          content: { clips: [clip] },
          revision: Math.max(1, item.revision),
          committedAt: Date.now(),
          committedBy: item.ownerId
        }
      : item
  );
  const next: Project = { ...project, tracks, updatedAt: Date.now() };
  const snapshot = createPlaybackSnapshot(next, "audition");
  // Audition previews one pass of the clip; a project loop would never end.
  if (snapshot.loopBars !== undefined) {
    delete snapshot.loopBars;
  }
  return snapshot;
}
