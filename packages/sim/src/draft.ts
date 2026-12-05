import { CONTENT_CATALOG, CONTENT_TUNING, availablePlants, cardDefinition } from "@plantboy/content";
import type { CardContentId } from "@plantboy/contracts";
import type { CardDefinition, CardRarity, ContentTag } from "@plantboy/content";
import { drawInteger, randomStreamByLabel } from "./random.js";
import type { DraftDrawContext, DraftPlayerOffer, DraftRarityWeights, RunPlayer, RunState } from "./model.js";
import { addFact, emitEvent, emitTelemetry, hasTeamCard } from "./state.js";

const RARITY_ORDER: readonly CardRarity[] = ["common", "rare", "epic", "legendary"];

function rarityIndex(rarity: CardRarity): number {
  const index = RARITY_ORDER.indexOf(rarity);
  if (index < 0) {
    throw new RangeError(`Unknown draft rarity ${rarity}`);
  }
  return index;
}

export function draftRarityWeights(generation: number): DraftRarityWeights {
  const offset = Math.max(0, generation - 1);
  return {
    common: Math.max(0, (CONTENT_TUNING.draft.commonWeight + CONTENT_TUNING.draft.commonShiftPerGeneration * offset) * 100),
    rare: Math.max(0, (CONTENT_TUNING.draft.rareWeight + CONTENT_TUNING.draft.rareShiftPerGeneration * offset) * 100),
    epic: Math.max(0, (CONTENT_TUNING.draft.epicWeight + CONTENT_TUNING.draft.epicShiftPerGeneration * offset) * 100),
    legendary: generation < CONTENT_TUNING.draft.legendaryUnlockGeneration
      ? 0
      : Math.max(0, CONTENT_TUNING.draft.legendaryWeight * 100 + CONTENT_TUNING.draft.legendaryShiftPerGenerationBps * offset)
  };
}

function playerCards(state: RunState, player: RunPlayer): CardDefinition[] {
  const availablePlantIds = new Set(availablePlants(new Set(state.unlockedContentIds)).map((plant) => plant.id));
  return CONTENT_CATALOG.cards.filter((card) => {
    if (player.cards.includes(card.id)) {
      return false;
    }
    if (card.scope === "team" && hasTeamCard(state, card.id)) {
      return false;
    }
    return card.requiresPlant === undefined || availablePlantIds.has(card.requiresPlant);
  });
}

