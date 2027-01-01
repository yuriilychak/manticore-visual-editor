# Bitmap font binary refactor

> Historical design notes. The compositor now lives in [the native workspace](../../../native/crates/bitmap-font-compositor). See the [bitmap font guide](../README.md) for current build and test commands.

This is the working plan for moving editable bitmap font data and transformations into Rust/WASM. Update the checkboxes and the **Resume here** section after each implementation step. The editor glyph format in this document is separate from both `project.mbfp` and the game `.mbf` format described in [BINARY_FORMAT_PROPOSAL.md](BINARY_FORMAT_PROPOSAL.md).

## Goal and boundaries

- TypeScript owns UI interactions, source font and image selection, canvas rasterization of basic glyphs, and transport, display, persistence, and delivery of opaque binary results. UI controls can supply user-entered settings to Rust, but TypeScript must not interpret them to calculate glyph geometry or effect pixels. Canvas drawing is a display operation only.
- Rust owns every non-basic glyph operation: image scaling, effects and layer construction, glyph state changes, baking, layout, metrics and kerning, atlas packing and composition, color margins, and output encoding. Packing runs when the preview atlas is rebuilt, not again during generation. Boundaries between Rust modules use checked binary buffers rather than TypeScript layer and rectangle object graphs.
- TypeScript stores each editable glyph as an opaque versioned `Uint8Array`. Changes are sent to Rust in batches; Rust returns replacement glyph binaries and rebuilds affected atlas pages from those binaries. Those pages are the preview images and the generation input.
- Every working glyph contains basic raster pixels and a baked preview image, including when runtime export uses composite layers. Atlas placement belongs in a shared atlas result, so repacking does not rewrite every glyph. The preview displays the same atlas page pixels that generation consumes.
- Rust renders straight RGBA preview frames from float layout positions and the saved atlas data. The editor displays them and overlays interactive selection and optional baseline guides.

The layer migration is complete only when each glyph level has one Rust-owned, ordered layer stack in its glyph binary. Effect masks are white rasters with separate tint, float placement, and blend metadata; basic image pixels and intrinsically colored pattern output keep their color. Rust builds the baked preview and composite export layers from that same stack. The editor passes basic raster pixels and UI settings into Rust, then displays or exports returned pixels and placements without constructing effect layers, deciding their order, or baking them in TypeScript. A Rust baked preview alone does not satisfy this boundary while `ImageGlyph.worker.ts`, `renderImageGlyphEffects`, or `buildCompositAtlases.ts` independently constructs effects. Remove those paths only after preview, every mip level, and both baked and composite export use the same retained stack and pass the canvas characterization fixtures.

## Current implementation

- The editor accepts only version 3 for MBFP projects, glyphLayerCache and GBRQ requests. The embedded MGLY, MFNT and MATL binaries and the game MBF1 format have independent versions. Entries in the verification log describe the revisions tested at that time.

- Rust builds retained image and text layers, including cropped strokes, seam repair, fills and shadows. The font engine maps ordered commands to sprite objects. Invalid settings propagate to the caller.
- For baked fonts, `combineRetainedAtlases` sends single-level MGLY previews to the Rust packer once per charset page. It checks placement count, identity, dimensions and padded bounds. Empty glyphs need no rectangle. Empty pages pass through the same packer. Missing visible glyphs fail explicitly. Composite mode sends a page of MGLY records to CPK1 and receives ordered quads and page bytes.
- `imageGlyphCache.ts` shares the binary and display canvas across refresh, packing and export for a source, scale and enabled settings. The image job invokes the WASM builder in the session pool. Plain images, solid or gradient fills, patterns, painted outlines and both shadow types use Rust. Image preview builds now reject invalid colors, out-of-range settings and oversize bounds.
- `glyphLayerCache.ts` persists the MFNT directory, complete text and image MGLY levels, atlas pixels and placement records without separate sprite pixel buffers in the optional `project.mbfp` extension.
- `BitmapFontEngine.exportRuntime()` invokes the Rust game font writer and copies the completed straight RGBA pages. Desktop adds asset destinations and submits them to the shared pipeline for PNG, DXT5 and ETC2 encoding and storage.
- `preview.render()` uses Rust layout and the selected shared atlas for text and images. The desktop paints the returned frame. Strict restoration reads the stored RGBA pages, MATL placements, tints, metrics and kerning.

## Editor glyph container: version 1 draft

All multibyte values are little endian. Byte offsets are relative to the start of the glyph binary. This is an editor working format, not the runtime font format.

| Offset |         Size | Field                                |
| ------ | -----------: | ------------------------------------ |
| 0      |            4 | ASCII `MGLY`                         |
| 4      |            2 | Format version, initially `1`        |
| 6      |            2 | Section count                        |
| 8      |            4 | Total byte length                    |
| 12     |            4 | Glyph ID, initially a Unicode scalar |
| 16     |            4 | Reserved, zero                       |
| 20     | `12 × count` | Section directory                    |

Each directory entry is `kind:u16, level:u16, offset:u32, length:u32`. Entries are ordered by `(level, kind)` and payloads are contiguous after the directory. A `(level, kind)` pair appears once. Kind `1` is the basic RGBA raster using `width:u16, height:u16, width × height × 4 RGBA bytes`. Kind `2` is the outline layer: `width:f32, color:u8[4] RGBA, xOffset:i16, yOffset:i16, packedMask`; its mask is the untinted outer ring unless kind 8 marks a filled composite outline. Kind `3` is the baked preview: `xOffset:i16, yOffset:i16, packedRaster`. Kind `4` is the shadow layer: `blur:f32, offsetX:f32, offsetY:f32, color:u8[4] RGBA, maskX:i16, maskY:i16, packedMask`. Kind `5` is gradient fill: `kind:u32, angle:f32, stopCount:u16, reserved:u16`, followed by `stopCount` records of `offset:f32, color:u8[4] RGBA`, then `stopCount` packed RGBA masks in stop order. Gradient kind 0 is linear, 1 radial; stop count is 1..256, offsets are sorted in 0..1, and each mask matches the basic raster dimensions. Kind `6` is the optional per-level shadow scope: a single `u32` equal to `1` means the shadow uses only the basic raster, as the image worker does; its absence means the shadow includes the outline. Kind 6 requires a shadow layer at the same level. Kind `7` is the optional per-level image gradient overlay marker: a single `u32` equal to `1`; it requires kind 5 and tells the preview baker to draw one gradient-colored layer over the colored image instead of stacking stop masks. Kind `8` is the optional per-level filled outline marker: a single `u32` equal to `1`; it requires kind 2 and means that the outline mask includes the image interior and seam fill used by the composite exporter, rather than only the outer ring. Kind `9` is the optional outline shadow layer with the same payload layout as kind 4; it requires kinds 4 and 8 at the same level, and repeats kind 4's blur, offsets, and color. Kind 4 then holds the base image shadow mask and kind 9 holds the outline shadow mask so the preview can tint and blend them separately. The baked offsets locate the preview relative to the basic glyph origin. Every version 1 glyph must contain kinds 1 and 3 at level zero. Section kinds for metrics, kerning, other layer metadata, and effect pixels will be frozen when those features are implemented. Parsers check versions, lengths, offsets, duplicates, dimensions, and integer overflow before reading payloads.

Kind `14` stores optional outline paint at the same level as the kind 2 outline mask. GBRQ outline records append this payload after the existing eight bytes. Tag 1 (u8) precedes an enabled gradient command with nondecreasing stops. Tag 2 precedes a pattern payload without the image overlay flag. Rust samples the paint over the full outline mask, including padding, and emits an intrinsically colored kind 2 draw command with zero tint. Replacing an outline with a solid one drops its paint. Older readers reject extended requests.

Kind `10` stores an optional per-level inner shadow as `blur:f32, offsetX:f32, offsetY:f32, color:u8[4] RGBA`. Kind 10 and GBRQ record 5 may append a u32 value of 1 for a mask derived from the composed image. Legacy 16-byte settings keep the basic mask. Rust applies it last to the baked preview and regenerates it when the basic raster changes. The preview draw list cannot represent this effect; use kind 3 for display. Keep the original raster in the glyph binary. A change to an effect can then be applied to the current binary without requiring JavaScript to resend the source pixels. The first implementation accepts one glyph ID per Unicode scalar; multi-codepoint glyph IDs need an explicit format extension. Kind 9 can now appear at level zero when a composite image request builds a filled outline and separate outline shadow; the draw list rejects this combination and callers use kind 3.

For a kind 7 image overlay, Rust derives the interpolated overlay color and alpha from the white kind 5 masks and their stop colors, then blends that layer over the basic image when creating kind 3. A single stop tints its white mask directly; this is also how supported solid image fill is represented. Quantized mask coverage can differ slightly from continuous gradient interpolation, so compare alpha and premultiplied color with independent Canvas fixtures.

Kind `11` stores an optional per-level pattern fill as `scale:f32, repetition:u32, packedRaster`, where the raster is decoded source pattern RGBA and bits 0–1 of repetition select 0 repeat, 1 repeat-x, 2 repeat-y, or 3 no-repeat. Bit 8 (0x100) draws the masked pattern over the original image. With this bit clear the masked pattern replaces the image as before. All other bits must be zero. GBRQ record 6 and MCHG operation 13 use the same encoding. Older readers reject flagged patterns. Scale must be finite in `(0, 4096]`, and the pattern raster must be nonempty and at most 4096 × 4096. Kind 11 requires a basic raster at the same level and cannot coexist with gradient kind 5 there. Rust samples the pattern through the basic alpha mask and keeps the original basic raster for later changes. The baked preview contains the colored pattern; the version 1 draw list does not represent it.

The transient `extract_composite_gradient_layers_packed` result starts with `count:u16, reserved:u16`, then `count` records of `stopIndex:u16, reserved:u16, color:u8[4] RGBA, xOffset:f32, yOffset:f32, mode:u32, packedLength:u32, packedMask:u8[packedLength]`. The 24-byte record uses mode 0 for tinted source-over and mode 1 for an intrinsically colored image overlay. For a kind-7 image gradient marker, Rust returns one mode-1 record with index zero, zero tint, and the colored overlay reconstructed from the retained masks. Otherwise Rust orders the center stop first, higher indices ascending, then lower indices descending with mode 0. Offsets are currently zero relative to the basic raster. The adapter checks lengths, duplicates, indices, finite offsets, mode, and packed rasters before constructing sprites. This extends the previous 12-byte transient record without changing MGLY bytes.

The transient `extract_composite_fill_layers_packed` result keeps the ordered gradient result’s four-byte header and 24-byte records, but replaces each record’s reserved `u16` with its MGLY source kind: 5 for ordinary tinted gradient masks, 7 for one intrinsically colored image overlay, or 12 for one intrinsically colored pattern layer. Kind 12 copies the generated packed pixels from the retained pattern section at zero relative placement with mode 1 and zero tint. The adapter validates the kind and mode combination, record count and indices, finite offsets, lengths, and packed rasters. This is a transient draw result; no persisted MGLY or runtime bytes change.

The transient `extract_composite_effect_descriptor_packed` takes a section kind (2 for outline, 4 for outer shadow, 7 for image gradient overlay, 9 for outline shadow, 12 for pattern, 13 for inner shadow) and returns `xOffset:f32, yOffset:f32, tint:u8[4] RGBA, mode:u32, packedPixels`, with offsets relative to the basic raster origin. Mode 0 tints a white mask using the returned RGBA color and draws source-over. Mode 1 draws intrinsically colored pixels source-over without tint; kinds 7 and 12 use it, and their tint bytes are zero. Rust reads outline placement and tint from kind 2, derives outer-shadow fractional placement from kind 4's mask origin and setting offsets, reconstructs the colored image overlay from kind 7 and the retained kind 5 masks at zero relative placement, reads pattern pixels from kind 12 at zero relative placement, and reads inner-shadow tint from kind 10 and generated mask from kind 13 with zero relative placement. The adapter checks finite positions, the mode for the requested kind, and packed raster dimensions. This is a transient extension; MGLY bytes do not change.

The transient `extract_composite_draw_layers_packed` result uses the ordered fill result's four-byte header and 24-byte tagged records for every retained layer in Rust bake order: outline shadow (kind 9), outer shadow (4), outline (2), basic raster (1), fill (5, 7, or 12), then inner shadow (13). A kind-1 basic record has intrinsic-color mode 1, zero tint and offset. Kind-9 records use the shadow descriptor's float placement and tint. Gradient records retain their stop indices; all other indices are zero. The adapter validates record order, kinds, modes, duplicate effects and stops, finite positions, lengths, and packed rasters. This transient result does not change MGLY or runtime bytes. Composite atlas construction consumes this list for retained image previews at each size.

Kind `12` is the generated straight-alpha colored pattern fill layer as a packed RGBA raster with the same dimensions as the basic raster. It requires kind 11 at the same level. Kind `13` is the generated untinted white inner-shadow mask as a packed RGBA raster using the dimensions and signed origin of kind 3 in composed mode, or the basic raster bounds otherwise. Its tint remains in kind 10, which it requires at the same level. Rust regenerates both layers when their settings or the basic raster change. Older kind 10 or 11 binaries without generated layers remain readable; newly rebuilt binaries include the corresponding layer. `extract_composite_layer_packed` returns either complete packed raster by level and kind without exposing section offsets to TypeScript.

## Editor font and change batch containers: version 1

`MCHG` operation `12` sets or clears the level-zero inner shadow with `blur:f32, offsetX:f32, offsetY:f32, color:u8[4] RGBA, mode:u32`. Mode 0 clears with zero payload fields, 1 uses basic alpha and 2 uses composed alpha. Rust records kind 10 and rebuilds kind 3 from the basic raster.

`MCHG` operation `13` sets or clears a level-zero pattern fill with `enabled:u32`, followed when enabled by the kind 11 payload. A clear command consists only of `enabled=0`. Rust records kind 11, rebuilds kind 3, and retains the pattern across operation 1 basic-raster replacement.

Both formats use little endian integers, exact total lengths, and reserved fields set to zero. They are editor working formats, separate from `project.mbfp` and runtime `.mbf`.

`MFNT` stores metadata and references; glyph pixel binaries are passed separately. Its 32-byte header contains `magic:u8[4]`, `version:u16`, `flags:u16` (bit 0 = composit), `totalLength:u32`, `baseSize:u16`, `minSize:u16`, `maxSize:u16`, `levelCount:u16`, `groupCount:u16`, `configCount:u16`, `glyphCount:u32`, and `reserved:u32`. After the header:

| Repeated record      | Layout                                                           | Constraint                                                                                                                                                                  |
| -------------------- | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Size level           | `size:u16, reserved:u16, lineHeight:f32`                         | Ascending unique sizes within the 4..128 range; finite positive line height; base size must be present.                                                                     |
| Charset group        | `id:u16, flags:u16, nameLength:u16, reserved:u16, nameUtf8:u8[]` | Ascending unique IDs; group 0 is main; flags bit 0 means own atlas.                                                                                                         |
| Glyph reference      | `glyphId:u32, groupId:u16, reserved:u16`                         | Ascending unique Unicode scalar IDs; group must exist.                                                                                                                      |
| Shared configuration | `kind:u16, length:u16, payload:u8[]`                             | Ascending unique nonzero kinds. Effect configuration kinds and payloads will be assigned when the effect pipeline moves into Rust. Unknown kinds round-trip as opaque data. |

`MCHG` is a batch of commands for existing or new glyphs. Its 16-byte header is `magic:u8[4], version:u16, commandCount:u16, totalLength:u32, reserved:u32`. A directory of 12-byte records follows: `glyphId:u32, operation:u16, flags:u16, payloadLength:u32`. All payloads follow the directory in command order, without padding. Commands have ascending unique Unicode scalar IDs; flags are zero. Operations are `1` replace the basic packed RGBA raster, `2` remove the glyph with an empty payload, `3` replace the entire `MGLY` binary with a matching glyph ID, `4` set or clear the outline using `width:f32, color:u8[4] RGBA` (width zero clears it), `5` set or clear the shadow using `blur:f32, offsetX:f32, offsetY:f32, color:u8[4] RGBA, enabled:u32` (zero clears it), `6` set or clear gradient fill, and `7` set a solid image outline and base-only shadow together, `8` set an image gradient overlay, and `9` set a solid image outline, base-only shadow, and image gradient overlay together, and `10` set an image gradient overlay with either a solid outline or a base-only shadow, and `11` replace a nonzero image mip raster with its scaled effects. Operation 6 uses `enabled:u32, kind:u32, angle:f32, stopCount:u16, reserved:u16` followed by `stopCount` records of `offset:f32, color:u8[4] RGBA`; a clear command has all bytes after `enabled=0` set to zero and no stops. Operation 7 has a 24-byte payload: `outlineWidth:f32, outlineColor:u8[4] RGBA, blur:f32, offsetX:f32, offsetY:f32, shadowColor:u8[4] RGBA`. Its outline width must be positive. Operation 8 uses the same payload as operation 6 with `enabled=1` and strictly increasing stop offsets; colors may have any alpha. It records kind 7 in the glyph binary. Operation 9 contains the 24-byte operation 7 payload followed immediately by the operation 8 gradient payload, for `40 + 8 × stopCount` payload bytes. It sets both kind 6 and kind 7 in one glyph change. Operation 10 starts with `flags:u32` (1 for outline, 2 for shadow), an 8-byte outline field (`width:f32, color:u8[4]`) and a 16-byte shadow field (`blur:f32, offsetX:f32, offsetY:f32, color:u8[4]`); unused fields are zero. The operation 8 gradient payload follows immediately. Operation 11 has `level:u16, flags:u16, rasterLength:u32, raster:u8[rasterLength]`, then the operation 10 outline and shadow fields, then an operation 8 gradient payload. The level is positive; flags bits 0, 1, and 2 enable outline, shadow, and gradient independently. Bit 3 selects composite export semantics: the shadow includes the outline and the gradient stop masks are stacked over the image. With bit 3 clear, operation 11 keeps its image worker semantics: base-only shadow and one interpolated gradient overlay. Composite mode does not write MGLY section kinds 6 or 7; when it has an outline, it writes kind 8. Disabled fields are zero, including a 16-byte zero gradient payload. Blur is finite and within 0..1024; shadow offsets are finite and within -2048..2048. Later effect operations require a new operation code and a specified payload. The decoder rejects unknown operations, malformed payloads, and trailing bytes.

The Rust preview rebuild draws the shadow mask behind the outline ring and basic raster, then overlays gradient stop masks with straight alpha. The middle stop is the base color; higher indices are drawn in ascending order, then lower indices in descending order. For composite image mips with an outline, kinds 4 and 9 keep blurred basic and full outline shadow masks separate so tinting and blending match the TypeScript exporter. Other glyphs keep the existing combined kind 4 shadow mask. The compositor parity fixture compares unblurred and blurred combined effects with `GlyphComposite.bake()` to within two channel values. Pattern fills and multi-level editor routing are not covered yet; linear and radial image overlays and the solid outline plus shadow combination are supported.

Batch application uses `MREQ` as one WASM input and `MRSP` as one output. `MREQ` starts with `magic:u8[4], version:u16, existingCount:u16, totalLength:u32, batchLength:u32`, then `existingCount` little endian `u32` glyph lengths, their complete `MGLY` binaries in that order, and one complete `MCHG`. Existing glyph IDs must be unique. `MRSP` starts with `magic:u8[4], version:u16, resultCount:u16, totalLength:u32, reserved:u32`, then a 12-byte directory per result (`glyphId:u32, status:u16, reserved:u16, binaryLength:u32`) and contiguous replacement `MGLY` binaries. Status 1 carries a replacement; status 2 removes a glyph and has zero length. Results follow the batch's ascending glyph ID order. Operation 1 creates a basic glyph when absent; for an existing glyph it replaces the level-zero raster, regenerates retained outline, shadow, and gradient effects and the baked preview, and preserves higher-level sections byte-for-byte. Higher mip levels must be updated separately with operation 11 when their source pixels or scaled effect settings change. Removing an absent glyph fails.

