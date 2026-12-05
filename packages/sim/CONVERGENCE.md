# Simulation/content convergence notes

This lane deliberately did not rewrite foundation-owned `packages/contracts` or root manifests.

1. `packages/contracts` currently exposes only the thin #1264 `AuthorityCommand` contextual
   intent and `MinimalRunReadModel`. The full kernel exports `RunCommand`, `RunEvent`, canonical
   snapshots/checkpoints, draft/late-join state, and `DeterministicAuthorityHost` from
   `@plantboy/sim`. Task #1267 should promote the required stable command/snapshot DTOs into
   `@plantboy/contracts` and version its MessagePack protocol there, then consume the neutral
   host without changing kernel behavior.
2. The inherited server seam currently uses `process.env.NODE_ENV` and `process.env.PORT`, which
   violates the foundation's `noPropertyAccessFromIndexSignature` TypeScript setting. This lane
   did not edit `apps/server`; #1267 should use bracket access while it replaces that seam with
   the authoritative room host.
3. `GAME_DESIGN.md` repeatedly says “12 unlocks” but enumerates 13 named outcomes: four plants,
   three biomes, three starts, and three hats. Content preserves every named outcome fact rather
   than silently deleting one. The daily top-three hat remains externally attested, and product
   convergence should make the final catalog-count decision explicitly.
