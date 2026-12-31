# Bitmap font packages

These packages load font sources, render glyphs, save editable projects (`.mbfp`), and export runtime fonts (`.mbf`) and atlas pages. The [desktop editor](../../apps/desktop/src/renderer/components/app-container/renderer/working-screen/detail-section/bitmap-font-details/edit-bitmap-font-dialog/edit-content) supplies font assets and saved project data, displays previews, and writes changes through the desktop asset store.

## Package boundaries

| Workspace | Responsibilities | Bitmap font dependencies |
| --- | --- | --- |
| `@snowb/font-core` | Normalize source bytes, extract the first TTC face, parse metadata and variation defaults | None |
| `@snowb/browser-core` | Register and release browser faces, maintain browser image helpers | None |
| [`@snowb/export-core`](export-core/adapter) | TypeScript API for glyph processing, layout, metrics and runtime export | font-core, bitmap-font-compositor |
| [`bitmap-font-compositor`](export-core/core) | Rust/WASM glyph effects, atlas composition, preview rendering and binary encoding | None |
| `@snowb/font-renderer` | Canvas glyph rasterization into white coverage grids | font-core |
| `@snowb/project-core` | MBFP v3 types, codec, snapshot capture, validation and restoration | export-core |
| `@snowb/font-engine` | Session, worker scheduling, Rust cell extraction, glyph caches, mip levels, atlases, preview frames and runtime output | All five other `@snowb` packages |

The desktop owns the Legend State mapping, React controls, display, IPC and project storage. The dependency test in `font-engine` checks that workspace dependencies are declared and acyclic and rejects imports from the UI.

## Building the compositor

Run `npm run build --workspace @snowb/export-core` from the repository root. The TypeScript workspace in `export-core/adapter` delegates to `bitmap-font-compositor` in `export-core/core`. Cargo builds with SIMD enabled and the build script copies the binary to the ignored `wasm/bitmap-font-compositor.wasm` for the renderer and atlas worker.

## Session and buffer ownership

1. Create one `BitmapFontEngine` per editor session and call `initialize()`. The optional constructor callback supplies decoded fill and stroke pattern images. The caller owns those images. Load attached sources with `fonts.load(bytes, assetId)`. The engine copies the source bytes and owns its registered faces.
2. Decode saved bytes with `project.open()`. Map the project to editor state in desktop. For strict generation call `restore(cache, input)` with the saved v3 snapshot. This path uses the saved metric and kerning directories and starts no generation workers.
3. For editing, supply an immutable `GenerationInput` with the mapped project, output settings, glyph groups, image sources, mip sizes and style adapters. `generate()` shares matching work between preview and save. Treat the returned family, atlas canvases, directories and straight-alpha pixels as borrowed, read-only data. `project.save()` captures the matching family into owned MBFP bytes.
4. Use `previewGeometry()` and `preview.render()` for the current text, zoom and baseline span. A new frame supersedes the previous request. The UI paints the returned frame and handles input and guides. Measurement and preview accept abort signals. Generation and runtime export accept an `Operation` with an optional signal and progress callback. Cancelled consumers discard their result while shared work may finish.
5. `exportRuntime()` requires a matching preview or restored snapshot. It returns named MBF files and transferable copies of completed RGBA pages. Desktop adds the destination and submits them through the [shared output pipeline](../texture/ATLAS_OUTPUT_PIPELINE_PROPOSAL.md). The lossless PNG preview keeps straight alpha. The worker premultiplies the adaptive WebP runtime texture exactly once for the shared sprite shader. The project bridge commits the complete generation.
6. Call `dispose()` on close. This rejects pending worker tasks, releases preview and session caches, terminates the workers and unregisters owned browser faces. A disposed session cannot be reopened.

Workers are created on demand. The engine reserves one logical processor when possible and uses one worker when the browser gives no estimate. Workers share a compiled WASM module and keep independent heaps. Preview source and frame jobs stay on the first worker. The remaining independent jobs use the next available worker.

## Tests

Run these commands from the repository root.

| Command | Coverage |
| --- | --- |
| `npm run test -w @snowb/project-core -w @snowb/font-engine` | Project snapshots, engine behavior and package dependencies |
| `npm run test:glyph-binary -w @snowb/export-core` | Rust tests and the TypeScript/WASM interface |
| `npm run test:runtime-binary-parity -w @snowb/export-core` | Runtime font binaries for baked and composite glyphs |
| `npm run test:live-export -w @snowb/export-core` | Font generation, atlas workers and image encoding |
| `npm run test:bitmap-font-editor -w @manticore/desktop` | Electron workers and project storage |
