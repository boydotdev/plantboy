import { projectWorld, unprojectGround, type ScreenPosition, type WorldPosition } from "./projection.js";

export const WORLD_ZOOMS = [2, 3, 4] as const;
export type WorldZoom = (typeof WORLD_ZOOMS)[number];

export interface ViewportSize {
  readonly width: number;
  readonly height: number;
}

export interface CameraBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

export interface CameraState {
  readonly position: WorldPosition;
  readonly zoom: WorldZoom;
}

export interface CameraTarget {
  readonly position: WorldPosition;
}

export interface CameraConfig {
  readonly leashX: number;
  readonly leashY: number;
  readonly followSharpness: number;
}

export const CAMERA_DEFAULTS: CameraConfig = {
  leashX: 2,
  leashY: 2,
  followSharpness: 12
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function normalizeWorldZoom(value: number): WorldZoom {
  let nearest: WorldZoom = WORLD_ZOOMS[0];
  let distance = Math.abs(value - nearest);
  for (const candidate of WORLD_ZOOMS.slice(1)) {
    const nextDistance = Math.abs(value - candidate);
    if (nextDistance < distance) {
      nearest = candidate;
      distance = nextDistance;
    }
  }
  return nearest;
}

export function clampCameraPosition(position: WorldPosition, bounds?: CameraBounds): WorldPosition {
  if (bounds === undefined) {
    return position;
  }
  return {
    x: clamp(position.x, bounds.minX, bounds.maxX),
    y: clamp(position.y, bounds.minY, bounds.maxY),
    elevation: position.elevation ?? 0
  };
}

function lerp(current: number, target: number, amount: number): number {
  return current + (target - current) * amount;
}

export function cameraWorldToScreen(
  world: WorldPosition,
  camera: CameraState,
  viewport: ViewportSize
): ScreenPosition {
  const worldScreen = projectWorld(world);
  const cameraScreen = projectWorld(camera.position);
  return {
    x: viewport.width / 2 + (worldScreen.x - cameraScreen.x) * camera.zoom,
    y: viewport.height / 2 + (worldScreen.y - cameraScreen.y) * camera.zoom
  };
}

export function cameraScreenToWorld(
  screen: ScreenPosition,
  camera: CameraState,
  viewport: ViewportSize,
  elevation = 0
): WorldPosition {
  const cameraScreen = projectWorld(camera.position);
  return unprojectGround(
    {
      x: cameraScreen.x + (screen.x - viewport.width / 2) / camera.zoom,
      y: cameraScreen.y + (screen.y - viewport.height / 2) / camera.zoom
    },
    elevation
  );
}

export function visibleTileBounds(
  camera: CameraState,
  viewport: ViewportSize,
  margin = 1
): CameraBounds {
  const corners = [
    cameraScreenToWorld({ x: 0, y: 0 }, camera, viewport),
    cameraScreenToWorld({ x: viewport.width, y: 0 }, camera, viewport),
    cameraScreenToWorld({ x: 0, y: viewport.height }, camera, viewport),
    cameraScreenToWorld({ x: viewport.width, y: viewport.height }, camera, viewport)
  ];
  return {
    minX: Math.floor(Math.min(...corners.map((corner) => corner.x))) - margin,
    maxX: Math.ceil(Math.max(...corners.map((corner) => corner.x))) + margin,
    minY: Math.floor(Math.min(...corners.map((corner) => corner.y))) - margin,
    maxY: Math.ceil(Math.max(...corners.map((corner) => corner.y))) + margin
  };
}

export class CameraController {
  #state: CameraState;
  #config: CameraConfig;
  #bounds: CameraBounds | undefined;

  constructor(
    initial: CameraState = { position: { x: 0, y: 0, elevation: 0 }, zoom: 3 },
    config: Partial<CameraConfig> = {},
    bounds?: CameraBounds
  ) {
    this.#state = initial;
    this.#config = { ...CAMERA_DEFAULTS, ...config };
    this.#bounds = bounds;
  }

  get state(): CameraState {
    return this.#state;
  }

  setBounds(bounds: CameraBounds | undefined): void {
    this.#bounds = bounds;
    this.#state = {
      ...this.#state,
      position: clampCameraPosition(this.#state.position, bounds)
    };
  }

  setZoom(zoom: number): CameraState {
    this.#state = { ...this.#state, zoom: normalizeWorldZoom(zoom) };
    return this.#state;
  }

  cycleZoom(direction: -1 | 1): CameraState {
    const index = WORLD_ZOOMS.indexOf(this.#state.zoom);
    const next = clamp(index + direction, 0, WORLD_ZOOMS.length - 1);
    return this.setZoom(WORLD_ZOOMS[next] ?? this.#state.zoom);
  }

  update(target: CameraTarget, deltaSeconds: number): CameraState {
    const current = this.#state.position;
    const desiredX = Math.abs(target.position.x - current.x) > this.#config.leashX
      ? target.position.x - Math.sign(target.position.x - current.x) * this.#config.leashX
      : current.x;
    const desiredY = Math.abs(target.position.y - current.y) > this.#config.leashY
      ? target.position.y - Math.sign(target.position.y - current.y) * this.#config.leashY
      : current.y;
    const amount = 1 - Math.exp(-this.#config.followSharpness * Math.max(deltaSeconds, 0));
    const next = clampCameraPosition(
      {
        x: lerp(current.x, desiredX, amount),
        y: lerp(current.y, desiredY, amount),
        elevation: lerp(current.elevation ?? 0, target.position.elevation ?? 0, amount)
      },
      this.#bounds
    );
    this.#state = { ...this.#state, position: next };
    return this.#state;
  }
}
