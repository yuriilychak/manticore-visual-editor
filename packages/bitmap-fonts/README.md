# Bitmap font editor

This directory contains the support packages migrated from `snowb-bmf` at commit `a463cd9a3f4199b60932e85175cbce9e228ff845`. The original code is licensed under MIT; see [LICENSE](LICENSE).

The bitmap font GUI now lives in `apps/desktop/src/renderer/components/app-container/renderer/working-screen/detail-section/bitmap-font-details/edit-bitmap-font-dialog/edit-content`. The desktop editor renders it directly in the bitmap font dialog, passing the asset's child font sources and saved `project.mbfp` data as props. The GUI saves updated project data through a callback to the desktop asset store.

## Package boundaries

| Workspace | Responsibilities | Bitmap font dependencies |
| --- | --- | --- |
| `@snowb/font-core` | Normalize source bytes, extract the first TTC face, parse metadata and variation defaults | None |
| `@snowb/browser-core` | Register and release browser faces, maintain browser image helpers | None |
| `@snowb/export-core` | Rust/WASM glyph effects, binary directories, layout, metrics and MBF1 writing | font-core |
| `@snowb/font-renderer` | Canvas glyph rasterization into white coverage grids | font-core |
| `@snowb/project-core` | MBFP v3 types, codec, snapshot capture, validation and restoration | export-core |
| `@snowb/font-engine` | Session, worker scheduling, Rust cell extraction, glyph caches, mip levels, atlases, preview frames and runtime output | All five packages above |

The desktop owns the Legend State mapping, React controls, display, IPC and project storage. The dependency test in `font-engine` checks that workspace dependencies are declared and acyclic and rejects imports from the UI.

## Session and buffer ownership

1. Create one `BitmapFontEngine` per editor session and call `initialize()`. The optional constructor callback supplies decoded fill and stroke pattern images. The caller owns those images. Load attached sources with `fonts.load(bytes, assetId)`. The engine copies the source bytes and owns its registered faces.
2. Decode saved bytes with `project.open()`. Map the project to editor state in desktop. For strict generation call `restore(cache, input)` with the saved v3 snapshot. This path uses the saved metric and kerning directories and starts no generation workers.
3. For editing, supply an immutable `GenerationInput` with the mapped project, output settings, glyph groups, image sources, mip sizes and style adapters. `generate()` shares matching work between preview and save. Treat the returned family, atlas canvases, directories and straight-alpha pixels as borrowed, read-only data. `project.save()` captures the matching family into owned MBFP bytes.
4. Use `previewGeometry()` and `preview.render()` for the current text, zoom and baseline span. A new frame supersedes the previous request. The UI paints the returned frame and handles input and guides. Measurement and preview accept abort signals. Generation and runtime export accept an `Operation` with an optional signal and progress callback. Cancelled consumers discard their result while shared work may finish.
5. `exportRuntime()` requires a matching preview or restored snapshot. It returns named MBF files and transferable copies of completed RGBA pages. Desktop adds the destination and submits them through the [shared output pipeline](../texture/ATLAS_OUTPUT_PIPELINE_PROPOSAL.md). PNG, DXT5 and ETC2 keep straight alpha. The project bridge commits the complete generation.
6. Call `dispose()` on close. This rejects pending worker tasks, releases preview and session caches, terminates the workers and unregisters owned browser faces. A disposed session cannot be reopened.

Workers are created on demand. The engine reserves one logical processor when possible and uses one worker when the browser gives no estimate. Workers share a compiled WASM module and keep independent heaps. Preview source and frame jobs stay on the first worker. The remaining independent jobs use the next available worker.

Run `npm run test -w @snowb/project-core -w @snowb/font-engine` for the package tests. The desktop Jest suite exercises worker scheduling, glyph effects and snapshot round trips. Run `npm run test:bitmap-font-editor -w @manticore/desktop` for the Electron worker and storage path.
