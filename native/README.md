# Native asset pipeline migration

Keep Electron responsible for window lifecycle, project authorization and UI. Move whole asset operations into a persistent Rust process, reusing the existing algorithm crates. Keep interactive mesh operations local to the renderer while measuring IPC latency.

## Generate an atlas

Run `npm run dev` and generate a rectangular or polygon sprite atlas. Linux x64 enables native generation by default in development and in the packaged app. A C toolchain is required to build libwebp. The distribution scripts package the executable outside ASAR in `resources/bin`. Launch with `MANTICORE_NATIVE_ATLAS=0` to use the existing pipeline or `MANTICORE_NATIVE_ATLAS=1` to explicitly enable native generation.

Choose **Cancel** in the generation dialog to stop the current atlas and skip the remaining batch. Completed atlases stay saved. The editor checks for cancellation before replacing output files. Once replacement begins it finishes the transaction. Closing the window also cancels its active job.

For a standalone smoke test from the repository root, run

```sh
npm run build:native --workspace @manticore/desktop
echo '{"id":1,"command":"pack_quad","images":[{"id":7,"width":28,"height":12}]}' | native/target/release/manticore-tools serve
```

Each request starts with a JSON header and a newline. For `encode_page`, a `margins` array of sprite rectangles identifies a sprite page. Omit it for fonts. The next width × height × 4 bytes are straight RGBA8 pixels, followed immediately by the next header. Each stdout line echoes the request ID. The `pack_quad` command returns a layout in `result` or null for no fit or empty input. The `pack_polygons` command packs a candidate square and reports each search iteration. The `render_sprites` command reports completed stages in `step` (colorMargins, png, webp), then returns true on success or false when the editor should use its existing decoder. Errors are returned in `error`. Reserve stderr for diagnostics. The process handles requests sequentially until EOF. Main starts it on demand and limits outstanding requests to eight. Electron queues requests and sends one at a time. Cancelling a queued request removes it. Cancelling an active request or exceeding its two-minute timeout stops the Rust process. Electron waits for it to close before removing staged files. The next request starts a fresh process. Jobs in other windows keep their place in the queue. Failures are surfaced to the caller.

## Rollout

1. **Rectangular layouts.** Reuse MaxRects with native Rust types. Move padding, square sizing, rotation and retries into Rust. Compare placements with WASM including boundary sizes and no-fit cases.
2. **Sprite generation.** Electron checks the open project, ownership and input versions, then supplies a private staging directory and crop settings from project storage. Rust reads up to four sources at once, composites pieces in placement order, applies color margins and writes a straight-alpha PNG preview, adaptive premultiplied WebP and binary MTA1 metadata. No raw pixels cross IPC on this path.

   - For polygon layouts, TypeScript normalizes input coordinates, chooses candidate sides and converts placement coordinates. The native packer runs eight generations per candidate and evaluates no-fit polygons in parallel using Rayon. Requests above 256 outlines or 8192 vertices use the existing WASM worker pool to limit the native job size.
   - Native decoders handle PNG, JPEG, BMP and static WebP. Transparent padding, other formats, sources above 4096 pixels on either axis, animated images, custom profiles and EXIF orientation requiring transforms use the browser path. Grayscale and 16-bit PNGs also fall back. When the renderer supplies a composited sprite page, Rust still applies the sprite margins and encodes the PNG and WebP textures. Decode and write errors fail the request.
   - Rust compares default and fast lossless libwebp encodings, then checks smaller lossy candidates against the existing per-tile error and alpha limits.
   - TypeScript assembles validated runtime records and assigns stable animation keys. Rust serializes quads, polygon and mesh pieces, slice nine, sprite names and animation streams. During rollout project storage compares the staged MTA1 file byte for byte with the TypeScript encoder and rechecks source versions before publication. A mismatch aborts the transaction.

