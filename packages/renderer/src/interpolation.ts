import type { PresentationEntity, PresentationReadModel, WorldPosition } from "./read-model.js";

export interface PresentationSnapshot {
  readonly receivedAtMs: number;
  readonly readModel: PresentationReadModel;
}

export interface PresentationSample {
  readonly readModel: PresentationReadModel;
  readonly alpha: number;
  readonly fromTick: number;
  readonly toTick: number;
}

function asNumber(value: number): number {
  return typeof value === "number" ? value : Number(value);
}

function interpolatePosition(left: WorldPosition, right: WorldPosition, alpha: number): WorldPosition {
  return {
    x: left.x + (right.x - left.x) * alpha,
    y: left.y + (right.y - left.y) * alpha,
    elevation: (left.elevation ?? 0) + ((right.elevation ?? 0) - (left.elevation ?? 0)) * alpha
  };
}

function interpolateEntity(
  left: PresentationEntity,
  right: PresentationEntity | undefined,
  alpha: number
): PresentationEntity {
  if (
    right === undefined ||
    right.kind !== left.kind ||
    right.stateToken !== left.stateToken ||
    right.frame !== left.frame
  ) {
    return left;
  }
  const opacity = left.opacity === undefined || right.opacity === undefined
    ? undefined
    : left.opacity + (right.opacity - left.opacity) * alpha;
  return {
    ...left,
    anchor: interpolatePosition(left.anchor, right.anchor, alpha),
    ...(opacity === undefined ? {} : { opacity })
  };
}

function interpolateReadModel(
  left: PresentationReadModel,
  right: PresentationReadModel,
  alpha: number
): PresentationReadModel {
  const rightById = new Map(right.entities.map((entity) => [String(entity.id), entity]));
  return {
    ...left,
    entities: left.entities.map((entity) => interpolateEntity(entity, rightById.get(String(entity.id)), alpha))
  };
}

/**
 * Keeps a short authoritative history and renders between samples. State tokens and frames are
 * deliberately held until their authoritative sample; a plant cannot be visually interpolated
 * into a mature/dead state that the authority has not emitted.
 */
export class PresentationBuffer {
  readonly #delayMs: number;
  readonly #maxSamples: number;
  #samples: PresentationSnapshot[] = [];

  constructor(delayMs = 100, maxSamples = 4) {
    this.#delayMs = Math.max(0, delayMs);
    this.#maxSamples = Math.max(2, maxSamples);
  }

  push(sample: PresentationSnapshot): void {
    let previous = this.#samples.at(-1);
    if (previous !== undefined && sample.readModel.runId !== previous.readModel.runId) {
      this.#samples = [];
      previous = undefined;
    }
    if (previous !== undefined && sample.readModel.tick <= previous.readModel.tick) {
      if (sample.readModel.tick === previous.readModel.tick) {
        this.#samples[this.#samples.length - 1] = sample;
      }
      return;
    }
    this.#samples.push(sample);
    if (this.#samples.length > this.#maxSamples) {
      this.#samples.splice(0, this.#samples.length - this.#maxSamples);
    }
  }

  get latest(): PresentationSnapshot | undefined {
    return this.#samples.at(-1);
  }

  sample(nowMs: number): PresentationSample | undefined {
    const latest = this.latest;
    if (latest === undefined) {
      return undefined;
    }
    const targetMs = nowMs - this.#delayMs;
    let left = this.#samples[0] ?? latest;
    let right: PresentationSnapshot | undefined;
    for (const candidate of this.#samples) {
      if (candidate.receivedAtMs <= targetMs) {
        left = candidate;
        continue;
      }
      right = candidate;
      break;
    }
    if (right === undefined || right.receivedAtMs <= left.receivedAtMs) {
      return {
        readModel: left.readModel,
        alpha: 0,
        fromTick: asNumber(left.readModel.tick),
        toTick: asNumber(left.readModel.tick)
      };
    }
    const alpha = Math.min(
      1,
      Math.max(0, (targetMs - left.receivedAtMs) / (right.receivedAtMs - left.receivedAtMs))
    );
    return {
      readModel: interpolateReadModel(left.readModel, right.readModel, alpha),
      alpha,
      fromTick: asNumber(left.readModel.tick),
      toTick: asNumber(right.readModel.tick)
    };
  }
}

/** Smooths small local-avatar correction error without rewriting authoritative state. */
export class CorrectionSmoother {
  #offset: WorldPosition = { x: 0, y: 0, elevation: 0 };

  correct(predicted: WorldPosition, authoritative: WorldPosition, snapDistance = 1.5): void {
    const next = {
      x: authoritative.x - predicted.x,
      y: authoritative.y - predicted.y,
      elevation: (authoritative.elevation ?? 0) - (predicted.elevation ?? 0)
    };
    const distance = Math.hypot(next.x, next.y);
    this.#offset = distance > snapDistance ? next : {
      x: this.#offset.x + next.x,
      y: this.#offset.y + next.y,
      elevation: (this.#offset.elevation ?? 0) + next.elevation
    };
  }

  apply(position: WorldPosition, deltaSeconds: number, sharpness = 16): WorldPosition {
    const amount = 1 - Math.exp(-sharpness * Math.max(deltaSeconds, 0));
    const offset = {
      x: this.#offset.x * amount,
      y: this.#offset.y * amount,
      elevation: (this.#offset.elevation ?? 0) * amount
    };
    this.#offset = {
      x: this.#offset.x - offset.x,
      y: this.#offset.y - offset.y,
      elevation: (this.#offset.elevation ?? 0) - offset.elevation
    };
    return {
      x: position.x + offset.x,
      y: position.y + offset.y,
      elevation: (position.elevation ?? 0) + offset.elevation
    };
  }
}
