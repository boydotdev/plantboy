# Godot Web payload feasibility

## Outcome

`GODOT_WEB_PAYLOAD_ENVELOPE` remains blocked. The repaired, source-pinned Godot 4.7.1 startup set
is **7,267,916 Brotli bytes**, against the unchanged **750 KiB (768,000-byte)** incremental
first-playable allowance in `ENGINE_MIGRATION_SCOPE.md`. The artifact-only minimum gap is therefore
**6,499,916 bytes**. The route adapter chunk, mutable manifest response, and HTTP metadata are
additional non-negative costs, so they cannot reduce that gap.

Artifact revision `ea787142ed51e9c7` was exported from source commit
`bd28ae47c2f21ea7fa8458e6681f56210950a25a`. Its adjacent schema-v2 manifest is the canonical
accounting record. This document does not revise the allowance, approve migration, or report an
HTTP transfer or startup-time observation.

## Exact committed accounting

Each file was compressed independently with the pinned Node runtime: gzip level 9 with a zero
timestamp, and Brotli generic mode at quality 11. The raw file and both compressed sidecars are
content-addressed by an artifact revision that also covers the runtime arguments and compression
contract.

| First-playable component | Raw bytes | Gzip bytes | Brotli bytes |
| --- | ---: | ---: | ---: |
| Godot loader, `plantboy.js` | 279,815 | 68,916 | 59,857 |
| Project pack, `plantboy.pck` | 237,388 | 129,044 | 113,431 |
| Official release runtime, `plantboy.wasm` | 39,513,091 | 10,153,832 | 7,094,628 |
| **Startup artifact total** | **40,030,294** | **10,351,792** | **7,267,916** |
| Unchanged incremental allowance | — | — | **768,000** |
| **Minimum remaining gap** | — | — | **6,499,916** |

The retained Godot license is not fetched for first playable. Including that 1,132-byte raw /
694-byte gzip / 511-byte Brotli record makes the complete committed artifact ledger 40,031,426 raw,
10,352,486 gzip, and 7,268,427 Brotli bytes. Keeping raw, gzip, and Brotli representations for this
revision consumes 57,652,339 bytes before Git storage compression.

The official WebAssembly runtime alone is 7,094,628 Brotli bytes, or **6,326,628 bytes over the
entire allowance** before a loader, project pack, manifest, or adapter exists. If only the runtime
could shrink, it would have to fall to at most 594,712 Brotli bytes to leave room for the current
loader and project pack, even while unrealistically assigning zero bytes to every other candidate
cost.

## Independently useful reductions retained

- The export remains the official 4.7.1 single-threaded release template, with Compatibility /
  WebGL 2, GDExtensions off, PWA off, and both VRAM texture variants off for the current untextured
  proof pack.
- Export selection now names the main scene and all eight required proof assets. It excludes
  unrelated project resources while preserving every resource the bridge-v2 renderer preloads.
  The project pack remains reduced from 240,900 to 237,388 raw bytes.
- Godot starts with its supported `Dummy` audio driver because audio remains TypeScript-owned. The
  two unused Web Audio worklets are no longer staged.
- The generated standalone HTML shell and splash PNG are not staged because the production React
  shell owns page, loading, and brand presentation. Together with the audio worklets, the omitted
  export-only files account for 37,047 raw / 24,951 gzip / 23,713 Brotli bytes.
- The loader, pack, runtime, and license each have committed `.gz` and `.br` siblings. Fastify can
  negotiate those precompressed files, while development serving uses the same preference order.
- The mutable manifest remains `no-store`; every payload URL includes the artifact revision and is
  served with one-year immutable caching. The revision covers raw and compressed hashes, runtime
  arguments, and compression settings, preventing a configuration-only change from ambiguously
  reusing an old payload path.
- `createBrowserScenePort()` imports the Godot adapter only when the selected backend is Godot.
  Normal `/` and `/r/:roomCode` selection remains Pixi, so source loading does not request the
  candidate adapter or its manifest on the default route. `/game-next` remains the explicit
  candidate route and Pixi remains its fallback.