3. **Verify and switch.** Compare metadata, preview and runtime pixels across representative projects. Measure cold and warm generation time and peak memory across processes for small, dense and 4096-square atlases. The Linux x64 AppImage passed an extract-and-run smoke test with native polygon packing, PNG import, quad packing, sprite export and layout reload. The Linux benchmark also cancels a separate native 4096-square export during WebP encoding and checks the previous output file, staging cleanup and process restart.
4. **Image import.** The dialog calls `inspect_images` in batches of 16. Rust decodes up to four files at a time, finds bounds at alpha > 1, checks transparency inside the crop and builds 256-square PNG thumbnails. Unsupported files use the original browser path. The project serializer retains its quad settings format. After validation and ID reservation, `import_images` copies sources and writes settings in parallel. Font source import still uses the font worker.

   For single and batch image edits, `prepare_image` reads the stored source, calculates alpha bounds at the selected threshold and runs the shared polygonizer and triangulator on the crop. Only final settings and geometry return to the renderer. Manual mesh editing stays local. The Electron test compares native and browser settings for rectangular and polygon outlines.

5. **Bitmap font output.** The renderer supplies composed pages and MBF records. Project storage validates names and version, then streams each page into Rust. Native encoding supports non-square pages, preserves straight alpha in the preview and uses the stricter font limits for WebP. A page above 64 megapixels sends the batch through the existing worker. Storage publishes all pages together after checking the version again.

6. **Standalone export.** Run `manticore-tools export-webp sprite|font <asset-directory> <new-directory>` or use [the npm commands](../packages/texture/README.md#export-webp-textures). This shares the editor encoder and reads preview PNGs directly. Font pages can also use legacy PNGs.

7. **GPU texture compression.** Run `manticore-tools compress <runtime.webp> <new-directory>` for a sprite or font page. The native DXT5 and ETC2 engines parallelize the blocks. See [texture commands](../packages/texture/README.md#compress-a-runtime-page). The editor currently has no bundle build action.

## Checks

The Electron test needs a display and a free loopback port 5173. It opens temporary profiles, imports fixtures and invokes the renderer atlas builder for quads, multi-piece polygons with animation, and mixed JPEG/WebP inputs. It checks exact layout, MTA1 and preview bytes. If WebP bytes differ, it compares every decoded channel using the same decoder. It also checks WebP progress, stale requests grayscale fallback, imported previews and main and side bitmap font pages. Font preview pixels are compared after PNG decoding. The stale request deliberately triggers an input version error in the Electron log.

```sh
cargo test --locked --manifest-path native/Cargo.toml
npm run test:native-atlas --workspace @manticore/desktop
npm run check --workspace poygon-pack-algo
npm run test --workspace polygon-pack
npm run test --workspace maxrects-packer-algo
npm run test --workspace atlas-rasterizer-algo
npm run test --workspace @manticore/project -- atlas-output
npm run test --workspace @manticore/desktop -- native-tools atlas-preview-builder auto-packing
```

## Linux atlas benchmark

Run `npm run benchmark:native-atlas --workspace @manticore/desktop` with a display, port 5173 free and Linux procfs mounted. Each fixture and backend gets a fresh Electron process and project. The timer covers the renderer builder through publication on disk. Startup, fixture import and output comparisons are excluded. Each `ATLAS_BENCH` line reports the baseline RSS in MiB and four runs with elapsed milliseconds and peak RSS in MiB. Sampling every 25 ms sums Electron processes and direct children including Rust. Shared pages may be counted more than once and brief peaks may be missed.

One Linux x64 run on an Intel i7-7500U used repeated synthetic RGBA tiles. Values in each cell are WASM / native. Repeat times are medians of three builds. Peak memory is the highest sample across all four builds.

| Atlas | Tiles | First build (ms) | Repeat (ms) | Peak RSS (MiB) | WebP (bytes) |
| --- | --- | ---: | ---: | ---: | ---: |
| 32 × 32 | 1 × 28² | 531 / 39 | 263 / 27 | 856 / 754 | 294 / 300 |
| 1024 × 1024 | 64 × 124² | 3,550 / 1,419 | 3,032 / 966 | 952 / 877 | 5,846 / 5,854 |
| 4096 × 4096 | 4 × 2044² | 37,716 / 12,829 | 37,548 / 12,744 | 1,975 / 1,327 | 54,412 / 52,832 |

All three final layouts, MTA1 files and preview PNGs matched byte for byte. Decoded WebP pixels matched. Adding the fast lossless candidate reduced the native 4096-square output from 180,426 to 52,832 bytes. The two smaller native files were six and eight bytes larger than WASM. File sizes and timings depend on the artwork and hardware.
