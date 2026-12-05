import type { DomainEvent } from "@plantboy/contracts";
import type { PresentationAudioEvent } from "./index.js";

/**
 * One synthesized partial of a cue patch. Frequencies are expressed as ratios of the
 * cue's base frequency so the harvest-streak pentatonic transposition scales the whole
 * patch musically instead of detuning it.
 */
export interface CueVoice {
  readonly type: OscillatorType;
  /** Frequency multiplier relative to the cue base frequency. */
  readonly ratio: number;
  /** Peak envelope gain for this partial (pre cue-volume). */
  readonly gain: number;
  /** Start offset in seconds from the cue start. */
  readonly at?: number;
  /** Seconds; defaults to the cue duration. */
  readonly duration?: number;
  /** Attack seconds; defaults to a fast 8 ms. */
  readonly attack?: number;
  /** End-frequency ratio relative to the start frequency (1 = no slide). */
  readonly slide?: number;
}

/** A filtered burst from the shared 1 s noise buffer (splashes, scrubs, thumps). */
export interface CueNoise {
  readonly gain: number;
  readonly frequency: number;
  readonly q?: number;
  readonly filter?: BiquadFilterType;
  readonly duration: number;
  readonly at?: number;
  readonly attack?: number;
}

export interface Cue {
  readonly frequency: number;
  readonly duration: number;
  readonly priority: 0 | 1 | 2 | 3;
  readonly accent?: boolean;
  /** Participates in the harvest-streak pentatonic ladder transposition. */
  readonly pentatonic?: boolean;
  /** Custom partial stack; when omitted the player derives a default two-partial patch. */
  readonly voices?: readonly CueVoice[];
  readonly noise?: CueNoise;
}

export const PENTATONIC_HZ = [261.63, 293.66, 329.63, 392, 440, 523.25] as const;

const CLICK: CueVoice = { type: "triangle", ratio: 2, gain: 0.05, duration: 0.025 };

/** Water droplet: quick upward sine chirp plus a short splash of filtered noise. */
function droplet(frequency: number, gain: number, priority: 0 | 1 | 2 | 3): Cue {
  return {
    frequency,
    duration: 0.14,
    priority,
    voices: [{ type: "sine", ratio: 1, gain, duration: 0.09, slide: 1.45 }],
    noise: { gain: gain * 0.45, frequency: 2600, q: 0.9, duration: 0.16, at: 0.01 }
  };
}

/** Two-note rising figure used for relief and small announcements. */
function rise(frequency: number, upRatio: number, gain: number, priority: 0 | 1 | 2 | 3, spread = 0.11): Cue {
  return {
    frequency,
    duration: spread + 0.24,
    priority,
    accent: true,
    voices: [
      { type: "triangle", ratio: 1, gain, duration: 0.14 },
      { type: "triangle", ratio: upRatio, gain: gain * 0.9, at: spread, duration: 0.24 }
    ]
  };
}

/** Falling figure for losses and regressions. */
function fall(frequency: number, gain: number, duration: number, priority: 0 | 1 | 2 | 3): Cue {
  return {
    frequency,
    duration,
    priority,
    voices: [
      { type: "triangle", ratio: 1, gain, slide: 0.7 },
      { type: "sine", ratio: 0.5, gain: gain * 0.5, slide: 0.7 }
    ]
  };
}

