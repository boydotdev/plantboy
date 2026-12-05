# Plantboy

A clay garden roguelite for one to four players. Plant, harvest, build machines, and choose a
new garden power each season. [Play Plantboy](https://plant.boy.dev).

- Play solo with a local simulation worker or invite friends into a co-op garden.
- Meet seasonal quotas, automate chores with machines, and unlock Almanac entries.
- Play with keyboard and mouse or touch. Seeded runs and Endless mode let you revisit the garden.

Plantboy uses an npm workspace with TypeScript, React, PixiJS, and Vite. A Fastify server runs
authoritative co-op rooms over WebSockets and saves room checkpoints in SQLite.

## Development

Use Node.js 24.11.1 and npm 11.6.2.

```sh
npm ci
npm run dev
```

In a Git checkout, run `npm run build` to typecheck the workspace and build the web client.
For this source archive, first set the
build revision to the exported commit:

```sh
printf '%s\n' 0f6ced8a0d1ba3443faf23e33c5105733d6bd9fc > .plantboy-deploy-commit
npm run build
```

After building, run `PORT=8080 npm run dev:server` and open http://localhost:8080 for co-op
with the built client. The commit marker keeps the archived client and server revisions in sync.

## Controls and design

Tap a bed to plant. Hold **Care** or **Space** to water and harvest nearby. Move with
**WASD** or the arrow keys. Press **B** for the Bench, then choose and place a machine.
Reach the quota and ring the bell to choose a power for the next season.

Read the [game design](GAME_DESIGN.md), [technical plan](TECHNICAL_PLAN.md), and
[Blender asset pipeline](art/clay/README.md) for details. The archived Godot export is retained
for comparison. The playable client uses PixiJS.