The initial baked atlas WASM request contains `glyphCount:u16, level:u16`, then `glyphCount` lengths (`u32`) and complete `MGLY` binaries. IDs must be unique and every glyph must have a baked raster at that level. Success returns an owned buffer and atlas side in the 12-byte WASM result header. The buffer has 16-byte records in packing order (`glyphId:u32, x:u16, y:u16, xOffset:i16, yOffset:i16, width:u16, height:u16`) followed by straight-alpha RGBA atlas pixels. Coordinates point to the sprite interior after two pixels of padding. An empty glyph has zero width and height. A too-large single atlas returns status 1; malformed data returns status 2. Multiple atlas pages and composite layers are future steps.

The multi-level baked atlas request contains `entryCount:u16, flags:u16`, then `entryCount` records and complete `MGLY` binaries in record order. Flags 0 uses 8-byte records (`level:u16, reserved:u16, binaryLength:u32`) and packs each full baked preview. Flags 1 uses 16-byte records with the same first eight bytes followed by `cropX:i16, cropY:i16, width:u16, height:u16`. The crop origin is relative to the basic glyph origin. Rust clips the selected baked preview to that rectangle, filling pixels outside it with transparent black. Cropped placements have zero origin offsets. `(glyphId, level)` pairs must be unique and each binary must contain that level's baked preview. Its output uses 20-byte placement records (`level:u16, reserved:u16, glyphId:u32, x:u16, y:u16, xOffset:i16, yOffset:i16, width:u16, height:u16`), then straight-alpha atlas pixels. It has the same result header and status codes as the initial packer.

Flags 3 uses 20-byte entries, appending a Unicode scalar ID to the flags 1 record. Each supplied MGLY contains only level zero and has either that ID or the shared image ID zero. The directory level (0–63) becomes the placement level. This lets the packer consume each retained preview once, without repeating a joined multi-level binary for each size.

`GLDR` version 1 is an ordered level-zero canvas preview draw list extracted from one opaque `MGLY`. Its 12-byte header is `magic:u8[4], version:u16, commandCount:u16, totalLength:u32`. Each command is `kind:u16, reserved:u16, x:f32, y:f32, color:u8[4] RGBA, payloadLength:u32`, followed immediately by one packed RGBA raster (`width:u16, height:u16, pixels:u8[]`). Commands draw in order: kind 3 shadow mask, kind 2 outline mask when present, then kind 1 basic raster. Positions are float pixels relative to the basic glyph origin. Canvas applies mask color using `source-in`, then draws the layer at that float position; the basic raster ignores `color`. The shadow position retains its fractional setting even though the baked preview uses integer origins. Version 1 rejects gradient and pattern fills, painted outlines, inner shadows and separate outline shadows. The editor uses kind 3 for the image preview and the full composite layer commands for atlas construction. The adapter validates the header, command lengths, and packed raster sizes before drawing.

## Command and result contracts to define next

`GPTH` version 1 is a transient text path raster request. The 24-byte header is `magic:u8[4], version:u16, flags:u16, width:u16, height:u16, strokeWidth:f32, commandCount:u32, totalLength:u32`. Flags encode cap in bits 0–1 (butt, round, square) and join in bits 2–3 (miter, round, bevel). Each 28-byte command has `kind:u8, reserved:u8[3], coordinates:f32[6]`; kinds 0–4 are move, line, quadratic, cubic, close. Unused coordinates and reserved bytes are zero. Coordinates include the caller's glyph-local translation after path snapping. Rust checks bounds, finite coordinates, command sequence, and exact length, then returns packed straight-alpha white RGBA for the filled path plus centered stroke of twice `strokeWidth`. Version 2 keeps the header and commands but requires zero width and height and unshifted coordinates. Rust computes stroke geometry, rasterizes into a bounded scratch image, crops nontransparent pixels, and returns `trimOffsetLeft:i32, trimOffsetTop:i32, packedRaster`. Version 1 remains for fixed-size parity probes; version 2 is the composite text outline route. Neither version is persisted in `MGLY`.

Only `GBRQ` version 3 is accepted. Its 20-byte little-endian header contains `magic:u8[4]` (GBRQ), `version:u16` (3), `outputMode:u16`, `glyphId:u32`, `totalLength:u32`, `recordCount:u16` and `sourceKind:u16`. A directory of up to 448 entries (`kind:u16, level:u16, payloadLength:u32`) precedes contiguous payloads in directory order. Entries are strictly ordered by (level, kind). Up to 64 consecutive levels start at zero. The build returns one MGLY containing the layers and baked preview for each level. The WASM function returns status 2 on invalid input.

Each level begins with kind 1 (basic packed RGBA). Kind 2 supplies a positive outline width (f32), RGBA color and optional paint. Kind 3 supplies three f32 values for blur and offsets, RGBA color and a u32 base-only flag. Kind 4 supplies a gradient. Kind 5 supplies an inner shadow with an optional composed-alpha flag. Kind 6 supplies a pattern. Kind 7 supplies an image gradient overlay. A level accepts at most one of kinds 4, 6 and 7.

Mode 0 builds an RGBA stack with optional image overlays. Mode 1 builds composite masks and rejects kind 7. Source kind 0 includes the visible basic raster. Source kind 1 identifies image pixels. Source kind 2 requires mode 1 with a gradient or pattern and treats basic pixels as coverage. A one-stop gradient represents a solid text fill. Mode 1 fills outline interiors for images and text coverage. Text with no vector path uses a raster outline. The two runtime atlas modes share these builds.

For source kind 2 only, optional GBRQ record 8 supplies four signed little-endian i16 trims (fill left and top, stroke left and top) followed by a nonempty packed stroke raster. It requires record 2. Rust subtracts stroke trims from fill trims and stores the independent mask and origin in MGLY kind 2. Kinds 15 and 8 together mark a cropped text stroke. Fill and stroke shadows remain separate. Replacing the basic raster keeps the stroke, while replacing the outline drops the crop.

GBRQ record 9 accepts the same trims and pixels as record 8 for a canvas stroke that still needs interior repair. The two records are mutually exclusive. Rust aligns the basic mask, clips it to the stroke crop and fixes seams without closing counters before retaining the filled mask.

- `create_glyph(base_raster, glyph_metadata, effect_config) -> glyph_binary`
- `apply_glyph_changes(glyph_binaries, change_batch, font_config) -> replacement_glyph_binaries`
- `build_atlases(font_binary, glyph_binaries, mode) -> atlas pages + placement table`, where `mode` selects composite or baked runtime output. This result is saved with the project and drives both the preview and generation; generation does not invoke the packer.
- `layout_preview(font_binary, text, size, spacing) -> draw commands` with floating point positions. Canvas remains the drawing backend.

### MMET version 1

The optional `glyphLayerCache.metricBinary` stores a little-endian header with `MMET`, version 1 (u16), level count (u16) and glyphs per level (u32). Each level starts with its size (u16) and zero reserved word (u16). In project order, each 28-byte record contains the scalar ID (u32) and advance, horizontal offset and vertical offset (f64) from the Rust metric batch. Empty glyphs retain their advances. Rust requires 1–64 ascending sizes, unique scalars in matching order, finite metric values and an exact buffer length. Restore checks the levels and letters against the project.

### MKRN version 1

The optional `glyphLayerCache.kerningBinary` stores the sorted base-size pair table after combining manual adjustments and source font kerning. The little-endian format uses `MKRN`, version and base size (u16), pair count (u32), then 16 bytes per pair for first and target scalar (u32) and unquantized combined amount (f64). Rust checks the base size, length, count up to one million, valid scalars, strict pair order and finite amounts. PLY2 and MBF1 apply the same tenths rounding.

### Retained composite page

`CPK1` starts with magic and two little-endian u32 fields for glyph count and initial sprite ID. Each entry contains x and y origins (f32), MGLY byte length (u32) and a single-level retained binary. Rust extracts draw order, translates origins and packs the layers with two pixels of padding on each side. `CPA1` contains the magic, glyph and total layer counts (u32), then a u16 count and ordered MATL quad records per glyph in request order. A packed RGBA page follows. Empty pages return a transparent 1×1 raster. Each page supports 32768 layers, with sprite IDs limited to 0–65535 by the desktop layer type.

### MATL version 1

The placement directory refers to the straight RGBA pages by zero-based index. All fields are little endian. The 20-byte header contains `MATL`, six u16 values (version 1, composite flag, padding, page count, level count, reserved zero) and the u32 glyph count per level. Page records contain width and height as u16 and byte length as u32. Pixel buffers stay separate so saving a placement table does not duplicate the atlas.

For each level in MFNT order, each glyph record contains a u32 Unicode scalar, four u16 values (page, quad count, width, height) and two f32 trim offsets. Glyph order and page assignment must agree across levels. Empty glyphs have zero dimensions and no quads. Each ordered 28-byte quad contains sprite u32, effect u16 (0–4 per CompositeGlyphEffect, 5 baked), tint-present u16, RGBA tint u32, interior x/y/width/height u16 and x/y offsets f32. Baked glyphs use a single untinted quad with zero sprite and offsets. The padding belongs outside the quad on all sides. Rust validates each directory in one call.

The atlas result needs one versioned binary contract shared by the preview worker, project persistence, and export. Each page records its stable page ID, dimensions, and straight-alpha RGBA pixels (or a lossless persisted encoding that decodes to the same pixels). Each placement records glyph ID, size level, page ID, interior `x/y`, `width/height`, origin offsets, and, for composite output, the ordered layer kind and quad. Specify padding once and distinguish padded packing rectangles from interior pixel bounds. Empty glyphs have zero bounds and no sampled quad. Apply color margins before storing the completed page so preview and PNG encoding read the same pixels. Use the same placements for canvas preview, runtime `.mbf` records, margins, and texture encoding. Preview may scale or position the page for display, but must not repack or recompose it.

The shared editor build sends retained records to the Rust page packers. A source revision invalidates same-size edits. Only completed shared pages are published, and cancelled builds cannot replace the current preview.
- `write_runtime_font(font_binary, atlas_results) -> main/side .mbf binaries` using the existing runtime contract.

Commands and results will also be versioned and length checked. Batch glyph changes to avoid one WASM call per layer. Return errors with a glyph ID and field when a value is invalid. The font binary should hold size levels, line heights, charset groups, shared configuration, and a glyph directory. Stable glyph IDs identify changes; atlas coordinates remain in the atlas result.

The transient `calculate_runtime_metrics_packed` WASM call takes one 104-byte record per glyph and size level, with twelve little-endian `f64` fields in this order: width, height, font width, trim left, trim top, glyph advance adjustment, glyph x adjustment, glyph y adjustment, group y offset, global advance adjustment, global x adjustment, and global y adjustment. Byte 96 is 1 for an image glyph or 0 for text; bytes 97–103 are zero. It writes three little-endian `f64` values per 24-byte result: advance, x offset, and y offset, rounded to hundredths with JavaScript `Math.round` semantics. This call is an internal WASM bridge, not a persisted `MGLY`, `MFNT`, or `.mbf` field.

The transient `combine_runtime_kerning_packed` call receives `manualCount:u32, sourceCount:u32`, followed by 16-byte records (`first:u32, target:u32, amount:f64`) with manual overrides first and source-font contributions in their original group order. It writes `resultCount:u32` and sorted 16-byte records into a caller-owned buffer. TypeScript still asks the adapted font for raw pair values; Rust rounds each source contribution, combines it with manual overrides, and emits the final hundredth-pixel amounts. This is also an internal WASM bridge rather than a persisted format.

## Implementation checklist

### 0. Baseline and format

