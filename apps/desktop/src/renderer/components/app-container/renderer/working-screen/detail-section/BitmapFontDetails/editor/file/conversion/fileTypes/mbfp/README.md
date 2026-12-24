# Bitmap font project file (`project.mbfp`)

This is editor project data. Runtime bitmap font exports use a separate format.

| Offset     | Size     | Value                                        |
| ---------- | -------- | -------------------------------------------- |
| 0          | 4        | ASCII `MBFP`                                 |
| 4          | 1        | Format version (`1`)                         |
| 5          | 4        | JSON metadata length, unsigned little endian |
| 9          | Variable | UTF-8 JSON metadata                          |
| After JSON | Variable | Concatenated raw binary fields               |

Each `Uint8Array` or `ArrayBuffer` in the project data becomes a JSON object of the form `{ "$binary": [offset, length] }`. The offset is relative to the beginning of the binary section. Decoding restores these fields as `Uint8Array` values.

The optional `extensions.glyphLayerCache` stores rendered effect layers for every generated size. Sprite pixel buffers are stored once and referenced by sprite ID from each glyph. Older projects without this cache render glyphs normally when opened.

The codec is in [codec.ts](codec.ts). Change the version byte when changing this layout.

The optional `glyphLayerCache.fontBinary` contains MFNT metadata for sizes, charset groups and glyph references. The optional `imageBinaries` array pairs a letter with its multi-level MGLY when every size supplied a retained preview. These values use the existing binary section references. The editor validates the directory and image identities on restore.

Packed pages contain straight RGBA bytes after color margin expansion. Save and Generate use the bytes directly because reading pixels back through a canvas can discard transparent RGB. Generation requires matching packed pages. Open and save older projects in the editor to build missing pages.