function actionCompletedCue(detail: string | undefined): Cue | undefined {
  switch (detail) {
    case "plant":
      return {
        frequency: 329.63,
        duration: 0.14,
        priority: 1,
        voices: [{ type: "sine", ratio: 1, gain: 0.11, slide: 0.85 }, CLICK],
        noise: { gain: 0.04, frequency: 420, filter: "lowpass", duration: 0.1 }
      };
    case "water":
      return droplet(392, 0.1, 1);
    case "tend":
      return {
        frequency: 293.66,
        duration: 0.16,
        priority: 1,
        voices: [{ type: "sine", ratio: 1, gain: 0.07, duration: 0.12 }],
        noise: { gain: 0.06, frequency: 1800, q: 0.8, duration: 0.16 }
      };
    case "harvest":
      return {
        frequency: PENTATONIC_HZ[0],
        duration: 0.18,
        priority: 1,
        accent: true,
        pentatonic: true,
        voices: [
          { type: "triangle", ratio: 1, gain: 0.16 },
          { type: "sine", ratio: 2, gain: 0.05, at: 0.02, duration: 0.12 },
          CLICK
        ]
      };
    case "clean_rot":
      return {
        frequency: 196,
        duration: 0.22,
        priority: 1,
        voices: [{ type: "sine", ratio: 1, gain: 0.08, slide: 0.9 }],
        noise: { gain: 0.07, frequency: 900, q: 1.1, duration: 0.22 }
      };
    case "weed_cleared":
      return {
        frequency: 246.94,
        duration: 0.15,
        priority: 1,
        voices: [{ type: "triangle", ratio: 1, gain: 0.09, duration: 0.08, slide: 1.25 }],
        noise: { gain: 0.06, frequency: 1400, q: 0.9, duration: 0.15 }
      };
    case "mole_tap_1":
    case "mole_tap_2": {
      const second = detail === "mole_tap_2";
      return {
        frequency: second ? 277.18 : 220,
        duration: 0.07,
        priority: 1,
        voices: [{ type: "triangle", ratio: 1, gain: 0.12, slide: 0.92 }, { type: "triangle", ratio: 3.1, gain: 0.04, duration: 0.02 }]
      };
    }
    case "stomp_mole":
      return {
        frequency: 110,
        duration: 0.2,
        priority: 1,
        accent: true,
        voices: [{ type: "sine", ratio: 1, gain: 0.16, slide: 0.6 }, CLICK],
        noise: { gain: 0.07, frequency: 300, filter: "lowpass", duration: 0.12 }
      };
    case "barrow_pickup":
      return { frequency: 329.63, duration: 0.12, priority: 1, voices: [{ type: "triangle", ratio: 1, gain: 0.09, slide: 1.5 }] };
    case "barrow_banked":
      return {
        frequency: 783.99,
        duration: 0.2,
        priority: 1,
        accent: true,
        voices: [
          { type: "triangle", ratio: 1, gain: 0.1, duration: 0.1 },
          { type: "triangle", ratio: 1.5, gain: 0.07, at: 0.06, duration: 0.14 }
        ]
      };
    case "barrow_step":
      return { frequency: 220, duration: 0.04, priority: 0, voices: [{ type: "sine", ratio: 1, gain: 0.04 }] };
    case "beacon_pulse":
      return {
        frequency: 523.25,
        duration: 0.38,
        priority: 1,
        voices: [
          { type: "sine", ratio: 1, gain: 0.06, attack: 0.05 },
          { type: "sine", ratio: 2, gain: 0.02, attack: 0.05 }
        ]
      };
    case "card_active":
      return rise(659.25, 1.33, 0.08, 1, 0.07);
    // FAB5-002 device-attributed acts: quiet ambient variants — the affected plant's own
    // state-change cue already carries the accent, so automation just whispers underneath.
    case "device_watered":
      return droplet(392, 0.05, 0);
    case "device_planted":
      return { frequency: 329.63, duration: 0.1, priority: 0, voices: [{ type: "sine", ratio: 1, gain: 0.06, slide: 0.85 }] };
    case "device_harvested":
    case "device_composted":
      return { frequency: PENTATONIC_HZ[0], duration: 0.12, priority: 0, voices: [{ type: "triangle", ratio: 1, gain: 0.07 }] };
    case "rot_alchemy_amber":
      return rise(880, 1.25, 0.06, 1, 0.06);
    default:
      // Unknown completion details still tick softly instead of shipping silent.
      return { frequency: 293.66, duration: 0.07, priority: 0, voices: [{ type: "sine", ratio: 1, gain: 0.05 }] };
  }
}