These changes reduce avoidable candidate bytes and make repeated candidate loads cache-safe. They
do not make the standard Godot runtime fit the product envelope.

## Supported next build options

Godot's supported path to a materially smaller runtime is a custom export template, not another
export-preset toggle:

1. Build the exact 4.7.1 source as `platform=web target=template_release` with `production=yes` and
   `optimize=size_extra`. Godot documents that Web already uses size optimization in official
   builds; `size_extra` can trade additional runtime speed for size. `production=yes` disables
   debug symbols and enables the platform's production link-time optimization policy.
2. Generate and review a project-specific `.gdbuild` profile, then compile with
   `build_profile=<profile>`. The profile can remove unused engine classes and modules. Detection
   must be reviewed manually because this renderer reaches browser APIs through
   `JavaScriptBridge`, and dynamically reached features can be missed by static project scanning.
3. Consider explicit removal of unused audio, XR, networking, navigation, physics, media codec,
   importer, and advanced text/GUI modules only after confirming the runtime dependency graph.
   Compatibility rendering, 3D scene/resource support, GDScript, JSON, and JavaScriptBridge are
   required and cannot be removed.
4. Pin the custom template binary and source revision with hashes alongside the existing editor
   pin. A changed engine source, compiler, Emscripten version, SCons option, or build profile is a
   new runtime artifact and must not inherit this revision's accounting.

Relevant upstream guidance:

- [Exporting for the Web](https://docs.godotengine.org/en/stable/tutorials/export/exporting_for_web.html)
  documents Compatibility/WebGL 2, the preferred single-threaded export, optimized custom
  templates for payload reduction, and Brotli/gzip precompression.
- [Optimizing a build for size](https://docs.godotengine.org/en/latest/engine_details/development/compiling/optimizing_for_size.html)
  documents release stripping, LTO, `optimize=size_extra`, build profiles, fallback text, and
  module removal.
- [Engine compilation configuration editor](https://docs.godotengine.org/en/latest/tutorials/editor/using_engine_compilation_configuration_editor.html)
  documents feature detection, `.gdbuild` profiles, and its dynamic-feature limitations.
- [Compiling for the Web](https://docs.godotengine.org/en/stable/engine_details/development/compiling/compiling_for_web.html)
  documents the supported custom Web template toolchain.

No custom template was built or sized in this task, so no byte saving is attributed to these
options.

## Maintenance cost

A custom template would add a pinned Godot source checkout, Emscripten/SCons toolchain, build
profile review, long-running binary build and cache, binary provenance, and a module compatibility
audit to every Godot security or version update. Aggressive feature removal can produce late
runtime failures when a bridge path reaches a disabled class. `size_extra` can also trade away
runtime performance, which is material because frame pacing is a separate unresolved gate.

The committed precompressed scheme adds repository and release-storage cost for three
representations of each artifact, but it removes compression variability from request handling and
allows immutable Brotli/gzip reuse. Superseded artifact directories should continue to be removed
when a new manifest is committed so repository growth stays bounded.

## Product decision required to proceed

The existing rule remains: the candidate may exceed Pixi by no more than 20% and 750 KiB through
first playable. Under the current integrated architecture Pixi remains in the common shell and the
Godot files are incremental, so the 750 KiB condition cannot be treated as a replacement budget.

If an exact, supported custom template cannot reduce the complete candidate increment to the
existing limit, Will would have to **explicitly revise the download-size constraint in
`ENGINE_MIGRATION_SCOPE.md`**—including a new numeric cap and whether the 20% condition remains—and
accept at least the then-measured engine, adapter, manifest, and delivery overhead. Until that
product decision or a conforming custom template exists, this blocker remains closed to migration.

## Evidence boundary

All numbers above are committed-file byte counts and deterministic per-file compressor outputs
from `manifest.json`. They are not observed response-body totals, network timings, cold/warm
startup timings, first-playable timings, or browser measurements. No such result is claimed here.
