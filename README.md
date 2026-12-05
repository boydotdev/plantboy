# Plantboy

**A handcrafted clay garden roguelite for 1–4 players — plant, water, harvest, build automation machines, and draft a new garden power each season.**

[![Live Game](https://img.shields.io/badge/Play-plant.boy.dev-2f5a3d?style=flat-square&logoColor=fff)](https://plant.boy.dev)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue?style=flat-square)](LICENSE)
[![Stack](https://img.shields.io/badge/Stack-TypeScript%20%C2%B7%20React%20%C2%B7%20PixiJS%20%C2%B7%20Fastify%20%C2%B7%20SQLite-6b8e5e?style=flat-square)](#architecture--tech-highlights)

<p align="center">
  <img src="docs/screenshots/hero-garden.png" alt="Plantboy active isometric clay garden with gardener watering crops, stone well, potting bench, season quota HUD, and seed pouch" width="100%" />
</p>

## Showcase

<table>
  <tr>
    <td width="68%" align="center">
      <img src="docs/screenshots/potting-bench.png" alt="Plantboy Potting Bench showing eight clay automation machines including Sprinkler Totem, Drip Line, Seed Slinger, and Harvest Gnome" width="100%" />
      <br />
      <sub><b>Potting Bench</b> — Spend Bloom on eight clay automation machines that water, replant, harvest, and boost your garden</sub>
    </td>
    <td width="32%" align="center">
      <img src="docs/screenshots/mobile-garden.png" alt="Plantboy mobile gameplay showing isometric clay garden, touch joystick, Care button, and scrollable seed pouch" width="100%" />
      <br />
      <sub><b>Mobile &amp; Touch</b> — Virtual movement stick, hold-to-Care button, and tap-to-plant controls</sub>
    </td>
  </tr>
</table>

## Key Features

- **Tactile Clay Isometric Garden** — Rendered in PixiJS with custom Blender-sculpted clay crops, gardeners, stone wells, weather, and seasonal lighting.
- **Solo or 4-Player Co-Op** — Play solo offline with an in-browser deterministic Web Worker simulation, or host a five-letter room code to garden together over authoritative WebSockets.
- **Roguelite Seasons & Garden Powers** — Meet escalating seasonal Bloom quotas before time runs out, ring the season bell, and draft synergies and powers between seasons — plus **Daily**, **Five-Word Seeded**, and **Endless** runs.
- **Eight Automation Machines** — Unlock and place the *Sprinkler Totem*, *Drip Line*, *Seed Slinger*, *Harvest Gnome*, *Compost Bin*, *Scarecrow*, *Barrow Bot*, and *Bloom Beacon* from the **Potting Bench** (`B`).
- **Almanac & Persistent Progression** — Track discovered crops, machines, milestones, and unlockable starting pouches in local device storage with automatic checkpoint resume.

## Controls

- **Move:** `WASD` or arrow keys (or touch stick on mobile)
- **Plant / Interact:** Click or tap any garden bed, crop, or well
- **Care (Water & Harvest nearby):** Hold **Space** or the **Care** button
- **Switch Seeds:** Number keys `1`–`8`, `Q`/`E`, or scroll wheel
- **Potting Bench:** Press `B` to buy and place automation machines

## Architecture & Tech Highlights

Plantboy is organized as a strict-boundary TypeScript npm workspace:

| Package / App | Responsibility |
| --- | --- |
| `packages/sim` | Pure, deterministic fixed-tick simulation kernel shared identically by the browser solo worker and the co-op server |
| `packages/content` | Declarative catalog of 12 crop species, 8 machines, draft cards, synergies, lore, and tuning constants |
| `packages/renderer` | PixiJS isometric clay renderer, sprite/atlas loader, camera smoothing, and presentation interpolation |
| `packages/protocol` & `packages/contracts` | MessagePack + Zod wire protocol for room snapshots, input commands, and revision safety |
| `apps/web` | React + Vite client, solo Web Worker authority (`solo-authority.worker.ts`), Almanac, Potting Bench, and accessibility mirror |
| `apps/server` | Fastify authoritative co-op room server over WebSockets with SQLite checkpoint persistence |

Further documentation: [`GAME_DESIGN.md`](GAME_DESIGN.md) · [`TECHNICAL_PLAN.md`](TECHNICAL_PLAN.md) · [`art/clay/README.md`](art/clay/README.md)

## Local Development

Requires **Node.js 24.11.1** and **npm 11.6.2**.

```sh
npm ci
npm run dev        # Start the Vite web client (solo mode works out of the box)
```

### Production Build & Co-Op Server

```sh
# Typecheck workspace, validate content boot, and build apps/web/dist
npm run build

# Run the authoritative Fastify co-op server serving the built client
PORT=8080 npm run dev:server
```

Open **http://localhost:8080**. When building from a source archive without `.git`, write the release SHA to `.plantboy-deploy-commit` before running `npm run build`.

```sh
npm run lint       # ESLint + package dependency boundary checks
npm test           # Run Vitest unit & simulation tests
```

## License

Released under the [MIT License](LICENSE).
