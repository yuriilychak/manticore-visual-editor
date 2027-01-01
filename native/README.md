# Native asset pipeline

Electron owns project authorization, staging, publication and cancellation. The desktop app builds and runs `manticore-tools` for asset operations. The Cargo workspace contains the executable, both packers, the sprite rasterizer, GPU compression, color margins, font workers and shared image polygonizer. The bitmap font compositor also links the MaxRects crate. The production renderer uses WASM for interactive mesh geometry. Bitmap font generation, preview and snapshot validation run through native workers.

Interactive mesh edits need immediate geometry results. The [font workers](FONT_WORKERS.md) link the shared Rust compositor for generation. The native tool handles final page encoding for both sprites and fonts.

## Generate an atlas

Run `npm run dev` and generate a rectangular or polygon sprite atlas. The build needs a C compiler for libwebp and a C++ compiler for etcpak. The Linux x64 distribution packages the executable outside ASAR in `resources/bin`. The old `MANTICORE_NATIVE_ATLAS` flag has been retired.

Choose **Cancel** in the generation dialog to stop the current atlas and skip the remaining batch. Completed atlases stay saved. The editor checks for cancellation before replacing output files. Once replacement begins it finishes the transaction. Closing the window also cancels its active job.

For a standalone smoke test from the repository root, run

```sh
npm run build:native --workspace @manticore/desktop
echo '{"id":1,"command":"pack_atlas","algorithm":"auto","images":[{"id":7,"width":28,"height":12}]}' | native/target/release/manticore-tools serve
```

Each request starts with a JSON header and a newline. The `encode_pages` command takes a list of pages with a `font` flag for WebP quality and optional `margins` rectangles in x, y, width, height order. Each page contributes width × height × 4 straight RGBA8 bytes in header order. Each response starts with a JSON line that echoes the request ID. Successful `compose_font` responses include a `buffers` array of byte lengths followed immediately by those binary payloads in order. The `pack_atlas` command returns one layout in `result` or null for no fit or empty input. The `render_sprites` command reports completed stages in `step` (colorMargins, png, webp), then returns true on success. Without a crop decoder it returns false for unsupported sources. Errors are returned in `error`. Reserve stderr for diagnostics. The process handles requests sequentially until EOF. Main starts it on demand and limits outstanding requests to eight. Electron queues requests and sends one at a time. Cancelling a queued request removes it. Cancelling an active request or exceeding its two-minute timeout stops the Rust process. Electron waits for it to close before removing staged files. The next request starts a fresh process. Jobs in other windows keep their place in the queue. Failures are surfaced to the caller.

## Packing API

Call `packAtlas(images, algorithm, onProgress?, jobId?)` from the desktop bridge. The native request uses `command: "pack_atlas"` with the same `images` and `algorithm` fields. The renderer sends the entire atlas once. Rust validates geometry, chooses square sizes and retries placement.

Each image has an `id`, `width` and `height`. Omit `polygons` for a plain rectangle. Otherwise supply one flat integer coordinate array per outline, such as `[[10,20,18,20,10,28]]`. The optional `originX` and `originY` give the cropped sprite origin in the same coordinate space and default to zero.

- `auto` is the default. MaxRects handles atlases where every image is a rectangle or a single full-image axis-aligned quad. Other atlases use polygon packing with a rectangular fallback for large jobs.
- `maxrects` packs rectangular bounds. For irregular or multi-piece images each outline keeps its own placement.
- `polygon` forces polygon packing, including for rectangles, without a MaxRects fallback.

The result contains `width`, `height` and `items`. Each item identifies its source image and reports atlas coordinates, local offsets and rotation. Polygon pieces also carry their original `polygonIndex`. Polygon progress goes from 0 to 8 for each attempted size.

## Execution and threading