- [x] Record the current data paths and define the editor glyph container header and section directory in this document.
- [x] Record output fixtures for text glyphs, image glyphs, empty glyphs, mip levels, all effects, kerning, and multi-page atlases.
- [x] Freeze MMET and MKRN alongside MGLY effect metadata, source RGBA and baked preview pixels. Metrics and kerning are shared font directories separate from the editable rasters.
- [x] Specify straight versus premultiplied alpha at each Rust, PNG, compressor, and game renderer boundary. See the [current alpha contract](BINARY_FORMAT_PROPOSAL.md#current-alpha-contract).

### 1. Glyph binary foundation

- [x] Implement a Rust encoder and checked decoder for the container and basic raster section (`core/src/glyph_binary.rs`; native unit tests pass).
- [x] Expose basic glyph creation and validation through the WASM bridge using `Uint8Array` inputs and outputs.
- [x] Define the font binary and versioned change batch schema (`core/src/font_binary.rs`, `core/src/change_batch.rs`).

### 2. Glyph updates and baking

- [x] Delete the v1 sequential and v2 multi-level GBRQ readers. Reject non-v3 requests in native and WASM tests.

- [x] Use one GBRQ v3 encoder for single and multi-level image and text requests. Reject versions 1 and 2 at the Rust boundary.

- [x] Scale enabled stroke widths and outer and inner shadow distances in Rust once per level for text and image builds.

- [x] Measure and render only basic text coverage on Canvas. Read full stroke and shadow dimensions and corrected trims from the retained Rust preview.

- [x] Build outside strokes from basic coverage in Rust when no adapted font path exists. Keep vector strokes for adapted fonts.

- [x] Retired the raw mip adapter, canvas source maps and rebake fallback. Pack empty and populated charset pages from the retained request.

- [x] Made the image cache call the retained builder directly and capture enabled paints before asynchronous work.

- [x] Removed duplicate desktop effect generation and speculative image mip baking from buildCompositAtlases.

- [x] Build image previews from packed scaled pixels and remove the JavaScript effect renderer.

- [x] Support up to 256 sorted stops for retained gradients and outline paints.

- [x] Normalize named CSS colors, HSL and modern RGB notation before constructing retained glyphs.

- [x] Build unstroked text fills and both shadows in one text-mask request per glyph and level for baked and composite atlases.

- [x] Bake retained text masks from the same ordered Rust commands returned to composite export.

- [x] Share cached image renders for plain and effected glyphs across refresh, mip generation and both output modes.
- [x] Bake fractional outer shadows in both retained previews and the batched atlas baker. Combine them with composed inner shadows.
- [x] Retain pattern and linear or radial gradient image strokes and expose intrinsic outline colors in Rust draw commands.
- [x] Retain image inner shadows over combined fills, solid outlines and integer-position outer shadows.
- [x] Preserve fractional image shadow offsets in ordered composite commands with and without fills.
- [x] Consume Rust baked pixels for retained image previews, including nonzero sizes.

- [x] Retain independently cropped text strokes and their shadows in the Rust glyph builder.
- [x] Use retained Rust strokes for adapted outside text outlines in the desktop atlas and project cache.
- [x] Move canvas stroke alignment and seam repair into the Rust text stack. Keep the previous flood fill in tests for comparison.
- [x] Retain hard gradient edges for image overlays and painted text and image strokes in full-state builds.
- [x] Calculate image display bounds, effect padding and cropped binary size eligibility in Rust.
- [x] Move layer construction, tint data, offsets, and baking from `buildCompositAtlases.ts` and `GlyphComposite.ts` into Rust. Store one ordered layer stack per glyph level and derive both the baked preview and composite export from it. Fresh baked pages use the retained previews and restored pages skip baking. Rust derives the basic raster origin from raw trims and display dimensions.
- [x] Define one versioned Rust request for basic text/image rasters, each mip size, UI effect settings, optional pattern source bytes, and output mode. Rust must validate dimensions, colors, offsets, gradient stops, and flags, calculate glyph bounds, and return opaque glyph binaries plus any checked preview draw payload. TypeScript may rasterize basic sources on canvas and forward UI values but must not create effect masks, layer pixels, or derived geometry.
- [x] Implement every enabled effect in Rust for text and image glyphs at every size: scale image sources, solid and pattern fill, linear and radial gradients, outline/stroke, outer shadow, and inner shadow. Preserve fractional placement, alpha semantics, padding, and composite layer order. Add explicit binary fields or commands for inner shadow and pattern sources before routing them.
- [x] Route pattern pixel sampling for image glyph preview and composite fill/stroke layers through Rust from decoded pattern RGBA, scale, repetition, and a basic mask.
- [x] Retain image pattern fills in MGLY and use the Rust overlay for preview and both atlas modes, including optional solid outlines and integer-offset shadows.
- [x] Route `refreshImageGlyphEffects`, `PreviewCanvas`, and `buildFontFamily` through the same Rust glyph-binary builder. Return preview pixels or draw commands from the binary for canvas display; do not run `renderImageGlyphEffects` or use a pre-effected image as a packing source. Build nonzero mip effects directly from raw scaled inputs in Rust, without the existing composite-pixel parity gate or fallback.
- [x] Route `buildCompositAtlases` through Rust layer generation from basic rasters and settings. Rust chooses layer order, tint, masks, offsets, and baked pixels for both composite and baked output. Keep TypeScript limited to mapping UI/project state into the request and rendering returned pages.
- [x] Remove `CompositMask.worker.ts` and `compositMaskWorkers.ts` after routing composite blur and inner-shadow mask generation to Rust.
- [x] Remove `ImageGlyph.worker.ts`, `imageGlyphWorker.ts`, and the remaining JavaScript effect generation in `imageGlyphEffects.ts` after all callers use the binary route. Keep only basic glyph canvas rasterization and canvas drawing in the renderer.
- [x] Require a baked preview at level zero in every working glyph binary and rebuild it for basic, outline, shadow, and gradient changes. Other effects remain to be added.
- [x] Apply a batch of basic raster, removal, full replacement, outline, shadow, and gradient changes to glyph binaries in one WASM call and return only changed glyphs. Other effect commands remain to be defined.
- [x] Route supported shadow and solid outline image effects through glyph binaries, including fractional shadow positions through Rust mask sampling.
- [x] Route one to seven stop linear and radial image gradient fills through Rust baking with canvas-compatible overlay alpha, including translucent stops.
- [x] Route the solid outline, shadow, and gradient fill image combination through one glyph change batch.
- [x] Route gradient fill with either solid outline or integer-offset shadow through one glyph change batch.
- [x] Store separately scaled image rasters and effects for nonzero mip levels in one glyph binary and compare their previews with separate-size renderer fixtures.
- [x] Pass raw scaled image rasters and settings for shadow-only and solid-outline-only nonzero mip levels through operation 11, using the preview when it matches the current composite.
- [x] Compare Rust output with renderer fixtures for text, image, empty, and mip glyphs before removing TypeScript implementations. Combined text effects, a colored image with partial alpha and shadow, and scaled image effect fixtures match. The shared editor build now assembles multi-level binaries, including empty levels, before saving.
- [x] Verify that the baked atlas selects the requested mip level, keeps its origin offsets, and copies its colored pixels.

### 3. Font and atlas pipeline

- [x] Batch base image measurements through the Rust mip routine and create display URLs only for current results.

- [x] Assemble complete text and image MGLY binaries in the shared preview build, including empty characters.

- [x] Stop resizing published atlas canvases on replacement or store reset. Let their backing storage live as long as preview, save or generation uses the snapshot.

- [x] Remove packAndComposePixels and its position decoding from the TypeScript bridge. Retain the shared Rust implementation used internally by both packers.

- [x] Remove the obsolete packing engine, worker pool, intermediate canvas composition and placement helpers. Keep group measurements without stacking temporary source canvases.

- [x] Replace the preliminary base packing pass with a revision signal. Publish shared preview pages and dimensions, ignore stale results and reuse verified pages.

- [x] Scale mip image trims, line heights, font sizes, baselines, adjustment values and manual pairs in one Rust batch per size. Use measured text metrics where available.

- [x] Supply raw trim data and image dimensions once per size. Both desktop page builders now consume Rust origins directly.

- [x] Compute image centering, text trim deltas and signed baked crop origins in one checked Rust batch.

- [x] Select the nearest mip with the Rust geometric midpoint rule using the packed level sequence. PreviewCanvas uses the returned level index directly.

- [x] Use runtime_binary::levels for preview, save, restore and generation. Discard cancelled preview requests after loading WASM.

- [x] Reuse exact page inputs and finalized pixels, including placements and composite sprite numbering. Publish the same page canvases on every level after build and restore.

- [x] Remove unused rectangle and canvas packing adapters.

- [x] Route composite editor pages through CPK1 and display returned RGBA. Remove JS layer unpacking and sprite placement from the builder.

- [x] Add the Rust retained composite page operation, returning an RGBA page and ordered MATL-compatible quads.

- [x] Compute shared Rust glyph advances and offsets once per snapshot, in batches up to 65535 records, for preview and generation.

- [x] Share combined manual and source-font kerning between preview and generation. PLY2 applies the runtime rounding and level ratio in Rust.

- [x] Define MATL v1 and validate the page directory, ordered quads, padded bounds and level identities in Rust/WASM.

- [x] Store font configuration and glyph references in a versioned font binary.
- [x] Extract a baked glyph preview by level through Rust/WASM as signed origin offsets plus packed RGBA pixels; TypeScript reads only this draw payload.
- [x] Extract level-zero preview draw commands with floating-point layer positions for image glyph shadows and outlines.
- [x] Pack one baked atlas directly from opaque glyph binaries in Rust and return glyph placements with origin offsets.
- [x] Pack single-level retained previews under their atlas letter and size without rebuilding glyph binaries.
- [x] Route the editor's single-size, single-page baked atlas generation through glyph binaries and the Rust packer.
- [x] Route the editor's multi-size baked atlases through level-specific glyph binaries and the Rust packer, once per existing charset atlas page. Supported image mips retain raw effect sections; unsupported glyphs store composite output as basic pixels.
- [x] Create basic glyph binaries for that editor path with one `MCHG` batch call instead of one WASM call per glyph.
- [x] Exercise real font rasterization, Rust atlas packing, color margins, PNG, DXT5, ETC2, and main/side runtime binary writing in a repeatable smoke test. The smoke also runs the real color-margin and compressor worker modules and compares their output with direct WASM calls.
- [x] Route runtime glyph advances and offsets through one Rust/WASM batch, and combine manual and source-font kerning in Rust.
- [x] Pack complete retained text and image previews directly in baked mode across sizes and charset pages.
- [x] Build composite and baked atlas pages from glyph binaries in Rust when preview data changes, including multi-level placements and dirty-page updates. Publish one immutable result for both preview and generation.
- [x] Define and validate versioned MATL for atlas page IDs, dimensions, RGBA lengths, padding, interior coordinates, origins and composite layer quads.
- [x] Render the editor preview from the shared atlas pages and placements. Cover each output size, charset page, and baked or composite mode so the visible atlas pixels and exported atlas pixels agree.
- [x] Return draw commands for canvas text layout with float scale and spacing, referring to the stored atlas placements rather than packing glyphs again.
- [x] Move preview layout and metrics into Rust; runtime export glyph metrics and kerning aggregation now use Rust. Remove TypeScript packing bounds, crop, offset, size-level, and placement calculations once their Rust results drive the UI.

### 4. Export and persistence

- [x] Require MBFP v3 and glyphLayerCache v3. Migrate Test (00267) and MyFont (00270) by rebuilding from their original fonts and image sources. Prevent rejected projects from opening as blank documents.

- [x] Move TypeScript runtime serialization, mip selection and metric calculations to scripts/fixtures. Reject malformed MBWR requests directly.

- [x] Align text raster cells to integer pixels without rounding effect offsets. Exercise scaled translucent images, patterns, linear and radial stroke gradients, outer and inner shadows and fractional offsets in the Electron round trip.

- [x] Treat empty fontkit paths as zero ink bounds while retaining advance. Add a production Vite and Electron editor regression test using the bundled Noto Sans Lycian fixture.

- [x] Use the shared page pipeline for sprite margins, GPU variants and the three PNGs. Save all variants together after encoding succeeds.

- [x] Prepare font margins once with the shared pipeline and reuse completed page bytes for Rust PNG and both GPU encoders during generation.

- [x] Add the atlas-output-pipeline workspace with checked straight RGBA inputs, margin preparation and PNG, DXT5 and ETC2 page encoding. Support optional compressed previews.

- [x] MBWR v2 accepts raw atlas placements, level padding and separate glyph and layer offsets. Rust includes the transparent edge and combines fractional offsets without changing MBF1.

- [x] Store the Rust advance and offset batch as MMET and reuse it across restored preview and generation.

- [x] Save and validate the combined kerning table as MKRN. Missing pairs can be derived from source fonts.

- [x] Freeze main and side runtime records and raw atlas bytes for a mixed two-level project in baked and composite mode.

- [x] Use validated MATL quads and tints for restored composite glyphs and omit duplicate effect and tint records from new snapshots.

- [x] Move GlyphComposite and the batch bake adapter to test fixtures. Keep independent pixel parity coverage.

- [x] Remove the duplicate sprite rasters from new project snapshots and skip layer extraction in baked mode.

- [x] Check the MATL directory against saved placements before restoring baked and composite pages.

- [x] Preserve straight RGBA from both WASM atlas packers through margin expansion without a canvas readback.

- [x] Generate existing main and side `.mbf` files in Rust; compare bytes with the TypeScript writer in baked and composite modes and compare rendered PNG quads with source glyph rasters across levels and pages. The production generator uses the Rust writer.
- [x] Compare complete main and side `.mbf` bytes built from Rust versus previous TypeScript runtime metrics and kerning for text, image, empty, two-size, and multi-page fixtures.
- [x] Document the proposed page-level worker package shared by sprite and bitmap font atlas output.
- [x] Move color margin processing, PNG encoding, and compression orchestration into the proposed [shared atlas output pipeline](../../texture/ATLAS_OUTPUT_PIPELINE_PROPOSAL.md), with an explicit alpha contract.
- [x] Make the output pipeline consume completed binary atlas pages and return or store binary PNG and compressed texture files. Rust/WASM owns color margins and all pixel and encoding transformations; TypeScript only starts jobs, reports progress, and delivers the resulting files.
- [x] Update the shared atlas output proposal so font generation encodes stored, already margin-expanded pages and does not change their pixels. Margin expansion belongs to the atlas rebuild that creates the preview snapshot.
- [x] Save and restore complete per-size text mask binaries alongside image binaries.
- [x] Validate text mask versus image identity for every cached MGLY level during restore.
- [x] Save glyph and font binaries in MBFP v3 and reject older glyph caches.
- [x] Save the atlas pages and MATL placement binary with the glyph and font data. Restore verifies the placement table against its project records and validates the retained binaries. The cache version must be 3.
- [x] Generate `.mbf`, PNG, DXT5, and ETC2 from the validated stored atlas snapshot without calling `buildFontFamily`, an atlas packer, or color-margin processing. The generation-only editor restores and validates the saved pages without invoking packStyle. Missing snapshots require opening and saving the project.
- [x] Remove obsolete TypeScript layer, bake, atlas, and export logic after migration tests pass.
- [x] Verify live preview, packing, save/reopen, and generation against the same binary glyph and atlas snapshots for text, image, empty glyphs, all effect types, fractional offsets, patterns, multiple mip sizes, and side pages. Compare alpha and premultiplied color with existing characterization fixtures, then remove the old implementations and their mocks. Check both composite and baked runtime outputs.

### 5. Rust preview rendering

- [x] Build a checked Rust CPU renderer for baked and composite MATL quads with fractional placement, scale, tint, clipping and premultiplied bilinear sampling.
- [x] Retain atlas bytes in WASM across frames and reuse output storage. Check the binary boundary and compare render fixtures at multiple scales and page counts.
- [x] Run preview rendering on a stable member of the shared font worker pool. Replace per-layer Canvas drawing with a single RGBA upload. Preserve selection, zoom, guides and cancellation.
- [x] Verify live baked and composite previews and measure repeated renders. Record remaining main-thread work and SIMD or GPU opportunities based on measurements.

### 6. Shared bitmap font workers

- [x] Mount a bounded pool for the lifetime of the editor modal. Compile the compositor once in the renderer and initialize each worker with the same compiled module.
- [x] Dispatch typed jobs through one worker implementation. Test cancellation, failure, out-of-order completion, preview affinity and shutdown.
- [x] Connect populated baked and composite pages to the pool. Preserve page order, cache identity, and globally unique sprite references.
- [x] Split basic character measurements and rasterization into independent chunks. Register source fonts and keep parsed fonts in worker memory.
- [x] Run Rust effect generation alongside rasterization in each chunk. Route image scaling and effects through the same pool.
- [x] Verify changes with real fonts, variable axes, missing glyphs, multi-page projects, rapid edits and modal close/reopen. Profile UI responsiveness and peak memory.

#### Worker lifetime and ownership

The editor's `App.tsx` mounts `workers/fontPool.ts` when the edit modal opens. The generation-only view restores the saved snapshot and skips this pool. The initial limit is one to four workers, using hardware concurrency minus one when available. This is a conservative starting point pending measurement. No per-character, per-page or per-edit worker startup is needed.

`getCompositorModule()` in `src/compositorWasm.ts` caches a promise for a compiled `WebAssembly.Module`. The main thread and each worker instantiate it independently. The init job uses structured cloning of the compiled module. No worker fetches the binary. Each instance has its own heap, pointers and allocations. Never send a WASM pointer to another worker. All jobs use `workers/font.worker.ts` and the typed handlers in `workers/fontJobs.ts`.

| Job | Current behavior | Production routing |
| --- | --- | --- |
| `init` | Instantiates the compiled module before queued work starts | Editor mount |
| `previewSource` | Replaces the worker's retained MATL and straight RGBA pages | Live preview |
| `preview` | Reads the retained snapshot and returns a transferable RGBA frame | Live preview |
| `baked` | Packs retained glyph levels and crops for one page | Dirty atlas pages |
| `composite` | Packs one page with local sprite IDs starting at zero | Dirty atlas pages |
| `register`, `measure` | Parse each source once per worker and measure balanced chunks | Base and mip metrics |
| `kerning` | Each left-side range sees all right-side glyphs, including other ranges | Changed font, size, charset or variations |
| `text`, `image` | Rasterize text coverage or scale image inputs, then build Rust effects and transfer glyph binaries | Edit and mip rebuilds |

Each slot handles one job at a time. The shortest queue receives independent jobs. Idle slots can take independent work from another queue. A queued preview request precedes background work and preserves the order of source and frame requests. Preview source and frame jobs stay on slot zero so repeated frames reuse the same buffers. Fresh image inputs and newly owned output buffers transfer ownership. Shared atlas pages and glyph bytes stay attached to the editor. An abort removes queued work or rejects the caller while an in-flight result drains. Closing the modal rejects pending work and terminates the pool. A normal job error leaves the worker available. A fatal worker or initialization error closes the pool.

#### Integration sequence

1. **Live preview.** Publish one MATL directory alongside `atlasPixels` in the shared snapshot. Reuse it on Save. Send `previewSource` once per snapshot, then `preview` for text, font size or mip changes. Bind frames to the snapshot revision and discard obsolete replies. Replace glyph-by-glyph `drawImage` and tint canvases in `PreviewCanvas.tsx` with one `putImageData`. Keep the layout hit rectangles used by `LetterList`, baseline guides, CSS pan and zoom. Compare the actual displayed frame to the worker result. Confirm dragging and toggling guides do not upload atlas pages again.
2. **Independent atlas pages.** Group retained text and image glyphs by charset page across sizes. Send only dirty pages through `atlasPageCache.ts`. Both modes use Promise.all. Reconcile local sprite IDs in stable page order using prefix sums of returned counts in the TypeScript assembly loop. Remap tint references with the same IDs, check the 16-bit limit, and account for changed preceding counts when reusing pages. Compare reversed completion order with serial MATL, MBF1 and pixel fingerprints. Publish only a complete current revision. Color margins and texture compression retain their existing texture workers.
3. **Character chunks.** Split each group's ordered Unicode scalar list into up to the worker count of balanced chunks. Subdivide further for canvas dimension and memory limits. Send font bytes and variation settings under stable source IDs. Construct worker-local adapted fonts and register browser fallback faces where needed. Avoid sending functions, DOM nodes and Legend state. Use OffscreenCanvas for basic coverage. Treat chunk canvas coordinates as local. Merge results by original glyph index and size, retaining advances for spaces and applying kerning across chunk boundaries. Validate against the serial paths in `packingActions.ts` and `buildCompositAtlases.ts`.
4. **Effects.** Keep basic pixels in the worker that rasterized each chunk. Send decoded pattern pixels, paints, scales and shadow settings as data. Use the existing Rust path, GBRQ v3 and MGLY builders and return checked bounds and binaries. Schedule image jobs through the same pool, retaining the shared promise cache and stale-result checks. Avoid one message per layer. Do not rebuild glyphs or repack pages during generation.
5. **Measure.** Record cold modal startup, warm typing, zoom, dirty-group updates, whole-font rebuild, UI long tasks, transferred bytes and peak per-worker memory at one and several workers. Use representative large alphabets and several pages. Check visual differences at fractional scales before deciding on SIMD or GPU work.

#### Worker verification and measurements

Run `npm run test:bitmap-font-editor -w @manticore/desktop`. Set `FONT_SMOKE_WORKERS` to 1 or 4 for a controlled pool size. To include the optional variable-font check, set `FONT_SMOKE_VARIABLE` to a local TTF with a weight axis and Latin coverage. The smoke build embeds the fixture only in its disposable profile. The default fixture exercises two pages, two mips, both atlas modes, image effects, rapid edits, zoom, modal teardown, strict reopen and generation.

On Linux, Ubuntu Sans at 36 px produced 382 visible glyph binaries out of 384 inputs. Weights 100 and 800 returned 2,035,944 and 2,521,344 bytes respectively. The SHA-256 of each complete ordered batch matched across worker counts. The missing scalar U+10FFFD returned finite fallback metrics. Three successive Latin size edits replaced the main page and preserved the side canvas. The exact straight RGBA encoding matched each exported PNG. Display readback checks alpha exactly and allows one unit of premultiplied color rounding.

| Measurement | One worker | Four workers |
| --- | ---: | ---: |
| Cold modal ready, ms | 2085 | 1719 |
| Baked / composite rebuild, ms | 618 / 654 | 345 / 479 |
| Dirty Latin page, baked / composite, ms | 286 / 389 | 287 / 194 |
| Twenty warm preview requests across tested zooms, ms per batch | 18–37 | 10–43 |
| Variable text at weight 100 / 800, ms | 1508 / 1627 | 1930 / 805 |
| UI tasks over 50 ms / longest in ms | 23 / 1134 | 20 / 879 |
| Renderer peak working set, MiB | 350 | 513 |

These are individual smoke runs. Startup includes editor initialization. Rebuilds include polling, and the first weight includes registration. Long tasks cover the whole test, including setup, hashing, image readback and generation. Peak working set covers the renderer process with its workers. Electron does not isolate each worker's resident memory in this measurement. The four-worker cap remains provisional. Profile larger projects before raising it or choosing SIMD or GPU rendering.

#### Current Rust boundary

- Worker-local Rust extracts raw kerning pairs across chunk boundaries. Fontkit handles unsupported sources and shaping cases. Rust scales and combines them with manual adjustments. The public helper still supports serial extraction for non-editor callers.
- Workers draw basic coverage into one Canvas grid and invoke Rust for trimming, mask extraction, effects, outlines and packing. MAQ1 transports page-local placements, glyph identities and trim data. Rust constructs MATL and assigns global sprite IDs. TypeScript retains display layer objects for editor controls and the color-margin pass.
- MBWR 3 carries the validated MATL, MMET and MKRN buffers. Rust assembles ordered layers, rounds line heights, applies the atlas margin and writes MBF1. The other transient writer inputs remain available to parity scripts. Saved project and game format versions are unchanged.
- `sharedFontFamily.ts` maintains the project and revision key. `glyphReuse.ts` caches measurement and effect records per raster cell and style in the modal. Unchanged mip records share joined binaries. `atlasPageCache.ts` checks retained bytes and crops before reusing finished pages. Changing a grid's dimensions or moving a glyph can invalidate multiple cells to preserve antialiasing.

### 7. Kerning

- [x] Scale raw source pairs in Rust before combining with manual adjustments. Keep the serial implementation as a parity oracle.
- [x] Partition source pair rows across modal workers, including cross-chunk pairs. Cache by source, variation coordinates, size and ordered charset.
- [x] Track published image results separately from requested work so cancellation cannot leave stale dimensions.

### 8. Runtime generation

- [x] Assemble MBF1 layers in Rust from MATL and binary metrics and kerning, preserving side files and padded coordinates.

### 9. Atlas directory

- [x] Construct MATL in Rust from placement buffers and glyph identities. Return packed placement data from page workers.

### 10. Incremental regeneration

- [x] Cache unchanged glyphs by source and effective style per mip. Reuse unaffected pages and avoid stale results.

### 11. Performance

- [x] Prioritize interactive frames over queued work, redistribute waiting jobs and transfer fresh image inputs.
- [x] Measure larger workloads, worker scheduling and transfers. Tune CPU parallelism based on measurements and assess SIMD.

#### Worker profiles after incremental regeneration

Each run used Ubuntu Sans at 36 px, a 384-character grid and 128 characters for the kerning scan. The two worker counts produced identical complete glyph hashes for both font weights. Each scan found 1,608 nonzero source pairs. Repeated renders checked object identity and transferred no new glyph records.

| Elapsed milliseconds | One worker | Four workers |
| --- | ---: | ---: |
| Cold text, weights 100 / 800 | 749 / 714 | 633 / 476 |
| Cached text, weights 100 / 800 | 0.30 / 0.50 | 0.20 / 0.40 |
| Cold kerning | 607 | 678 |
| Cached kerning | <0.1 | 0.1 |
| Dirty page, baked / composite | 86 / 86 | 125 / 102 |

These are individual local runs. Cold text includes registration for the first weight. The small edit and kerning cases show no consistent benefit from extra slots. Keep hardware concurrency minus one, capped at four. Larger independent text batches benefit from idle slots taking queued work. Kerning jobs retain the full target alphabet but subdivide left-side ranges to let queued frames run between jobs.

#### Rust preview measurements

Run `node --import tsx packages/bitmap-fonts/export-core/adapter/scripts/profilePreview.mts` after building the release WASM. The optional first argument selects a different WASM file. The synthetic test draws 96 copies of a 64 × 64 RGBA glyph, warms up four times, then reports the median of eleven frames. The table gives the median of three runs in separate Node processes per build. It excludes UI, worker messaging and uploads.

| Scale | Before | Optimized release | Optimized with SIMD disabled |
| --- | ---: | ---: | ---: |
| 1×, pixel aligned | 31.40 ms | 4.98 ms | 5.06 ms |
| 1.25× | 57.19 ms | 46.16 ms | 46.82 ms |

The SHA-256 frame hash matched across all nine runs at each scale. Native-size aligned quads bypass bilinear filtering. Scaled and fractional quads reuse horizontal filter weights across rows. Keep the existing SIMD-enabled release build. This workload shows little difference from automatically generated scalar code. Large fractional frames remain above a 16.7 ms frame budget. A future optimization should profile blending and sampling separately.

## 12. Explicit WASM SIMD

Compare release builds against 75b67c2 with automatic vectorization enabled. Keep scalar implementations for other targets and incomplete vectors. Require identical output bytes, including transparent pixels, clipping and rounding. Measure warmed medians on the same machine.

- [x] Vectorize fractional preview sampling.
- [x] Vectorize preview blending and tinting.
- [x] Vectorize shadow convolution.
- [x] Vectorize bicubic image scaling.
- [x] Vectorize gradient and mask generation.
- [x] Optimize atlas composition and copying.

Run from the repository root after building the release module. Both scripts accept an optional path to a different WASM file. Run one build per process, with four warmups and eleven timed samples per fixture. Timings include bridge costs. The preview script prints the two large frame digests and asserts the clipped overlap digest. The pixel script checks packed output against reference SHA-256 digests, including atlas placement records.

```sh
npm run build:wasm --workspace @snowb/export-core
node --import tsx packages/bitmap-fonts/export-core/adapter/scripts/profilePreview.mts
node --import tsx packages/bitmap-fonts/export-core/adapter/scripts/profilePixels.mts
```

## 13. Source kerning extraction

- [x] Shape bounded source rows in Rust and compare against fontkit.
- [x] Route editor workers through Rust and verify both project fonts.

Each modal worker keeps the registered source bytes alongside its parsed font. Each job copies one SKR1 request into that worker’s WASM heap. The header contains the magic followed by four little-endian u32 values for start row, exclusive end row, scalar count and axis count. Each axis uses a four-byte tag and f32 coordinate. The u32 scalar list precedes the original font. Each request covers at most 65,536 comparisons. The response has u32 pair count and units per em, followed by u32 first, u32 target and signed i32 adjustment in source order. Rust still applies the font size and manual adjustments downstream.

A successful empty scan is cached. Unsupported input returns null and runs the serial fontkit extractor for those rows in the same worker. Examples include mixed legacy and OpenType positioning, multiple legacy subtables, Apple layout tables, interpolated variation coordinates, spacing soft hyphens and some contextual scripts. This protects known differences between shapers. Test new font families with the parity script before broadening coverage. The release module grew from about 683 KiB to 1.38 MiB. Workers still share one compiled module.

## 14. WASM memory

Keep the worker pool, scheduling and SIMD paths. Compare fresh release instances against 98e0665 and check complete output hashes. Linear memory is the allocated WASM address space, including reusable heap space. It excludes JavaScript buffers and browser resources.

- [x] Stream shadow convolution and write directly into caller buffers.
- [x] Compose baked crops directly from borrowed glyph pixels.
- [x] Write composite pages into the final output allocation.
- [x] Release oversized preview scratch space after zooming out.

Run `node --import tsx packages/bitmap-fonts/export-core/adapter/scripts/profileMemory.mts` after the release build. Pass an older module path to repeat the baseline. Each fixture gets a fresh WASM instance and checks a SHA-256 digest from 98e0665. Times are medians of five calls after two warmups. They exclude fixture preparation and worker messaging.

| Fixture | Before | After | Reduction |
| --- | ---: | ---: | ---: |
| 1024 × 1024 composite shadow, blur 5 | 22.19 MiB | 9.69 MiB | 56% |
| Baked crops, 49 glyphs at 245 × 245 | 51.06 MiB | 39.81 MiB | 22% |
| Composite page, same glyphs | 67.63 MiB | 51.56 MiB | 24% |

Only the first worker retains the preview atlas. Fontkit views the same registered source bytes used by the kerning bridge inside each worker. The modal still closes the pool on unmount. Returning scratch space to the allocator makes it reusable within that worker without shrinking the existing WebAssembly.Memory buffer.

## 15. Single-read Canvas text masks

Retain Chromium rasterization and stable grid coordinates. Compare complete MGLY hashes, trims, empty cells and both editor exports.

- [x] Add Rust trimming and packed mask extraction for an RGBA grid.
- [x] Route measurement and effect workers through a single Canvas read per active region.

The editor requests raw fill cells directly from GlyphRenderBuilder. Canvas renders only white coverage. Rust trims the cells and applies glyph effects. The outline probes use a separate Canvas reference in scripts/fixtures. Workers retain the original grid size and cell coordinates for antialiasing, skip the stroke and display canvases and call getImageData once for the bounding region of active cells. An empty range needs no read. Rust scans the region in one call. Measurement requests return metadata only. Text jobs use subarrays of one JS-owned packed mask buffer so later WASM heap growth cannot invalidate them. The existing GBRQ builder sends each mask with its settings to Rust for effects and baking.

Four-worker Ubuntu Sans at 36 px, 384 input characters, 382 nonempty glyphs per weight. One Electron run per build on the same machine. Cold elapsed times include worker scheduling, and the first weight includes font registration. Cached runs remain below 1 ms. The complete MGLY SHA-256 digests matched at both weights.

| Weight | Before | Single read |
| --- | ---: | ---: |
| 100 | 879.4 ms | 642.9 ms |
| 800 | 640.2 ms | 213.1 ms |

## 16. Post-migration dead code cleanup

Audit app and module-worker entry points, barrel exports, tests and smoke scripts together. Keep serial parity fixtures and live compatibility fallbacks.

- [x] Remove retired pattern and rectangle packing helpers and update their tests.
- [x] Remove unused store functions and hooks.
- [x] Prune unused types, imports and barrel exports.
- [x] Review test-only helpers, mocks and dependencies.
- [x] Sort imports and exports in the edited store modules.
- [x] Verify desktop regressions, workers and real font exports.

## 17. Separate the bitmap font engine from the desktop UI

**Implemented.** Each editor session owns a `BitmapFontEngine`. The [package guide](../README.md) describes its API, dependencies and buffer ownership. Rust/WASM algorithms, Canvas rasterization and v3 file formats are preserved.

Desktop owns React, Legend State, input, display, Electron IPC and asset storage. Pass plain data, progress callbacks and platform adapters across the boundary. Packages must have no imports from desktop, React or Legend State. Keep worker jobs, binary layouts and WASM calls behind the engine API.

### Migration order

Commit each completed step with its checks and update this log. Keep the editor working between steps.

- [x] 17.1 Define shared input, result, progress, cancellation and resource ownership contracts. Document package dependencies and prevent circular imports.
- [x] 17.2 Move source normalization, TTC extraction, parsing and variation metadata to `font-core`. Keep browser font registration and release in `browser-core`.
- [x] 17.3 Create `project-core` for the MBFP v3 project model, codec and validation. Keep Legend State mapping in desktop.
- [x] 17.4 Move binary directory helpers to `export-core` and persisted snapshot types and validation to `project-core`. Keep strict restoration independent of generation workers.
- [x] 17.5 Create `font-engine` and move the worker pool, job routing, font registration and kerning scheduling into the session. Implement automatic sizing below.
- [x] 17.6 Isolate Canvas rasterization in `font-renderer`. Coordinate glyph measurement, effects and reuse in `font-engine` through the existing Rust bridge.
- [x] 17.7 Move mip generation, independent atlas builds, runtime metrics and cache invalidation into the engine. Replace module-level mutable caches with session state.
- [x] 17.8 Move preview layout, mip selection, scaling, fractional offsets and frame rendering behind the preview API. Keep interaction and painting the returned frame in desktop.
- [x] 17.9 Move runtime generation behind the engine API. Return named MBF buffers and owned copies of completed atlas pages. Keep image encoding and storage in the [shared output pipeline](../../texture/ATLAS_OUTPUT_PIPELINE_PROPOSAL.md) through the desktop project bridge.
- [x] 17.10 Expose `BitmapFontEngine` with `initialize()`, `fonts.load()`, `project.open()`, `project.save()`, `generate()`, `preview.render()`, `exportRuntime()` and `dispose()`.
- [x] 17.11 Connect desktop stores and React components to the public API. Dispose the session on close, including pending jobs, workers, caches and owned font resources.
- [x] 17.12 Remove temporary adapters. Verify package boundaries, performance, v3 round trips and byte parity for both installed fonts across all four output formats.

### 17.5 Automatic worker sizing

The engine determines concurrency when the interactive session opens. Expose no public `workerCount` option. Replace the current four-worker cap with an internal budget of `Math.max(1, (navigator.hardwareConcurrency || 2) - 1)`. This leaves headroom for the UI when possible. The browser estimate does not guarantee dedicated cores.

- Start workers lazily as independent work becomes available, up to the session budget. Reuse them until close. Strict snapshot-only export starts no generation workers.
- Compile WASM once and send the compiled module to each worker at initialization. Each worker owns its heap and Canvas scratch space.
- Use one shared pool for rasterization, effects, kerning, atlas builds and preview. Split character work according to available capacity and existing grid limits. Dispatch queued chunks and independent atlas pages to ready workers. Preserve output order and worker affinity for retained resources.
- Prioritize interactive preview jobs and cancel superseded requests. Avoid copying large buffers when ownership can transfer safely.
- Test missing concurrency and simulated 1, 2, 4, 8 and 16 logical processors. Verify lazy startup, bounded parallelism, reuse, cancellation and disposal. Benchmark small and large workloads against the current pool, recording throughput, preview latency and peak memory.

## Resume here

Step 17 is implemented. The renderer-side alpha check remains separate from this migration. Keep the shared atlas outputs straight-alpha until that check is complete. Review the worker memory measurements below before tuning concurrency for larger fonts.

`9f633b8` implements preview rasterization. `428b93d` retains immutable MATL and straight RGBA pages in WASM and reuses request/output storage. PRV1 has a 48-byte header with magic, level, width and height (u32), scale, left, top and vertical shift (f64). Each ordered item contains a Unicode scalar (u32) and x and y (f64). Numbers are little endian. The renderer clips quads, applies ordered tints and source-over blending, and filters premultiplied colors before returning straight RGBA. Limits include 512 MiB of retained source bytes, 16,777,216 frame pixels and 32,767 pixels per axis. Check memory when several workers retain large assets.

Run `npm run test:glyph-binary -w @snowb/export-core` before desktop tests so the release WASM is current. Run `npm run test:bitmap-font-editor -w @manticore/desktop` for actual module workers and isolated edit/save/reopen tests. Jest uses simulated workers or in-process handlers. Game-side rendering, large-font memory and browser fallback stroke parity remain unverified.

Test Project 4 uses MBFP and glyph cache v3. The external project revisions are 6 for Test (00267) and 3 for MyFont (00270). The original files are in `.mbfp-v1-backup-20261224` at the project root. Existing generated assets were preserved.

### Additional transient contracts

- `scale_mip_packed` consumes one f64 line height, six f64 values per image (dimensions, trims, source scale and padding), then the base metrics in hundredth-pixel precision after scaling. Padding -1 selects the base dimensions and trim fallback.

- `raster_origins_packed` consumes 48 bytes per glyph. Five f64 fields hold the target and source pairs and image padding. A kind byte selects text trim or image dimensions and seven reserved bytes are zero. The first pair becomes the draw origin or signed integer crop origin.

- `image_glyph_bounds` takes scaled raster dimensions and stroke width, blur and shadow offset settings. Six little-endian u32 values return display width, height, inset, outline padding, shadow padding and whether the cropped layers fit MGLY. The display inset covers the independently rounded mask and position.

- `CBK1` layer color mode 0 uses intrinsic RGBA, mode 1 tints an alpha mask and mode 2 tints a translated shadow mask. Mode 2 samples alpha bilinearly inside the rounded draw bounds, clamping at the mask edges. Unchanged integer offsets use exact texels.

- `PLY2` uses the PLY1 layout with two nonzero u16 fields in the final header word for base size and selected level size. Its pair amount is the combined base value. Rust rounds to MBF1 tenths and scales by level size divided by base size before applying the display scale.
- `PLY1` uses a 40-byte header with magic, line count (u32), scale, line height and empty glyph height (f64), count and zero reserved word (u32). Each 56-byte record contains line index and zero reserved word followed by six f64 values for advance, offsets, dimensions and pair spacing. The result contains a bounds rectangle followed by one rectangle per record, each with four f64 values.
- `FBR1` carries mode, base/min/max, level count and group count as u16, then size/height pairs (u16/f32), group flags and UTF-8 byte lengths (u16) with names, then scalar/group pairs (u32/u16). Rust validates and sorts references into MFNT.
- `JGL1` carries a scalar ID (u32) and length-prefixed single-level glyphs (u32 byte lengths). Rust checks and renumbers sections into a multi-level MGLY. The validator accepts an expected ID (0xffffffff skips) and level count (zero skips).
- `encode_atlas_png_packed` takes packed RGBA dimensions and bytes and returns a PNG. Runtime MBF1 bytes and the MBFP container version are unchanged.

### Verification log

- 2026-12-25 — 17.1–17.4. Moved font parsing and metadata into font-core, browser registration into browser-core, MATL reading and writing into export-core and MBFP v3 and snapshot validation into project-core. The package dependency and codec tests passed. Strict restoration uses saved runtime directories.
- 2026-12-25 — 17.5–17.8. The session starts workers lazily, shares a compiled module, schedules independent jobs in order of availability and keeps preview jobs on one worker. Tests covered missing concurrency and 1, 2, 4, 8 and 16 processors, preview supersession, cancellation and disposal. Canvas grid extraction runs in font-renderer. Mip builds, kerning, image and text reuse, page caching, preview layout and rendering run through the session.
- 2026-12-25 — 17.9–17.12. The desktop consumes the engine and forwards owned atlas page copies to project storage. The 100 Rust tests, release bridge, main and side runtime parity, package checks and Electron smoke passed. All 130 focused desktop tests and scoped ESLint passed. Repository lint still failed in desktop with 6,696 errors and 10 warnings. Desktop Jest reported 208 passes, two matching snapshots and the same 27 failures in five unrelated suites. In disposable projects, Test Project 4 assets 00267 and 00270 matched the original exporter for MBF, PNG, DXT5 and ETC2, both after rebuilding and after strict reopen. The attached font order for 00267 was 266 then 265. The installed projects were read-only inputs.
- 2026-12-25 — Editor cleanup. Moved the MBFP format notes to [project-core](../project-core/README.md) and moved engine and TTC tests into their owning packages. Desktop Jest runs these suites with the editor tests. All 142 focused tests and both snapshots passed, including 12 previously undiscovered TTC tests.

#### Step 17 worker measurements

A single local Electron run per implementation simulated eight logical processors. The small fixture used two pages and two sizes. The larger fixture rendered 383 variable-font glyphs at two weights in a fresh pool after closing the editor. Both implementations produced matching glyph fingerprints. Times include scheduling and vary with machine load.

| Measurement | Previous four-worker cap | Seven-worker budget |
| --- | ---: | ---: |
| Small baked / composite rebuild including polling, ms | 1362 / 1320 | 1332 / 1355 |
| Warm baked preview, ms per frame across two levels | 0.24 | 0.27 |
| Warm composite preview, ms per frame across two levels | 1.56 | 0.58 |
| Cold 383-glyph pass, glyphs per second | 401 | 481 |
| Second weight, glyphs per second | 1433 | 1309 |
| Renderer peak working set, KiB | 397348 | 459372 |

The previous preview probe submitted a prepared layout to the worker. The engine probe used its cached layout via the public preview method. The higher budget improved the first variable-font pass and increased peak renderer memory by about 61 MiB. The second weight was slower. These figures do not establish a general speedup.

- 2026-12-24 — 16.6 — Four-worker Electron smoke passed with Ubuntu Sans in baked and composite modes. Main and side MBF parity and live runtime export smoke passed. Rebuilding Test Project 4 fonts 00267 and 00270 in memory matched their v3 snapshot exports byte for byte across MBF, PNG, DXT5 and ETC2. The full desktop Jest run passed 204 tests, up from 191 before cleanup. The same 27 tests failed in ProjectSection, AppContainer, RightBarSection and ConfigSection. The ImageDetails suite still fails to compile because its fixtures lack metadata fields. After sorting imports, desktop type checking, all 138 focused tests and both installed font comparisons passed again.

- 2026-12-24 — 16.5 — Sorted imports and exports in the changed store files. Desktop type checking and all 138 focused tests passed. ESLint on the changed files reports four existing react-hooks/refs errors in useSelectorShallow. Four active hooks still use that selector.

- 2026-12-24 — 16.4 — Moved the image glyph fixture into tests, shared the Vite debug config mock and isolated DetailSection from the editor runtime. Both previously blocked suites now run. Retained all four @snowb dependencies used by the editor and the MaxRects alias used by autoPacking tests.

- 2026-12-24 — 16.3 — Removed duplicate renderer configuration types, obsolete state types and unused Legend re-exports. Desktop type checking and four-worker Electron smoke passed, including baked and composite variants.

- 2026-12-24 — 16.2 — Removed unused store actions, selectors, hooks and the empty Legend initialization call. Checked symbol references across desktop sources, tests and smoke scripts. Desktop type checking and 125 focused tests passed.

- 2026-12-24 — 16.1 — Retired the Canvas pattern mask helpers and the old rectangle list and glyph position update path. Tests now check decoded pattern reuse and selected image pixels and padding through the retained Rust atlas path. All 42 focused tests passed.

- 2026-12-24 — 15.2 — Removed worker display copies and individual Canvas crops and reads. A partial-grid test compares each mask and metric with the original Canvas renderer and counts exactly one read per job. Updated the pathless outline fixture to supply untrimmed cells while keeping output expectations. All 33 focused desktop tests, desktop typecheck, scoped lint, runtime parity and live export passed. Four-worker Electron smoke matched variable-font hashes and both Test Project 4 fonts rebuilt in memory with all eight exports matching restored bytes.

- 2026-12-24 — 15.1 — TGR1 uploads one RGBA region and up to 128 cell rectangles with float trim origins. Rust checks bounds and work limits, scans nonzero alpha and returns adjusted rectangles. Measurement omits pixels. Text returns visible packed masks in one shared output buffer. Empty cells retain the original bottom-right convention. All 100 native tests and the release bridge smoke passed, including alpha 1, missing coverage, fractional offsets, clipped regions and malformed input.

- 2026-12-24 — 14.4 — Reallocate preview scratch after a reduction to at most one quarter of a buffer of at least 8 MiB. A 2048 × 1024 test kept the allocation at 1536 × 1024, then dropped to 124 bytes at 4 × 1 and zero on disposal. The original frame matched. All 98 native tests, release bridge, runtime parity, live export, profile checks and desktop typecheck passed. Electron rebuilt 00267 and 00270 in memory and matched all eight restored export files.

- 2026-12-24 — 14.3 — Reserve CPA1 metadata and page dimensions ahead of final RGBA storage. The 49-glyph composite fixture fell from 67.63 to 51.56 MiB and from 9.85 to 6.90 ms. Full output hashes, all 98 native tests, bridge smoke, runtime parity and live export passed.

- 2026-12-24 — 14.2 — Baked level crops borrow MGLY payloads and clip directly into zeroed atlas rows. The 49-glyph fixture fell from 51.06 to 39.81 MiB with placement and pixel bytes unchanged. Warm median went from 7.83 to 4.88 ms. All 98 native tests passed, including borrowed storage and fully clipped output.

- 2026-12-24 — 14.1 — Stream Gaussian convolution through one horizontal row and a ring of pending vertical rows, then write RGBA directly to the caller. On the 1024-square blur fixture, WASM linear memory fell from 22.19 to 9.69 MiB and warm median time from 43.34 to 31.55 ms. Existing pixel hashes and the large reference matched. Eight focused shadow tests passed, including row reuse and the final flush. Run node --import tsx packages/bitmap-fonts/export-core/adapter/scripts/profileMemory.mts with an optional release WASM path.

- 2026-12-24 — 13.2 — The four-worker Electron profile matched 1,608 Ubuntu Sans pairs, with 270.5 ms cold and 0.10 ms cached versus a previous 678 ms cold run. Local timings include scheduling and vary with load. All three distinct Test Project 4 sources matched fontkit for 95 ASCII characters in Rust, including 3,329 Saltblackcombat pairs, 35 SchwarzWald pairs and zero ArcadeClassic pairs. Rebuilt and restored exports for 00267 and 00270 matched across all eight files. Desktop typecheck, 10 focused Jest tests, targeted desktop lint, formatting, Electron smoke, runtime parity and live export passed.

- 2026-12-24 — 13.1 — Added the bounded SKR1 source-row request. Rustybuzz reuses a plan per direction and script. Legacy horizontal kern tables use direct first-advance lookup with inclusive midpoint selection for duplicate records. The bridge returns null for unsupported inputs. Run node --import tsx packages/bitmap-fonts/export-core/adapter/scripts/profileKerning.mts FONT_PATH with optional JSON axes. At 36 px Ubuntu Sans matched all 1,608 pairs across 128 letters in 100.1 ms versus 778.6 ms in fontkit. Default and extreme weights matched at persisted precision. Intermediate values can have fractional deltas, and mixed kern and GPOS may disagree on 11 in Liberation Serif. Keep the original extractor for these cases. All 97 native tests, WASM bridge smoke and targeted script typecheck passed.

- 2026-12-24 — 12.6 — Clip once per crop, copy 16–32 byte rows with SIMD and use bulk copies elsewhere. Write the atlas directly after its placement records. Two paired runs measured 8.82–8.99 → 6.47–7.24 ms for 81 large crops and 2.06–2.79 → 0.70–1.65 ms for 96 narrow crops. Placement and pixel hashes matched. All 95 Rust tests, release bridge, runtime parity, live export, SIMD and scalar profiles, scoped formatting and explicit TypeScript checks with the editor fontkit declarations passed. The package typecheck script prints compiler help without a tsconfig. Electron rebuilt Test Project 4 assets 00267 and 00270 in memory. All eight MBF, PNG, DXT5 and ETC2 files matched restored output byte for byte.

- 2026-12-24 — 12.5 — SIMD linear stop ramps, full base masks and white shadow masks. Retain scalar hypot for non-base radial stops. Linear, base, repeated-stop and rising masks matched the original hashes. Linear measured 1.52 → 0.41 ms and base 1.90 → 0.19 ms.

- 2026-12-24 — 12.4 — Reuse horizontal cubic terms and accumulate RG and BA in f64 pairs. Paired medians on the same 257 × 191 image were 19.05 → 13.72 ms at 1.25× and 9.15 → 5.72 ms at 0.43×. Both reference hashes matched. These measurements include the cache improvement.

- 2026-12-24 — 12.3 — Accumulate contiguous spans in both Gaussian passes while retaining input order. profilePixels.mts on a 257 × 191 mask with blur 4.5 measured 5.30 → 2.65 ms with identical packed bytes.

- 2026-12-24 — 12.2 — SIMD source-over, tint and aligned transparent-destination fast path. A paired profilePreview run measured 5.67 → 1.35 ms aligned and 45.06 → 10.54 ms fractional versus 75b67c2. All hashes matched.

- 2026-12-24 — 12.1 — Four adjacent fractional samples per SIMD vector. profilePreview.mts measured 46.19 → 36.77 ms at 1.25×. Aligned and fractional frame hashes matched, including ten clipped overlap cases with and without tint.

- 2026-12-24 — The optimized preview passed 95 native tests, release bridge smoke, runtime parity, live export, Electron round trips, Rust formatting and all 110 focused desktop tests. Full desktop Jest passed 189 of 216 tests with the same 27 failures in seven suites as before step 7.

- 2026-12-24 — Electron and all 110 focused tests passed at this checkpoint. The smoke harness checked one and four slots, including cold and repeated text and kerning. Interactive requests preserve source ordering. Idle workers may take independent jobs. Newly captured image buffers transfer to workers. Type checking and focused lint passed.

- 2026-12-24 — Measurement and text caches retain individual cells across mips, including empty results. Keys include the registered source, axes, effective paint, size and grid position. Reused records skip MGLY joins and unchanged pages retain their canvas. 39 focused tests and two snapshots passed. In-memory rebuilds of both installed fonts matched all eight generated files.

- 2026-12-24 — MAQ1 joins untouched worker page placements and level-major metadata in Rust. MATL validates baked IDs, page-local sprite numbering and full consumption. All 94 native tests and release WASM smoke passed. Six focused suites passed across runs after correcting a synthetic two-layer fixture to use local sprite IDs 0 and 1.

- 2026-12-24 — MBWR 3 reads MATL, MMET and MKRN directly. Rust validates identity, line heights, mip sizes and placement counts and builds padded layers. All 93 native tests, the WASM bridge, four desktop tests, both serial snapshots and desktop type checking passed.

- 2026-12-24 — Electron passed rapid edits and both export modes after distinguishing requested image jobs from applied canvases. The harness waits for a new preview revision and checks snapshot identity across Save.

- 2026-12-24 — Worker row tests covered non-BMP characters, cross-slot pairs and cache invalidation. Desktop type checking and four focused tests passed. The rapid-edit Electron test exposed a separate image publication race.

- 2026-12-24 — Rust scales source pairs before hundredth rounding. All 92 native tests, the release WASM bridge and baked and composite MBF1 parity passed against the independent serial fixture.

- 2026-12-24 — Electron passed at one and four workers, including variable weights, fallback, rapid edits and clean page reuse. Both installed fonts passed byte comparisons on all outputs. The full desktop Jest run passed 184 tests and both snapshots with the same 27 pre-existing failures in seven suites. Smoke script formatting passed.

- 2026-12-24 — Fresh in-memory rebuilds of Test and MyFont matched all eight installed MBF1, PNG, DXT5 and ETC2 outputs. The first split changed antialiasing of the MyFont question mark. Assigning ranges within stable bounded grids restored byte parity. Desktop type checking, focused lint and 103 Jest tests with two snapshots passed. The standalone font-renderer typecheck prints compiler help because it has no tsconfig. The desktop config checks its imported sources.

- 2026-12-24 — Source registration and chunk tests passed after routing the test import through the Jest worker adapter. The other 21 focused suites, desktop check and Electron smoke passed. Canvas positions are local to each chunk. Measurements merge in scalar order before layout.

- 2026-12-24 — Atlas jobs return local IDs. Assembly offsets sprites and tints together, allowing unchanged pages to retain pixels. Forced reverse completion preserved both serial snapshots. All 44 focused Jest tests, desktop type checking, targeted lint and Electron smoke passed.

- 2026-12-24 — Baked and composite Electron smoke passed at both mip levels, checking exact RGBA bytes at putImageData before canvas premultiplication. Twenty warm worker requests took 6.6–22.3 ms total per run on the tiny fixture. Layout, guides and the upload remain on the main thread. Profile larger frames before choosing SIMD or GPU work. Desktop type check and focused Jest checks passed.

- 2026-12-24 — Worker pool checkpoint. Desktop TypeScript, targeted ESLint, 11 Jest tests in four suites, both snapshots and release WASM smoke passed. The Electron editor created real workers in baked and composite modes, rendered two matching frames per retained two-page snapshot, dispatched empty atlas jobs, saved and reopened projects and rejected legacy versions. Live Canvas replacement, populated atlas jobs, character and effect jobs and performance measurement are pending.

- 2026-12-24 — Release WASM smoke passed two-page fractional placement, enlargement, frame reuse, invalid inputs and disposal. Baked and composite snapshot tests matched frame hashes across save and reopen at both mip levels. Desktop TypeScript and scoped lint passed.

- 2026-12-24 — Rust renderer passed 91 native tests, including fractional coverage, hidden colors, negative clipping, ordered tints and invalid input. Release WASM smoke passed and Clippy retained 24 existing warnings.

- 2026-12-24 — The v3-only build passed 88 Rust tests, release WASM smoke, MBF1 parity and live export. Electron reopened both installed assets and matched all four generated files per asset between edit and strict generation modes. Desktop Jest passed 179 tests and 2 snapshots. The 27 failures across seven UI suites match the prior run by name. Clippy retained 24 existing warnings.

- 2026-12-24 — Both migrated files retain all non-cache data byte-for-byte after decoding. Each has 95 glyphs at 12 and 24 px. Both generated identical MBF1, PNG, DXT5 and ETC2 files on strict reopen. Chromium reported overlapping source font tables. Four suites passed (10 tests, 2 snapshots), desktop check and Electron smoke passed including v1/v2 rejection. BitmapFontDetails.tsx has the same 3 lint errors as HEAD. ESLint skips the JSX harness.

- 2026-12-24 — Base trims passed runtime parity with negative fractional offsets, desktop typecheck, scoped lint and both Electron modes. Full desktop Jest passed 179 tests and two snapshots, with the same 27 failures in seven suites as before.

- 2026-12-24 — GBRQ v3 passed 88 native tests, release smoke with old requests and invalid stroke widths, runtime MBF1 parity, live PNG/DXT5/ETC2 export, scoped ESLint, desktop typecheck and both Electron save/reopen modes.

- 2026-12-24 — Effect scaling passed 88 native tests, the release WASM smoke, desktop typecheck, scoped ESLint and 98 desktop tests with both snapshots. WASM Clippy reports the same 24 existing warnings.

- 2026-12-24 — Retained bounds passed 87 native tests, release WASM smoke, desktop check and both Electron modes. Of 98 focused tests only the baked snapshot changed. Verified 10×10 shadow bounds with trims (1,3) instead of mocked 14×14, updated the 64→32 atlas snapshot and reran both round trips successfully.

- 2026-12-24 — Pathless stroke passed 87 native tests, the release WASM smoke and 21 desktop tests including 2 snapshots. A 6×6 fill produces an 8×8 filled outline with no Canvas stroke call. Raster outlines can differ from platform path joins.

- 2026-12-24 — Legacy writer isolation passed runtime parity (including duplicate side ID rejection), glyph binary and live export scripts, 8 desktop tests with 2 snapshots, desktop typecheck and scoped lint.

- 2026-12-24 — Multi-level assembly passed 3 suites (4 tests and 2 snapshots), desktop typecheck, targeted ESLint and the Electron baked and composite save/reopen smoke.

- 2026-12-24 — Electron exposed fractional baked crops from cell spacing. After aligning cells, both modes passed the two-level preview and saved-project round trip with real PNG, DXT5 and ETC2 output. Composite image records had five effect groups at each size. Desktop TypeScript, targeted renderer lint and the focused snapshot tests passed.

- 2026-12-24 — Electron initially failed during compression after a pending style refresh reset a shared canvas to 0 × 0. Both modes passed after the fix. Store replacement, cancellation and round-trip suites passed (four tests and two snapshots), along with desktop TypeScript and scoped lint.

- 2026-12-24 — Electron initially failed to save MATL because spaces had infinite trim values. With zero ink bounds, two mip levels and two charset pages passed in baked and composite mode. Both preview canvases matched decoded PNGs. All eight files per mode matched after strict reopen. Vite warned about mixed dynamic and static compositor imports. Targeted lint passed.

- 2026-12-24 — 87 Rust tests, binary smoke and live export passed after removing the raw rectangle bridge. Desktop TypeScript, targeted ESLint and whitespace passed.

- 2026-12-24 — Desktop TypeScript and all 98 focused tests passed across 20 suites with two frozen snapshots. ESLint passed on glyph actions, packing actions, glyph store and types. Removed the retired worker and source adapter tests.

- 2026-12-24 — The cancellation and recovery hook test, generation and snapshot round trips passed (four tests, two snapshots), including source revision and layout invalidation checks. Desktop TypeScript passed. Legend hooks and index retained their existing 5 and 14 ESLint errors. Other checked files passed.

- 2026-12-24 — 87 native tests, release smoke, runtime parity including negative ties and fallback image trims, 98 focused desktop tests, both snapshots, scoped ESLint and desktop TypeScript passed. Clippy retained 24 warnings. The broader desktop run after raster origins had 181 passes and the same 27 failures in seven suites as before, with identical failing test names.

- 2026-12-24 — 46 desktop tests across five suites, two unchanged snapshots, desktop TypeScript, scoped ESLint and whitespace passed.

- 2026-12-24 — 86 native tests, release WASM smoke and runtime binary parity passed. The bridge preserved fractional draw positions and rejected fractional source crops. Clippy reported its previous 24 warnings.

- 2026-12-24 — Both sprite tests passed, covering successful delivery and failure before storage, with margin worker cleanup. Desktop TypeScript and scoped lint passed. 98 tests across 20 suites passed with both frozen snapshots.

- 2026-12-24 — Live export passed on two 64×64 pages with real margin and compressor workers. DXT5 and ETC2 matched independent kernels, encoding preserved source bytes and both mip levels rendered correctly. Three desktop tests, two snapshots, TypeScript and scoped ESLint passed.

- 2026-12-24 — Four atlas-output-pipeline tests, TypeScript and ESLint passed. Lockfile generation warned that two existing Electron dependencies require Node 22.12+ on this Node 20.20.2 host.

- 2026-12-24 — 3,846 zoom comparisons passed across six base sizes. 85 Rust tests, release smoke, runtime parity, desktop TypeScript, targeted lint and five focused tests with two snapshots passed.

- 2026-12-24 — 756 WASM size sequences matched the prior implementation. 84 Rust tests, glyph smoke and runtime parity passed. Desktop TypeScript, scoped lint and 91 tests with two snapshots passed.

- 2026-12-24 — 83 Rust tests, release WASM smoke, MBWR v1 and v2 parity against main and side files, three desktop generation tests and two frozen snapshots passed. Desktop TypeScript and scoped ESLint passed. Clippy retained 24 warnings.

- 2026-12-24 — Dirty-page checks passed in both modes, including changed bytes under a stale reuse hint. Desktop TypeScript, scoped ESLint and 91 tests across 18 suites passed with two unchanged snapshots.

- 2026-12-24 — Worker and snapshot tests passed (four tests, two frozen snapshots), desktop TypeScript, targeted ESLint and whitespace passed.

- 2026-12-24 — 93 desktop tests across 19 suites and both frozen snapshots passed. The integration test now uses the real composite and baked WASM packers, counts calls and verifies that generation and reopen skip packing. All 16 image flag combinations compare atlas rows directly with the draw descriptors. Desktop TypeScript and scoped ESLint passed.

- 2026-12-24 — 82 native tests and release WASM smoke passed. The new tests cover translated fractional positions, the starting sprite ID, effect order, tint, source pixels, empty pages, truncation, overflow and nonfinite input. Clippy reported 24 existing warnings. Release WASM is 666194 bytes (234343 gzip).

- 2026-12-24 — 81 native tests, release WASM smoke, 93 focused desktop tests across 19 suites, both file snapshots, desktop TypeScript, runtime binary parity and live export passed. Corruption tests include truncated records, mismatched order, invalid sizes and NaN. Clippy reports 24 existing warnings. Release WASM is 661791 bytes (232866 gzip).

- 2026-12-24 — All 80 native tests and WASM smoke passed. Four generation and cache tests passed, including both pre-existing snapshots, identical floating-point layout on reopen and one metrics batch across preview and generation. Desktop TypeScript and scoped desktop ESLint passed.

- 2026-12-24 — 80 native tests and the WASM smoke passed, including truncated, duplicate or out-of-order and wrong-size kerning data checks. Four desktop tests and both snapshots passed with the source font set to throw if consulted on reopen. Desktop TypeScript and scoped desktop ESLint passed.

- 2026-12-24 — 79 native tests, release WASM glyph smoke, 48 desktop tests, two unchanged snapshots, desktop TypeScript and scoped desktop ESLint passed. The smoke fixture combines a source pair and a manual adjustment at half the base size. Generation reuses the preview result.

- 2026-12-24 — 84 tests passed in 14 desktop suites and both snapshots matched. The new fixture uses real WASM layer building, placement, runtime writing and PNG encoding, a supplied basic text mask, an in-process packing worker substitute, a no-op margin pass and compressor doubles that expose raw inputs. It checks unchanged tints, pages and all file bytes after restore without rerasterizing. Separate live export tests exercise actual margins and codecs.

- 2026-12-24 — Project round trip and runtime generation tests passed. Recapturing the restored composite produced byte-identical MATL. The tests also check a corrupted placement, an older cache without a directory, and baked coordinate changes. Desktop TypeScript and scoped ESLint passed.

- 2026-12-24 — All 79 native tests, release glyph WASM smoke and seven desktop parity and cache tests passed with the relocated fixtures. Scoped ESLint passed after sorting the test imports.

- 2026-12-24 — 76 desktop tests passed across eleven suites after isolating a draw mock that previously depended on a baked request consuming its response. The baked test asserts zero draw-layer requests. Desktop TypeScript and scoped ESLint passed.

- 2026-12-24 — 11 focused tests passed including project codec round trips, old snapshots, damaged MATL, in-bounds placement changes and generation. Desktop TypeScript, scoped ESLint, runtime main and side binary parity and live export passed. The live test verified PNG, DXT5 and ETC2 output on two pages and both levels.

- 2026-12-24 — 79 native tests and the release WASM glyph smoke passed. WASM grew from 651659 to 656665 bytes (gzip 229589 to 231318). Clippy reported 24 warnings outside the new module. The full desktop run passed 51 of 58 suites (181 passing tests, 27 failures). ProjectSection, AppContainer, RightBarSection and ConfigSection had UI assertion failures, ImageDetails lacked polygon settings, and DetailSection and glyphsCustomCharset failed on import.meta in Jest.

- 2026-12-24 — 49 tests passed across eight atlas, snapshot, and generation suites. A pixel with alpha 1 survives to the PNG input, and the margin pass leaves the raw page unchanged. Desktop TypeScript and scoped ESLint passed. The full desktop run also reports UI and Jest module failures outside these suites.

- 2026-12-24 — 45 tests passed across five atlas, glyph cache and mask suites, with real WASM multi-level crop and empty page coverage. Desktop TypeScript and scoped ESLint passed. A direct release WASM probe returned transparent 1×1 RGBA and zero placements for an empty page.

- 2026-12-24 — 62 tests passed across five desktop suites. They cover all flag combinations, changes during a build, pattern replacement, failed builds and cache eviction. Desktop TypeScript, scoped ESLint and whitespace checks passed.

- 2026-12-24 — All 35 composite mask and atlas tests passed, including real WASM builds for all 16 image flag combinations, fractional shadows, text gradients and multi-size baked pages. Desktop TypeScript and scoped ESLint passed.

- 2026-12-24 — The new translucent scaling test compares the retained basic section with direct WASM output. Invalid flags and oversize shadow offsets are rejected. Three desktop suites (26 tests), desktop type checking and whitespace checks passed.

- 2026-12-24 — Native tests (76), release WASM smoke, four desktop suites (51 tests), targeted ESLint and whitespace checks passed. The bridge exercised 17 and 256 stops, checked draw indices and the colored image overlay, and rejected 257 stops.

- 2026-12-24 — The CSS fixture checks parsed tints and real WASM overlay and stroke pixels. Three suites (25 tests), desktop type checking and targeted ESLint passed. The offline lockfile update promoted @asamuzakjp/css-color to a direct desktop dependency. npm warned that electron-rebuild and node-abi require Node 22.12 or later on this Node 20 installation.

- 2026-12-24 — Direct desktop packing passed a real WASM two-size, two-page fixture with retained text, shared image ID zero, transparent crop borders and an empty space. The test verifies actual atlas pixels and no second bake. Seven desktop suites (57 tests), desktop type checking, targeted ESLint, Rust formatting and whitespace checks passed. Running Electron and game rendering remain unverified.

- 2026-12-24 — Flags 3 maps the same single-level preview to a requested atlas level with identical pixels. The bridge tests shared image IDs, duplicate entries, mismatched IDs, multi-level inputs and out-of-range levels. The 76 native tests, WASM smoke, targeted adapter lint and whitespace checks passed.

- 2026-12-24 — Reconciled the runtime proposal with Rust filtering and baking, two-pixel composite padding, preview margin processing, stored page bytes and the straight-alpha compressor API. The live fixture checks rendered PNG quads and both compressed encoders. Game-side rendering of compressed textures remains unverified. No file format or code changed.

- 2026-12-24 — Restore rejects a same-ID image substituted for a text mask and mixed-source levels. Untyped editor validation still accepts mixed levels. The project round trip, 76 native tests, release WASM smoke, live export, desktop type checking, targeted ESLint and whitespace checks passed.

- 2026-12-24 — Rust bounds cover 0.1 blur with 0.6 offset without clipping and accept a 4095-wide source whose one-sided shadow fits 4096. Zero stroke width retains a plain binary. All 76 native tests, WASM smoke, six desktop suites (52 tests), desktop type checking, targeted lint, Rust formatting and whitespace checks passed. Live export also passed for Latin and Cyrillic at two sizes before the bounds change.

- 2026-12-24 — Equal gradient stops at 0, 0.5 and 1 matched canvas pixels for overlays and painted outlines. Fixed three stale test imports after moving the old seam helper. All 75 native tests, release WASM smoke, runtime binary parity, six desktop suites (52 tests), targeted ESLint and whitespace checks passed. Both text outline probes ran. The existing vector versus canvas edge differences remain (maximum 144 alpha in the six-letter fixture, and the preview O is one pixel narrower).

- 2026-12-24 — The retained canvas stroke matched every byte of the independent 13 × 13 seam and counter fixture. A native test covers negative alignment and clipping. All 75 native tests, release WASM smoke, four desktop suites (29 tests), desktop type checking, targeted ESLint and whitespace checks passed. Repository lint reported 6,733 errors and 10 warnings elsewhere in desktop, including import order and React hooks.

- 2026-12-24 — The desktop adapted stroke fixture uses the real WASM builder and descriptors with independently cropped coverage. It checks relative and final atlas positions, color and edge alpha. Four focused desktop suites passed (29 tests), along with the desktop type check and whitespace check.

- 2026-12-24 — GBRQ record 8 passed the 74 native tests and release WASM smoke, including two levels, off-center solid and pattern strokes, fractional shadows, command versus baked pixel equality, basic replacement and malformed input. Rust formatting and whitespace checks passed. The export-core typecheck script has no tsconfig and prints compiler help. The desktop check covers the adapter.

- 2026-12-24 — Restored all 22 empty Git objects by exact hash and verified the repository with `git fsck`. The cache test now uses release WASM for the font directory and text mask round trip through the project codec. Duplicate, corrupt and misclassified cache entries fail restore. Desktop type checking, targeted ESLint and whitespace checks passed.

- 2026-12-24 — The desktop atlas path shares command handling between retained image and text glyphs. All 27 composite mask and atlas tests passed alongside desktop type checking, targeted lint and whitespace checks.

- 2026-12-24 — Text mask mode passed 74 native tests and the release WASM suite. A 50% red fill on 50% coverage produces alpha 64. Comparing the commands with baked output matched at both levels, including pattern and inner and fractional outer shadows. Replacing the basic mask preserved the other level.

- 2026-12-24 — Desktop pretest builds the release compositor. Jest loads those bytes from disk while the application fetches the Vite asset. Removed the image test’s mock effect algorithms. Tests now exercise real scaling, fill, outline, fractional shadows, combined layers and display alpha. Rust tests, WASM bridge smoke, runtime parity, live export, desktop type checking and targeted ESLint passed. The full desktop run passed 52 suites and failed seven. DetailSection and glyphsCustomCharset hit other Vite import.meta expressions under CommonJS Jest. ImageDetails had an incomplete test fixture. AppContainer, ProjectSection, ConfigSection and RightBarSection failed UI assertions.

- 2026-12-24 — Plain images now return MGLY too. The shared promise cache accounts for actual canvas and binary bytes, retries failed builds and retains the worker transport until fallback removal. Passed 51 focused Jest tests. Full desktop testing exposed older image test mocks and CommonJS handling of the compositor WASM URL.

- 2026-12-24 — Four fractional XY translations matched Canvas alpha and premultiplied color in both Rust bakers within two units. Passed 72 Rust tests, release WASM smoke, desktop checking, targeted lint and all 80 tests across 18 bitmap font suites.

- 2026-12-24 — Stroke pixels and baked previews matched Canvas within two units of alpha and premultiplied color. Mip, basic replacement and solid override checks passed. Passed 71 Rust tests, release WASM smoke, 48 desktop tests, targeted lint, desktop checking, runtime parity and live export. The export-core typecheck script lacks a tsconfig. A focused strict check passed with the desktop fontkit declarations.

- 2026-12-24 — The composed inner mask and its signed origin match the pre-shadow baked image. Full requests and change batches match and clearing the shadow restores the original binary. Passed 70 Rust tests, release WASM smoke, 45 focused desktop tests, desktop type checking and targeted lint.

- 2026-12-24 — Fractional image previews use the composite commands, including intrinsic pattern and gradient colors. The WASM smoke compared shadow alpha, tint, offsets, basic pixels and pattern pixels. All 17 image effect tests, desktop type checking and targeted lint passed. The baked raster still rounds shadow placement.

- 2026-12-24 — Image pattern overlays passed 69 Rust tests and the release WASM smoke suite. Canvas comparisons covered translucent patterns in all four repetition modes at two levels and a combined outline and blurred shadow. Checked full builds against change batches and tested rebuilding after basic raster replacement. Desktop type checking, 44 focused Jest tests and targeted ESLint passed. Repository lint still reported 6,733 desktop errors and 10 warnings. Running-editor verification remains open.

- 2026-12-24: Connected retained image draw records to atlas construction and added MFNT and multi-level image MGLY persistence. PreviewCanvas reads selected shared pages and PLY1 positions. Generate restores saved pages without packing and encodes PNG with transparent RGB intact. The 68 Rust tests, release WASM build and bridge smoke, desktop TypeScript, 75 desktop tests in 18 suites, targeted ESLint, Rust formatting, runtime parity and two-page real-font worker smoke passed. Updated two stale desktop tests for the browser WASM import and explicit padding. Repository lint still reports 6,743 desktop problems. The UI host exposed no Electron window, so interactive save/reopen and generation remain unverified.

- 2026-12-24: Added a checked ordered composite draw extractor and TypeScript decoder for all retained MGLY layer kinds. It returns shadow, outline, basic, fill, and inner-shadow records in Rust bake order, including separate kind-9 outline shadow and fractional positions. A native combined-effects test and WASM bridge fixtures cover kind order, level selection, pixels, and two gradient stops. No persisted MGLY or runtime wire fields changed, and production atlas construction has not switched to this result yet. The 66 native Rust tests, release WASM build, bridge smoke, desktop TypeScript check, and `git diff --check` passed. A full running-editor preview and export remain unverified.

- 2026-12-24: Added a checked transient ordered fill result that tags gradient masks (kind 5), image overlays (kind 7), and generated colored pattern layers (kind 12). Composite fill and stroke export now consumes that list, so pattern pixels and draw metadata come through the same Rust result as gradients; preview keeps the individual pattern descriptor. No persisted MGLY or runtime bytes changed. Native tests, release WASM build and bridge smoke, three focused desktop Jest suites (28 tests), and desktop TypeScript check passed. Targeted lint, formatting, and diff checks passed after fixing an unused adapter binding. The previous repository-wide lint run still fails in unrelated desktop files. A full running-editor preview and export remains unverified.

- 2026-12-24: The checked ordered gradient result now carries both ordinary tinted masks (mode 0) and one intrinsically colored image overlay (mode 1) when kind 7 is present. Composite export consumes that single result for either case, so Rust chooses the image gradient layer count and tint mode. The individual overlay descriptor remains available for preview parity checks. Native and bridge fixtures check the colored result against the baked overlay and confirm the original white masks remain extractable. No persisted MGLY or runtime bytes changed. The 65 native Rust tests, release WASM build and bridge smoke, two desktop Jest suites (27 tests), desktop TypeScript check, targeted ESLint and source Prettier, Rust formatting, and `git diff --check` passed. Repository-wide `npm run lint` still fails in unrelated desktop files, including bundled renderer output under `src` (6,750 reported problems). A full running-editor preview and export remains unverified.

- 2026-12-24: Added a checked mode-1 descriptor for the kind-7 image gradient overlay marker. Rust reconstructs one colored layer from retained gradient masks with the same algorithm used for the baked preview. Composite export consumes that layer without tint when the preview binary is available; missing markers use the existing ordered-mask route. The two-stop bridge fixture compares composition over a partially transparent source with the baked preview, and the desktop fixture checks one untinted fill layer and fallback. No persisted MGLY or runtime bytes changed. The 65 native Rust tests, release WASM build and bridge smoke, two desktop Jest suites (27 tests), and desktop TypeScript check passed. A full running-editor preview and export remains unverified.

- 2026-12-24: Extended each transient ordered composite-gradient record from 12 to 24 bytes with float x/y placement and mode 0 for tinted source-over. Rust still returns zero relative offsets but now owns that layer metadata, and the TypeScript adapter validates it. Composite export consumes the returned placement and uses a one-stop MGLY gradient for ordinary solid text fills and strokes; image stroke solids continue to use their outline descriptor tint. The one-stop WASM fixture checks white mask pixels, tint, placement, and mode, and the desktop fixture proves a solid text fill uses Rust's returned tint. No persisted MGLY or runtime bytes changed. The 64 native Rust tests, release WASM build and bridge smoke, two desktop Jest suites (27 tests), desktop TypeScript check, targeted ESLint and source Prettier, Rust formatting, and `git diff --check` passed. The older composite-mask test file and bridge smoke script retain pre-existing Prettier differences. A full running-editor preview and export remains unverified.

- 2026-12-24: Extended the transient effect descriptor to MGLY kind 12. Rust returns the generated colored pattern pixels at zero relative placement with mode 1, which explicitly means source-over without tint; the existing mask effects use mode 0. Composite export now builds that descriptor directly and uses its pixels and placement, while the preview's `renderPatternMask` draws the same descriptor pixels. The old queued pattern canvas path was removed. A retained preview pattern binary is not yet available for reuse, and the full ordered layer stack remains open. No persisted MGLY or runtime bytes changed. The 63 native Rust tests, release WASM build and bridge smoke, three desktop Jest suites (28 tests), desktop TypeScript check, targeted ESLint and source Prettier, Rust formatting, and `git diff --check` passed. The older composite-mask test file and bridge smoke script retain pre-existing Prettier differences. A full running-editor preview and export remains unverified.

- 2026-12-24: Extended the checked transient effect descriptor to MGLY kind 2, returning the generated white image-outline mask, stored relative origin, tint, and source-over mode. Composite export now places image stroke masks using that origin instead of calculating a radius in TypeScript, and solid strokes use the Rust tint. Supported outlines reuse the preview worker's binary; a missing descriptor builds a local outline binary. The transient descriptor accepts one more kind, with no persisted MGLY or runtime byte changes. The 62 native Rust tests, release WASM build and bridge smoke, focused desktop Jest (8 tests), broader composite-mask Jest (19 tests), desktop TypeScript check, targeted ESLint and source Prettier, Rust formatting, and `git diff --check` passed. The first focused Jest run failed because a mock retained its implementation across parameterized cases; resetting it fixed the test. The broader test file already fails Prettier at HEAD, so its existing formatting was preserved. A full running-editor preview and export remains unverified.

- 2026-12-24: Generalized the transient shadow descriptor to accept MGLY kinds 4 and 13. The inner-shadow descriptor reads generated white pixels from kind 13 and tint from kind 10; composite atlas construction uses both, including zero relative placement. For supported image inner shadows, export reuses the preview worker's retained glyph binary and avoids a second local build; missing descriptors fall back to a local mask binary. The previous shadow-only WASM export was replaced, but persisted MGLY and runtime bytes did not change. The 61 native Rust tests, release WASM build and bridge smoke, focused desktop Jest (7 tests), desktop TypeScript check, targeted ESLint and source Prettier, Rust formatting, and `git diff --check` passed. The smoke script retains pre-existing Prettier differences. A full running-editor preview and export remains unverified.

- 2026-12-24: Added a checked transient composite shadow descriptor from MGLY kind 4 with a white packed mask, float position relative to the basic raster, RGBA tint, and source-over blend mode. Composite atlas construction now asks Rust for that descriptor for both blurred and unblurred text and image shadow masks, rather than calculating padding, offsets, and tint in TypeScript. This is one descriptor per mask, not the final retained ordered stack. No MGLY bytes changed. The 60 native Rust tests, release WASM build and bridge smoke, focused desktop Jest (5 tests), desktop TypeScript check, targeted ESLint and source Prettier, Rust formatting, and `git diff --check` passed. The smoke script's existing formatting still fails Prettier; it was left unchanged apart from the new checks. A full running-editor preview and export remains unverified.

- 2026-12-24: Replaced the separate multi-stop image overlay interpolation in Rust baking with color reconstruction from the generated white MGLY gradient masks and their stop tints. The one-stop direct mask route remains. A partial-alpha Canvas fixture checks three, five, nine, and sixteen stops, linear, rotated, and radial gradients, and translucent or transparent stop colors within two values for alpha and premultiplied color. The existing two-size composite and image gradient comparisons still pass. All 59 native Rust tests, release WASM build and bridge smoke, Rust formatting, targeted ESLint, and `git diff --check` passed. MGLY bytes and the ordered extractor contract did not change. TypeScript still chooses image sprite placement and composite layer metadata; a full running-editor preview and export remains unverified.

- 2026-12-24: Extended preview-binary reuse from solid image fills to supported image gradients. Composite export now extracts each ordered white mask and tint from the exact MGLY binary returned by the image preview worker at matching style and scale; unsupported preview paths keep the existing local binary or transient mask route. A focused desktop test checks a two-stop image fill uses the worker binary without rebuilding one. Multi-stop baked image preview still interpolates color separately, so sharing binary bytes does not yet mean sharing its entire layer composition. Three focused desktop Jest suites (39 tests), desktop TypeScript check, targeted ESLint and Prettier, and `git diff --check` passed. No MGLY wire fields changed; a full running-editor preview and export remains unverified.

- 2026-12-24: Returned the MGLY binary alongside supported image preview pixels through `ImageGlyph.worker.ts` and its cached render result. Composite export now reuses that binary for a matching solid image fill and extracts its retained white mask and tint; a missing or unsupported preview binary keeps the local mask-based build. The shared binary is not persisted yet, and its bytes count toward the image render cache limit. Three focused desktop Jest suites (38 tests), desktop TypeScript check, targeted ESLint and Prettier, and `git diff --check` passed. MGLY wire bytes did not change; the worker response gained an optional binary. A full running-editor preview and export remains unverified.

- 2026-12-24: Routed supported solid image fills in composite export through a one-stop full-state MGLY request and its checked ordered gradient extractor. Rust now returns the white mask and tint consumed by `buildCompositAtlases.ts`; the existing image tint and alpha composition remain unchanged in the focused fixture. This is still a second binary built for export, not the same retained binary used by image preview. The two focused desktop Jest suites (23 tests), desktop TypeScript check, targeted ESLint and Prettier, and `git diff --check` passed. No persisted wire fields changed; a full running-editor export remains unverified.

- 2026-12-24: Made the shared layer-stack completion boundary explicit: one retained, ordered Rust layer stack per glyph level must feed both baked preview and composite export before the image worker and TypeScript layer construction can be removed. As the first bake step, one-stop image overlays, including the solid image fill route, now tint and blend their generated white gradient mask instead of recalculating a colored overlay. MGLY sections and wire bytes did not change; multi-stop image overlays still use direct color interpolation. The bridge smoke checks the stored white mask and tint against the basic image and compares the baked translucent fill with independent Canvas blending. All 59 native Rust tests, release WASM build, bridge smoke, Rust formatting, and `git diff --check` passed. Composite export still builds its own layer objects in TypeScript, and a full running-editor export remains unverified.

- 2026-12-24: Audited `ImageGlyph.worker.ts`: it delegates to `renderImageGlyphEffects`, which still has Canvas effect branches. Routed supported solid image fills through the existing one-stop Rust image overlay, including supported outline and shadow combinations. The worker now reaches the Rust baked preview for those fills while still using Canvas to display its returned pixels. Unsupported color syntax, pattern or unsupported effect combinations, and fractional shadow layer placement retain their Canvas paths. A bridge smoke fixture compares a translucent solid fill with independent Canvas source-in and source-over blending within two alpha or premultiplied color values. The focused image-effect Jest suite (15 tests), desktop TypeScript check, targeted ESLint, and `git diff --check` passed. The worker remains in use and a full running-editor export remains unverified.

- 2026-12-24: Removed the per-glyph composite-pixel parity gate from supported nonzero image mip baking. `bakeImageMipWithRust` now places the full-state Rust preview directly in the renderer glyph bounds and returns its raw effect binary for the cropped Rust atlas packer. Unsupported settings and failed Rust builds still use the existing composite pixels. The independent bridge smoke passed its fourteen 1 px and 4 px canvas comparisons with maximum alpha or premultiplied color difference of two; three focused desktop Jest suites (14 tests), desktop TypeScript check, targeted ESLint and Prettier, and `git diff --check` passed. No wire fields changed. A full running-editor export remains unverified.

- 2026-12-24: Extended the transient ordered composite-gradient result with each retained stop’s RGBA tint. The bridge validates and packs that tint, and `buildCompositAtlases.ts` uses it directly for supported palettes instead of looking up a TypeScript stop color by index. Larger palettes still use the transient per-stop mask and TypeScript tint lookup. Nine-stop bridge smoke checks every Rust tint and mask against the stored gradient; a desktop test supplies distinct Rust tints to prove production uses them. The 59 native Rust tests, release WASM build and bridge smoke, two focused desktop Jest suites (23 tests), desktop TypeScript check, targeted ESLint and Prettier, Rust formatting, and `git diff --check` passed. Stored MGLY bytes did not change; the ordered result record grew by four transient color bytes. A full running-editor export remains unverified.

- 2026-12-24: Added a checked Rust/WASM extractor that returns all retained composite gradient masks in preview draw order, with stop indices and packed rasters. Supported palettes now make one extractor call per glyph mask; TypeScript uses the returned order and stop colors to create sprites. Palettes above sixteen keep the transient per-stop Rust mask route and its existing TypeScript order. A nine-stop bridge fixture compares every ordered mask with the single-stop extractor. The 59 native Rust tests, release WASM build and bridge smoke, two focused desktop Jest suites (23 tests), desktop TypeScript check, targeted ESLint and Prettier, Rust formatting, and `git diff --check` passed. No persisted wire fields changed; the ordered result is transient. The actual running-editor export remains unverified.

- 2026-12-24: Raised the retained MGLY gradient stop limit from seven to sixteen in the Rust parser, glyph builder, TypeScript bridge, and supported composite/image mip routes. Nine-stop bridge smoke compares every extracted full-state mask with the transient Rust mask output; desktop tests verify nine stops use the retained request and seventeen stops keep the transient call. The editor glyph format remains version 1, but older builds that enforce seven stops cannot read new MGLY glyphs with more than seven. The 59 native Rust tests, release WASM build and bridge smoke, two focused desktop Jest suites (23 tests), desktop TypeScript check, and targeted ESLint passed. Full running-editor export remains unverified.

- 2026-12-24: Added `GPTH` v2 auto-crop rasterization. Rust computes vector stroke bounds, rasterizes into a bounded image, crops nontransparent pixels, and returns a packed white mask with signed path-to-mask trim offsets. Composite text export now sends adapted outside-stroke paths directly to this result; `getFontGlyphs` renders the basic fill for all letters and renders a Canvas stroke only for unsupported fallback letters or stroke types. `probe:text-outline-bounds` compared 69 DejaVu Sans letters and punctuation at 0.5, 1, 2, 4.5, and 8 px: most dimensions and origins matched exactly, and all sampled differences were at most two pixels. At 4.5 px, 59 matched exactly and 10 differed by one pixel. The visual preview now uses the production auto-cropped Rust raster. The 59 native Rust tests, release WASM build and bridge smoke, two focused desktop Jest suites (22 tests), desktop TypeScript check, bounds probe and visual preview, targeted ESLint and Prettier, Rust formatting, and `git diff --check` passed. A full running-editor export remains unverified.

- 2026-12-24: Routed composite text outlines for adapted font paths with outside strokes through Rust `GPTH` fill/stroke rasterization. The editor uses the same font selection as the Canvas renderer, including variation and fallback fonts, and places the Rust mask using the rendered stroke trim offsets. Canvas remains the fallback for glyphs without an adapted path and other stroke types. The user approved the visual differences in the 4.5 px cyan side-by-side preview; exact alpha parity is no longer required for this route. The preview fixture now uses the production origin rather than searching for the closest offset. The two focused desktop Jest suites (22 tests), desktop TypeScript check, real-font production-origin preview, targeted ESLint and Prettier, and `git diff --check` passed. No MGLY or runtime wire fields changed. The Canvas stroke render still supplies dimensions and trim metadata; removing that redundant raster is a follow-up.

- 2026-12-24: Added `probe:text-outline-preview` to render the current Canvas text outline, the best-aligned experimental Rust vector outline, and an enlarged alpha-difference view for six real DejaVu Sans glyphs. The preview now uses a 4.5 px outside stroke, cyan outline, and white fill on both sides for visual review. The default output is `/tmp/text-outline-rust-comparison.png`; `MANTICORE_SMOKE_FONT` selects a local font and `MANTICORE_OUTLINE_PREVIEW` selects the output path. No production route changed.

- 2026-12-24: Added experimental `GPTH` v1 path-command input, a checked Rust/tiny-skia fill and outside-stroke rasterizer, and a WASM bridge. The real-font probe now compares this path against the current Canvas text mask and searches local offsets 0–3. Best offsets vary by glyph: A and S use (2,2), B and O use (1,2). Best maximum alpha difference is 128–144, with 279–406 pixels per glyph above the two-value tolerance. This does not pass the production parity gate, so the editor route is unchanged. Checked `image_outline` 0.1.2: it outlines RGBA raster pixels, which does not solve the vector-stroke coverage difference. The 59 native Rust tests, release WASM build and bridge smoke, real-font probe, desktop TypeScript check, targeted ESLint and Prettier, Rust formatting, and `git diff --check` passed. No persisted MGLY or runtime wire fields changed; `GPTH` is a transient request.

- 2026-12-24: Characterized text outline parity using DejaVu Sans at 72 px with a 1 px outside stroke (`npm run probe:text-outline --workspace @snowb/export-core`). Fill and stroke dimensions differ by the expected two pixels and trim origins align, but the vector-rendered mask differs from the filled `GBRQ` raster outline by maximum alpha differences of 133–192 across A, B, O, S, Б, and 8, with 221–479 pixels per glyph above the two-value tolerance. A guarded swap would fall back for every sampled glyph, so no production text outline route was changed. The next implementation needs vector path commands or equivalent Rust vector stroke semantics; morphological expansion of the fill raster does not preserve this output. The probe accepts `MANTICORE_SMOKE_FONT` for other fonts.

- 2026-12-24: Added a checked composite gradient-stop extractor for MGLY kind 5 and routed supported one-to-seven-stop composite masks through a shared `GBRQ` request per glyph mask. Rust supplies each stop raster; TypeScript still maps stop tints and chooses sprite order. Palettes above seven stops retain the transient Rust mask route. Bridge smoke compares extracted masks byte-for-byte with the previous gradient call. The 58 native Rust tests, release WASM build and smoke, composite Jest suites, and desktop TypeScript check passed.

- 2026-12-24: Updated the broader composite-mask characterization suite to mock and assert the new full-state pattern, inner-shadow, shadow, and image-outline layer routes. Its 15 tests now pass, including sprite order, white mask interiors, shadow bounds, and offsets. This suite had five stale transient-call mocks after the preceding commits; production code did not change in this test repair.

- 2026-12-24: Exposed the checked MGLY outline layer as a white packed mask and routed image composite stroke sprites through the filled image outline from `GBRQ`. Rust performs the existing interior seam fill, so the image path no longer calls the canvas seam helper. The 58 native Rust tests, release WASM build and bridge smoke, five focused desktop tests, and desktop TypeScript check passed. Text stroke masks and composite sprite decisions remain in TypeScript.

- 2026-12-24: Routed image composite shadow masks through the same generated white shadow layer as text masks, replacing the transient image blur and canvas whitening path. The focused composite atlas suite (4 tests) and desktop TypeScript check passed. Sprite placement and tint remain unchanged; outline, gradient, and layer construction still need migration.

- 2026-12-24: Exposed the retained MGLY shadow layer as a checked untinted white packed mask and routed composite text shadow blur through a full-state `GBRQ` request. The Rust extractor whitens only nonzero-alpha pixels to match the previous transient mask; the bridge smoke compares its bytes with `blurCompositeMaskPixels`. The 58 native Rust tests, release WASM build and smoke, four focused desktop tests, and Rust formatting passed. Image shadow, outline, gradient, and layer placement still use the older composite construction.

- 2026-12-24: Routed composite inner-shadow masks and the shared pattern mask helper through `GBRQ` composite requests and generated MGLY layers. The shared pattern route covers preview and composite fill/stroke sampling. Layer placement, tint, gradient order, outline, and shadow decisions still live in TypeScript. Three focused desktop Jest suites (18 tests), desktop TypeScript check, targeted ESLint and Prettier, WASM bridge smoke with generated-layer parity, and `git diff --check` passed. Full composite atlas generation and live editor verification remain open.

- 2026-12-24: Replaced the multi-size baked atlas fallback’s basic-glyph batch plus per-level mip mutations with one `GBRQ` full-state build per glyph. Missing intermediate levels receive a basic raster so the request remains consecutive; matched raw image mip binaries still supply their own clipped atlas entries. The four focused desktop tests, desktop TypeScript check, targeted ESLint and Prettier, WASM bridge smoke, and `git diff --check` passed. The smoke checks baked level previews against the previous mip mutation. Composite atlas generation and removal of the image-mip parity gate remain open.

- 2026-12-23: Routed `bakeImageMipWithRust` through one composite `GBRQ` request. The request supplies consecutive basic levels and applies the image outline, shadow, and gradient settings at the requested nonzero level. The current pixel comparison and crop remain, so unsupported or divergent effects still use the composite fallback. The five focused desktop tests, desktop TypeScript check, and WASM bridge smoke passed; the smoke compares level-two builder output with the previous mip mutation. Composite atlas construction and removal of the parity gate remain open.

- 2026-12-23: Routed the supported image preview binary paths in `imageGlyphEffects.ts` through one `createGlyphFromSettings` request per glyph. Canvas fallback remains for unsupported settings. Focused desktop tests cover request settings and preview handling (14 passed); the WASM smoke compares complete glyph binaries against the previous mutation path for inner shadow, image gradient, outline plus shadow including fractional offsets, and combined gradient effects. Desktop TypeScript check and targeted ESLint passed. Nonzero mip and composite atlas editor routes remain open.

- 2026-12-23: Added MGLY kinds 12 and 13 for generated composite pattern fill and untinted inner-shadow mask rasters. Rust regenerates them per level from retained settings and basic pixels, and the decoder checks matching settings and dimensions. The WASM bridge extracts either packed layer from an opaque glyph. `GBRQ` composite mode now accepts pattern fill and inner shadow; a bridge fixture compares both layer pixels byte-for-byte with the prior transient Rust calls. The 58 Rust tests, release WASM build and bridge smoke, desktop TypeScript check, targeted ESLint and Prettier, Rust formatting, and `git diff --check` passed. Pattern stroke, image gradient overlay, atlas placement, and editor routing remain open.

- 2026-12-23: Added `GBRQ` version 3 composite mode with an explicit text/image source kind. Rust now emits filled image outline masks and separate base/outline shadow masks at every requested level, including level zero; text requests retain ring outlines. The checked decoder now permits kind 9 at level zero only with the matching filled outline and base shadow. The level-zero draw list rejects this combination and the baked preview remains available. Native and WASM tests compare level-one output with the existing composite mip builder, including a two-stop gradient. Pattern, inner shadow, and image overlay are rejected in this mode until their separate runtime layers are represented. The 57 Rust tests, release WASM build and bridge smoke, desktop TypeScript check, targeted ESLint and Prettier, Rust formatting, and `git diff --check` passed. Editor routing and full running-editor export remain open.

- 2026-12-23: A running-editor screenshot showed `Runtime font u16 field is out of range` during two-size Generate. Inspection of two saved `project.mbfp` files found hundreds of composite layer coordinates at `(0, 0)`: cache capture copied pre-packing `GlyphComposite` layer metadata instead of the positioned `glyph.effects` data. Runtime quad expansion subtracted one from each coordinate. Cache capture now saves positioned layers; baked cache restore leaves runtime effects unset so it uses the saved baked quads. A reopened old composite cache with unpositioned layers rebuilds from source glyphs, allowing a subsequent Save to replace the invalid cache. Runtime writer errors now identify the glyph, level, layer, and invalid field. Three focused desktop Jest suites (4 tests), desktop TypeScript checking, targeted ESLint, targeted Prettier, and `git diff --check` passed; full editor Generate after reopening remains to be verified.

- 2026-12-23: Added `GBRQ` version 2 for consecutive, independently effected mip levels in one `MGLY`. The builder accepts per-level basic pixels, solid outline, outer shadow, regular or image gradient, inner shadow, and retained pattern fill, while keeping version 1 behavior. Native tests check independent pattern pixels across three levels and reject missing or skipped basic levels. The bridge smoke checks level-specific baked previews and malformed level order. The 56 Rust tests, release WASM build and bridge smoke, desktop TypeScript check, and targeted ESLint passed. Composite output mode, editor routing, and full running-editor export remain open.

- 2026-12-23: Added `GBRQ` version 1, a checked full-state request for one level-zero baked glyph. It accepts a basic raster plus optional solid outline, outer shadow, regular or image gradient, inner shadow, and retained pattern fill; Rust constructs one `MGLY` without multiple JS/WASM effect calls. The TypeScript adapter serializes UI settings and transfers the request without calculating effect pixels or geometry. Native tests cover pattern output and malformed directory/settings; the WASM bridge smoke checks pattern plus inner shadow and outline plus shadow plus image gradient. The 55 Rust tests, release WASM build and smoke, desktop TypeScript check, targeted ESLint, targeted TypeScript Prettier, Rust formatting, and `git diff --check` passed. Multi-level records, composite output mode, pattern stroke/layer construction, and editor routing remain open.

- 2026-12-23: Added MGLY kind 11 and MCHG operation 13 for a retained level-zero pattern fill. Rust validates decoded pattern pixels, scale, and repetition; samples them through the basic alpha mask; and rebakes the colored preview after basic-raster changes. Gradient fill at the same level is rejected until its layer order is specified. The TypeScript bridge can set or clear the pattern, but the editor still uses its transient pattern calls. The 53 Rust tests, release WASM build and bridge smoke, desktop TypeScript check, targeted ESLint and TypeScript Prettier, Rust formatting, and `git diff --check` passed. The plan file remains unformatted under Prettier, as it was before this step. A full running-editor preview and export remain unverified.

- 2026-12-23: Added checked MGLY kind 10 and MCHG operation 12 for level-zero inner shadow settings. Rust now reapplies the inner shadow when the basic raster or other stored effects change. The image preview uses this binary path for an inner shadow alone; combinations with fill, stroke, or outer shadow still compose transient RGBA, and pattern output remains transient. Native Rust tests and the WASM bridge smoke passed; desktop checks are recorded in the completion summary.

- 2026-12-23: After the user resaved test fonts, removed the cached-layer repacking fallback. A saved cache now restores its atlas pages and packed glyph positions or fails on missing/mismatched pages. New projects still build their atlas from scratch. `AutoPacker.worker.ts` now transfers a compact binary rectangle/draw request and raw Rust MaxRects placement result; `PackingEngine` reconstructs UI rectangles by input index. Source bitmaps remain transferable canvas inputs. The maxrects adapter build and typecheck, desktop typecheck, focused preview/export/cache Jest tests, targeted ESLint, and `git diff --check` passed. The full desktop lint command still fails on thousands of existing workspace errors. A running-editor reopen and measured timing comparison remain unverified.

- 2026-12-23: Preview, Save, and Generate now share one in-flight or completed multi-size atlas build while the source pages and configuration match. Color margins run once before the result becomes visible, so Generate encodes those preview pages without another atlas build or margin pass. Save writes the completed RGBA pages into the existing `project.mbfp` layer cache; a matching reopen restores them without packing. The JavaScript object contract in `AutoPacker.worker.ts` and a dedicated binary placement format remain to be migrated. Desktop TypeScript check, focused preview/export/cache Jest suites (3 tests), targeted source ESLint, and `git diff --check` passed. No running-editor resave or performance profile has been verified yet. The user will resave test fonts before the legacy restore path is removed.

- 2026-12-23: Revised the target flow: migrated glyph binaries build atlas pages once; those exact pages are the preview and the source for generation. Added a shared binary placement contract, binary `AutoPacker.worker.ts` migration, project snapshot persistence and invalidation, and generation without repacking or margin processing. Documentation only; no runtime behavior or wire fields changed. `git diff --check` passed. Prettier could not run because the installed Node launcher failed while creating a transient scope.

- 2026-12-22: Basic glyph codec implemented. `cargo test` passed 17 tests; `cargo fmt --check` and the release `wasm32-unknown-unknown` build passed. `cargo clippy --lib` completed with existing warnings in `shadow.rs` and `lib.rs`. Strict `cargo clippy --all-targets -- -D warnings` failed on warnings in the existing shadow, gradient, outline, and compositor code; it reported none in `glyph_binary.rs`. No desktop integration check is needed until the WASM bridge is added.
- 2026-12-22: Added WASM creation and validation exports and a TypeScript adapter returning an owned `Uint8Array`. `npm run test:glyph-binary --workspace @snowb/export-core` passed all 17 Rust tests, built WASM, and verified the adapter against valid and malformed glyphs. The desktop TypeScript check, Rust formatting, Prettier, and `git diff --check` passed. The export-core `typecheck` script fails because that workspace has no `tsconfig.json`; `tsc --noEmit` prints help without checking files.
- 2026-12-22: Added `MFNT` and `MCHG` schemas and checked Rust codecs. `npm run test:glyph-binary --workspace @snowb/export-core` passed 23 Rust tests, built WASM, and passed the TypeScript/WASM smoke test. `cargo fmt --check` passed. `cargo clippy --lib` passed with the two existing warnings in `shadow.rs` and `lib.rs`. The export-core workspace has no `lint` script.
- 2026-12-22: Added `MREQ`/`MRSP` batch application and the TypeScript WASM adapter. `npm run test:glyph-binary --workspace @snowb/export-core` passed 25 Rust tests, built WASM, and verified replacements, removal, creation, and malformed input through the adapter. The desktop TypeScript check passed.
- 2026-12-22: Added outline operation 4, an outline mask section, and origin offsets for the baked preview. Basic glyph creation now includes a baked copy. `npm run test:glyph-binary --workspace @snowb/export-core` passed 26 Rust tests, built WASM, and verified outline set/clear and invalid input through the adapter. The desktop TypeScript check passed.
- 2026-12-22: Added shadow operation 5 and section kind 4. The Rust preview rebuild now combines shadow, outline, and basic pixels, preserving the other effect when either setting changes. `npm run test:glyph-binary --workspace @snowb/export-core` passed 27 Rust tests, built WASM, and verified set/clear, blur, and invalid input through the adapter. The desktop TypeScript check, Rust formatting, and `git diff --check` passed. `cargo clippy --lib` passed with the same two existing warnings in `shadow.rs` and `lib.rs`.
- 2026-12-22: Added gradient fill operation 6 and section kind 5 with stop colors and Rust-generated masks. The baked preview blends those masks over the basic glyph and retains other effects across updates. `npm run test:glyph-binary --workspace @snowb/export-core` passed 29 Rust tests, built WASM, and verified a two-stop gradient and malformed input through the adapter. The desktop TypeScript check, Rust formatting, Prettier, and `git diff --check` passed. `cargo clippy --lib` passed with the same two existing warnings in `shadow.rs` and `lib.rs`.
- 2026-12-22: Added a compositor parity fixture using the existing `GlyphComposite.bake()` with separate basic and full-outline shadow layers, outline, image base, and two gradient masks. Rust now merges both shadow masks before baking. Unblurred and Gaussian-blurred results match the TypeScript baker within two channel values. `npm run test:glyph-binary --workspace @snowb/export-core` passed 29 Rust tests, built WASM, and ran both parity fixtures. The desktop TypeScript check, Rust formatting, and `git diff --check` passed; `cargo clippy --lib` passed with the same two existing warnings.
- 2026-12-22: Operation 1 now preserves saved effect settings on an existing glyph, regenerates level-zero masks and preview from replacement pixels, and leaves higher-level sections intact. Added colored image, empty glyph, and mip-preservation cases. `npm run test:glyph-binary --workspace @snowb/export-core` passed 31 Rust tests, built WASM, and exercised replacement through the adapter. The desktop TypeScript check, Rust formatting, and `git diff --check` passed; `cargo clippy --lib` passed with the same two existing warnings.
- 2026-12-22: Added `extract_baked_glyph_packed` and `getBakedGlyphPreview` to read a baked draw payload from an opaque glyph binary by size level. Tests cover offsets, colored and empty pixels, mip lookup, and missing levels. The 31 Rust tests, WASM build, bridge smoke test, desktop TypeScript check, Rust formatting, Prettier, and `git diff --check` passed. The editor still uses its existing preview path; connecting it to binary glyphs is a later step.
- 2026-12-22: Added `pack_baked_glyphs_packed` and `packBakedGlyphs` to pack an RGBA atlas from complete glyph binaries without TypeScript decoding their sections. Placements include glyph IDs, interior coordinates, dimensions, and origin offsets. The 33 Rust tests, WASM build, bridge smoke test, desktop TypeScript check, Rust formatting, Prettier, and `git diff --check` passed, including colored, outlined, and empty glyphs and invalid duplicate/missing-level requests. Clippy passed with the same two existing warnings in `shadow.rs` and `lib.rs`. The editor is not switched to this atlas path yet.
- 2026-12-22: The editor's single-size, single-page baked atlas path now wraps its baked pixel buffers as basic glyph binaries and calls `packBakedGlyphs`, preserving atlas padding and reuse behavior. A focused desktop test passed, as did the desktop TypeScript check. The normal `npm run test --workspace @manticore/desktop` pretest could not install `wasm-bindgen` because its temp directory was read-only; running Jest directly with the existing build output passed. Multi-size, multi-page, and composite paths still use the current packer.
- 2026-12-22: Added `createBasicGlyphBinaries`, which builds one ordered `MCHG` request and returns binaries in caller order. The editor's single-size baked path now calls it once for all glyphs. The 33 Rust tests, WASM build, bridge smoke test, focused desktop Jest test, desktop typecheck, targeted ESLint, Prettier, and `git diff --check` passed.
- 2026-12-22: Added a colored image fixture with partial alpha and tinted shadow. Its Rust preview matches `GlyphComposite.bake()` within two channel values, and the baked atlas copies those pixels and origin offsets. A native two-level glyph test verifies level 1 selection and rejects a missing level. The 34 Rust tests, WASM build, and bridge smoke test passed.
- 2026-12-23: Added typed `setGlyphShadow` to the WASM adapter and switched shadow-only image glyph rendering with zero blur and integer offsets to create a temporary basic glyph binary, apply the shadow in Rust, and draw its baked preview. A focused image worker test, the 34 Rust tests, WASM build, bridge smoke test, desktop TypeScript check, targeted ESLint, Prettier, and `git diff --check` passed. Other image effect combinations still use the existing canvas path.
- 2026-12-23: Extended the shadow-only image worker route to finite blurs within the Rust limit, with explicit source and output size guards. The colored image smoke fixture now uses blur 1, checks the shadow mask against the existing blur export, and compares baked pixels with `GlyphComposite.bake()` within two channel values. The focused worker test covers zero and nonzero blur. The 34 Rust tests, WASM build, bridge smoke test, focused desktop Jest test, desktop TypeScript check, and `git diff --check` passed. A direct rendered comparison with the worker's canvas fallback remains to be captured.
- 2026-12-23: Added native canvas fixtures mirroring the image worker's blurred shadow and solid outline drawing sequence. Alpha and premultiplied color match the Rust baked previews within two channel values; straight RGB at very low alpha varies after canvas readback. Added typed `setGlyphOutline` and routed solid outline-only image glyphs through Rust. The 34 Rust tests, WASM build and bridge smoke test, three focused desktop Jest cases, and desktop TypeScript check passed. Combined outline and shadow still use the canvas route.

- 2026-12-23: Added MCHG operation 7 for a solid outline and base-only shadow in one change, plus MGLY section kind 6 to persist the shadow scope. The image worker uses this path for supported combined effects. A native canvas fixture matches the Rust baked output within two values for alpha and premultiplied color; a replacement-raster check retains the scope. The 34 Rust tests, WASM build and bridge smoke test, four focused desktop Jest cases, and desktop TypeScript check passed. Other image effect combinations remain on canvas.

- 2026-12-23: Added native canvas characterization fixtures for a 0.5 px shadow offset and a two-stop gradient over a partially transparent colored image. The fractional shadow differs by more than two alpha values because the Rust preview rounds placement; the gradient differs by more than two alpha values because its current mask compositing does not match the canvas overlay. Focused worker tests confirm both cases use the canvas path. The 34 Rust tests, WASM build and bridge smoke test, six focused desktop Jest cases, and desktop TypeScript check passed. No production routing changed in this step.
- 2026-12-23: Added `GLDR` version 1 draw commands with float positions, mask colors, and packed pixels, extracted by Rust/WASM from opaque glyphs. The image worker uses the draw list for fractional shadow offsets and keeps the baked path for integer positions. A native canvas fixture matches a half-pixel blurred shadow within two alpha and premultiplied color values; combined outline/shadow commands retain float shadow placement. The 34 Rust tests, WASM build and bridge smoke test, six focused desktop Jest cases, and desktop TypeScript check passed. Gradient draw lists are rejected until their overlay is represented correctly.

- 2026-12-23: Added MCHG operation 8 and MGLY kind 7 for an image gradient overlay. Rust retains the existing stop masks but bakes one interpolated overlay over the colored basic image, matching the worker canvas alpha on the partial-alpha fixture within two values per channel. The worker routes two-stop opaque linear image fills through the binary and leaves translucent stops on canvas. Replacement basic pixels preserve the overlay marker. The 34 Rust tests, WASM build and bridge smoke test, seven focused desktop Jest cases, and desktop TypeScript check passed. Radial gradients, additional stops, and translucent stop colors are not routed yet.

- 2026-12-23: Extended operation 8 to interpolate stop alpha and widened the image worker route to one to seven strictly ordered linear or radial stops. Native canvas fixtures cover a rotated three-stop linear gradient, a three-stop radial gradient, translucent stops, and a fully transparent stop on partially transparent source pixels; alpha and premultiplied color differ by at most two values. Nine focused desktop Jest cases, desktop TypeScript check, 34 Rust tests, WASM build, and bridge smoke test passed. Duplicate offsets and other image effect combinations still use canvas.

- 2026-12-23: Added MCHG operation 9, which sets a solid outline, base-only shadow, and image gradient overlay for one glyph in one batch. Its binary matches applying operations 7 and 8 sequentially, and a native canvas fixture matches the combined baked preview within two alpha and premultiplied color values. The image worker routes this exact combination when the shadow offsets are integers. The 34 Rust tests, WASM build and bridge smoke test, ten focused desktop Jest cases, and desktop TypeScript check passed. Fill with only shadow or only outline, fractional-shadow fill combinations, and patterns still use canvas.

- 2026-12-23: Added MCHG operation 10 for image gradient with either a solid outline or a base-only shadow. Native canvas fixtures for both combinations match the baked preview within two alpha and premultiplied color values. The image worker routes both combinations with integer shadow offsets. The 34 Rust tests, WASM build and bridge smoke test, 12 focused desktop Jest cases, desktop TypeScript check, targeted ESLint, Rust formatting check, and `git diff --check` passed.

- 2026-12-23: Added native canvas parity fixtures for 1 px and 4 px image rasters with scaled outline width, shadow blur and offset, and gradient overlay. Both Rust baked previews match canvas within two values for alpha and premultiplied color. The 34 Rust tests, WASM build, and bridge smoke test passed. This checks separate-size effect generation; a single glyph binary still does not generate effects for higher levels.

- 2026-12-23: Added MCHG operation 11 to replace one nonzero image mip raster and bake its independently scaled solid outline, base-only shadow, and optional gradient. The glyph binary now stores effects and markers at each level. A two-mip WASM fixture matches the separate-size native canvas and Rust previews; level-specific atlas packing preserves offsets, and replacing level 1 leaves levels 0 and 2 unchanged. The editor multi-level path is not switched yet. The 34 Rust tests, WASM build and bridge smoke test, desktop TypeScript check, targeted ESLint, Rust formatting, and `git diff --check` passed. The export-core `typecheck` script exits with TypeScript help because that workspace has no `tsconfig.json`; it did not check files.

- 2026-12-23: Added a Rust/WASM atlas request for `(glyph ID, level)` previews and routed the editor's multi-size, single-page baked atlases through it. The editor builds temporary glyph binaries from its existing composite pixels, stores nonzero size levels with operation 11, and packs one atlas with level-specific placements. Rust/WASM smoke tests check pixels and offsets; focused desktop Jest checks atlas coordinates. Raw image effect settings are not yet passed into those binaries, and multi-page output still uses the existing packer. The 34 Rust tests, WASM build and smoke test, two focused desktop Jest cases, desktop TypeScript check, targeted ESLint, Prettier, Rust formatting, and `git diff --check` passed.

- 2026-12-23: Connected raw scaled image pixels and scaled settings in `buildCompositAtlases.ts` to operation 11 for shadow-only and solid-outline-only nonzero mip levels. The preview is placed in the renderer's glyph bounds and replaces composite pixels only when alpha and premultiplied color differ by at most two values; unsupported or mismatched cases keep the composite. Native canvas fixtures cover both effects at 1 px and 4 px. The 34 Rust tests, WASM build and smoke test, five focused desktop Jest cases, and desktop TypeScript check passed. The atlas binary still stores the selected baked pixels as a temporary basic raster; retaining raw effect sections through atlas packing is a later step.

- 2026-12-23: Extended the nonzero image mip route to solid outline, integer-offset shadow, and strictly ordered linear or radial gradient combinations supported by operation 11. Unsupported settings and previews that differ from the existing composite keep its pixels. No wire fields changed. Two focused desktop Jest suites passed (7 tests), as did desktop TypeScript checking, targeted ESLint, Prettier, and `git diff --check`. Native parity fixtures from the previous step cover separately scaled combined effects; representative export runs and Rust test rebuilding were not repeated for this routing change.

- 2026-12-23: Added operation 11 payload flag bit 3 for composite export semantics. It selects a shadow that includes the outline and stacked gradient masks; the previous base-only shadow and image gradient overlay remain the default. The editor's mip parity route now sets this flag. A native canvas and `GlyphComposite` fixture at 1 px and 4 px shows shadow, gradient, and shadow plus gradient within two alpha or premultiplied color values; every tested outline combination exceeds that tolerance and continues to use composite pixels. The 34 Rust tests, WASM build and bridge smoke test, two focused desktop Jest suites (7 tests), desktop TypeScript check, targeted ESLint, Rust formatting, Prettier, and `git diff --check` passed. No full font export was run. Next, reconcile the filled outline mask and then retain matching raw glyph binaries in atlas packing.

- 2026-12-23: Added MGLY section kind 8 to mark a filled outline mask on composite image mips. Rust now blends the image interior into the outline and applies the exporter's seam fill rule; the decoder requires kind 2 alongside the marker. Native canvas and `GlyphComposite` parity at 1 px and 4 px now passes for outline alone and outline plus gradient, in addition to the prior passing cases. Outline plus shadow still differs by 6–13 premultiplied or alpha values because the Rust bake merges two shadow masks before tinting while the exporter tints and blends them separately; the editor's parity gate keeps the composite pixels. The 34 Rust tests, WASM build and bridge smoke test, two focused desktop Jest suites (7 tests), desktop TypeScript check, Rust formatting, Prettier, and `git diff --check` passed. Clippy passed with four existing warnings in preview draw list, gradient, shadow, and atlas code. Full font export remains unverified.

- 2026-12-23: Added MGLY section kind 9 for the outline shadow mask in a nonzero composite mip. Kind 4 now stores the base image shadow in that case; Rust tints and draws kind 9 behind kind 4, matching the exporter's two shadow layers. The decoder requires kind 9 to share blur, offsets, and color with kind 4 and to have a kind 8 filled outline at the same nonzero level. All seven tested effect combinations at 1 px and 4 px now match `GlyphComposite.bake()` within two alpha and premultiplied color values. The 34 Rust tests, WASM build and bridge smoke test, two focused desktop Jest suites (7 tests), desktop TypeScript check, Rust formatting, Prettier, and `git diff --check` passed. Clippy passed with the same four existing warnings. Full font export and raw binary atlas packing remain unverified.

- 2026-12-23: Added multi-level atlas request flag 1 and 16-byte entry records with a basic-relative crop origin and output bounds. Rust clips each baked preview to the existing glyph rectangle before packing and returns zero placement offsets for cropped entries. The editor now passes parity-matched raw image mip binaries and crop bounds into that packer; unmatched glyphs retain composite basic rasters. A Rust crop test, WASM atlas pixel comparison for all seven effect combinations at 1 px and 4 px, 35 Rust tests, WASM build and bridge smoke test, two focused desktop Jest suites (8 tests), desktop TypeScript check, targeted ESLint, and `git diff --check` passed. Full font export and multi-page binary packing remain unverified.

- 2026-12-23: Routed the editor's existing charset atlas pages through the binary packer one page at a time, including parity-matched raw image mips on a side page. A focused test covers two glyphs at two sizes across Latin and Cyrillic pages and checks placements and page IDs. A generator fixture exercises the real runtime `.mbf` writer with a main and side binary plus PNG, DXT5, and ETC2 naming for both pages; rasterization and texture encoders are mocked. No wire fields changed. Desktop Jest, TypeScript, targeted ESLint, Prettier, and `git diff --check` passed. A live export with real font rasterization and texture encoders remains unverified.
- 2026-12-23: Added `test:live-export` using DejaVu Sans to rasterize Latin A and Cyrillic Б at 8 and 16 px, then pack each page with Rust/WASM, apply real color margins, encode PNG and both texture formats, and write main/side `.mbf` binaries. Both 64 × 64 pages produced nonempty outputs and valid binary/PNG signatures. A minimal margin call exposed a pre-existing WASM trap in the clusterizer's boxed-slice deallocation; paired `std::alloc` allocation/deallocation fixes it. Clusterizer native test and WASM build, `npm run test:live-export --workspace @snowb/export-core`, focused generator Jest, formatting, and clusterizer adapter typecheck passed. The command reused an existing compressor WASM artifact; rebuilding that artifact failed because the local Cargo registry is read-only while fetching `bytemuck`. This smoke invokes encoder WASM kernels directly, so worker orchestration and the editor's `generateRuntimeFont` remain unverified. No binary wire fields changed.
- 2026-12-23: Documented `packages/texture/atlas-output-pipeline` as a proposed shared page-level worker pool for sprite and bitmap font atlas output. The contract includes packed RGBA pixels, dimensions, asset ID, optional subfolder, filename stem, sprite rectangles, in-worker storage, and per-asset progress. The API resolves without returning encoded files. It preserves the current straight-alpha compressor input and defers premultiplied compressed textures until their encoder and renderer contracts are explicit. Documentation only; no wire fields or runtime behavior changed.
- 2026-12-23: Added fixed-record runtime glyph metrics and kerning aggregation in Rust. The exporter now batches advances and offsets for every level, reads raw source-font pairs through the adapted font, and sends those pairs with manual overrides to Rust for rounding and combination. Native tests cover text, image, empty, malformed, and nonfinite metric records, plus kerning merge order and malformed pairs. The bridge smoke compares Rust with the existing TypeScript helpers. The 39 Rust tests, WASM build and bridge smoke, two desktop Jest suites (4 tests), and desktop TypeScript check passed. These calls use transient WASM records; no persisted wire fields changed. Full editor export remains unverified.
- 2026-12-23: Added `test:runtime-binary-parity`, which constructs complete main and side `.mbf` files from previous TypeScript and Rust/WASM metrics and kerning. The fixture includes text, an overhanging image with shadow and image layers, an empty glyph, manual and source kerning, two sizes, and a side atlas page; it checks baked and composite output byte for byte. The release WASM build and parity fixture passed, as did targeted Prettier after formatting and `git diff --check`. No wire fields or production behavior changed. A full running-editor export remains unverified.
- 2026-12-23: Added a Rust/WASM `MBF1` writer from transient runtime glyph records. It writes packed level metrics and layers, sparse kerning, the sorted main directory, and side record files. The existing parity fixture now compares complete Rust-written and TypeScript-written main and side bytes in baked and composite modes. No persisted wire fields or production routing changed. The 39 Rust tests, WASM build, parity fixture, desktop TypeScript check, direct focused generator Jest test, targeted ESLint, Prettier, Rust formatting, and `git diff --check` passed. The npm desktop test wrapper stopped in `pretest` because `wasm-pack` tried to install `wasm-bindgen` in a read-only location; direct Jest passed. Rendered output and a full running-editor export remain unverified.
- 2026-12-23: Routed `generateRuntimeFont` to the asynchronous Rust `MBF1` writer. The bridge runs the previous TypeScript writer only on a Rust rejection for its specific validation error. The live export smoke now reads runtime directory references and layer quads from the Rust-written main and side files, draws their PNG regions, and compares alpha and premultiplied color with the real source font raster at 8 and 16 px. No persisted wire fields changed. Runtime binary parity, live export smoke, focused generator Jest, desktop TypeScript check, targeted ESLint, Prettier, and `git diff --check` passed. A full running-editor export with worker-based encoders remains unverified.
- 2026-12-23: Extended `test:live-export` to run the actual color-margin and texture-compressor worker modules in Node worker threads, comparing their pixels and encoded files with the prior direct WASM path. The worker check caught a real message mismatch: the clusterizer pool transfers pixels as `data`, but the worker read `cluster`; the worker now reads `data`. The test asserts margins change pixels, both workers match direct output, and main/side runtime records render the source glyphs. Added `esbuild` as an explicit test dependency to bundle browser workers for Node. The live export smoke, clusterizer adapter check, desktop TypeScript check, targeted ESLint, Prettier, and `git diff --check` passed. A full running-editor export remains unverified because this environment exposes no controllable Electron window.
- 2026-12-23: A running-editor screenshot showed `Invalid runtime glyph metrics` after combining two size levels. The Rust metric request now sends zero for the unused trim offsets of empty glyphs, matching the prior TypeScript formula; empty outlines can produce nonfinite trim values. The adapter also reports the glyph, size, and invalid field for any remaining malformed metric. A bridge regression passes an empty glyph with `NaN` trim offsets and checks that a visible glyph with invalid trim still fails. The 39 Rust tests, WASM build and bridge smoke, runtime binary parity, desktop TypeScript check, renderer build, targeted ESLint, Prettier, and `git diff --check` passed. A repeat of the running-editor Generate action is still needed to verify this specific failure is resolved.
- 2026-12-23: Added a checked `CBK1` Rust/WASM batch that bakes ordered composite layers with tint and fractional offsets. Fresh and restored baked atlas paths now send all glyphs through that batch. Removed production `GlyphComposite.bake()`; the previous TypeScript blend loop lives only in a test helper for independent parity. Rust bridge smoke covers combined image effects at two sizes, empty glyphs, and tinted translucent layers. The 40 Rust tests, WASM build and bridge smoke, five focused desktop Jest suites (22 tests), desktop TypeScript check, targeted ESLint, Rust formatting, and `git diff --check` passed. The section 2 layer-construction item remains open: `buildCompositAtlases.ts` still creates effect sprites, orders layers, and assigns tint and offset metadata in TypeScript. Next, move those decisions to Rust, including text masks, pattern fills, and inner shadows, while keeping canvas rasterization and final canvas drawing in TypeScript.
- 2026-12-23: Moved bicubic scaling of basic image rasters from `imageGlyphEffects.ts` to `core/src/image_scale.rs`. The bridge sends packed RGBA pixels and a scale factor; Rust validates the raster, calculates the output dimensions, and returns another packed raster. Both live image-glyph rendering and composite export now use this path. The 43 Rust tests, WASM build and bridge smoke, desktop TypeScript check, three focused Jest suites (27 tests), targeted ESLint, and Rust formatting passed. Targeted Prettier still reports the previously unformatted `imageGlyphEffects.ts` and one unrelated existing line in `compositorWasm.ts`; no broad reformat was applied. Inner shadows, patterns, effect layer construction, and worker removal remain open.
- 2026-12-23: Added Rust/WASM white composite blur masks, untinted inner-shadow masks, and colored image inner-shadow application from packed RGBA input. Composite export now uses Rust for blur and inner-shadow masks, and image glyph previews use Rust for colored inner shadows; `CompositMask.worker.ts` and its pool were removed. A native canvas comparison of the existing Gaussian blur found maximum alpha differences of 52 at blur 0.5, 12 at blur 1, 17 at blur 2, and 6 at blur 4 on one 8 × 8 fixture. A 12 × 12 inner-shadow fixture differed by at most 11–12 alpha values for blur 1–2, while zero blur matched. This intentionally changes those edges; broader visual parity remains to be checked. The 47 Rust tests, WASM build and bridge smoke, desktop TypeScript check, and three focused Jest suites (29 tests) passed. Inner shadows are not yet stored in `MGLY`; pattern effects and TypeScript layer decisions remain.
- 2026-12-23: Added Rust/WASM pattern sampling from a basic mask, decoded pattern RGBA, repetition mode, and scale. Image-glyph preview fill/stroke patterns and composite fill/stroke pattern layers now call it; TypeScript only decodes the selected image and displays returned pixels. A native canvas comparison of an 8 × 7 glyph and 2 × 2 tile matched exactly at scale 1 for all four repetition modes. At fractional scales, the tested repeating pattern differed by up to 17 channel values; other repetition modes differed by at most 3. The 51 Rust tests, WASM build and bridge smoke, desktop TypeScript check, three focused Jest suites (31 tests), targeted ESLint, Rust formatting, and targeted Prettier passed. Pattern results are still transient RGBA rather than `MGLY` sections, and JavaScript still chooses layer order and some fallback effect combinations.
