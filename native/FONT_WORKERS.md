# Native bitmap font generation plan

## Proposed boundary

Keep editing state, source selection, undo, preview display and project publication in the desktop app. Move generation into a native worker process. A font session should register normalized font bytes once per source revision and send one request per changed group or export. The existing `manticore-tools serve` queue processes one request at a time. Give interactive font sessions a separate process so a long WebP export cannot block a preview update.

## First milestone

Reproduce [GlyphBuilder](../packages/bitmap-fonts/font-renderer/src/GlyphBuilder.ts) for imported single-codepoint outline glyphs. The existing [compositor](../packages/bitmap-fonts/export-core/core/Cargo.toml) already depends on rustybuzz and tiny-skia.

1. Respect the font order and variation axes in [resolveGlyphFont](../packages/bitmap-fonts/font-renderer/src/glyphRenderHelper.ts). Use the parser exposed by rustybuzz to [read glyph outlines](https://docs.rs/ttf-parser/latest/ttf_parser/struct.Face.html#method.outline_glyph). Discard partial paths on failure. Distinguish missing glyphs from valid spaces with advances.
2. Apply the current scale, baseline rounding and sharpness rules. Fill the path with [tiny-skia](https://docs.rs/tiny-skia/latest/tiny_skia/struct.Pixmap.html#method.fill_path) and trim the alpha mask. Return advance, height, trim offsets, dimensions and coverage. Compare against the current renderer before selecting a default. Different antialiasing can change the trim by a pixel.
3. Use a [bounded Rayon pool](https://docs.rs/rayon/latest/rayon/struct.ThreadPoolBuilder.html#method.num_threads). Share immutable font bytes and keep parser state and raster buffers local to workers. Bound in-flight masks by memory as well as core count. Collect by input index for deterministic output. Discard stale revisions and check cancellation between chunks.
4. Record which source was selected for each glyph. Keep explicit handling for browser-only system fonts, color and bitmap glyphs, and missing characters until their native equivalents are verified. A vector fill alone cannot reproduce them.

## Remaining generation work

- Link the existing Rust compositor as a native library. Expose its safe Rust routines for effects, image glyphs, kerning, mip levels, packing, color margins, and binary serialization. Keep intermediate buffers in the worker process.
- Preserve the current fallback and manual kerning rules. Verify pattern fills, gradients, outlines, shadows, composite layers and baked glyphs against saved projects.
- Keep page placement and directory serialization deterministic. Reuse the native page encoder and version-checked publication transaction. Return only changed previews and final metadata over IPC.
- Compare one worker with multiple workers using the same TTF, OTF, TTC and variable sources. Include spaces, negative bearings, combining marks, non-Latin text, mixed fallback faces and image glyphs. Check metrics, pixels, restored MBFP snapshots, MBF output and cancellation. Measure peak memory and edit latency on large character sets before retiring the existing worker path.
