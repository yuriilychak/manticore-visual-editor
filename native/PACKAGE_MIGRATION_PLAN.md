# TypeScript to Rust migration plan

Audit of `packages/` at `bcf5fa1`. Start with **one native request per imported text chunk**. Rust already rasterizes the glyphs and applies their effects. The current path sends the intermediate pixels and paths through Electron and a browser worker between those steps.

## Evidence and priorities

Local Node 20.20.2 microbenchmarks used four warmups and the median of eleven sequential timed calls. Fixtures were constructed before timing. These are costs observed in isolation, with no estimate of the speedup from Rust. The runs exclude Electron IPC and concurrent work.

| Work measured                                                                            | Input                                          |         Median |
| ---------------------------------------------------------------------------------------- | ---------------------------------------------- | -------------: |
| [Native result handling in rasterize](../packages/bitmap-fonts/font-engine/src/utils.ts) | 128 distinct 64 × 64 masks                     |        5.05 ms |
| Same function                                                                            | 128 distinct 128 × 128 masks                   |       14.76 ms |
| [A single page copy](../packages/bitmap-fonts/font-engine/src/runtime.ts)                | 2048² RGBA, 16 MiB                             |       10.11 ms |
| Same copy                                                                                | 4096² RGBA, 64 MiB                             |       42.80 ms |
| [createFontPreview](../packages/project/src/import-asset-file-pool/font-preview.ts)      | DejaVu Sans TTF, warm file cache, includes PNG |       29.84 ms |
| [encodeAtlasMetadata](../packages/project/src/atlas/metadata.ts)                         | 1,000 / 10,000 plain quads                     | 1.43 / 7.33 ms |

For reproduction, use Node with `--import tsx` and `performance.now()`. Call `rasterize` with a fully populated native array, alpha byte `i % 256` per mask, zero trims, and masks enabled. Time `Uint8Array.slice()` on a filled page. Use `/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf` for the preview. Encode ascending IDs starting at 1 on a 4096² atlas, 24 × 24 quads at 32-pixel intervals, 128 columns, no border, rotation, names or animations. The metadata timing excludes file reads, geometry preparation and the comparison with Rust output.

## 0. Establish editor baselines

- [ ] Extend the [font smoke test](../apps/desktop/scripts/bitmap-font-smoke/renderer.tsx) and [native atlas benchmark](../apps/desktop/scripts/native-atlas-smoke/run.mts) with opt-in timings. Count requests and bytes by operation and direction, including base64, page uploads and returned binaries. Record renderer, main and native peak RSS separately.
- [ ] Compare release builds on the same machine and fixtures. Separate cold launch from warm runs. Record median and p95 over at least 20 warm samples for edits. Include a small Latin set and a large multilingual set, single-glyph and whole-style edits, mixed fallback, baked and composite pages, and save, reopen and export. Record worker count, cache hits and cancelled work.
- [ ] For each phase, compare end-to-end timings with the baseline and inspect memory and UI stalls. Keep the change when the target flow improves beyond run-to-run variation without a material regression elsewhere. Record results here. Stop or revise phases whose cost is dominated by other work.

## 1. Fuse text rasterization and effects

**Packages** — `@snowb/font-engine`, `@snowb/export-core`, `@manticore/project`.

[FontWorkerPool](../packages/bitmap-fonts/font-engine/src/FontWorkerPool.ts) requests rasterization. [Rust](src/fonts/raster.rs) base64-encodes alpha in JSON, [NativeTools](../packages/project/src/native-tools.ts) decodes it, and the pool posts the result to a browser worker. [utils.ts](../packages/bitmap-fonts/font-engine/src/utils.ts) expands alpha to white RGBA and builds another request for Rust. A batch of 128 masks at 128² starts at 2 MiB of alpha and expands to 8 MiB of RGBA before effects.

- [x] Refactor the rasterizer to return typed metrics, masks and paths internally. Add a batched text operation in the existing [font session](src/fonts/mod.rs). Supply ordered source IDs, axes, size, sharpness, letters and common style once per chunk. Send binary pattern data once. Reuse the compositor and existing Rayon pool, batch limits and cancellation behavior.
- [x] Return ordered metrics, final MGLY bytes and trim bounds, with explicit missing indices. Keep measurement metrics-only. Avoid sending alpha, paths and intermediate RGBA across IPC for supported glyphs. Split oversized batches by bytes as well as count.
- [x] Dispatch only missing glyphs to the browser fallback and merge by original index. Preserve whitespace, advances, negative bearings, repeated letters, fallback order, per-chunk reuse and superseded edits. Keep browser image handling separate.
- [ ] Compare single-thread and multi-thread results against existing fixtures, including variable fonts, outline modes, gradients, patterns, shadows and mixed sources. Require identical preview and MBF hashes for the supported reference cases. Remove the old imported-mask round trip after parity.

