import type { RunState } from "./model.js";

/** A large-spend device is visible while it can be refunded, but has no passive authority effects. */
export function isDevicePendingUndo(state: RunState, deviceId: number): boolean {
  const undo = state.shared.lastLargeSpendUndo;
  return undo?.kind === "device" && undo.entityId === deviceId && state.tick <= undo.expiresTick;
}
