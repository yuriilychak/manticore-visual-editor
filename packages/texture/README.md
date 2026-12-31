# Texture packages

This folder groups the packages that transform source images into packed, optimized texture atlases for the editor. Keeping them together makes the texture pipeline explicit and leaves `packages/` available for other product domains, such as particles, fonts, and animations.

## Current atlas pipeline

1. `image-polygonizer` optionally derives opaque polygons from source images.
2. `atlas-packer` places rectangular or polygonal image regions into atlas pages.
3. `atlas-rasterizer` draws decoded RGBA pixels into a square sprite page with polygon clipping and quarter-turn rotations.
4. `atlas-output-pipeline` runs a bounded Node worker pool. For sprite pages it applies margins with `texture-atlas-clusterizer`, encodes a straight-alpha preview and premultiplies the runtime PNG. Bitmap font pages keep their existing margins and PNG, DXT5 and ETC2 outputs.
5. Project storage commits the staged images with the sprite layout and [runtime metadata](ATLAS_METADATA_PROPOSAL.md) or versioned bitmap font binaries.

See the [shared atlas output contract and implementation log](ATLAS_OUTPUT_PIPELINE_PROPOSAL.md) for progress, ownership and alpha handling.

The packages use the same two-layer layout where applicable:

- `adapter/` is the TypeScript/browser-facing API, including workers and WASM loading.
- `core/` is the Rust/WASM implementation of the CPU-intensive algorithm.

## Rust geometry conventions

Store atlas dimensions, placements, and local vertex coordinates as `u16`. A 4096 px edge fits, including the exclusive right and bottom bounds. Use `i16` for signed pixel coordinates within that range. Keep counts up to 256 in `u16` and zero-based sprite vertex indices in `u8`. Use `u8` for rotation slots, with four quarter turns in the rasterizer and up to 16 slots in polygon packing.

Validate WASM arguments before narrowing. Widen to `usize` before computing row strides, buffer lengths and pixel indices. A 4096 × 4096 RGBA page needs 67,108,864 bytes. Use wider arithmetic for geometry products, scaled coordinates and fractional intersections. Preserve the existing WASM array types and on-disk metadata encodings at package boundaries.

## Packages

### `atlas-packer`

The high-level atlas orchestration API used by the editor. It selects the appropriate packing strategy and combines the lower-level rectangle and polygon packers into atlas placement results.

### `image-polygonizer`

Converts image alpha masks into simplified polygons and triangulation data. Polygon data can improve packing efficiency and is retained with the image project data.

### `maxrects-packer`

Provides fast rectangle-based bin packing using the MaxRects algorithm. It is used when atlas content can be packed as rectangles and exposes browser workers for parallel work.

### `polygon-pack`

Provides no-fit-polygon placement and nesting for irregular image shapes. It is used for polygon-aware packing where rectangle packing would waste too much atlas space.

### `texture-atlas-clusterizer`

Processes atlas sprite clusters to add color margins around transparent edges. This avoids color bleeding between sprites when GPUs sample, filter, or mipmap atlas textures.

### `texture-compressor`

Compresses completed atlas pixels to GPU-friendly ETC2 and DXT5 formats. Compression runs in workers so long-running image work does not block the editor UI.

## Adding related packages

Place a package here when its primary responsibility is image processing, texture preparation, atlas construction, or GPU texture encoding. Keep general project data and future non-texture domains outside this folder.
