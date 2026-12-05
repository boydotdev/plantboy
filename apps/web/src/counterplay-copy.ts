import type { PresentationReadModel } from "@plantboy/renderer";

type HazardCounterplay = NonNullable<NonNullable<PresentationReadModel["focusedPlot"]>["hazardCounterplay"]>;

/** FAB4-006: the tend card on an infested/pecked plant names the counter and the reward. */
export function counterplayHeadline(counterplay: HazardCounterplay): string {
  return counterplay.kind === "aphids" ? "Tend — squash the aphids" : "Tend — shoo the crow";
}

export function counterplayDescription(counterplay: HazardCounterplay): string {
  if (counterplay.kind === "aphids") {
    const bounty = counterplay.bloomBounty === undefined ? "a Bloom bounty" : `a +${counterplay.bloomBounty} Bloom bounty`;
    return `Squash the aphids to restart growth and claim ${bounty}; the plant is still marked hand-tended.`;
  }
  return "Shoo the crow before the peck lands. A fleeing crow may drop an Amber.";
}

/** The counter still gets taught when the authority's verb for the plot is something else (e.g. water). */
export function counterplaySuffix(counterplay: HazardCounterplay): string {
  if (counterplay.kind === "aphids") {
    const bounty = counterplay.bloomBounty === undefined ? "a Bloom bounty" : `+${counterplay.bloomBounty} Bloom`;
    return ` Aphids are on this plant — tend it to squash them for ${bounty}.`;
  }
  return " A crow is eyeing this plant — tend it to shoo the peck away.";
}