1. **Rectangular layouts.** Rust handles padding, square sizing, rotation and retries using MaxRects.
2. **Sprite generation.** Electron checks the open project, ownership and input versions, then supplies a private staging directory and crop settings from project storage. Rust reads up to four sources at once, composites pieces in placement order, applies color margins and writes a straight-alpha PNG preview, adaptive premultiplied WebP and binary MTA1 metadata. For native image formats no raw pixels cross IPC.

   - For polygon layouts, Rust normalizes input coordinates, chooses candidate sides and converts placement coordinates. The native packer runs eight generations per candidate and evaluates no-fit polygons in parallel using Rayon. Above 256 outlines or 8192 vertices, automatic mode first packs bounds with MaxRects. It then tries smaller squares from the polygon area lower bound using a column skyline. If MaxRects fails it tries up to 4096. The skyline uses four rotations, conservative per-column spans and two pixels of padding. It avoids the quadratic pair cache and retains the rectangular result if no smaller candidate fits. This heuristic cannot fill enclosed holes. Eight progress events track the number of placed shapes.
   - Rayon calculates margins from immutable source pixels in batches of up to 64 clusters and one megapixel. Larger clusters run alone. Results are written in placement order because polygon bounds may overlap.
   - Native decoders handle PNG, JPEG, BMP and static WebP. Other formats, sources above 4096 pixels on either axis, animated images, custom profiles and EXIF orientation requiring transforms use the browser path. Grayscale and 16-bit PNGs also fall back. Rust asks for one clipped rectangle at a time by emitting `decode` with the source ID and rectangle. With `can_decode` enabled, the bridge writes one layout byte followed by exactly width × height × 4 packed bytes. Bits 0, 1 and 2 indicate blue-first order, opaque X and premultiplication. Rust expands the crop, draws it and checks transparent rotation borders before applying margins. The renderer never assembles a sprite page. Decode and write errors fail the request.
   - Rust uses fast lossless WebP as a size ceiling. On sprite pages from 1,048,576 to 16,777,216 pixels with multiple Rayon threads, the default lossless search runs alongside the three lossy trials. Both searches share the premultiplied pixels. Smaller lossy candidates must pass the per-tile error and alpha limits. Ties favor default lossless, then fast lossless, then the first passing lossy quality. Fonts parallelize across pages instead. Set `RAYON_NUM_THREADS=1` to serialize Rayon work when memory is limited.
   - Project storage reads settings and versions for up to eight images concurrently. Rust scans legacy images with missing alpha bounds when supported. TypeScript assembles geometry and assigns stable animation keys. Rust validates and writes MTA1 once for quads, polygons, meshes, slice nine, names and animations. Project storage rechecks versions before publication. The atlas smoke test enables `MANTICORE_VERIFY_MTA=1` to compare staged bytes with the independent TypeScript encoder. Custom metadata writers always receive this check. A mismatch aborts publication.

3. **Verification.** The smoke test compares browser and native decoding with the same native packers and page encoder. The Linux x64 AppImage passed an extract-and-run smoke test with native polygon packing, PNG import, quad packing, sprite export and layout reload. The Linux benchmark also cancels a separate native 4096-square export during WebP encoding and checks the previous output file, staging cleanup and process restart.
4. **Image import.** The dialog calls `inspect_images` in batches of 16. Rust decodes up to four files at a time, finds bounds at alpha > 1, checks transparency inside the crop and builds 256-square PNG thumbnails. Unsupported files use the original browser path. The project serializer retains its quad settings format. After validation and ID reservation, `import_images` copies sources and writes settings in parallel. Font source import still uses the font worker.

   For single and batch image edits, `prepare_image` reads the stored source, calculates alpha bounds at the selected threshold and runs the shared polygonizer and triangulator on the crop. Only final settings and geometry return to the renderer. Manual mesh editing stays local. The Electron test compares native and browser settings for rectangular and polygon outlines.

