# Plantboy development guide

## Pinned toolchain

Plantboy uses **Node 24.11.1** and **npm 11.6.2**. `.nvmrc`, `packageManager`, and
`engines` intentionally agree. Use `npm ci`; there is one committed lockfile at the
repository root and no workspace may add its own lockfile. All external package versions
are exact, never ranges.

The foundation predeclares the runtime and build packages used by the simulation/server and
renderer/UI lanes. If a lane discovers an unplanned external dependency, record it in its
handoff instead of editing the root manifest or lockfile. Task #1269, the named convergence
owner, makes that root-level change once.

## Commands

```sh
npm ci
npm run dev:web
npm run dev:server
npm run typecheck
npm run check:boundaries
npm run build
npm run check:boot
```

`npm run check:boot` is a required gate alongside `typecheck`, `check:boundaries`, and `build`.
It runs against the BUILT artifacts (run it after `npm run build`): it imports
`packages/content/dist/catalog.js` — whose canonical content-revision hash executes at module
load and throws on non-ASCII input — and then boots `apps/server/dist/index.js` on an ephemeral
localhost port with a scratch data directory, requiring `/readyz` to report `{"status":"ready"}`
before checking the homepage with identity and Brotli/gzip negotiation, its no-store header,
and its linked JavaScript and CSS, then killing it. This exists because green
typecheck/build/boundaries once shipped a server that crashed at import (em dashes in lore
strings; plant.boy.dev down ~40 minutes). The
content-import half also runs inside `npm run build`, so a non-ASCII canonical content input
fails the build with a message naming the offending file, line, and character.

The `archive:godot:*` scripts operate only on the retired Godot 4.7.1 experiment. They are not
normal development or release commands and must never be added back to `npm run build` without the new product decision and fresh gate required by
`ENGINE_VERTICAL_SLICE_GATE.md`.

## Allowed origins in development

The server accepts room WebSockets and telemetry POSTs only from allowlisted origins
(`apps/server/src/config.ts`). Outside production the default allowlist is
`http://localhost` / `http://127.0.0.1` (bare and `:5173`) plus the server's own listening
origin (`http://localhost:<PORT>` / `http://127.0.0.1:<PORT>`), so serving the built client
from `apps/server` on a custom port works out of the box. Serving from any other origin
requires `PLANTBOY_ALLOWED_ORIGINS`, a comma-separated list of exact origins, e.g.
`PLANTBOY_ALLOWED_ORIGINS=http://localhost:4300`. The failure signature when an origin is
missing: room sockets close with code 1008 "Origin not allowed" and telemetry POSTs
return 403.

The dev readout in `apps/web` is deliberately compiled only in non-production mode. It is a
semantic authority-boundary probe, not game UI or placeholder art. It must remain removable and
must not introduce geometric debug rendering or sprite stand-ins.

## Package direction and ownership

`packages/contracts` is the stable vocabulary. `packages/content` may depend only on it;
`packages/sim` may depend only on contracts and content. The simulation has no DOM, network,
storage, wall-clock, or random-number boundary. `npm run check:boundaries` protects these
rules and the allowed package graph; it must exit 0 on `main`. The allowed edges live in
`bin/check-dependency-direction.mjs` and match import specifiers exactly — subpath lanes
such as the server-only `@plantboy/persistence/sqlite` are listed there deliberately, with
a comment explaining each edge. Apps consume authored content directly (`apps/web` and
`apps/server` may import `@plantboy/content`); content itself imports no app code.

The parallel lanes own these paths after this foundation:

| Owner | Paths |
| --- | --- |
| #1265 simulation/content | `packages/sim`, `packages/content` |
| #1266 renderer/UI | `apps/web`, `packages/renderer`, `packages/ui`, browser `packages/persistence`, presentation `packages/audio` |
| #1267 server/protocol | `apps/server`, `packages/protocol`, server `packages/persistence` |
| #1259 art | `art`, `public/assets` |
| #1269 convergence | root manifests/configuration, root lockfile, and cross-lane adapters |

Preserve the product invariants in `GAME_DESIGN.md` §15 and
the asset naming/geometry contract in `ART_DIRECTION.md`.
