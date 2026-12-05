import { describe, expect, it } from "vitest";
import { cueForEvent } from "@plantboy/audio";
import type { RunEventKind } from "@plantboy/sim";

interface CoverageCase {
  /** Kind the shell actually plays (it remaps command_rejected → intent_rejected). */
  readonly playbackKind?: string;
  readonly detail?: string;
  /**
   * Explicitly silent kinds. Silence must be a decision recorded here, never an
   * accidental omission: this Record is keyed by RunEventKind, so adding a new sim
   * event kind fails typecheck until it gets an entry (and a cue, or a reason not to).
   */
  readonly silent?: true;
}

const COVERAGE: Record<RunEventKind, CoverageCase> = {
  // Every accepted command already sounds through its action_completed cue; a second
  // tick here would double every interaction.
  command_accepted: { silent: true },
  command_rejected: { playbackKind: "intent_rejected" },
  // action_started + action_completed would also double each action.
  action_started: { silent: true },
  action_completed: { detail: "harvest" },
  plant_state_changed: { detail: "watered" },
  plant_harvested: {},
  plant_withered: {},
  rot_spread: {},
  purchase: {},
  refund: { detail: "healthy_uproot" },
  hazard_telegraph: {},
  hazard_started: {},
  hazard_resolved: {},
  draft_offered: {},
  draft_resolved: { detail: "picked" },
  generation_started: {},
  generation_resolved: { detail: "met" },
  vitality_changed: { detail: "blight" },
  festival_started: {},
  run_won: {},
  run_collapsed: {},
  almanac_fact: {}
};

const ACTION_DETAILS = [
  "plant", "water", "tend", "harvest", "clean_rot", "weed_cleared",
  "mole_tap_1", "mole_tap_2", "stomp_mole", "barrow_pickup", "barrow_banked",
  "barrow_step", "beacon_pulse", "card_active", "rot_alchemy_amber",
  "device_watered", "device_planted", "device_harvested", "device_composted",
  "season_bell_rung"
] as const;

const PLANT_STATE_DETAILS = [
  "wilting", "thirsty", "rescued", "mature", "chime", "watered",
  "marsh_self_water", "weed_grew", "hail_regress"
] as const;

const UI_KINDS = ["ui_click", "ui_belt", "ui_emote"] as const;

describe("cueForEvent coverage", () => {
  for (const [kind, coverage] of Object.entries(COVERAGE)) {
    it(`maps run event kind ${kind}`, () => {
      const cue = cueForEvent({
        kind: coverage.playbackKind ?? kind,
        sequence: 1,
        ...(coverage.detail === undefined ? {} : { detail: coverage.detail })
      });
      if (coverage.silent === true) {
        expect(cue).toBeUndefined();
      } else {
        expect(cue).toBeDefined();
        expect(cue?.frequency).toBeGreaterThan(0);
        expect(cue?.duration).toBeGreaterThan(0);
      }
    });
  }

  it("maps every known action_completed detail, plus a fallback for new details", () => {
    for (const detail of [...ACTION_DETAILS, "some_future_action"]) {
      expect(cueForEvent({ kind: "action_completed", detail }), detail).toBeDefined();
    }
  });

  it("maps every audible plant_state_changed detail", () => {
    for (const detail of PLANT_STATE_DETAILS) {
      expect(cueForEvent({ kind: "plant_state_changed", detail }), detail).toBeDefined();
    }
  });

  it("maps the presentation-side UI cue kinds", () => {
    for (const kind of UI_KINDS) {
      expect(cueForEvent({ kind }), kind).toBeDefined();
    }
  });

  it("keeps every cue enveloped well below full amplitude", () => {
    for (const [kind, coverage] of Object.entries(COVERAGE)) {
      const cue = cueForEvent({
        kind: coverage.playbackKind ?? kind,
        ...(coverage.detail === undefined ? {} : { detail: coverage.detail })
      });
      for (const voice of cue?.voices ?? []) {
        expect(voice.gain, `${kind} voice gain`).toBeLessThanOrEqual(0.2);
      }
      if (cue?.noise !== undefined) {
        expect(cue.noise.gain, `${kind} noise gain`).toBeLessThanOrEqual(0.1);
      }
    }
  });
});