function plantStateCue(detail: string | undefined): Cue | undefined {
  switch (detail) {
    case "wilting":
      return {
        frequency: 164.81,
        duration: 0.32,
        priority: 3,
        accent: true,
        voices: [
          { type: "triangle", ratio: 1, gain: 0.12, slide: 0.84 },
          { type: "sine", ratio: 0.5, gain: 0.06, slide: 0.84 }
        ]
      };
    case "thirsty":
      return {
        frequency: 220,
        duration: 0.2,
        priority: 2,
        accent: true,
        voices: [
          { type: "sine", ratio: 1, gain: 0.09, duration: 0.07 },
          { type: "sine", ratio: 1, gain: 0.07, at: 0.11, duration: 0.07 }
        ]
      };
    case "rescued":
      return { frequency: 440, duration: 0.16, priority: 1, accent: true, voices: [{ type: "triangle", ratio: 1, gain: 0.11, slide: 1.2 }, CLICK] };
    case "mature":
      return {
        frequency: 523.25,
        duration: 0.26,
        priority: 1,
        accent: true,
        voices: [
          { type: "triangle", ratio: 1, gain: 0.12 },
          { type: "sine", ratio: 2, gain: 0.04, at: 0.02, duration: 0.2 },
          CLICK
        ]
      };
    case "chime":
      return {
        frequency: 659.25,
        duration: 0.24,
        priority: 1,
        accent: true,
        voices: [
          { type: "sine", ratio: 1, gain: 0.1 },
          { type: "sine", ratio: 2.76, gain: 0.03, duration: 0.12 }
        ]
      };
    case "watered":
    case "marsh_self_water":
      return droplet(392, detail === "watered" ? 0.09 : 0.05, detail === "watered" ? 1 : 0);
    case "weed_grew":
      return {
        frequency: 196,
        duration: 0.2,
        priority: 0,
        voices: [{ type: "triangle", ratio: 1, gain: 0.035, slide: 0.92 }],
        noise: { gain: 0.045, frequency: 700, q: 0.8, duration: 0.2 }
      };
    case "hail_regress":
      return fall(392, 0.08, 0.3, 2);
    default:
      return undefined;
  }
}

function hazardResolvedCue(detail: string | undefined): Cue {
  if (detail === "mole_stomp_reward") {
    return rise(783.99, 1.25, 0.09, 2, 0.08);
  }
  if (detail === "crow_stole_half_yield") {
    return fall(329.63, 0.09, 0.28, 2);
  }
  // Generic relief: the danger passed.
  return {
    frequency: 392,
    duration: 0.34,
    priority: 2,
    accent: true,
    voices: [
      { type: "triangle", ratio: 1, gain: 0.08, duration: 0.12 },
      { type: "triangle", ratio: 1.5, gain: 0.08, at: 0.1, duration: 0.22 }
    ],
    noise: { gain: 0.025, frequency: 3200, q: 0.7, duration: 0.3, attack: 0.04 }
  };
}

/**
 * Maps every sequenced authority event — and the presentation-side UI kinds — to a cue
 * patch. Intentionally silent kinds return undefined and are pinned by the coverage test
 * in apps/web: `command_accepted` and `action_started` would double every completion
 * sound, and `command_rejected` is remapped to `intent_rejected` by the shell.
 */
