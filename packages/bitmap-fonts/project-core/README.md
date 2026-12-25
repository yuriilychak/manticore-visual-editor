# Bitmap font project file (`project.mbfp`)

This is editor project data. Runtime bitmap font exports use a separate format.

| Offset     | Size     | Value                                        |
| ---------- | -------- | -------------------------------------------- |
| 0          | 4        | ASCII `MBFP`                                 |
| 4          | 1        | Format version (`3`)                         |
| 5          | 4        | JSON metadata length, unsigned little endian |
| 9          | Variable | UTF-8 JSON metadata                          |
| After JSON | Variable | Concatenated raw binary fields               |

Each `Uint8Array` or `ArrayBuffer` in the project data becomes a JSON object of the form `{ "$binary": [offset, length] }`. The offset is relative to the beginning of the binary section. Decoding restores these fields as `Uint8Array` values.

The editor accepts only version 3 projects and version 3 glyph caches. Unsupported versions fail before the editor can save an empty replacement. The project revision in `version.json` tracks saves independently of the MBFP format.

The optional `extensions.glyphLayerCache` contains MFNT metadata, multi-level MGLY binaries for text and image glyphs, MMET metrics, MKRN kerning and packed pages. MATL stores placements and tints. There are no separate sprite rasters. These nested binaries and the runtime MBF1 file have independent format versions.

The packed atlas stores two unsigned 32-bit FNV-1a values. `placementKey` covers layout, font measurements and placed glyphs. `key` combines it with the output settings, groups, global metrics and ordered glyph identities. Editing recomputes both values. Generation reuses the saved placement hash and validates the actual placements against the atlas directory and pages. These hashes can collide and serve only as cache checks.

The decoder converts earlier v3 JSON string keys to numeric keys on load. Older editors that expect JSON keys cannot restore newly saved snapshots. The [hash encoding and atlas field order](src/Hash32.ts) are part of the saved format.

Packed pages contain straight RGBA bytes after color margin expansion. Save and Generate use those bytes directly because canvas readback can discard transparent RGB. Generation requires a matching snapshot.

The codec is in [codec.ts](src/codec.ts).
