# TypeScript to Rust migration plan

The audit at `bcf5fa1` identified repeated pixel transfers, font parsing and serial file reads. The steps below record implementation decisions and measured results. Use that revision for the original microbenchmarks.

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

- [x] Add opt-in native request, payload, latency and memory reporting to the desktop smoke runs.
- [x] Capture reference editor hashes and preview frame timings. Compare isolated operations in alternating runs with four warmups and 20 timed samples per path.
- [x] Record the scope of each measurement below. Full editor latency across multilingual edits, cancellations, worker counts and memory pressure remains unmeasured. The operation timings cannot establish a whole-editor speedup.

## 1. Fuse text rasterization and effects

**Packages** — `@snowb/font-engine`, `@snowb/export-core`, `@manticore/project`.

The original [FontWorkerPool](../packages/bitmap-fonts/font-engine/src/FontWorkerPool.ts) flow sent base64 masks through Electron and expanded them in a browser worker before returning them to Rust. A batch of 128 masks at 128² expanded from 2 MiB of alpha to 8 MiB of RGBA before effects.

- [x] Refactor the rasterizer to return typed metrics, masks and paths internally. Add a batched text operation in the existing [font session](src/fonts/mod.rs). Supply ordered source IDs, axes, size, sharpness, letters and common style once per chunk. Send binary pattern data once. Reuse the compositor and existing Rayon pool, batch limits and cancellation behavior.
- [x] Return ordered metrics, final MGLY bytes and trim bounds, with explicit missing indices. Keep measurement metrics-only. Avoid sending alpha, paths and intermediate RGBA across IPC for supported glyphs. Split oversized batches by bytes as well as count.
- [x] Dispatch only missing glyphs to the browser fallback and merge by original index. Preserve whitespace, advances, negative bearings, repeated letters, fallback order, per-chunk reuse and superseded edits. Keep browser image handling separate.
- [x] Check single-thread and multi-thread output, ordered fallback and the baked and composite editor reference hashes. Remove the imported-mask round trip. The reference fixtures cover a subset of possible fonts and effects.

## 2. Reduce page copies on save, restore and export

**Packages** — `@snowb/font-engine`, `@snowb/project-core`, `@manticore/project`.

[PageCache](../packages/bitmap-fonts/font-engine/src/atlasPageCache.ts) copies pixels for display. [Snapshot capture](../packages/bitmap-fonts/project-core/src/glyphLayerCache.ts), [MBFP framing](../packages/bitmap-fonts/project-core/src/codec.ts) and [runtime export](../packages/bitmap-fonts/font-engine/src/runtime.ts) also copy bytes for different ownership needs. A preview upload already persists in the font worker. The project encoder runs in a separate process.

- [x] Borrow immutable snapshot pages until serialization, skip canvases on saved export and retain independent live export buffers.
- [x] Reuse unchanged packed preview pages by session and generation. Keep deriving margins from placements. Compare streaming with a prototype using worker-owned pixels.
- [x] Limit preview storage to 512 MiB per session, reject stale tokens and replace superseded pages. Keep MBFP v3 self-contained.
- [x] Check restoration, live export, editor hashes and texture outputs. Keep the existing project encoder, version checks and rollback for publication.

## 3. Share font inspection between import and editor

**Package** — `@manticore/project`. This is independent of page retention.

The original [preview](../packages/project/src/import-asset-file-pool/font-preview.ts) and [asset builder](../packages/project/src/import-asset-file-pool/font-asset-builder.ts) parsed the same font independently. The new path shares [native normalization](src/fonts/source.rs) with the editor.

- [x] Add a bounded inspection batch using the existing normalizer, face metadata, Rustybuzz shaping and native rasterization. Preserve sample priority, first-face selection, glyph count, names, sorted ranges, Unicode block counts and the existing preview dimensions. Stop searching once the fallback sample is full.
- [x] Route the preview handlers in [desktop main](../apps/desktop/src/main.ts) and [project IPC](../packages/project/src/electron-ipc.ts) plus the asset worker through the same implementation. Reuse inspection results only for unchanged source bytes. Preserve original source files, per-file failures and input order.
- [x] Test TTF, OTF, WOFF, WOFF2, uncompressed EOT, variable fonts, sparse symbol sets and malformed files. Match font-info.json fields exactly and review preview differences in shaping, centering and antialiasing. Preserve existing format acceptance and working fallbacks until covered. Measure previewing and importing the same selection together.

