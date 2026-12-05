import { CONTENT_TUNING, plantDefinition } from "@plantboy/content";
import type { HazardContentId, PlantContentId } from "@plantboy/contracts";
import {
  createCanonicalSnapshot,
  createDeterministicRun,
  createPlant,
  nextEntityId,
  randomStreamByLabel,
  removePlant,
  stepRun,
  submitRunCommand,
  type HazardState,
  type RunState,
  type TileState
} from "@plantboy/sim";
import { describe, expect, it } from "vitest";
import { counterplayHeadline } from "./counterplay-copy.js";
import { presentationFromCanonicalSnapshot } from "./presentation-store.js";

function createTestRun(seed: string): RunState {
  const state = createDeterministicRun({
    mode: "solo",
    seed,
    firstRun: true,
    players: [{ playerId: 1 }]
  });
  // These existing counterplay fixtures supply their own crop and target population.
  for (const plant of [...state.plants]) removePlant(state, plant);
  return state;
}

function openPlot(state: RunState, x = 0, y = 0): TileState {
  const tile = state.map.tiles.find((candidate) => candidate.x === x && candidate.y === y);
  if (tile === undefined || tile.kind !== "plot" || tile.locked) {
    throw new Error(`Expected an open plot at ${x},${y}`);
  }
  return tile;
}

function forceAphidTelegraph(state: RunState): HazardState {
  const hazard: HazardState = {
    id: nextEntityId(state),
    contentId: "aphid_swarm" as HazardContentId,
    targetTileIds: [],
    createdGardenTick: state.gardenTick,
    startsGardenTick: state.gardenTick + 1,
    endsGardenTick: state.gardenTick + 200,
    phase: "telegraph",
    affectedPlantIds: [],
    witherCountAtStart: 0
  };
  state.hazards.push(hazard);
  return hazard;
}

describe("Aphid Swarm counterplay", () => {
  it("infests a live plant, renders its marker and tend headline, then pays the Bloom bounty", () => {
    const state = createTestRun("aphids find one living plant");
    const tile = openPlot(state);
    const plant = createPlant(state, "sproutling" as PlantContentId, tile, 1, 0n, false);
    expect(plant).toBeDefined();
    const hazard = forceAphidTelegraph(state);

    const activation = stepRun(state);

    expect(activation.events).toContainEqual(expect.objectContaining({
      kind: "hazard_started",
      entityId: hazard.id,
      contentId: "aphid_swarm"
    }));
    expect(hazard.phase).toBe("active");
    expect(hazard.affectedPlantIds).toEqual([plant?.id]);
    expect(plant?.aphids).toBeGreaterThanOrEqual(1);

    const readModel = presentationFromCanonicalSnapshot(createCanonicalSnapshot(state), 1, state.events);
    expect(readModel.entities).toContainEqual(expect.objectContaining({
      id: `plant-aphids-${plant?.id}`,
      kind: "indicator",
      frame: "haz_aphid_crawl_01",
      animation: "haz_aphid_crawl"
    }));
    expect(readModel.focusedPlot?.hazardCounterplay).toEqual(expect.objectContaining({ kind: "aphids" }));
    expect(counterplayHeadline(readModel.focusedPlot?.hazardCounterplay ?? { kind: "crow" })).toBe("Tend — squash the aphids");

    const aphidsBeforeTend = plant?.aphids ?? 0;
    const bloomBeforeTend = state.shared.bloom;
    const expectedBounty = BigInt(
      aphidsBeforeTend
      * CONTENT_TUNING.hazards.aphidBloomPerTier
      * plantDefinition(plant?.contentId ?? ("sproutling" as PlantContentId)).tier
    );
    expect(submitRunCommand(state, {
      kind: "contextual",
      commandId: "squash-aphids",
      playerId: 1,
      clientSequence: 1,
      target: { x: tile.x, y: tile.y }
    }).accepted).toBe(true);

    stepRun(state, 2);

    expect(plant?.aphids).toBe(0);
    expect(state.shared.bloom).toBe(bloomBeforeTend + expectedBounty);
    expect(state.events).toContainEqual(expect.objectContaining({
      kind: "action_completed",
      playerId: 1,
      detail: "tend"
    }));
  });

  it("resolves a zero-eligible swarm without starting it or exposing squash copy", () => {
    const state = createTestRun("empty gardens foil hungry aphids");
    const scheduleBefore = { ...randomStreamByLabel(state.streams, "hazards.schedule") };
    const targetDrawsBefore = randomStreamByLabel(state.streams, "hazards.targets").draws;
    const hazard = forceAphidTelegraph(state);

    const activation = stepRun(state);

    expect(activation.events).not.toContainEqual(expect.objectContaining({
      kind: "hazard_started",
      entityId: hazard.id
    }));
    expect(activation.events).toContainEqual(expect.objectContaining({
      kind: "hazard_resolved",
      entityId: hazard.id,
      detail: "no_eligible_plants"
    }));
    expect(state.hazards).not.toContain(hazard);
    expect(randomStreamByLabel(state.streams, "hazards.schedule")).toEqual(scheduleBefore);
    expect(randomStreamByLabel(state.streams, "hazards.targets").draws).toBe(targetDrawsBefore + 1);

    const readModel = presentationFromCanonicalSnapshot(createCanonicalSnapshot(state), 1, state.events);
    expect(readModel.hazards?.some((candidate) => candidate.contentId === "aphid_swarm")).toBe(false);
    expect(readModel.focusedPlot?.hazardCounterplay).toBeUndefined();
  });
});