## 2. Reduce page copies on save, restore and export

**Packages** — `@snowb/font-engine`, `@snowb/project-core`, `@manticore/project`.

[PageCache](../packages/bitmap-fonts/font-engine/src/atlasPageCache.ts) copies pixels for display. [Snapshot capture](../packages/bitmap-fonts/project-core/src/glyphLayerCache.ts), [MBFP framing](../packages/bitmap-fonts/project-core/src/codec.ts) and [runtime export](../packages/bitmap-fonts/font-engine/src/runtime.ts) also copy bytes for different ownership needs. A preview upload already persists in the font worker. The project encoder runs in a separate process.

- [ ] Measure copies separately for each action. First eliminate redundant temporary copies where an immutable view can be consumed synchronously. Keep independent ownership for mutable snapshots and transferred buffers. Delay creating restore canvases until needed if profiling supports it.
- [ ] Prototype retaining immutable packed pages in the font session, keyed by session and generation. Reuse them for preview and derive margin rectangles from placements. For export, compare a bounded stream to the project encoder with encoding in the owning process under a main-authorized staging job. A handle alone cannot cross process memory. Choose the cheaper verified design.
- [ ] Bound retained bytes, evict superseded pages, reject stale handles and release on cancellation, navigation, crash or close. Keep MBFP v3 self-contained and support reopening in a fresh process. Preserve project version checks, atomic publication, progress and rollback.
- [ ] Verify multi-page exports, concurrent save and edit, failed writes and restoration. Check MBFP/MBF bytes, straight-alpha preview pixels and exactly one premultiplication for WebP, DXT5 and ETC2. Reject a design that merely moves the same copies to IPC.

## 3. Share font inspection between import and editor

**Package** — `@manticore/project`. This is independent of page retention.

[Import previews](../packages/project/src/import-asset-file-pool/font-preview.ts) use Fontkit and Canvas. The [asset builder](../packages/project/src/import-asset-file-pool/font-asset-builder.ts) parses the font again, constructs ranges and scans code points for every Unicode block. The editor already has [native normalization](src/fonts/source.rs).

- [x] Add a bounded inspection batch using the existing normalizer, face metadata, Rustybuzz shaping and native rasterization. Preserve sample priority, first-face selection, glyph count, names, sorted ranges, Unicode block counts and the existing preview dimensions. Stop searching once the fallback sample is full.
- [x] Route the preview handlers in [desktop main](../apps/desktop/src/main.ts) and [project IPC](../packages/project/src/electron-ipc.ts) plus the asset worker through the same implementation. Reuse inspection results only for unchanged source bytes. Preserve original source files, per-file failures and input order.
- [x] Test TTF, OTF, WOFF, WOFF2, uncompressed EOT, variable fonts, sparse symbol sets and malformed files. Match font-info.json fields exactly and review preview differences in shaping, centering and antialiasing. Preserve existing format acceptance and working fallbacks until covered. Measure previewing and importing the same selection together.

## 4. Simplify sprite metadata after profiling

**Package** — `@manticore/project`. [Metadata preparation](../packages/project/src/atlas/export.ts) reads settings and versions serially, builds geometry and encodes MTA1. [Native metadata](src/metadata.rs) also encodes it. [Publication](../packages/project/src/project.ts) reads back the native file for a byte comparison.

- [ ] Measure file stats, settings reads, legacy alpha scans, geometry construction, encoding and verification separately on quad, mesh and animated projects. Try bounded concurrent reads with stable ordering first.
- [ ] Move legacy missing-alpha-crop scans to the existing native image path where supported. Move geometry construction only if it is significant and avoids sending expanded point arrays twice.
- [ ] Keep the TypeScript encoder as a test oracle. Retire the production double encode on the native path only after matching all validation rules and byte fixtures for rotations, meshes, slice9, names and animations. Preserve any path still requiring a TypeScript writer. Test changed inputs between load and publication, cancellation and rollback.

