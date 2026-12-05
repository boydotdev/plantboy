# Retired Godot 4.7.1 candidate

This directory is preserved as source and evidence for the browser-engine experiment closed by
`ENGINE_VERTICAL_SLICE_GATE.md` (`GATE=STOP`). It is not part of Plantboy's normal workspace build,
Vite client, Docker context, or registered release path.

The production browser remains the React shell with the PixiJS 8.12.0 scene port. Do not expose
this source through `/game-next`, `VITE_PLANTBOY_SCENE_BACKEND`, or `/engine/godot`; do not wire its
export/check scripts into the normal build or release process.

The frozen browser integration sources removed from the shipped application are under
`archive/browser`. The immutable Web artifact remains under `apps/web/vendor/godot`, and raw
captures remain under `reports/engine-comparison`, so the decision can be audited without making
the candidate reachable.

Reopening requires a new product decision (including any explicit payload-budget revision), a new
candidate or newly isolated causal hypothesis, and a fresh gate. It is not a continuation of this
candidate under the current contract.