5. **Bitmap font output.** The renderer forwards pages and MBF records produced by the native compositor. Project storage validates names and version, then streams each page into Rust. Native encoding supports non-square pages, preserves straight alpha in the preview and uses the stricter font limits for WebP. The `encode_pages` command reads consecutive RGBA buffers in header order and runs up to four pages in parallel with Rayon. Electron limits batches by available CPUs, free memory and 64 MiB of raw pixels. Each progress event identifies its zero-based page. Larger pages run individually up to the WebP limit of 16383 pixels per axis. Storage publishes all pages together after checking the version again.

6. **Standalone export.** Run `manticore-tools export-webp sprite|font <asset-directory> <new-directory>` or use [the npm commands](../packages/texture/README.md#export-webp-textures). This shares the editor encoder and reads preview PNGs directly. Font pages can also use legacy PNGs.

7. **GPU texture compression.** Generate uses Rayon to encode strips of 16 rows with etcpak from the same premultiplied pixels used for WebP. For existing WebPs run `manticore-tools compress <runtime.webp> <new-directory>` for a sprite or font page. The native DXT5 and ETC2 engines parallelize the blocks. See [texture commands](../packages/texture/README.md#compress-a-runtime-page). The editor currently has no bundle build action.

## Checks

The Electron test needs a display and an available loopback port. It opens temporary profiles, imports fixtures and invokes the renderer atlas builder for quads, multi-piece polygons with animation, and mixed JPEG/WebP inputs. It checks exact layout, MTA1 and preview bytes. If WebP bytes differ, it compares every decoded channel using the same decoder. It also checks WebP progress, stale requests grayscale fallback, imported previews and main and side bitmap font pages. Font preview pixels are compared after PNG decoding. The stale request deliberately triggers an input version error in the Electron log.

```sh
cargo test --locked --workspace --manifest-path native/Cargo.toml
npm run test:native-atlas --workspace @manticore/desktop
cargo test --locked --manifest-path native/Cargo.toml -p atlas-rasterizer
npm run test --workspace @manticore/project -- atlas-output native-tools
npm run test --workspace @manticore/desktop -- atlas-preview-builder
```

## Font and atlas measurements

Set `MANTICORE_PROFILE=1` when running the bitmap font editor or native atlas smoke test to log native request counts, payload sizes, queue-inclusive latency and Linux memory high-water marks. Profiling adds serialization overhead. Byte counts exclude progress, crop callbacks and reply framing.

Local comparisons used four warmups and 20 timed samples per path. The table shows median operation times. Full editor latency under memory pressure and during multilingual edits remains unmeasured.

| Operation | Original | Native pipeline |
| --- | ---: | ---: |
| 96 DejaVu Sans glyphs at 72 px | 18.44 ms | 11.88 ms |
| DejaVu Sans preview and import | 52.79 ms | 8.44 ms fresh, 1.53 ms cached |
| Prepare 500 animated quads | 147.52 ms | 84.57 ms |
| Prepare 500 animated meshes | 151.29 ms | 85.02 ms |
| Find alpha bounds in a legacy 1024² PNG | 29.70 ms with cached Canvas fields | 4.50 ms |

The mixed Lycian and fallback editor fixture went from 149 to 97 text requests. Reusing preview pages reduced uploads from 1,126,889 to 521,262 bytes. Baked and composite preview hashes and MBF bytes matched. Saved exports use the project encoder because they can run without a live editor session.

## Linux atlas benchmark

Run `npm run benchmark:native-atlas --workspace @manticore/desktop` with a display, a free loopback port and Linux procfs mounted. Each fixture and decoder gets a fresh Electron process and project. The timer covers the renderer builder through publication on disk. Startup, fixture import and output comparisons are excluded. Each `ATLAS_BENCH` line reports the baseline RSS in MiB and four runs with elapsed milliseconds, native process CPU milliseconds across all threads and peak RSS in MiB. CPU time comes from Linux process statistics at clock-tick resolution. Sampling every 25 ms sums Electron processes and direct children including Rust. Shared pages may be counted more than once and brief peaks may be missed.

### Decoder comparison on January 1, 2027

This Linux x64 run on an Intel i7-7500U used synthetic RGBA tiles before the workspace cleanup. Both paths used native packing and encoding. Browser decoding also used the renderer rasterizer. The table lists browser / native values. Repeat and CPU columns are independent medians of the final three runs. Peak memory is the highest sample across all four builds.

| Atlas | Tiles | First build (ms) | Repeat (ms) | Rust CPU (ms) | Peak RSS (MiB) |
| --- | --- | ---: | ---: | ---: | ---: |
| 32 × 32 | 1 × 28² | 399 / 276 | 425 / 180 | 10 / 10 | 817 / 739 |
| 1024 × 1024 | 64 × 124² | 3801 / 2416 | 3002 / 2818 | 1720 / 1810 | 910 / 854 |
| 4096 × 4096 | 4 × 2044² | 34815 / 40986 | 34138 / 48763 | 28090 / 33810 | 1506 / 1275 |

All layouts, metadata, PNGs and WebPs matched byte for byte. Cancellation and restart passed. The large native run overlapped with other CPU work, including a packing test. Its warm times ranged from 39 to 59 seconds. Repeat on an idle machine with production assets before drawing throughput conclusions. The native process used less than one core on average across the large builds. This measurement includes time spent waiting on Electron and disk.

### Native WebP parallelism

On the same machine, a separate test sent one `render_sprites` request per fresh release process using four 2044 × 2044 tiles in a 4096 × 4096 atlas. The timer covered sending the prepared request through receiving the final reply. The three runs per version produced identical PNG, WebP and MTA files.

| WebP search | Elapsed range (s) | Median (s) | Peak process RSS (MiB) |
| --- | ---: | ---: | ---: |
| Sequential | 20.7–32.2 | 28.8 | 470 |
| Parallel | 13.4–20.7 | 18.8 | 657 |

The parallel search trades memory for elapsed time. These figures exclude Electron and project publication. System load varied across runs.

The lossy search now imports RGBA directly into libwebp's YUVA color and alpha planes once per page. It reuses those planes and the output buffer for qualities 75, 85 and 95. This avoids a 64 MiB intermediate ARGB copy for a 4096 × 4096 page. The lossless search still uses the original RGBA pixels. When updating libwebp, run `cargo test --locked --manifest-path native/Cargo.toml page::yuva` to compare every trial against a fresh RGBA encode.

In a follow-up comparison on the same fixture, three alternating runs per parallel encoder produced identical files. The highest native process RSS fell from 664.5 to 606.8 MiB. Median elapsed time went from 19.8 to 20.8 seconds. The original runs varied from 15.3 to 24.6 seconds, so the effect on throughput is uncertain.

### Historical WASM comparison

Before the desktop switch, one Linux x64 run on an Intel i7-7500U used repeated synthetic RGBA tiles. Values in each cell are WASM / native. Repeat times are medians of three builds. Peak memory is the highest sample across all four builds.

| Atlas | Tiles | First build (ms) | Repeat (ms) | Peak RSS (MiB) | WebP (bytes) |
| --- | --- | ---: | ---: | ---: | ---: |
| 32 × 32 | 1 × 28² | 531 / 39 | 263 / 27 | 856 / 754 | 294 / 300 |
| 1024 × 1024 | 64 × 124² | 3,550 / 1,419 | 3,032 / 966 | 952 / 877 | 5,846 / 5,854 |
| 4096 × 4096 | 4 × 2044² | 37,716 / 12,829 | 37,548 / 12,744 | 1,975 / 1,327 | 54,412 / 52,832 |

All three final layouts, MTA1 files and preview PNGs matched byte for byte. Decoded WebP pixels matched. Adding the fast lossless candidate reduced the native 4096-square output from 180,426 to 52,832 bytes. The two smaller native files were six and eight bytes larger than WASM. File sizes and timings depend on the artwork and hardware.
