# Compact runtime atlas metadata

**Binary format v1**. Generate one `atlas.mta` beside the runtime `atlas.webp`. The scene editor and future bundles use the same metadata bytes and placements. Load the metadata once, build the sprite and clip indexes in memory, then release the encoded bytes. Keep the existing editor files editable.

Write raw binary. Compression belongs to the bundle layer. Every atlas uses the same 12-bit coordinate layout so shaders can decode points independently of page size.

## Texture contract

The renderer decodes the first image frame with WebCodecs or the browser bitmap decoder. The worker copies visible pixels directly into WASM memory. Rust converts native channel order to straight RGBA8 and restores transparent padding without a Canvas readback. It clips polygon boundaries with eight vertical samples per pixel and rotates each piece in quarter turns. Edge coverage can differ from the previous Canvas renderer.

After applying margins, Generate saves the straight-alpha `atlas.preview.png` for the editor. The Rust compressor premultiplies a separate copy once for `atlas.webp`. The [shared WebP encoder](README.md#export-webp-textures) compares candidates in premultiplied space and rejects decoded RGB above alpha. Bitmap font WebP textures follow the same premultiplied alpha contract.

Decode sprite WebP to raw RGBA8 without automatic premultiplication or color conversion. Use the same premultiplied blending as the previous runtime PNG. A conventional image viewer can darken translucent edges by multiplying RGB again.

### Planned bundle export

Copy `atlas.webp` and `atlas.mta` unchanged. Keep `quad.json` and `atlas.preview.png` in the editor project. For additional GPU formats, start from the lossless straight-alpha PNG preview to avoid compounding WebP compression errors.

## What Generate has today

| Input                                                                                                                                                                                                                 | What to carry into the runtime                                                                                                                                                                |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [AtlasPreviewBuilder](../../apps/desktop/src/renderer/components/app-container/renderer/working-screen/detail-section/atlas-preview/atlas-preview-builder.ts) and [packer](atlas-packer/src/polygon-atlas-packing.ts) | Page dimensions and final placements. One image can have several independently rotated pieces. The existing `quad.json` records placements but lacks the vertices and triangles to draw them. |
| [Image settings](../project/src/image-polygon-settings.ts) and [sprite size](../project/src/image-info.ts)                                                                                                            | Cropped pixel bounds, active geometry and optional Slice9 insets. Discard authoring controls such as threshold, point limits and padding settings once applied.                               |
| [Project types](../project/src/types.ts) and [persistence](../project/src/project.ts)                                                                                                                                 | One project-wide `src/spritesheets.json` contains named characters, skins, clips and ordered frames. A frame references an image ID, never a polygon.                                         |
| [Animation preview](../../apps/desktop/src/renderer/components/app-container/renderer/working-screen/detail-section/atlas-preview/configure-spritesheets-dialog/animation-settings-section/animation-preview.tsx)     | The preview draws the original source at animation offset plus frame offset. Rendering a cropped sprite at that same position would shift the visible pixels.                                 |

## Runtime contract

- Keep original image IDs for prefab references. Use stable one-byte keys unique within each atlas and retain names for characters, skins and animations.
- Keep every character, including all its skins, animations and frames, on one atlas. A prefab can switch between characters from different atlases.
- Bake the root animation offset, the individual frame offset and that frame’s crop origin into one placement.
- Export only the cropped pixel size for each sprite. Prefabs own alternative sizes, anchors and additional bounds. A polygon’s rendered geometry may extend beyond or fall inside its cropped box.

## Byte layout

Five-byte header followed by one payload to EOF. Bytes 0–2 are ASCII `MTA`, byte 3 is version `1`. Byte 4 combines the page size and flags.

| Bits | Meaning                                |
| ---- | -------------------------------------- |
| 0    | Reserved, must be zero                 |
| 1    | Animation section present when set     |
| 2–4  | Power-of-two level L, from 0 through 7 |
| 5–7  | Reserved, must be zero                 |

A page is square with a power-of-two side from 32 through 4096 pixels. Encode the side as `L = log2(side) − 5`. Decode both dimensions as `1 << (L + 5)`. Levels 0–7 give 32, 64, 128, 256, 512, 1024, 2048 and 4096 pixels respectively.

For pages without animations, byte 4 is `0x00` for 32, `0x14` for 1024 and `0x1C` for 4096. Reject any nonzero reserved bit and any texture whose dimensions disagree with the header.

Reject unknown versions, flags and trailing data. Cap input bytes and counts before allocating.

Use canonical unsigned LEB128 (`U`) for integers unless marked otherwise. Signed values (`S`) use ZigZag followed by U, mapping 0, −1, 1, −2 to 0, 1, 2, 3. Limit U to 32 bits and S to signed 32 bits. Reject overflow. All flags are single bytes. No alignment or per-record lengths.

```text
spriteCount U
sprite[spriteCount]
if animationsPresent:
    characterCount u8, character[characterCount]
```

### Sprites

Sort by ascending image ID. A sprite's zero-based position is its local index. Store the first ID as-is, then positive differences. IDs must fit the project's unsigned 16-bit range. Reconstruct every original project image ID by cumulative addition, including internal images. Build an ID-to-local-index map for future prefab references. Local indices belong to one generated atlas and may change after repacking.

```text
idDelta U, flags byte
if bit 4 clear: storedWidth U, storedHeight U
if bit 5: name (1–32 bytes, final byte has high bit set)
if bit 3: (left, top) XY12, (right, bottom) XY12
if bit 4:
    boxOffsetX biasedU8, boxOffsetY biasedU8
    (boxWidth − 1, boxHeight − 1) XY12
    pieceCount U, piece[pieceCount]
else:     atlasOrigin XY12
```

Bits 0–1 give clockwise quarter turns for a rectangle. Use zero there for piece lists. Bit 5 indicates a public name. Bits 2 and 6 are reserved and must be zero. Bit 7 marks an implicit quad whose stored rectangle includes a one-pixel transparent border. For implicit quads the stored dimensions equal crop dimensions unless bit 7 is set. For piece lists the box dimensions below are the only stored sprite size and bit 7 must be zero. An ordinary sprite needs no vertex list, triangle list, UVs, pivot or piece count. The packer supplies interior coordinates before any rotation fix.

#### Internal toggle and name lookup

The **Internal** toggle in image details persists as `imageInfo.internal`. It defaults to **on** for new images and older images without the field so only explicitly exposed names enter the binary. Keep the editor name in the project in both cases.

| Internal | Sprite flag bit 5 | Runtime use                                                               | Extra bytes |
| -------- | ----------------- | ------------------------------------------------------------------------- | ----------- |
| On       | 0                 | Editor-authored assets reference the image by ID. No name lookup entry.   | 0           |
| Off      | 1                 | The same ID references work and game code can request the sprite by name. | 1–32        |

Use the exact [project asset name](../project/src/content.ts) from `ProjectContent.name`, with 1–32 printable ASCII characters (0x20–0x7E). On the last character only, set bit 7. For example, `Play` encodes as `50 6C 61 F9`. No length byte, terminator byte or padding is needed. Decode until bit 7 is set, clearing it before validating each character. Reject invalid characters, truncated names or a missing end marker within 32 bytes. Never truncate on export.

Build a case-sensitive name-to-local-index map per atlas while reading sprites. Require unique public names across all folders in that atlas. Report both image paths on conflict. Internal images do not participate in this check. Renaming a public image changes its lookup key while ID-based references remain intact. Animation frames continue to use compact local indices resolved from image IDs.

#### Sprite bounding box

Use the original pixel bounds before polygon generation as the sprite bounding box. The exporter takes those bounds from the alpha crop at the image’s configured threshold. The [image controller](../../apps/desktop/src/renderer/components/app-container/renderer/working-screen/detail-section/image-details/controller/helpers.ts) replaces that crop with `getPolygonCrop` during polygon generation. Preserve the original alpha crop or recompute it from the source with the same settings at export. Polygon vertices alone cannot recover it.

- **Quad.** The unrotated crop already defines the box. Use origin (0, 0) and size (cropWidth, cropHeight), including for Slice9. No extra bytes.
- **Polygon or mesh.** Store one box for the whole sprite. Its size can be larger or smaller than the geometry. Store width and height as one three-byte XY12 pair. Each 12-bit field holds the dimension minus one. Add one on decode so values 0–4095 represent 1–4096 pixels.

Validate each original box dimension independently at export. Separately packed pieces can fit on a page even when their original sprite spans more than 4096 pixels. Report the image ID and dimensions if either axis falls outside 1–4096. Never truncate the box to the packed page.

Let G be the top-left of the union of unrotated polygon bounds in source space. Let B be the alpha crop origin in that same space. Positive offsets move the box right or down from G. Store each piece’s position relative to G. To express geometry relative to B at load time, subtract the decoded box offset once.

```text
boxOffset      = B − G
storedByte     = boxOffset + 128           (per axis)
restoredOffset = storedByte − 128
pieceOffset    = pieceOrigin − G
cropLocalPoint = pieceOffset + point − restoredOffset
```

Each biased byte represents −128 through +127. Zero encodes as `80` hex. The bounding box always costs five bytes, two for offsets and three for dimensions. Atlas rotation has no effect on the box.

Validate the final box offset on each axis in the polygon editor. If it exceeds the range, show the offending axis, value and allowed range and block applying the edit. Repeat the check at export for existing projects and report the image ID on failure. Never clamp or wrap. This limit applies only to the box offset, leaving individual vertices and distances between pieces unrestricted by the byte range.

For example, if the polygon union begins at (10, 20) in source pixels and the original pixel box begins at (7, 25) with size 60 × 40, the offset is (−3, +5). The complete box record is `7D 85 3B 70 02` in hex. The union origin becomes (3, −5) relative to the crop. Keep all vertices, including those outside the box. The engine uses the cropped size for layout.

Only the alpha crop size survives export. Omit the editor’s size mode, original canvas size, custom dimensions, draw offsets and any second copy of the polygon union size. Character dimensions still describe the animation canvas. Coordinates are integer pixel edges with origin at the top left and Y increasing downwards.

#### Scale fix and rotation fix

These editor toggles are mutually exclusive. Both apply to quads, including meshes with a full rectangular crop boundary. Leave polygon outlines unchanged.

**Scale fix** (`colorMargin`) affects only the pixels produced by the [atlas output worker](atlas-output-pipeline/src/worker.ts). It changes no metadata bytes.

**Rotation fix** (`transparentPadding`) includes one transparent texel on every side of the rendered rectangle. Apply it once at export, regardless of the packing angle. Keep the existing two-pixel packing margin and pass the original interior rectangle to the worker. Verify that the inner ring is in bounds, has zero alpha before compression and contains no neighboring sprite pixels. Leave the other pixel as a guard. Never scale the source image to fill the expanded rectangle.

```text
atlasOrigin = (x − 1, y − 1)
renderSize  = (width + 2, height + 2)
```

For example, a packed rectangle (40, 8, 20, 12) becomes (39, 7, 22, 14). For a 90° or 270° placement swap the unrotated render dimensions when calculating the atlas footprint.

- **Implicit quad.** Set sprite bit 7 and write the expanded atlas origin and unrotated render size. Recover the original crop size by subtracting two from both stored dimensions. Reject stored dimensions below three. Place the rendered top-left at `(−1, −1)`. Use the expanded size for UVs. The flag occupies an existing bit and preserves the original bounding box without a second rectangle.
- **Rectangular mesh.** Bake the expansion into the piece record and keep bit 7 clear. Keep the sprite crop dimensions unchanged. Subtract (1, 1) from the atlas and source-space piece origins before computing G. In piece-relative coordinates, move each axis value of zero to zero, the old maximum to maximum + 2 and every interior value to value + 1. This moves the four edges outward while keeping interior points fixed in sprite and atlas space. Preserve indices and winding. Compute the box offset from the expanded piece origin. The largest padded extent is 4094, which fits XY12.

Resolve animation placement and Slice9 insets against the original crop. For Slice9 draws, extend only the outer grid edges by one pixel in both source and destination space, keeping the interior guides fixed. The transparent border never contributes to layout size.

#### Optional Slice9 insets on a quad

**Storage.** Pack the full crop as one ordinary quad, including in an atlas with polygon sprites. Sprite flag bit 3 means four insets are present, even if all four are zero. Pack (left, top) followed by (right, bottom) as two XY12 pairs. Each inset occupies 12 unsigned bits, for exactly six bytes when bit 3 is set and zero bytes otherwise. The binary contains no separate grid, vertices or indices for Slice9. Reject bit 3 combined with a piece list or enabled mesh. Validate each inset as an integer in 0–4095 before packing. Also require left + right ≤ crop width and top + bottom ≤ crop height in the unrotated crop. The current padding limits the largest crop side to 4092 pixels.

**Normal drawing.** Load the usual four corners and two triangles. Keep the insets available without applying them. Ordinary draws use the same quad whether or not it carries insets.

**Nine-slice drawing.** Only when a caller requests Slice9, use the insets and requested destination size to build a grid for that draw. The same sprite can appear as a regular quad and a resized panel in the same frame. Keep the shared quad unchanged.

Compute source grid lines at `[0, left, width − right, width]` and the equivalent Y positions in unrotated crop space. Apply atlas rotation only when sampling the texture. Preserve fixed borders, stretch the center and clamp the destination crop to at least the sums of opposite borders. Allow a zero-width or zero-height center and skip degenerate cells.

### Quads, polygons and meshes

Geometry type and triangle encoding are independent. **A 33-point polygon stays a polygon.** Only the index encoding changes at 33 points. Apply the limit per independently packed piece, so a sprite with multiple pieces can exceed 256 vertices in total.

| Geometry | Vertices                                                                              | Triangles                                           |
| -------- | ------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Quad     | Implicit full crop corners, clockwise from top-left in Y-down space                   | Implicit (0, 1, 2) and (0, 2, 3). No index bytes.   |
| Polygon  | 3–256 boundary points                                                                 | Explicit triangles using boundary indices           |
| Mesh     | Rectangular or polygonal boundary followed by inner points, up to 256 points combined | Explicit mesh triangles indexing the combined array |

Use the quad shortcut only for a full rectangle with the implicit topology. A rectangular outline with inner points is a mesh. The [automatic polygonizer input](../../apps/desktop/src/renderer/components/app-container/renderer/working-screen/detail-section/image-details/controller/helpers.ts) currently caps generation at 32 points. The runtime format accepts the full 256 points allowed by [project validation](../project/src/image-polygon-settings.ts) without simplifying the outline.

#### Piece record

For sprite flag bit 4 set, write a positive piece count and these records in original polygon order. Each piece has its own index space.

```text
atlasOrigin XY12, pieceFlags byte, vertexCountMinus3 byte
if pieceFlags bit 4: pieceOffsetX U, pieceOffsetY U
point[vertexCount] XY12
triangleCount U, triangle[triangleCount]
```

| Piece flag bits | Meaning                                                               |
| --------------- | --------------------------------------------------------------------- |
| 0–1             | Clockwise quarter turns                                               |
| 2               | Reserved, must be zero                                                |
| 3               | Mesh when set, polygon otherwise                                      |
| 4               | Nonzero union-relative piece origin, omitted values default to (0, 0) |
| 5–7             | Reserved, must be zero                                                |

The vertex count byte stores N − 3, so 253 represents 256 vertices. Reject 254 and 255. Only the combined vertex count is needed for rendering. Preserve boundary-first order, triangle order and winding. Use `points` and `triangles` for polygons, and `points` followed by `meshPoints` with `meshTriangles` for active meshes.

#### Unsigned 12-bit coordinates

`XY12` packs two unsigned coordinates into three bytes. Write `x | (y << 12)` in little-endian order. For example, (0xABC, 0x123) becomes `BC 3A 12`. Each axis must be an integer in 0–4095. The atlas origin is the final packed top-left after padding.

Subtract the polygon settings offset from source points. Subtract each piece’s boundary minimum from its vertices, including inner points. Store the resulting unrotated piece-relative coordinates as XY12. Keep the distance between pieces in U fields because the original sprite may span more pixels than a single packed piece.

A 4096-pixel page has a far edge at 4096, outside 12 bits. The current two-pixel padding on each side keeps the largest packed extent at most 4092. Check the range before packing and reject overflow. Never mask away a high bit.

#### Triangle packing by vertex count

Derive the index layout from the total vertex count of each piece, including inner points. No packing flag is stored.

| Total vertices N | Layout per triangle (a, b, c)                                   | Bytes |
| ---------------- | --------------------------------------------------------------- | ----: |
| 3–32             | Little-endian uint16, `(a << 10) \| (b << 5) \| c`, bit 15 zero |     2 |
| 33–256           | Three uint8 values in order a, b, c                             |     3 |

The compact layout matches the project's legacy packed triangle order. Five bits cover indices 0–31, so exactly 32 vertices still fit. A mesh with 28 boundary and 4 inner points uses two bytes per triangle. Adding one inner point switches the entire piece to three bytes per triangle. A polygon follows the same rule without inner points.

For N = 32, (0, 1, 31) encodes as `3F 00`. For N = 33, (0, 1, 32) encodes as `00 01 20`. For N = 256, index 255 is valid. Reject nonzero bit 15 in compact mode, any index ≥ N, missing triangles or truncated data. A piece with T triangles requires `3N + 2T` or `3N + 3T` bytes for points and indices alone.

#### Two-bit rotation and texture coordinates

Store clockwise rotation once per placement in bits 0–1 of the existing flags byte. All quads use sprite flags, including those with Slice9 insets. For a piece list, leave the sprite rotation bits zero and use each piece’s own flags. Decode degrees as `(flags & 3) * 90`.

At export use `placement.rotation ?? (placement.rotated ? 90 : 0)` to match the builder. Accept only the four angles below and encode `degrees / 90`. Omit the redundant `rotated` boolean. Bit 0 alone indicates whether the packed width and height swap.

Derive W and H from the maximum piece-relative X and Y. Verify the reconstructed bounds and local origin against the placement. Add the following displacement to the atlas origin, then divide by the page side for UVs.

| Bits 1–0 | Clockwise rotation | Packed size | Displacement for (x, y) |
| -------- | ------------------ | ----------- | ----------------------- |
| `00`     | 0°                 | W × H       | (x, y)                  |
| `01`     | 90°                | H × W       | (H − y, x)              |
| `10`     | 180°               | W × H       | (W − x, H − y)          |
| `11`     | 270°               | H × W       | (y, W − x)              |

Use the same rule for rectangles with minimum (0, 0) and stored render extents. Check rotated bounds against the page. For example, a 20 × 12 crop at (40, 8) rotated 90° maps its top-left to (52, 8) and bottom-right to (40, 28). No floating-point UVs are stored.

#### Reconstructing a sprite from multiple polygons on the GPU

Group placements by image ID. The [packer](atlas-packer/src/polygon-atlas-packing.ts) supplies the following inputs.

- **Piece offset.** The packer’s (localX, localY) uses the editor crop as origin. Subtract the component-wise minimum across all piece origins to get each union-relative offset. For (0, 0), clear piece flag bit 4 and omit both values. A single piece always has offset (0, 0).
- **Atlas origin** (x, y) locates the rotated piece on the texture. Repacking changes its UVs while preserving its position in the sprite.

At load time build one indexed mesh per sprite. For each piece, record the current vertex count as `baseVertex`. For each unrotated piece-relative point P, append the following vertex attributes. Use the displacement table above for R.

```text
position = piece.offset + P − sprite.boxOffset
uv       = (piece.atlasOrigin + R(P, W, H)) / pageSide
```

Append each piece index as `baseVertex + index`. Choose the GPU index width from the largest rebased index because the combined mesh can exceed 256 vertices. Apply the sprite transform and animation placement once to the assembled geometry. All pieces share the texture and can render in one indexed draw.

**Example.** A 40 × 12 cropped sprite with zero box offset consists of two triangles on a 128 × 128 atlas. Each uses local points (0, 0), (12, 0), (0, 8) and indices (0, 1, 2). The table traces the second point of each triangle.

| Piece | Piece offset | Atlas origin | Rotation | Sprite position | Atlas pixel before UV division | GPU indices |
| ----- | ------------ | ------------ | -------- | --------------- | ------------------------------ | ----------- |
| A     | (0, 0)       | (64, 32)     | 0°       | (12, 0)         | (76, 32)                       | (0, 1, 2)   |
| B     | (28, 4)      | (8, 16)      | 90°      | (40, 4)         | (16, 28)                       | (3, 4, 5)   |

The 16-pixel horizontal gap between the two bounding boxes survives packing. Only B stores piece offset bytes, `1C 04` in unsigned LEB128.

The builder rejects degenerate polygons before packing to keep the original indices consistent with the drawing step. Also retain active mesh topology when a rectangular boundary takes the quad packing path. A missing placement polygon index alone cannot decide whether interior vertices matter.

### Spritesheet animations

Resolve all frame references against project image ownership before filtering by atlas. Ignore empty editor placeholders. Require exactly one atlas across all nonempty clips and skins of each exported character. Reject unresolved references and cross-atlas characters even when each clip alone uses a single page. Report the character, skin, clip, frame and conflicting atlas IDs. Export the whole character on its owning atlas only.

```text
character = key u8, name ASCII32, width U, height U, skinCount u8, skin[skinCount]
skin      = key u8, name ASCII32, clipCount u8, clip[clipCount]
clip      = key u8, name ASCII32, fpsMinus1 u8, frameCount u16LE, flags byte, references, offsets
```

| Field              | Encoding                                  | Limit              |
| ------------------ | ----------------------------------------- | ------------------ |
| Characters         | u8                                        | Shared atlas limit |
| Skins              | u8 count per character                    | Shared atlas limit |
| Animations (clips) | u8 count per skin                         | Shared atlas limit |
| Frames             | u16LE, two bytes, least significant first | 1–65,535 per clip  |
| Playback rate      | u8 storing FPS − 1                        | 1–256 FPS per clip |

**Shared atlas limit.** The sum of exported characters, skins and animations must be at most 255 per atlas. Frames and images use no keys from this pool.

Count only exported records after atlas filtering. Omit the animation section entirely if no clips remain. Reject zero counts within a present section. Sum nested counts in wider integers to enforce the atlas totals without writing redundant totals. Use the following key allocation scheme for prefab stability.

The [editor ID allocator](../../apps/desktop/src/renderer/components/app-container/renderer/working-screen/detail-section/atlas-preview/configure-spritesheets-dialog/helpers.ts) shares one counter across characters, skins, clips and frames. An editor ID can exceed 255 even on a small atlas. The atlas record in `src/config.json` stores the editor ID to runtime key mapping in `spritesheetKeys`. Each atlas owns one shared pool of keys for characters, skins and animations. Allocate 1–255, reserving zero for no selection. This allows 255 records combined per atlas. Check the combined count before allocation. For example, atlas A can use keys 1, 2 and 3 for Hero, Default and Run. Atlas B can reuse all three. A second record in atlas A cannot reuse any of those keys, even across types. Image IDs remain in their separate original project ID space. Preserve existing keys across renames, reordering and regeneration. Assign missing keys deterministically by editor ID, then persist them before publishing output. Reject duplicate keys anywhere in the same atlas. Never truncate editor IDs or derive keys from array positions. Prefabs resolve by atlas ID and key, then verify the expected record type. Future prefab integration must check references before moving or deleting a record because a freed key can be reassigned. Frame editing IDs stay in the project.

Encode the actual frame count, so 256 frames becomes `00 01` and 65,535 becomes `FF FF`. Decode FPS as `fpsMinus1 + 1` in a wider integer so `FF` means 256 FPS. The [editor reducer](../../apps/desktop/src/renderer/components/app-container/renderer/working-screen/detail-section/atlas-preview/configure-spritesheets-dialog/reducer.ts) limits new values to 1–256 FPS. Report out-of-range saved values with the clip path and preserve the original timing until the user edits it. Reject export on overflow.

Use the same name encoding as public sprites for every character, skin and animation. `ASCII32` stores the exact dictionary key from `spritesheets.json` as 1–32 printable ASCII characters (0x20–0x7E), with bit 7 set only on the final byte. No length prefix or padding is needed. Validate on entry and export. Reject empty, overlong or invalid names without truncation. Character names are unique within the project, skin names within a character and animation names within a skin. Match case exactly, so different skins can each have a `Run` animation.

Sort siblings by runtime key. Preserve frame order and repetitions. Require positive character dimensions for exported clips. No duration array is needed. Advance every 1/FPS seconds, wrapping as in preview unless the caller requests one pass.

Choose the shortest reference encoding, breaking ties by lower mode in bits 0–1.

| Mode | References                                                                                                                                                      |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | First local index U, then consecutive increasing indices implied                                                                                                |
| 1    | First local index U, then signed differences from the preceding index                                                                                           |
| 2    | Absolute local indices using `ceil(log2(spriteCount))` bits each, least significant bit first with zero end padding to a byte. Zero bytes for a one-sprite page |
| 3    | Reserved                                                                                                                                                        |

Keep root and frame offsets editable separately in the project. At export bake each frame independently, using the original alpha crop top-left B for that frame, including for polygon sprites.

```text
effectiveOffset = animationOffset + frameOffset + B
worldVertex     = characterOrigin + effectiveOffset + cropLocalPoint
```

The root offset aligns characters of different heights to a shared anchor such as their feet. Frame corrections and crop origins can vary. For example, with root Y = −100, two frames with (frame Y, crop Y, foot Y within crop) of (0, 20, 80) and (2, 25, 73) yield baked offsets −80 and −73. Both feet land at character Y = 0. Use wide signed intermediates. Apply neither the crop origin nor the box correction a second time.

Bits 2–3 select X and bits 4–5 select Y. Bits 6–7 are reserved. Write X then Y. Independently choose the shortest mode for each axis, breaking ties by lower mode.

| Mode | Axis stream                                                                                                                                                                    |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0    | All zero, no bytes                                                                                                                                                             |
| 1    | Constant S                                                                                                                                                                     |
| 2    | First S then signed differences                                                                                                                                                |
| 3    | Most frequent value S (lowest on ties), exception count U, then pairs of skipped frames U and replacement S. Count skips from frame zero or just after the previous exception. |

**Worked example.** Image IDs 7, 8 and 9 occupy indices 0–2. Hero (key 1, 32 × 48), Default (2), Run (3) plays these in order at 12 FPS. All three crops start at (4, 6) in cropped mode. Animation offset (−2, 1) and frame offsets (0, 0), (0, −1), (0, 0) produce X = [2, 2, 2] and Y = [7, 6, 7]. The complete animation section is 31 bytes, including 14 bytes for the three names.

```text
01                                 # character count
01 48 65 72 EF 20 30 01            # Hero, 32 × 48, one skin
02 44 65 66 61 75 6C F4 01         # Default, one clip
03 52 75 EE 0B 03 00 24            # Run, 12 FPS, three frames, flags
00 04 0E 01 02                     # references, X, Y
```

The first byte counts characters. In the clip header, `0B` means 12 FPS and `03 00` means three frames. Flags 0x24 select consecutive references, constant X and delta Y. The middle frame draws its crop at (2, 6) relative to the character.

## Size check

Measured in bytes with Node 20.20.2. The binary includes the five-byte header. The JSON baseline is minified and uses the same runtime fields. All sample sprites are internal.

| Sprites |  JSON | Raw MTA |
| ------: | ----: | ------: |
|       1 |    97 |      13 |
|      16 |   988 |     118 |
|     256 | 15964 |    1799 |

To reproduce, use a 1024 × 1024 page and the first N cells of a 16-column grid in row-major order. For zero-based cell i use ID i + 1, x = 2 + 64 × column, y = 2 + 64 × row, 60 × 60 crops and zero rotation. JSON key order is `{width,height,sprites:[{id,x,y,width,height,rotation}]}`. The binary header uses level 5. The payload starts with spriteCount U. Each binary row is `[1,0,60,60]` encoded as U values followed by (x, y) as XY12. No animations.

For a 60 × 60 quad with Slice9 insets (8, 6, 8, 6), the six added bytes are `08 60 00 08 60 00`. Compared with four unsigned LEB128 values, fixed packing costs two extra bytes when all insets are below 128 and saves two when all are at least 128. The presence flag already exists. Before freezing v1, compare real UI, mesh-heavy and animated atlases by final bundle bytes, decode time and peak memory. Try shared geometry and shared timelines across skins only if they reduce the compressed total.

## Generation and loading

The desktop builder packs square power-of-two pages from 32 to 4096 and passes the final layout, pixels and source versions to project storage. [Metadata preparation](../project/src/atlas/export.ts) reads saved spritesheets and image settings, recovers missing legacy alpha bounds from source pixels and checks for stale inputs. The project stages the binary with all image outputs and restores the previous files if installation fails. The editor continues to read `quad.json` for previews.

Regenerate an older atlas to create its binary. To inspect a generated file, pass its bytes to the [TypeScript decoder](../project/src/atlas/metadata.ts).

```ts
import { decodeAtlasMetadata } from '@manticore/project/atlas';

const atlas = decodeAtlasMetadata(bytes);
const frames = atlas.characters[0]?.skins[0]?.clips[0]?.frames;
```

The decoder restores project image IDs in frame references, unpacks points and indices, and returns pixel dimensions and clockwise rotation in degrees. Build GPU buffers using the position and UV formulas above. The decoder keeps the cropped width and height of a rotation-fixed quad and exposes its extra border through `border`.
