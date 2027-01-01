# Binary formats

| File                                          | Contents                                                                                                        | Implementation                                                             |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| [Sprite atlas](sprite-atlas.md)               | `atlas.mta` (MTA1) stores sprite geometry, names, slice insets and animations.                                  | [Writer](../../native/src/metadata.rs)                                     |
| [Runtime bitmap font](bitmap-font.md)         | `.mbf` (MBF1) stores the main and side font records used by the game.                                           | [Writer](../../native/crates/bitmap-font-compositor/src/runtime_binary.rs) |
| [Editable bitmap font](bitmap-font-editor.md) | `project.mbfp` (MBFP v3) stores editable settings and optional cached glyphs, metrics, kerning and atlas pages. | [Codec](../../packages/bitmap-fonts/project-core/src/codec.ts)             |
