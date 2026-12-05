import type { TileCoordinate } from '@plantboy/contracts';
import type { PresentationReadModel } from '@plantboy/renderer';
import { CONTENT_TUNING, CONTENT_CATALOG } from '@plantboy/content';

/** Care never spends seeds or uproots healthy plants. Holding it is safe around a full bed. */
export function careTarget(model: PresentationReadModel): TileCoordinate | undefined {
  if (model.focusedPlot?.channel !== undefined) return undefined;
  const actor = model.entities.find(entity => entity.kind === 'actor' && String(entity.id) === `actor-${model.localPlayerId}`);
  if (actor === undefined) return undefined;
  const player = model.players?.find(candidate => candidate.id === model.localPlayerId);
  const distance = (x: number, y: number): number => Math.max(Math.abs(x - actor.anchor.x), Math.abs(y - actor.anchor.y));
  const candidates: { target: TileCoordinate; score: number }[] = [];
  for (const entity of model.entities) {
    const id = String(entity.id);
    const target = { x: Math.round(entity.anchor.x), y: Math.round(entity.anchor.y) };
    const near = distance(target.x, target.y);
    let priority = 0;
    if (id.startsWith('well-') && player?.canCharges === 0) priority = 150;
    if (near > 3 && priority === 0) continue;
    if (entity.kind === 'plant') {
      const condition = entity.stateToken?.split('-')[0];
      if (condition === 'wilting' && (player?.canCharges ?? 0) > 0) priority = 120;
      if (condition === 'mature') priority = 100;
      if (condition === 'thirsty' && (player?.canCharges ?? 0) > 0) priority = 80;
      if (condition === 'withered') priority = 60;
    }
    if (id.startsWith('plant-aphids-') || id.startsWith('plant-peck-') || id.startsWith('weed-') || id.startsWith('molehill-')) priority = 110;
    if (id.startsWith('rot-')) priority = 70;
    if (priority > 0) candidates.push({ target, score: priority - near * 5 });
  }
  candidates.sort((a,b) => b.score-a.score || a.target.y-b.target.y || a.target.x-b.target.x);
  return candidates[0]?.target;
}

export function seedPrice(model: PresentationReadModel, id: string): number {
  const base = CONTENT_CATALOG.plants.find(plant => plant.id === id)?.seedCost ?? 0;
  return Math.round(base * (model.players?.some(player => player.cards.includes('thrifty_pockets')) ? CONTENT_TUNING.economy.thriftyPocketsBps / 10000 : 1));
}

export function devicePrice(model: PresentationReadModel, id: string): number {
  const base = CONTENT_CATALOG.devices.find(device => device.id === id)?.baseCost ?? 0;
  const copies = model.teamDevices?.filter(device => device.contentId === id).length ?? 0;
  return Math.round(base * (CONTENT_TUNING.economy.deviceCopyGrowthNumerator / CONTENT_TUNING.economy.deviceCopyGrowthDenominator) ** copies);
}

export function screenMovement(vector: { readonly x: number; readonly y: number }): { x: number; y: number } {
  return { x: Math.max(-1, Math.min(1, vector.x + vector.y)), y: Math.max(-1, Math.min(1, vector.y - vector.x)) };
}

export function expansionPrice(group: NonNullable<PresentationReadModel['expansions']>[number]): number {
  const tuning = CONTENT_TUNING.economy;
  const discount = group.biomeId === 'sunscorch' ? CONTENT_TUNING.effects.sunscorchExpansionBps / 10000 : 1;
  return Math.round(tuning.expansionBaseCost * (tuning.expansionGrowthNumerator / tuning.expansionGrowthDenominator) ** group.purchaseIndex * discount);
}
