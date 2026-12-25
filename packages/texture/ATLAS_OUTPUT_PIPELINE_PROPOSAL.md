# Shared atlas output pipeline proposal

Create `packages/texture/atlas-output-pipeline` to export already packed atlas pages for both sprite atlases and bitmap fonts. The caller owns image loading, glyph rendering, packing, placement tables, and runtime metadata. The preview build owns font color margins. This package owns sprite color margins, alpha conversion when supported, PNG, DXT5, ETC2, and storage of the atlas image files. Encoded buffers stay inside the worker; callers receive progress and a resolved promise after storage completes.

## Input and completion

```ts
type AtlasOutputJob = {
  pixels: Uint8Array; // tightly packed, straight-alpha RGBA, row-major
  width: number;
  height: number;
  assetId: number; // validated as u16 (0..65535)
  subfolder?: string; // relative to the asset folder; omit for its root
  name: string; // filename stem, for example 'atlas', 'font', or 'font-1'
  includeCompressedPreviews?: boolean; // sprite atlas editor only
} & ({ marginsApplied: true; sprites?: never } | {
  marginsApplied: false;
  sprites: ReadonlyArray<{
    x: number; // interior origin in atlas pixels
    y: number;
    width: number;
    height: number;
    scaleFix: boolean;
  }>;
});

type AtlasOutputStep = 'colorMargins' | 'png' | 'dxt5' | 'etc2' | 'complete';
type AtlasOutputProgress = {
  assetId: number;
  name: string;
  step: AtlasOutputStep; // emitted when this step completes
  completed: number; // completed jobs in the batch
  total: number;
};

async function exportAtlasImages(
  jobs: readonly AtlasOutputJob[],
  projectPath: string,
  onProgress?: (event: AtlasOutputProgress) => void
): Promise<void>;
```

`pixels` alone cannot specify its row stride or dimensions, and sprite margin processing needs the interior sprite rectangles. Font jobs require `marginsApplied: true`. The preview builder expands margins using the placement table before saving the page. Save and Generate consume the same straight RGBA bytes, including RGB beneath zero alpha. A canvas readback may discard those bytes. Submit a copy of the stored buffer and omit sprite rectangles. Sprite jobs that still need margins use `marginsApplied: false` and supply their interior rectangles. Validate `pixels.byteLength === width * height * 4`, positive integer dimensions, bounds and padding of every sprite, a nonempty safe filename stem, and a safe relative `subfolder` before starting workers. Reject duplicate `(assetId, subfolder, name)` destinations within a batch. Keep the current two-pixel atlas padding contract. A page without sprites skips color-margin processing. A failure identifies the `assetId`, `name`, and step; the batch rejects and stops its remaining work.

The destination for a job is `projectPath/src/assets/<assetId padded to five digits>/<subfolder>/<name>.{png,dxt5,etc2}`. For example, `{ assetId: 42, name: 'atlas' }` writes into asset `00042`, while `{ assetId: 42, subfolder: 'generated', name: 'font-1' }` writes the side atlas in its generated folder. Validate `projectPath` against the opened project and resolve the destination through the project storage layer, rather than trusting a path assembled in the renderer. The worker writes optional compressed preview PNGs beside the main variants when requested.

Transfer each pixel buffer to a worker when its job starts. Callers that still need the source pixels must copy them before submission. The worker owns its buffer, encoded output, and file writes for the whole page. No RGBA or encoded file buffers return to the caller.

## Per-page work and worker pool

1. Accept a complete atlas page as straight-alpha RGBA. Packing and sprite placement are already finished.
2. Skip this step and its progress event for completed pages. For unfinished sprite pages expand color into transparent padding using `texture-atlas-clusterizer`, then retain one straight-alpha RGBA buffer as the common source for all outputs.
3. Encode a PNG from that buffer with straight alpha.
4. Encode DXT5 and ETC2 from the same pixel content, applying the chosen alpha policy below.
5. Write the three variants under the job's `assetId`, `subfolder`, and `name`; report `complete` only after the writes succeed.

Create a bounded pool of Node workers in the Electron main process so each worker can use the project storage APIs and write files without sending encoded buffers back through the renderer. Assign one atlas page to one worker. Reuse loaded WASM modules across jobs handled by the same worker. Cap concurrent pages by hardware capacity and a memory budget: a page may hold the source RGBA, a transformed RGBA copy, PNG data, compressor scratch memory, and encoded outputs at once. Avoid creating another unconstrained worker pool inside each atlas worker; expose worker-callable compressor and color-margin kernels or coordinate a single shared concurrency limit. Dispose workers after the batch or expose a reusable pool with an explicit `terminate()` method for repeated exports.