## Work to keep in TypeScript

| Area                                                                | Decision                                                                                                                                                                      |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `browser-core`, `font-renderer`, browser-facing `font-core` helpers | Keep browser face registration, missing-system-glyph fallback and display. Audit remaining Fontkit consumers after phase 3.                                                   |
| `export-core/adapter`, `project-core`                               | Keep typed IPC, editor models and snapshot mapping. The compositor, layout, runtime writer and binary validation already run in Rust. Preserve saved cache key compatibility. |
| `texture/atlas-output-pipeline`                                     | Keep job validation and progress types. Native code already handles margins, premultiplication and compression.                                                               |
| Image polygonizer, Delaunay and ray-casting adapters                | Keep immediate interactive mesh edits local. These kernels already use Rust/WASM. Continue using native batch preparation for imports.                                        |
| Project tree and Electron bridge                                    | Keep authorization, UI events and publication in Electron. Profile repeated tree searches in project-config-proxy.ts and try ID and parent indexes before adding IPC.         |

## Verification per change

Run focused checks first, then the relevant cross-workspace checks from the repository root.

```sh
cargo test --release --locked --manifest-path native/Cargo.toml -p manticore-tools -p bitmap-font-compositor
npm run test -w @snowb/font-engine -w @snowb/project-core
npm run test:glyph-binary -w @snowb/export-core
npm run test:runtime-binary-parity -w @snowb/export-core
npm run test:live-export -w @snowb/export-core
npm run test:bitmap-font-editor -w @manticore/desktop
npm run test -w @manticore/project
npm run test:native-atlas -w @manticore/desktop
npm run check
npm run lint
```

### Baseline run

Set `MANTICORE_PROFILE=1` for either smoke test to log successful native requests, queue-inclusive latency, request bytes, result payload bytes and Linux process high-water marks. The byte counters exclude progress events, browser crop callbacks and reply framing. Profiling JSON results carries extra serialization cost. Use the same setting for both runs.

On the mixed Lycian and fallback smoke fixture the unmodified pipeline passed the saved hashes. One run made 86 raster, 23 glyph, 20 outline and 20 textGlyph requests (389,166 bytes total across both directions). Four warm preview series of 20 frames had medians of 0.80–1.25 ms and p95 of 1.0–1.4 ms. The baked and composite rebuilds including polling took 323.5 and 325.0 ms. These single-run timings are diagnostic.

### Fused text results

The same editor fixture passed baked and composite preview hashes, MBF bytes and snapshot restoration. Text-related traffic fell to 97 requests and 280,351 bytes, including measurement and fallback. The initial rebuild samples (336.8 and 353.6 ms) were slower during concurrent builds, so the request reduction alone does not establish an editor latency improvement.

### Page ownership results

A separate alternating run of the old and fused text paths on 96 DejaVu Sans glyphs at 72 px (four warmups, 20 samples) reduced median batch time from 18.44 to 11.88 ms and p95 from 29.81 to 19.95 ms. MGLY bytes matched. This measured Node and the release worker without Electron.

Generation tokens and immutable page reuse reduced preview uploads from 1,126,889 to 521,262 bytes in the same editor fixture. Saved generation owns the buffers decoded from MBFP, skips canvas construction and passes them directly to the existing bounded project encoder. Live export still takes an independent copy. Saving borrows immutable pages until the codec copies them into the owned file. All editor hashes matched. Frame timings varied during concurrent checks, so these byte savings are the measured benefit. Saved generation can run without any live preview session. Keeping the project encoder avoids coupling publication to the lifetime of that session.

### Font inspection results

Compared the parsed font-info.json output against Fontkit for Noto Sans Lycian, DejaVu Sans, Ubuntu variable fonts, Nimbus Mono PS OTF, EB Garamond WOFF and Roboto Slab and Font Awesome WOFF2. Fields matched. Reviewed the transparent thumbnails for positioning and tested EOT wrapping, corrupt input, source replacement and destination conflicts. The native rasterizer can differ at antialiased edges.

An alternating Node benchmark of preview plus materialization for DejaVu Sans (four warmups, 20 samples) measured 52.79 ms median and 86.70 ms p95 with the prior in-process builder, 1.53 and 2.26 ms with a cached native inspection, and 8.44 and 15.25 ms with a freshly started native process. These exclude the dialog, project config update and renderer IPC.
