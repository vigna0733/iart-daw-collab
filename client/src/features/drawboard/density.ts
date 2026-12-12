import type { GridDivision } from "@iart/shared";

/** Horizontal resolution, expressed as notes per beat (site convention). */
/* --------------------------------------------------------------- density */

/** Notes per beat: the board's horizontal resolution (site convention). */
export const DENSITIES = [1, 2, 4] as const;
export type Density = (typeof DENSITIES)[number];

/** Grid division that yields exactly `density` notes per beat. */
export function gridForDensity(density: Density): GridDivision {
  return (density * 4) as GridDivision;
}

/** Densities that never go finer than the project grid (validation safety). */
export function availableDensities(projectGrid: GridDivision): Density[] {
  const allowed = DENSITIES.filter((density) => density * 4 <= projectGrid);
  return allowed.length > 0 ? [...allowed] : [DENSITIES[0]];
}