## 4. Simplify sprite metadata after profiling

**Package** — `@manticore/project`. [Metadata preparation](../packages/project/src/atlas/export.ts) previously read settings and versions serially. [Publication](../packages/project/src/project.ts) compared a second encoding with the [native writer](src/metadata.rs) on every build.

- [x] Profile preparation and revalidation for animated quad and mesh atlases. Bound concurrency to eight images and retain placement order.
- [x] Batch missing alpha bounds in Rust with a compatibility fallback. Keep inexpensive geometry construction in TypeScript.
- [x] Validate and encode MTA1 once in native builds. Preserve TypeScript serialization for compatibility and independent smoke comparisons. Check rotation, mesh, slice nine, names, animations, stale input and rollback.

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

A separate alternating run of the old and fused text paths on 96 DejaVu Sans glyphs at 72 px (four warmups, 20 samples) reduced median batch time from 18.44 to 11.88 ms and p95 from 29.81 to 19.95 ms. MGLY bytes matched. This measured Node and the release worker without Electron.

### Page ownership results

Generation tokens and immutable page reuse reduced preview uploads from 1,126,889 to 521,262 bytes in the same editor fixture. Saved generation owns the buffers decoded from MBFP, skips canvas construction and passes them directly to the existing bounded project encoder. Live export still takes an independent copy. Saving borrows immutable pages until the codec copies them into the owned file. All editor hashes matched. Frame timings varied during concurrent checks, so these byte savings are the measured benefit. Saved generation can run without any live preview session. Keeping the project encoder avoids coupling publication to the lifetime of that session.

A prototype compared streaming a synthetic 256² RGBA page to cloning a page already held by the worker. Median encoding time was 58.03 ms streamed and 38.13 ms retained, with p95 of 95.51 and 91.06 ms. PNG, WebP, DXT5 and ETC2 bytes matched. The prototype excludes initial retention and project staging. It suggests a potential live-export improvement, but saved exports have no guaranteed resident page.

### Font inspection results

Compared the parsed font-info.json output against Fontkit for Noto Sans Lycian, DejaVu Sans, Ubuntu variable fonts, Nimbus Mono PS OTF, EB Garamond WOFF and Roboto Slab and Font Awesome WOFF2. Fields matched. Reviewed the transparent thumbnails for positioning and tested EOT wrapping, corrupt input, source replacement and destination conflicts. The native rasterizer can differ at antialiased edges.

An alternating Node benchmark of preview plus materialization for DejaVu Sans (four warmups, 20 samples) measured 52.79 ms median and 86.70 ms p95 with the prior in-process builder, 1.53 and 2.26 ms with a cached native inspection, and 8.44 and 15.25 ms with a freshly started native process. These exclude the dialog, project config update and renderer IPC.

### Sprite metadata results

Paired runs used 500 synthetic 24 × 24 sprites and a 500-frame animation on a 1024² atlas. Times in milliseconds show median and p95 for each step, excluding rendering and compression.

| Step           | Original median | New median | Original p95 | New p95 |
| -------------- | --------------: | ---------: | -----------: | ------: |
| Prepare quads  |          147.52 |      84.57 |       422.16 |  138.36 |
| Recheck quads  |           57.16 |      28.08 |       146.17 |   56.39 |
| Prepare meshes |          151.29 |      85.02 |       170.16 |  111.29 |
| Recheck meshes |           55.35 |      28.10 |        67.53 |   39.28 |

Geometry construction took 2.4–5.7 ms in isolation and TypeScript serialization took 1.67–2.59 ms. Batching file reads accounted for most of the gain. For a legacy 1024² PNG the optimized Canvas fallback and native scan returned identical bounds, with medians of 29.70 and 4.50 ms respectively. The Electron atlas smoke test passed with independent metadata verification enabled.