Progress events are tagged by `assetId` and `name`, since one bitmap font asset can have several atlas pages. Emit a step only after its output is ready or, for `complete`, after its files are stored. The sprite editor can map these steps to its existing localized progress display, and the bitmap font exporter can map them to its page progress. The caller still supplies sprite quad metadata and bitmap font `.mbf` binaries. Preserve the existing font version check and atomic replacement of its `generated` directory by staging atlas files alongside those binaries before commit; a failed page must leave the previous generation intact. Sprite atlas metadata updates likewise remain coordinated through project storage.

## Alpha contract

The font exporter reads stored straight-alpha RGBA and the sprite exporter reads canvas pixels. Both pass straight-alpha RGBA to `texture-compressor`. Its adapter explicitly requires straight-alpha input. PNG also stores straight alpha. Therefore the first shared implementation must preserve straight-alpha input for PNG, DXT5, and ETC2, with identical dimensions and quad coordinates across formats. Color margins may populate RGB where alpha is zero; they must not change the sprite's visible alpha.

The desired premultiplied GPU contract needs a deliberate second stage: after color margins, retain straight RGBA for PNG, create a separate premultiplied RGBA buffer for DXT5/ETC2, update the compressor input contract to accept that buffer, and make the game renderer premultiply the PNG fallback on upload. Enable that mode only after comparing decoded compressed samples and PNG rendering for translucent image glyphs, soft text edges, and sprite borders. Do not silently premultiply the current compressor's input: it is specified to receive straight alpha. Record the selected alpha mode with the exported asset or runtime contract so all three variants blend consistently.

## Migration order

1. Add the package API and per-page worker, using the current straight-alpha contract and existing encoder kernels. Verify byte dimensions, interior sprite coordinates, alpha, failure cleanup, and progress for multiple pages.
2. Replace the texture encoding and atlas image saving stages in `AtlasPreviewBuilder` and `generateRuntimeFont`. Callers provide each page's `assetId`, optional `subfolder`, and `name`; the package stores all atlas image variants. Keep packing, placement metadata, and `.mbf` generation with their current owners, while coordinating final storage transactions with the project package.
3. Define and test premultiplied input support in the compressor and renderer, then enable the separate compressed-texture conversion stage.

This package does not change the `MGLY`, `MFNT`, or runtime `.mbf` formats.

## Implementation log

- 2026-12-25 — Step 1. Added the Node pipeline with project-issued staging destinations, full-batch validation, CPU and memory limits, transferable pixels and progress through file completion. Bundled the existing WASM kernels for offline workers. The compressor can process blocks directly without nested workers. Sprite margins retain the source alpha, including scale-fix padding. Six pipeline tests passed, including real worker output and write failure. Pipeline and compressor type checks passed.
- 2026-12-25 — Step 2a. Project storage issues private staging directories, checks the expected font files and version before replacement, and backs up sprite outputs until the layout is saved. Added the per-window export handler and batch queue. All 36 project tests and project type checking passed, including worker-backed multi-page writes and rollback tests.
- 2026-12-25 — Step 2b. Both editors now submit raw pages with metadata through a request-scoped progress bridge. The selected sprite preview reloads from project storage. Electron tracks the open project per window and ships a standalone worker with embedded WASM. Desktop and project type checks, Vite and Rollup builds, 10 focused desktop tests and 37 project tests passed. Electron smoke verified baked and composite output through preload, main and storage. Rebuilding and reopening Test Project 4 assets 00267 and 00270 in a disposable project matched all eight outputs byte for byte. The installed project was read only.
- 2026-12-25 — Step 3a. The compressor now accepts an explicit `alphaMode: 'premultiplied'` for already converted pixels and rejects channels above alpha. Decoded DXT5 and ETC2 fixtures passed for four coverage levels. All eight pipeline tests, compressor and pipeline type checks, desktop type checking and the Electron smoke test passed. The full desktop suite matched the baseline of 204 passes and 27 failures across five failing suites. Two existing React effect lint errors remain in BitmapFontDetails.

### Remaining renderer work

Production PNG, DXT5 and ETC2 use straight alpha. The game renderer is absent from this workspace. Before enabling Step 3b, verify its PNG upload conversion and blend state against compressed textures for translucent image glyphs, soft text edges and sprite borders. Only then enable a separate premultiplied copy for compression and record the runtime alpha contract.

### Package integration

- 2026-12-25 — The PNG encoder transitively uses the font adapter types. The Fontkit declaration now lives with that adapter so pipeline type checking no longer needs the desktop source tree. Pipeline and desktop type checks passed. Bitmap font plan 17.9 now preserves worker ownership of encoded files.
