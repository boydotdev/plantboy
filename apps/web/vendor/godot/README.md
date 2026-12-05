# Archived Godot Web artifact

The immutable Godot 4.7.1 Web export under this directory is retained only so the repaired-engine
decision and raw comparison evidence remain auditable. Vite does not serve or copy this directory,
the Docker context excludes it, and the production server has no route for it.

Do not treat this payload as a dormant feature flag or release fallback. The shipped browser is
PixiJS; reactivation requires the fresh product decision and gate recorded in
`ENGINE_VERTICAL_SLICE_GATE.md`.
