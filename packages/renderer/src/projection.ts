/** Native Plantboy geometry. All world coordinates are in logical tile units. */
export const ISO_TILE_WIDTH = 32 as const;
export const ISO_TILE_HEIGHT = 16 as const;
export const ISO_HALF_TILE_WIDTH = 16 as const;
export const ISO_HALF_TILE_HEIGHT = 8 as const;
export const ISO_ELEVATION_STEP = 8 as const;
export const FIXED_POINT_SCALE = 1024 as const;

export interface WorldPosition {
  readonly x: number;
  readonly y: number;
  readonly elevation?: number;
}

export interface FixedWorldPosition {
  readonly x: number;
  readonly y: number;
  readonly elevation?: number;
}

export interface ScreenPosition {
  readonly x: number;
  readonly y: number;
}

function assertFinite(value: number, label: string): void {
  if (!Number.isFinite(value)) {
    throw new TypeError(`${label} must be finite`);
  }
}

/**
 * The canonical 2:1 transform. Keep this function free of camera or display-scale concerns;
 * callers can therefore use it for sorting, culling, hit testing, and network fixtures alike.
 */
export function projectWorld(position: WorldPosition): ScreenPosition {
  const elevation = position.elevation ?? 0;
  assertFinite(position.x, "World x");
  assertFinite(position.y, "World y");
  assertFinite(elevation, "World elevation");

  return {
    x: (position.x - position.y) * ISO_HALF_TILE_WIDTH,
    y: (position.x + position.y) * ISO_HALF_TILE_HEIGHT - elevation * ISO_ELEVATION_STEP
  };
}

/** Project fixed-point actor coordinates without rounding away the presentation fraction. */
export function projectFixedWorld(position: FixedWorldPosition): ScreenPosition {
  return projectWorld({
    x: position.x / FIXED_POINT_SCALE,
    y: position.y / FIXED_POINT_SCALE,
    elevation: (position.elevation ?? 0) / FIXED_POINT_SCALE
  });
}

/** Inverse projection for a ground plane at the supplied elevation. */
export function unprojectGround(screen: ScreenPosition, elevation = 0): WorldPosition {
  assertFinite(screen.x, "Screen x");
  assertFinite(screen.y, "Screen y");
  assertFinite(elevation, "Ground elevation");

  const diagonalA = screen.x / ISO_HALF_TILE_WIDTH;
  const diagonalB = screen.y / ISO_HALF_TILE_HEIGHT + elevation;

  return {
    x: (diagonalA + diagonalB) / 2,
    y: (diagonalB - diagonalA) / 2,
    elevation
  };
}

/** Alias with the name used by camera and input clients. */
export function screenToWorld(screen: ScreenPosition, elevation = 0): WorldPosition {
  return unprojectGround(screen, elevation);
}

/** Convert a screen hit to the nearest logical ground tile. */
export function snapToTile(screen: ScreenPosition, elevation = 0): { readonly x: number; readonly y: number } {
  const world = unprojectGround(screen, elevation);
  return {
    x: Math.floor(world.x + 0.5),
    y: Math.floor(world.y + 0.5)
  };
}

/** Alias that makes the world-to-screen direction explicit at call sites. */
export function worldToScreen(position: WorldPosition): ScreenPosition {
  return projectWorld(position);
}
