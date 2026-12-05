# Plantboy Godot Web spike

This is a standalone, non-production Godot 4 Web experiment. It is not mounted by the Vite app,
Fastify, or the production deployment path.

Run the complete local build from the repository root:

```sh
spikes/godot-web/tools/export-web.sh
cd spikes/godot-web/build
python3 -m http.server 4178
```

Then open `http://localhost:4178/`. The build is intentionally a default single-threaded Web
export. The pinned Godot editor and templates stay in `.toolchain/`; the bootstrap script verifies
their official SHA-512 hashes before using them.

Use `1` / `2` to switch between L40 and L100, WASD or arrow keys to pan, Q/E or the wheel to zoom,
click/tap to move the selection, pinch on a touch device to zoom, and R (or **Bridge round trip**) to
exercise the browser bridge. The HUD labels frame pacing and input-callback diagnostics as such;
they are not physical input-to-photon measurements.

See [`../../GODOT_WEB_SPIKE.md`](../../GODOT_WEB_SPIKE.md) for the architecture boundary,
measurement record, limitations, and open risks.
