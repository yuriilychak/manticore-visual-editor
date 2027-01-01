# Native bitmap font workers

The desktop starts a dedicated native process per editor window. It releases that process when the editor closes, the window navigates or the renderer exits. The process accepts up to 256 distinct sources totaling 256 MiB. Each source is limited to 64 MiB.

- `open_font` consumes a binary source, unwraps uncompressed EOT, extracts the first TTC face or decompresses WOFF/WOFF2. The response includes a session ID, metrics, variation axes and named instances. Validation requests retain no source.
- `raster_glyphs` looks up a single Unicode scalar in source order, applies variation and sharpness settings and rasterizes coverage with tiny-skia. A missing glyph returns null for system fallback. An empty outline retains its advance. Only metrics leave the worker.
- `textBatch` accepts a JSON batch header and one shared GBRQ style. Rayon applies the style to each native raster and vector path in source order. An empty response buffer identifies a missing glyph, and one zero byte marks whitespace. Each drawable result contains two signed little-endian i32 trim offsets, MGLY bytes and optional 16-byte bounds. The browser receives only missing letters for fallback.
- `font_pairs` scans bounded ranges using legacy kerning or Rustybuzz shaping. The compositor merges these values with manual edits.
- `encode_pages` accepts straight-alpha pages and placements for [shared native output](README.md). Both sprite and font pages use the same margin, premultiplication and compression code.
- `compose_font` uses the Rust compositor for glyph effects, outline rasterization, image scaling, mip planning, metrics, kerning, baked or composite packing, atlas directories and MBF serialization. A request carries an operation and byte lengths followed by raw buffers. The worker reads the full batch before decoding and returns ordered binary results. Glyph, outline and mip join batches run on Rayon. Each direction allows up to 128 buffers and 256 MiB per batch, except for the 512 MiB preview upload.
- `previewSource` takes the MATL directory followed by its straight-alpha pages. Rust validates the page lengths and indexes glyph placements by code point and mip level. A successful upload returns an eight-byte generation token and replaces the previous snapshot. `previewUpdate` takes that token, a new directory and page buffers. Empty entries reuse unchanged pages at the same index. The worker checks the token and the total retained size before moving buffers. A rejected upload preserves the previous snapshot. The session owns the buffers until replacement or close.
- `layout` accepts PLY1 or PLY2 metrics. `preview` accepts a PRV1 frame request and returns straight RGBA pixels. The editor serializes preview requests, skips superseded frames and reuses the last layout when possible.
- `textGlyph` returns the glyph binary followed by its 16-byte trim and dimensions. `imageGlyph` appends 20 bytes for dimensions, padding and the location of the preview within the binary. Browser workers transfer the shared buffer once. `grid` extracts masks from the browser canvas for system fallback glyphs.

## Editable project snapshots

- `encodeProject` receives a little-endian u32 payload length followed by UTF-8 JSON. It validates the cache version and binary references and writes the MBFP v3 prefix. The renderer snapshots the raw byte views before awaiting IPC and attaches them after the prefix.
- `decodeProject` receives the complete file size as a little-endian u32 followed by the declared header and metadata. Rust checks the version, metadata length and binary ranges. The renderer maps validated JSON and raw sections back into the editor model. Page pixels stay local during framing.
- `editorFont` writes the editor directory. `validateAtlas`, `validateMetrics` and `validateKerning` check saved directories. `validateGlyph` checks a scalar ID, mip count and source type against each retained glyph. Batches run on Rayon and preserve order.

The [compositor](crates/bitmap-font-compositor) is linked directly into the native worker. Browser workers prepare requests and handle system font fallback. The renderer schedules work, caches intermediate buffers and maps project objects to and from JSON. Standalone tools use the same executable. The editor smoke test compares visible frames and runtime binaries with saved reference hashes.

## Remaining generation work

- Keep intermediate glyph and atlas buffers in the worker process across requests to reduce IPC copies.
- Preserve the current fallback and manual kerning rules. Verify pattern fills, gradients, outlines, shadows, composite layers and baked glyphs against saved projects.
- Keep page placement and directory serialization deterministic. Reuse the native page encoder and version-checked publication transaction. Return only changed previews and final metadata over IPC.
- Compare one worker with multiple workers using the same TTF, OTF, TTC and variable sources. Include spaces, negative bearings, combining marks, non-Latin text, mixed fallback faces and image glyphs. Check metrics, pixels, restored MBFP snapshots, MBF output and cancellation. Measure peak memory and edit latency on large character sets before retiring the existing worker path.

## Import inspection

The main project worker handles `inspect_fonts` in groups of up to 16 files with at most four parallel reads. A preview returns PNG bytes. An import writes the original bytes, metadata and preview into a newly created directory and returns one success byte or an error message. An empty result sends just that file to the compatibility reader. The worker retains up to 16 inspections totaling 32 MiB, checking original file bytes on every reuse. A failed write never deletes an existing asset.
