# Texture packages

This folder groups the packages that transform source images into packed, optimized texture atlases for the editor. Keeping them together makes the texture pipeline explicit and leaves `packages/` available for other product domains, such as particles, fonts, and animations.

## Current atlas pipeline

1. `image-polygonizer` optionally derives opaque polygons from source images.
2. The [native packing API](../../native/README.md#packing-api) places rectangular or polygonal image regions into atlas pages.
3. The [native rasterizer](../../native/crates/atlas-rasterizer) draws decoded RGBA pixels into a square sprite page with polygon clipping and quarter-turn rotations.
4. Rust applies color margins around sprite or glyph rectangles and writes a straight-alpha `.preview.png`. It premultiplies the RGBA page once and encodes `.webp`, `.dxt5` and `.etc2` from those pixels. All three formats retain the original alpha as input. Block compression can quantize it.
5. Project storage commits the staged images with the sprite layout and [runtime metadata](../../docs/binary-formats/sprite-atlas.md) or versioned bitmap font binaries.

See the [native pipeline](../../native/README.md#execution-and-threading) for worker ownership and cancellation. Game-side verification is still open. Check that the WebP loader preserves premultiplied bytes and compare translucent edges against DXT5 and ETC2 in the game renderer.

The Rust crates for image polygonization, rasterization and color margins belong to the [native Cargo workspace](../../native/Cargo.toml). Only image polygonization and color margins also have renderer builds for mesh editing and font tools. Each shared algorithm has the following layout where applicable.

- `adapter/` is the TypeScript/browser-facing API, including workers and WASM loading.
- `core/` is the Rust/WASM implementation of the CPU-intensive algorithm.

## Export WebP textures

Generate already writes WebP. To export textures separately, run these commands from the repository root with a numbered asset folder and a new output directory. Each command builds the native tool and exports only the textures. The WebP encoder supports up to 16383 pixels per axis. Editor generation and the source files stay unchanged.

```bash
npm run export:webp -w atlas-output-pipeline -- sprite /project/src/assets/00070 /tmp/sprite-output
npm run export:webp -w atlas-output-pipeline -- font /project/src/assets/00267 /tmp/font-output
```

Sprite export reads `atlas.preview.png` and writes `atlas.webp`. Font export reads the matching preview PNG (or legacy PNG) for each `.mbf` in `generated/` and retains each filename stem. Sprite and bitmap font WebPs contain premultiplied RGBA. Decode directly to RGBA8 and skip automatic premultiplication on upload. Use `ONE, ONE_MINUS_SRC_ALPHA` for both sprite and font blending. Both PNG previews use straight alpha.

The native encoder tests WebP qualities 75, 85 and 95 against exact lossless WebP, then keeps the smallest passing result. It rejects decoded RGB channels above alpha, checks alpha equality and limits per-channel changes including transparent margin colors to 32 levels for sprites and 16 for fonts. In each 8×8 tile the root mean square error of composited RGB across visible pixels must stay within 8 levels for sprites or 4 for fonts. These initial thresholds require visual tuning on more assets.

## Compress a runtime page

Run the native compressor on a generated premultiplied WebP and supply a new directory for the output.

```sh
npm run compress:runtime -w atlas-output-pipeline -- /project/src/assets/00070/atlas.webp /tmp/atlas-blocks
```

The command writes headerless `atlas.dxt5` and `atlas.etc2` blocks and prints the original and padded dimensions as JSON. It repeats edge pixels to align to 4 × 4 blocks. It accepts static WebP up to 8192 pixels per axis and rejects channels above alpha. Use runtime pages only. The compressor does not multiply RGB by alpha again. Editor generation writes both formats directly from the lossless source before WebP encoding.

## Rust geometry conventions

Store atlas dimensions, placements, and local vertex coordinates as `u16`. A 4096 px edge fits, including the exclusive right and bottom bounds. Use `i16` for signed pixel coordinates within that range. Keep counts up to 256 in `u16` and zero-based sprite vertex indices in `u8`. Use `u8` for rotation slots, with four quarter turns in the rasterizer and up to 16 slots in polygon packing.

Validate WASM arguments before narrowing. Widen to `usize` before computing row strides, buffer lengths and pixel indices. A 4096 × 4096 RGBA page needs 67,108,864 bytes. Use wider arithmetic for geometry products, scaled coordinates and fractional intersections. Preserve the existing WASM array types and on-disk metadata encodings at package boundaries.

## Packages

### `image-polygonizer`

Converts image alpha masks into simplified polygons and triangulation data. Polygon data can improve packing efficiency and is retained with the image project data.

### `maxrects-packer`

Provides fast rectangle-based bin packing using the MaxRects algorithm. The [Rust crate](../../native/crates/maxrects-packer) is shared with the bitmap font compositor.

### `polygon-pack`

The [Rust crate](../../native/crates/polygon-pack) computes no-fit polygons in parallel and nests irregular shapes. It is used for polygon-aware packing where rectangle packing would waste too much atlas space.

### `texture-atlas-clusterizer`

The [Rust margin processor](../../native/crates/texture-atlas-clusterizer) processes sprite and font clusters to add color margins around transparent edges. This avoids color bleeding between sprites when GPUs sample, filter, or mipmap atlas textures.

### `texture-compressor`

Compresses completed atlas pixels to GPU-friendly ETC2 and DXT5 formats. The [native encoder](../../native/src/compress.rs) parallelizes etcpak with Rayon. The Rust texture crate provides independent decoders for verification. Run `cargo test --locked --manifest-path native/Cargo.toml -p texcompress` from the repository root.

## Adding related packages

Place a package here when its primary responsibility is image processing, texture preparation, atlas construction, or GPU texture encoding. Keep general project data and future non-texture domains outside this folder.