export function cueForEvent(event: DomainEvent | PresentationAudioEvent): Cue | undefined {
  const detail = "detail" in event && typeof event.detail === "string" ? event.detail : undefined;
  switch (event.kind) {
    case "command_accepted":
    case "action_started":
      return undefined;
    case "intent_rejected":
      return {
        frequency: 164.81,
        duration: 0.12,
        priority: 2,
        voices: [
          { type: "triangle", ratio: 1, gain: 0.09, duration: 0.09, slide: 0.94 },
          { type: "sine", ratio: 0.5, gain: 0.05, duration: 0.12 }
        ]
      };
    case "action_completed":
      return actionCompletedCue(detail);
    case "plant_harvested":
      return {
        frequency: PENTATONIC_HZ[0],
        duration: 0.18,
        priority: 1,
        accent: true,
        pentatonic: true,
        voices: [
          { type: "triangle", ratio: 1, gain: 0.16 },
          { type: "sine", ratio: 2, gain: 0.05, at: 0.02, duration: 0.12 },
          CLICK
        ]
      };
    case "plant_state_changed":
      return plantStateCue(detail);
    case "plant_withered":
      return {
        frequency: 130.81,
        duration: 0.5,
        priority: 3,
        accent: true,
        voices: [
          { type: "triangle", ratio: 1, gain: 0.12, slide: 0.5 },
          { type: "sine", ratio: 0.5, gain: 0.07, slide: 0.5 }
        ],
        noise: { gain: 0.04, frequency: 220, filter: "lowpass", duration: 0.3 }
      };
    case "rot_spread":
      return {
        frequency: 98,
        duration: 0.24,
        priority: 1,
        voices: [{ type: "sine", ratio: 1, gain: 0.08, slide: 0.8 }],
        noise: { gain: 0.05, frequency: 350, filter: "lowpass", duration: 0.24 }
      };
    case "hazard_telegraph":
      return {
        frequency: 246.94,
        duration: 0.28,
        priority: 3,
        accent: true,
        voices: [
          { type: "triangle", ratio: 1, gain: 0.1, duration: 0.1 },
          { type: "triangle", ratio: 1, gain: 0.1, at: 0.14, duration: 0.1 }
        ]
      };
    case "hazard_started":
      return {
        frequency: 146.83,
        duration: 0.38,
        priority: 3,
        accent: true,
        voices: [{ type: "triangle", ratio: 1, gain: 0.13, slide: 0.88 }, { type: "sine", ratio: 0.5, gain: 0.08 }, CLICK],
        noise: { gain: 0.06, frequency: 260, filter: "lowpass", duration: 0.26 }
      };
    case "hazard_resolved":
      return hazardResolvedCue(detail);
    case "draft_offered":
      return rise(523.25, 1.5, 0.08, 2, 0.12);
    case "draft_resolved":
      return detail === "skipped"
        ? { frequency: 220, duration: 0.18, priority: 1, voices: [{ type: "sine", ratio: 1, gain: 0.08 }] }
        : { frequency: 440, duration: 0.2, priority: 1, accent: true, pentatonic: true, voices: [{ type: "triangle", ratio: 1, gain: 0.11 }, CLICK] };
    case "generation_started":
      return rise(392, 1.334, 0.09, 2, 0.13);
    case "generation_resolved":
      return detail === "met_early"
        ? {
            frequency: 880,
            duration: 0.7,
            priority: 2,
            accent: true,
            voices: [
              { type: "triangle", ratio: 1, gain: 0.12, duration: 0.7 },
              { type: "triangle", ratio: 2, gain: 0.08, at: 0.02, duration: 0.5 },
              { type: "triangle", ratio: 2.76, gain: 0.05, at: 0.04, duration: 0.35 },
              { type: "sine", ratio: 4.2, gain: 0.02, at: 0.06, duration: 0.3 }
            ]
          }
        : detail === "met"
          ? {
            frequency: 659.25,
            duration: 0.42,
            priority: 2,
            accent: true,
            voices: [
              { type: "triangle", ratio: 1, gain: 0.11, duration: 0.16 },
              { type: "triangle", ratio: 1.2, gain: 0.1, at: 0.14, duration: 0.28 },
              { type: "sine", ratio: 2, gain: 0.03, at: 0.14, duration: 0.28 }
            ]
          }
        : fall(130.81, 0.11, 0.4, 3);
    case "purchase":
      return detail === "expansion"
        ? {
            frequency: 392,
            duration: 0.5,
            priority: 1,
            accent: true,
            voices: [
              { type: "triangle", ratio: 1, gain: 0.1, duration: 0.16 },
              { type: "triangle", ratio: 1.25, gain: 0.09, at: 0.12, duration: 0.16 },
              { type: "triangle", ratio: 1.5, gain: 0.09, at: 0.24, duration: 0.26 }
            ]
          }
        : {
            frequency: 392,
            duration: 0.18,
            priority: 1,
            accent: true,
            voices: [
              { type: "triangle", ratio: 1, gain: 0.1, duration: 0.1 },
              { type: "triangle", ratio: 1.25, gain: 0.07, at: 0.05, duration: 0.13 }
            ]
          };
    case "refund":
      return {
        frequency: 523.25,
        duration: 0.22,
        priority: 1,
        voices: [
          { type: "triangle", ratio: 1, gain: 0.08, duration: 0.1, slide: 0.9 },
          { type: "triangle", ratio: 0.75, gain: 0.08, at: 0.09, duration: 0.13, slide: 0.9 }
        ]
      };
    case "vitality_changed":
      if (detail === "second_wind") {
        return {
          frequency: 523.25,
          duration: 0.5,
          priority: 3,
          accent: true,
          voices: [
            { type: "triangle", ratio: 1, gain: 0.11, duration: 0.18 },
            { type: "triangle", ratio: 1.5, gain: 0.1, at: 0.16, duration: 0.34, attack: 0.02 }
          ]
        };
      }
      if (detail === "blight") {
        return {
          frequency: 110,
          duration: 0.44,
          priority: 3,
          accent: true,
          voices: [{ type: "triangle", ratio: 1, gain: 0.12, slide: 0.75 }, { type: "sine", ratio: 0.5, gain: 0.07 }],
          noise: { gain: 0.05, frequency: 240, filter: "lowpass", duration: 0.3 }
        };
      }
      // Routine drain ticks stay silent by design; they fire every generation beat.
      return undefined;
    case "festival_started":
      return {
        frequency: 783.99,
        duration: 0.55,
        priority: 3,
        accent: true,
        voices: [
          { type: "triangle", ratio: 1, gain: 0.12 },
          { type: "sine", ratio: 2, gain: 0.04, duration: 0.3 },
          { type: "sine", ratio: 2.76, gain: 0.03, duration: 0.2 }
        ]
      };
    case "run_won":
      // Short rising major phrase: C5 → E5 → G5 with an octave sparkle on the last note.
      return {
        frequency: 523.25,
        duration: 0.85,
        priority: 3,
        accent: true,
        voices: [
          { type: "triangle", ratio: 1, gain: 0.12, duration: 0.18 },
          { type: "triangle", ratio: 1.25, gain: 0.12, at: 0.16, duration: 0.18 },
          { type: "triangle", ratio: 1.5, gain: 0.13, at: 0.32, duration: 0.5 },
          { type: "sine", ratio: 3, gain: 0.035, at: 0.36, duration: 0.4 }
        ]
      };
    case "run_collapsed":
      // Falling three-note lament: C3 → G2 → C2 over a low noise wash.
      return {
        frequency: 130.81,
        duration: 1.1,
        priority: 3,
        accent: true,
        voices: [
          { type: "triangle", ratio: 1, gain: 0.12, duration: 0.24 },
          { type: "triangle", ratio: 0.75, gain: 0.12, at: 0.22, duration: 0.24 },
          { type: "triangle", ratio: 0.5, gain: 0.13, at: 0.44, duration: 0.6, slide: 0.94 }
        ],
        noise: { gain: 0.04, frequency: 180, filter: "lowpass", duration: 0.8, attack: 0.1 }
      };
    case "almanac_fact":
      return rise(659.25, 1.33, 0.06, 1, 0.07);
    case "ui_click":
      return { frequency: 900, duration: 0.04, priority: 0, voices: [{ type: "sine", ratio: 1, gain: 0.05, slide: 0.9 }] };
    case "ui_belt":
      return { frequency: 392, duration: 0.05, priority: 0, voices: [{ type: "triangle", ratio: 1, gain: 0.06, slide: 1.12 }] };
    case "ui_emote":
      return { frequency: 523.25, duration: 0.09, priority: 0, voices: [{ type: "sine", ratio: 1, gain: 0.06, slide: 1.3 }] };
    default:
      break;
  }
  if (event.kind.includes("hazard") || event.kind.includes("wilt")) {
    return { frequency: 220, duration: 0.22, priority: 2, accent: true };
  }
  return undefined;
}
