# Bitmap font runtime layout (MBF1)

These design notes include proposed bundle and loader behavior. For the exact bytes emitted by Generate, see the [Rust runtime writer](../../native/crates/bitmap-font-compositor/src/runtime_binary.rs). The [bitmap font guide](../../packages/bitmap-fonts/README.md) covers building and testing. Editable projects use a [separate format](bitmap-font-editor.md).

## Rendering model

- One binary has one atlas. All glyph records may stay in the main binary;
  no external reference is needed in that case. Characters moved to a side
  binary use that binary's atlas, located in the same bundle as the side
  binary. The main binary contains the character directory; side binaries
  contain referenced character records. No per-character atlas ID is needed.
- Partition by expected use, for example common/English glyphs in the main
  binary and Cyrillic glyphs in a separate binary. Loading English text must
  not fetch Cyrillic records or their atlas. Shared punctuation should live
  in the common partition rather than be copied into every locale atlas.
- A composit font stores reusable effect masks. The game chooses tint,
  opacity, enabled effects, and shadow offset at runtime. Editor colors serve
  preview only. Metrics and kerning are shared across those visual variants.
- Text and effect masks still need glyph-shaped **alpha**. White RGB with no
  editor tint is fine for those masks; fully opaque white rectangles would
  lose the glyph shape. An image glyph's base sprite keeps its original RGB
  and alpha, while its effects can use white masks.
- A shared atlas avoids texture switches, but one draw call also requires an
  engine shader and batching path that draws selected effects together.

## Atlas artifacts and alpha

Generate one logical atlas for each font binary, including the main binary
and every side binary. Each page shares its filename stem across the
`.mbf` binary, runtime `.webp` and lossless `.preview.png`. The images have
identical dimensions and glyph/effect coordinates. Generate writes the main
page and all side pages together. GPU formats are deferred to bundling.

### Current alpha contract

The runtime WebP paired with each `MBF1` uses **premultiplied alpha**, just
like a sprite atlas. A preview texel (200, 80, 40, 128) enters the WebP
encoder as (100, 40, 20, 128). Regenerate older straight-alpha WebPs before
using the shared sprite shader. The MBF binary has no alpha-mode flag.

| Boundary                      | Required representation                                                                                                                                                                                                              |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Canvas to Rust                | Read tightly packed row-major RGBA8 with straight alpha. The first row is the top of the image.                                                                                                                                      |
| Rust scaling and baking       | Weight colors by coverage while filtering or blending. Return straight RGBA8 after dividing by the resulting alpha where it is positive.                                                                                             |
| Editor MGLY and draw commands | Basic, baked, pattern and painted rasters carry straight color. For tinted masks, use coverage from alpha and the separate straight RGBA tint. Ignore mask RGB at zero coverage.                                                     |
| Atlas and project snapshot    | Reserve two pixels around composite sprites. Quads address the interior. Expand margin RGB once during the preview build, preserving alpha. Store the completed RGBA bytes, including transparent RGB, alongside the display canvas. |
| PNG and WebP                  | Preserve straight RGBA in the preview PNG. Premultiply a copy once before WebP encoding. Reject lossy candidates with changed alpha, RGB above alpha or excessive local color error.                                                 |
| Game renderer                 | Decode raw RGBA8 and skip premultiplication on upload. Use `ONE, ONE_MINUS_SRC_ALPHA` for both RGB and alpha.                                                                                                                        |

For intrinsic color, multiply the entire sampled RGBA by object opacity.
For a tinted mask, compute `a = sampledAlpha * tintAlpha * objectOpacity`
and emit `vec4(tintRGB * a, a)` using the straight tint. A half-covered
mask with half-opacity tint at full object opacity contributes one
quarter of the tint color over black. Do not multiply premultiplied
texture RGB by coverage again.

Verify transparent margin colors in the preview PNG and transparent black
in the runtime WebP. Test soft edges and colored image glyphs separately.

## Wire conventions

Use a four-byte magic, a one-byte format version, little-endian multibyte
integers, and an explicit bit order (proposed: least-significant bit first).
Byte-align the directory and character records. Offsets are byte offsets from
the start of their containing file. Validate each offset and length against
the file length.

The sketch's 8- and 9-bit decimal fields are **fixed-point integers**, not
IEEE `f16`. Unsigned 8-bit tenths represent `0.0..25.5`; signed 9-bit tenths
represent `-25.6..25.5`. Specify rounding and reject out-of-range values.
Validate generated levels as well as base editor inputs.

## File structure

```text
main binary
  magic, formatVersion
  fontNameLength, fontNameUtf8
  isComposit, fontSize, minFontSize, maxFontSize
  lineHeights[derivedLevelCount]
  letterSpacing and optional composit metadata
  sideBinaryCount: u8                      [0..64]
  sideBinaryIds[sideBinaryCount]: u32      [fixed-width IDs, once per side binary]
  charCount: u16                         [number of directory entries]
  characterDirectory[charCount]          [sorted by character key]
  binaryRefs[charCount]                  [packed indices, in directory order]
  local character records

side binary
  short magic/version header
  referenced character records

directory entry
  character key, offset: u32, size: u32
  size > 0; every character has a record, including spaces and image glyphs

character record
  per-level metrics and mask references
  sparse outgoing kerning pairs
```