function mostUsedTag(player: RunPlayer): ContentTag | undefined {
  const counts = new Map<ContentTag, number>();
  for (const cardId of player.cards) {
    for (const tag of cardDefinition(cardId).tags) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  if (player.handHarvestCount > 0) {
    counts.set("tend", (counts.get("tend") ?? 0) + player.handHarvestCount);
  }
  let best: ContentTag | undefined;
  let bestCount = -1;
  for (const [tag, count] of [...counts.entries()].sort(([left], [right]) => left.localeCompare(right))) {
    if (count > bestCount) {
      best = tag;
      bestCount = count;
    }
  }
  return best;
}

function pickRarity(
  state: RunState,
  player: RunPlayer,
  generation: number,
  requiredRarity: CardRarity | undefined
): CardRarity {
  const stream = randomStreamByLabel(state.streams, `draft.${player.streamId}`);
  const weights = draftRarityWeights(generation);
  const minimum = requiredRarity === undefined ? 0 : rarityIndex(requiredRarity);
  const entries = RARITY_ORDER
    .map((rarity) => ({ rarity, weight: rarityIndex(rarity) < minimum ? 0 : weights[rarity] }))
    .filter((entry) => entry.weight > 0);
  const total = entries.reduce((sum, entry) => sum + entry.weight, 0);
  if (total <= 0) {
    return requiredRarity ?? "common";
  }
  let draw = drawInteger(stream, total);
  for (const entry of entries) {
    if (draw < entry.weight) {
      return entry.rarity;
    }
    draw -= entry.weight;
  }
  return entries[entries.length - 1]?.rarity ?? "common";
}

function chooseCard(
  state: RunState,
  context: DraftDrawContext,
  excluded: ReadonlySet<CardContentId>
): CardContentId {
  const eligible = playerCards(state, context.player).filter((card) => !excluded.has(card.id));
  if (eligible.length === 0) {
    throw new Error("Draft pool exhausted before the designed run length");
  }
  const rarity = pickRarity(state, context.player, context.generation, context.requiredRarity);
  const targetRank = rarityIndex(rarity);
  const minimumRank = context.requiredRarity === undefined ? 0 : rarityIndex(context.requiredRarity);
  const validRank = eligible.filter((card) => rarityIndex(card.rarity) >= minimumRank);
  const preferredTag = context.preferredTag;
  const preferred = preferredTag === undefined ? [] : validRank.filter((card) => card.tags.includes(preferredTag));
  const relevancePool = preferred.length > 0 ? preferred : validRank.length > 0 ? validRank : eligible;
  const sameRarity = relevancePool.filter((card) => rarityIndex(card.rarity) === targetRank);
  const pool = sameRarity.length > 0 ? sameRarity : relevancePool;
  const stream = randomStreamByLabel(state.streams, `draft.${context.player.streamId}`);
  const selected = pool[drawInteger(stream, pool.length)];
  if (selected === undefined) {
    throw new Error("Non-empty draft pool selected no card");
  }
  return selected.id;
}

export function drawDraftHand(state: RunState, player: RunPlayer): readonly CardContentId[] {
  const generation = state.shared.quota.generation;
  const tag = mostUsedTag(player);
  const fullRareHand = player.rarePickPity >= CONTENT_TUNING.draft.rarePickPityDrafts;
  const guaranteedRarity: CardRarity | undefined = generation >= CONTENT_TUNING.draft.epicOfferGuaranteeGeneration
    ? "epic"
    : generation >= CONTENT_TUNING.draft.rareOfferGuaranteeGeneration
      ? "rare"
      : undefined;
  const selected = new Set<CardContentId>();
  const hand: CardContentId[] = [];
  for (let slot = 0; slot < 3; slot += 1) {
    const requiredRarity = fullRareHand
      ? (slot === 0 && guaranteedRarity === "epic" ? "epic" : "rare")
      : (slot === 0 ? guaranteedRarity : undefined);
    const cardId = chooseCard(state, {
      player,
      generation,
      ...(slot === 0 && tag !== undefined ? { preferredTag: tag } : {}),
      ...(requiredRarity === undefined ? {} : { requiredRarity })
    }, selected);
    selected.add(cardId);
    hand.push(cardId);
  }
  return hand;
}

function draftParticipant(player: RunPlayer): boolean {
  return !player.left && !player.shelved && !player.afk && player.connected;
}

export function beginDraft(state: RunState): void {
  const offers: DraftPlayerOffer[] = state.players
    // A napping, disconnected, left, or shelved gardener neither delays the draft nor receives
    // its skip economy. A later input wakes the gardener for future generations on the normal ramp.
    .filter(draftParticipant)
    .sort((left, right) => left.joinOrdinal - right.joinOrdinal)
    .map((player) => ({
      playerId: player.id,
      hand: {
        cards: drawDraftHand(state, player),
        rerollsUsed: 0,
        freeRerollsRemaining: Math.max(0, CONTENT_TUNING.draft.freeRerolls - (state.startingLoadout === "rich_kid" ? CONTENT_TUNING.draft.richKidFreeRerollPenalty : 0))
      },
      resolved: false
    }));
  state.draft = {
    generation: state.shared.quota.generation,
    endsTick: state.tick + CONTENT_TUNING.run.draftSeconds * CONTENT_TUNING.tickRateHz,
    offers
  };
  state.shared.phase = "draft";
  emitEvent(state, "draft_offered", { detail: `generation_${state.shared.quota.generation}` });
}

function offerForPlayer(state: RunState, playerId: number): DraftPlayerOffer | undefined {
  return state.draft?.offers.find((offer) => offer.playerId === playerId);
}

export function draftPick(state: RunState, player: RunPlayer, cardId: CardContentId): boolean {
  const offer = offerForPlayer(state, player.id);
  if (offer === undefined || offer.resolved || !offer.hand.cards.includes(cardId)) {
    return false;
  }
  const card = cardDefinition(cardId);
  if (player.cards.includes(cardId) || (card.scope === "team" && hasTeamCard(state, cardId))) {
    return false;
  }
  player.cards.push(cardId);
  player.cards.sort();
  offer.resolved = true;
  offer.pickedCardId = cardId;
  player.rarePickPity = card.rarity === "common" ? player.rarePickPity + 1 : 0;
  addFact(state.almanac.cardsPicked, cardId);
  emitEvent(state, "draft_resolved", { playerId: player.id, contentId: cardId, detail: "picked" });
  emitTelemetry(state, "draft", { offered: offer.hand.cards.join(","), picked: cardId, rerolled: offer.hand.rerollsUsed, skipped: 0 });
  return true;
}

export function draftReroll(state: RunState, player: RunPlayer): boolean {
  const offer = offerForPlayer(state, player.id);
  if (offer === undefined || offer.resolved) {
    return false;
  }
  if (offer.hand.freeRerollsRemaining > 0) {
    offer.hand = {
      cards: drawDraftHand(state, player),
      rerollsUsed: offer.hand.rerollsUsed + 1,
      freeRerollsRemaining: offer.hand.freeRerollsRemaining - 1
    };
    return true;
  }
  const cost = BigInt(CONTENT_TUNING.draft.rerollAmberCost);
  if (player.amber < cost) {
    return false;
  }
  player.amber -= cost;
  offer.hand = {
    cards: drawDraftHand(state, player),
    rerollsUsed: offer.hand.rerollsUsed + 1,
    freeRerollsRemaining: 0
  };
  return true;
}

export function draftSkip(state: RunState, player: RunPlayer): boolean {
  const offer = offerForPlayer(state, player.id);
  if (offer === undefined || offer.resolved) {
    return false;
  }
  player.amber += BigInt(CONTENT_TUNING.draft.skipAmber);
  player.rarePickPity += 1;
  state.shared.quota.pendingGraceBps = Math.min(
    CONTENT_TUNING.economy.quotaGraceCapBps,
    state.shared.quota.pendingGraceBps + CONTENT_TUNING.economy.quotaGracePerSkipBps
  );
  offer.resolved = true;
  emitEvent(state, "draft_resolved", { playerId: player.id, detail: "skipped" });
  emitTelemetry(state, "draft", { offered: offer.hand.cards.join(","), picked: "", rerolled: offer.hand.rerollsUsed, skipped: 1 });
  return true;
}

export function resolveExpiredDrafts(state: RunState): void {
  if (state.draft === undefined) {
    return;
  }
  for (const offer of state.draft.offers) {
    if (offer.resolved) {
      continue;
    }
    const player = state.players.find((candidate) => candidate.id === offer.playerId);
    if (player === undefined || !draftParticipant(player)) {
      offer.resolved = true;
      emitEvent(state, "draft_resolved", { playerId: offer.playerId, detail: "inactive_forfeited" });
    }
  }
  if (state.tick < state.draft.endsTick) {
    return;
  }
  for (const offer of state.draft.offers) {
    if (offer.resolved) {
      continue;
    }
    const player = state.players.find((candidate) => candidate.id === offer.playerId);
    if (player !== undefined && draftParticipant(player)) {
      draftSkip(state, player);
    }
  }
}

export function isDraftResolved(state: RunState): boolean {
  return state.draft !== undefined && state.draft.offers.every((offer) => offer.resolved);
}

export function createLateJoinCatchUpOffers(state: RunState, player: RunPlayer): readonly (readonly CardContentId[])[] {
  const offerCount = Math.min(CONTENT_TUNING.multiplayer.lateJoinCatchUpMaximum, Math.max(0, state.shared.quota.generation - 1));
  const reserved = new Set<CardContentId>();
  const offers: CardContentId[][] = [];
  for (let offerIndex = 0; offerIndex < offerCount; offerIndex += 1) {
    const hand: CardContentId[] = [];
    for (let slot = 0; slot < 3; slot += 1) {
      const pool = playerCards(state, player)
        .filter((card) => card.rarity === "common" || card.rarity === "rare")
        .filter((card) => !reserved.has(card.id));
      if (pool.length === 0) {
        break;
      }
      const stream = randomStreamByLabel(state.streams, `draft.${player.streamId}`);
      const selected = pool[drawInteger(stream, pool.length)];
      if (selected === undefined) {
        break;
      }
      reserved.add(selected.id);
      hand.push(selected.id);
    }
    if (hand.length > 0) {
      offers.push(hand);
    }
  }
  player.catchUpOffers.push(...offers);
  return offers;
}

export function pickLateJoinCatchUpCard(state: RunState, player: RunPlayer, offerIndex: number, cardId: CardContentId): boolean {
  if (!Number.isSafeInteger(offerIndex) || offerIndex < 0) {
    return false;
  }
  const hand = player.catchUpOffers[offerIndex];
  if (hand === undefined || !hand.includes(cardId) || player.cards.includes(cardId)) {
    return false;
  }
  const card = cardDefinition(cardId);
  if (card.scope === "team" && hasTeamCard(state, cardId)) {
    return false;
  }
  player.cards.push(cardId);
  player.cards.sort();
  player.catchUpOffers.splice(offerIndex, 1);
  addFact(state.almanac.cardsPicked, cardId);
  emitEvent(state, "draft_resolved", { playerId: player.id, contentId: cardId, detail: "late_join_pick" });
  return true;
}
