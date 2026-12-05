import { projectWorld, type WorldPosition } from "./projection.js";

export type RenderLayerName =
  | "ground"
  | "plot-overlay"
  | "ground-decal"
  | "anchored"
  | "above-object"
  | "dom";

export type RenderLayer = 1 | 2 | 3 | 4 | 5 | 6;

export const RENDER_LAYERS: Readonly<Record<RenderLayerName, RenderLayer>> = {
  ground: 1,
  "plot-overlay": 2,
  "ground-decal": 3,
  anchored: 4,
  "above-object": 5,
  dom: 6
};

export interface DepthEntity {
  /** Simulation-facing callers use entityId; presentation-facing callers use id. */
  readonly entityId?: string | number;
  readonly id?: string | number;
  readonly layer: RenderLayer;
  readonly anchor: WorldPosition;
  /** Front-most ground anchor for a multi-tile visual; collision remains elsewhere. */
  readonly sortAnchor?: WorldPosition;
  /** A small tie-breaker only. It must never outrank screen Y. */
  readonly typeBias?: number;
}

export interface DepthKey {
  readonly anchorScreenY: number;
  readonly elevationBand: number;
  readonly anchorScreenX: number;
  readonly typeBias: number;
  readonly entityId: string | number;
}

function compareEntityIds(left: string | number, right: string | number): number {
  if (typeof left === "number" && typeof right === "number") {
    return left - right;
  }
  return String(left).localeCompare(String(right), "en", { numeric: true });
}

function depthEntityId(entity: DepthEntity): string | number {
  return entity.entityId ?? entity.id ?? "";
}

/**
 * Stable layer-4 sort contract. Anchors, not texture bounds, decide depth, so tall plants and
 * 2×2 structures remain visually stable while their art overlaps neighbors.
 */
export function depthKey(entity: DepthEntity): DepthKey {
  const anchor = entity.sortAnchor ?? entity.anchor;
  const projected = projectWorld(anchor);
  return {
    anchorScreenY: projected.y,
    elevationBand: Math.floor(anchor.elevation ?? 0),
    anchorScreenX: projected.x,
    typeBias: entity.typeBias ?? 0,
    entityId: depthEntityId(entity)
  };
}

export function compareDepth(left: DepthEntity, right: DepthEntity): number {
  return compareDepthAtAnchors(left, left.sortAnchor ?? left.anchor, right, right.sortAnchor ?? right.anchor);
}

/** Allocation-free comparator variant for renderers that cache their frame-derived sort anchors. */
export function compareDepthAtAnchors(
  left: DepthEntity,
  leftAnchor: WorldPosition,
  right: DepthEntity,
  rightAnchor: WorldPosition
): number {
  if (left.layer !== right.layer) {
    return left.layer - right.layer;
  }
  const leftElevation = leftAnchor.elevation ?? 0;
  const rightElevation = rightAnchor.elevation ?? 0;
  // Inline the fixed 2:1 projection so Array#sort does not create a pair of depth-key objects
  // for every comparator call in a crowded mobile scene.
  const leftScreenY = (leftAnchor.x + leftAnchor.y) * 8 - leftElevation * 8;
  const rightScreenY = (rightAnchor.x + rightAnchor.y) * 8 - rightElevation * 8;
  const leftScreenX = (leftAnchor.x - leftAnchor.y) * 16;
  const rightScreenX = (rightAnchor.x - rightAnchor.y) * 16;
  return (
    leftScreenY - rightScreenY ||
    Math.floor(leftElevation) - Math.floor(rightElevation) ||
    leftScreenX - rightScreenX ||
    (left.typeBias ?? 0) - (right.typeBias ?? 0) ||
    compareEntityIds(depthEntityId(left), depthEntityId(right))
  );
}

export function stableDepthSort<Entity extends DepthEntity>(entities: readonly Entity[]): Entity[] {
  return entities
    .map((entity, index) => ({ entity, index }))
    .sort((left, right) => compareDepth(left.entity, right.entity) || left.index - right.index)
    .map(({ entity }) => entity);
}

/**
 * Render loops own their candidate buffer, so sorting it in place avoids allocating an
 * intermediate decorated array every animation frame. Modern ECMAScript requires Array#sort
 * to be stable; compareDepth's entity-id tie breaker still makes the order deterministic.
 */
export function stableDepthSortInPlace<Entity extends DepthEntity>(entities: Entity[]): Entity[] {
  return entities.sort(compareDepth);
}