`binaryRefs[i] = 0` means the main binary. Values `1..N` index the `u32` side-ID
table in the main file. The same side ID appears only once even if many
characters use it. At generation, assign numeric local IDs; at final project
export, replace those table entries with the corresponding runtime bundle
IDs. The table's fixed-width entries let export patch IDs without shifting
the character data or changing local offsets. The engine derives each side
binary asset name from a fixed prefix and its decimal ID; the exact prefix
and file extension must be shared by exporter and loader. The paired atlas
uses the same ID and its own fixed naming rule. The character directory does
not need an atlas ID. Side files include a short magic/version header so the
loader can validate each partition independently.

The editor allows up to 64 additional charset groups plus the main Latin
group. At most 64 side binaries are produced. Pack the parallel `binaryRefs`
array in 7-bit indices covering `0..64`, including the main binary at zero.
The `u32` ID is stored only in the table, not repeated per character. The
reference array ends at the next byte boundary before local records begin.

Several different fonts may share a bundle. For a given root font, its side
binary and atlas must be uniquely derivable from the root font identity and
the side bundle ID. The planned naming rule allows one side partition of the
same font per bundle; other fonts in that bundle are independent. Bundle
assignment and final asset naming belong to the later project-export task.

## Lazy-loading contract

The main binary is loaded first. Its compact directory covers every
character, including characters whose records are elsewhere. Looking up a
character with `binaryRef = 0` reads a local record. Looking up an external
character resolves the reference, loads that binary and its paired atlas on
demand, then reads the record at its offset. Cache the loaded pair for later
characters. A missing character uses the engine's normal fallback without
loading every side binary.

If bundles are the unit of loading, locale partitions that should load
independently must be placed in different bundles from each other and from
the main font. Otherwise requesting one locale would load the other's data
too, regardless of the character directory. A bundle may contain unrelated
fonts. Final project export will own placement and verify the per-font naming
rule; the binary generator only assigns local numeric side IDs.

**Keep a 2-byte character count unless another field frames the directory.**
The serializer can calculate it, but the reader must know where the directory
and packed reference array end. A game font is capped at 65,535 unique
characters across all charsets, even when records live in side binaries.
Generation must report a clear error if this limit is exceeded; it must not
truncate the directory. A full Unicode repertoire can exceed the cap, but
that is outside the intended game-font use case. The reader must still
validate the count against the file length before allocating or iterating.

## Field review

| Field                  | Proposed encoding                     | Meaning and validation                                                                                                                                                                            |
| ---------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Base/min/max font size | 7 bits each, store `size - 1`         | 4..128. Derive all generated levels from these three values; reject values below 4.                                                                                                               |
| Level count            | not stored                            | The exact mip rule below determines both the count and level order; three count bits would be redundant.                                                                                          |
| Line height            | `u8` **per level**                    | 1..255 px; zero is invalid. Restrict the editor and validate all rendered levels.                                                                                                                 |
| Letter spacing         | unsigned 8-bit tenths                 | 0..25.5 px of extra horizontal tracking. Current `layout.spacing` is packing metadata, not an addition to `xadvance`; a separate editor input is needed. Apply it once after advance and kerning. |
| Outline width          | unsigned 8-bit tenths                 | 0..25.5 px. Restrict the outline input and validate scaled levels.                                                                                                                                |
| Shadow blur            | unsigned 5-bit integer                | 0..31 px. Restrict shadow and inner-shadow blur if both use this field.                                                                                                                           |
| Shadow x/y offset      | signed fixed point, width open        | Original 9-bit tenths range may be too small. Choose a safe range, then enforce it in the editor and generated levels.                                                                            |
| Atlas x/y              | 12 bits each                          | 0..4095 in a 4096 px atlas. One atlas per binary removes the page field.                                                                                                                          |
| Quad width/height      | 10 bits each                          | 0..1023 px. Validate every generated text, image, and effect sprite; report an error if one exceeds the range. A zero-sized quad can represent a character without a sprite, such as space.       |
| Advance                | signed fixed point, wider than 9 bits | A 128 px glyph can advance beyond 25.5 px. Decide range and precision from actual exports.                                                                                                        |
| Glyph/mask x/y offset  | signed fixed point, width open        | Placement relative to the glyph origin; must cover trim and effect padding.                                                                                                                       |
| Character key          | `u32` Unicode scalar                  | One key identifies one code point, including private-use code points for inline icons. Reject multi-code-point sequences rather than truncating them with `codePointAt(0)`.                       |

A 32-character name is not necessarily 32 UTF-8 bytes. A length-prefixed UTF-8
string saves padding, but the name limit must say whether it counts Unicode
characters or encoded bytes.

## Derived size levels

The wire format must freeze the current `getMipSizes()` rule rather than depend
on a future implementation of that function. Decode the stored 7-bit values
as `base`, `min`, and `max`, then:

```text
sizes = { base }
for divisor = 2, 4, 8, ... while divisor <= base:
  size = max(1, round(base / divisor))
  if size < min: break
  add size
for multiplier = 2, 4, 8, ... while base * multiplier <= max:
  add base * multiplier
sort unique sizes in ascending order
```

Rounding is to the nearest integer for these positive values, with halves
rounded upward. Every `lineHeights` entry and every character's level record
uses that ascending order. For example, base 128 with min 4 and max 128 gives
`[4, 8, 16, 32, 64, 128]`; base 24 with min 4 and max 128 gives
`[6, 12, 24, 48, 96]`. The minimum and maximum requested sizes are bounds,
not necessarily an emitted level. Changing this rule requires a new format
version (or an explicit mip-rule ID), because older readers reconstruct
record boundaries from it. The editor and generator both enforce a minimum
font size of 4 pixels.

## Character record and composit masks

Each character stores level records in the derived ascending size order. A level has
advance, glyph x/y offsets, its visible quad or mask references, and any
effect placement offsets. A space has a nonempty record with per-level
advance and any outgoing kerning pairs, but no atlas sprite. Its quad is
absent or zero-sized; the record's directory `size` is still greater than
zero. An image glyph also has a full record and a base
sprite in the same atlas. Its base sprite retains image RGB and alpha rather
than being a white mask.

For composit fonts, store per-level presence bits for fill/overlay, outline,
shadow, and inner shadow. The renderer does not need an `isImage` bit: every
visible base glyph is an RGBA sprite. A white text sprite takes the runtime
tint, while a colored image sprite keeps its RGB when the tint is white.
Individual glyphs may omit effects, so a global style flag is not enough to
determine which masks exist. A 3-bit gradient mask count is
needed when a fill/overlay uses gradient sprites; zero means one ordinary
sprite, while 1..7 gives the total number of gradient sprites.
Store no editor effect colors, tint, or opacity. Keep each mask's base
placement; the game adds its dynamic shadow offset. Inner shadow also needs
a mask reference and base placement, not just a presence flag. Define a fixed
effect draw order for the engine (including image base and optional overlay)
or encode an order when a glyph differs from it.

Use separate, tightly packed atlas regions for distinct base and effect
sprites. Each sprite keeps its own atlas quad and placement offset relative
to the same glyph origin. For example, a fill mask can be 20 × 24 px while
its blurred shadow is 38 × 42 px; both align to the same glyph when drawn
with their own offsets. When two effects use identical pixels, they may
reference the same quad. This matches the current composit exporter.

Channel packing was considered but is not part of this format.

Channel-packed masks would share a rectangle in different texture channels,
but a large blur could waste area across all channels. Colored image bases
also need RGBA data. It would require a different atlas generator and shader.

Separate sprites cannot occupy the same **atlas** pixels without overwriting
one another. They can still use the same **screen** origin through their
placement offsets. The shader and atlas compressor must support this layout.

## Kerning recommendation

The current exporter computes kerning at each level and rounds to hundredths.
For density, start with **one sparse outgoing pair list per character at the
base size**:

```text
pairCount: variable-length unsigned integer
for each pair, sorted by target character index:
  targetIndexDelta: variable-length unsigned integer
  baseAmount: signed i8 in tenths of a pixel (-12.8..12.7 px)
```

The first character is implicit in the containing record. Target indices
refer to the sorted main directory, avoiding a repeated `u32` code point.
At runtime scale by `levelSize / baseSize` and retain a floating-point pen
position; snap final sprite positions only if the renderer uses pixel
alignment. Quantizing a pair to tenths changes spacing by at most 0.05 px at
the base size. This may accumulate on long lines or grow at larger generated
levels, but the one-byte encoding is the chosen density tradeoff for game
fonts. Generation must reject kerning outside -12.8..12.7 px at the base
size with an actionable error, never silently clamp it. Source font metrics
can be fractional even though atlas sprites have integer dimensions.

## Remaining numeric and file details

1. Pick fixed-point widths for advance and placement offsets before writing
   the encoder. Advance moves the pen to the next glyph; placement offsets
   align trimmed base/effect sprites to the glyph origin; shadow x/y are the
   default effect displacement; letter spacing is extra tracking between
   characters. Candidate game-font ranges are signed 13-bit tenths for
   advance (-409.6..409.5 px), signed 12-bit tenths for sprite and shadow
   offsets (-204.8..204.7 px), and unsigned 8-bit tenths for nonnegative
   letter spacing (0..25.5 px). Reject values outside the chosen ranges and
   apply the same limits in the editor. These are proposals until generated
   glyphs and editor controls are checked.
2. Give side binaries the same short magic/version header as the main file so
   a loaded partition can be validated independently. Generated quads must
   fit the agreed 10-bit dimensions (0..1023 px); this is a validation limit,
   not an expected game-font size.

Bundle placement and final ID remapping are deferred until project export
implements bundles. Different fonts may share a bundle; separate partitions
of one font remain distinguishable by the root font identity and bundle ID.

The current exporter can produce multiple atlas pages for charset groups.
The new binary generator must either fit all characters into the main atlas
or partition them into binary/atlas pairs. Final project export assigns
those pairs to bundles, remaps the main directory's references, and preserves
the character offsets within each binary.
