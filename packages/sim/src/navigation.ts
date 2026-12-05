import type { TileCoordinate } from "@plantboy/contracts";
import type { RunState } from "./model.js";
import { chebyshevDistance } from "./fixed.js";

/** Bounded deterministic breadth-first routing through the island's open tiles. */
export function nextWalkStep(state: RunState, start: TileCoordinate, target: TileCoordinate, reach: number): TileCoordinate | undefined {
  const key = (tile: TileCoordinate): string => `${tile.x},${tile.y}`;
  const open = new Map(state.map.tiles.filter((tile) => !tile.locked).map((tile) => [key(tile), tile]));
  const queue: { tile: TileCoordinate; first?: TileCoordinate }[] = [{ tile: start }];
  const seen = new Set([key(start)]);
  for (let index = 0; index < queue.length; index += 1) {
    const entry = queue[index];
    if (entry === undefined) continue;
    if (chebyshevDistance(entry.tile.x, entry.tile.y, target.x, target.y) <= reach) return entry.first ?? entry.tile;
    for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
      const tile = { x: entry.tile.x + dx, y: entry.tile.y + dy };
      const id = key(tile);
      if (seen.has(id) || !open.has(id)) continue;
      seen.add(id);
      queue.push({ tile, first: entry.first ?? tile });
    }
  }
  return undefined;
}
