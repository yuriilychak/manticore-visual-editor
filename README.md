# Manticore Visual Editor

Desktop asset editor for the Manticore 2.0 engine. It organizes project content, prepares texture atlases and spritesheets, and generates runtime bitmap fonts.

## What the editor does

- Create and open folder-based projects; organize assets into folders, bundles, and texture atlases.
- Import image and font files, inspect image metadata, and edit image polygons and meshes.
- Pack sprites into texture atlases with Rust and generate runtime WebP textures and PNG previews.
- Configure spritesheet characters, skins, animations, and frames for an atlas.
- Design bitmap fonts from imported font sources and generate runtime font and atlas files.

## Requirements

- Node.js 20.19+ or 22.12+ and npm (the repository uses npm workspaces and `package-lock.json`).
- Rust with the `wasm32-unknown-unknown` target and `wasm-pack` for builds that compile texture and mesh algorithms to WebAssembly.
- A C compiler and build tools for native libwebp.
- Linux x64 for the configured AppImage packaging target.

## Get started

From the repository root:

```bash
npm ci
npm run dev
```

`npm run dev` builds the native Rust tool and prepares the project asset worker and mesh WASM modules, then starts Vite for the React renderer, a worker build watcher, a Rollup watcher for Electron's main and preload processes, and Electron. The renderer has hot reload; Electron restarts when the main process changes. The development window opens DevTools.

In the app, choose **New Project** to create a project folder or **Open Project** to open an existing one. Import images or fonts into the project, then add an atlas or bitmap font inside a bundle to prepare output assets.

The desktop app requires `manticore-tools` for image import, automatic polygon preparation, sprite packing, rasterization, color margins and page encoding for sprites and bitmap fonts. The renderer handles interactive editing, font composition and decoding sources unsupported by the native decoder. See the [native pipeline](native/README.md) for threading, cancellation, packaging and benchmarks.

## Project data

Projects are directories on disk. A new project starts with `src/config.json`, which stores its name and content tree, plus a default bundle. Imported and generated assets live under `src/assets/` in numbered directories. Sprite atlas generation writes a premultiplied runtime `atlas.webp` (upload raw RGBA without a second premultiplication), a straight-alpha editor `atlas.preview.png`, `quad.json`, and one [runtime metadata file](packages/texture/ATLAS_METADATA_PROPOSAL.md) named `atlas.mta`. Bitmap font generation writes a runtime `.mbf`, a premultiplied `.webp` and a lossless straight-alpha `.preview.png` per page. Keep the project directory together when moving or backing it up.

Regenerate sprite atlases and bitmap fonts to create WebP textures. The editor can display older atlases and marks them outdated. Successful regeneration removes obsolete runtime PNG, ETC2 and DXT5 files. For bundle preparation, [compress runtime textures separately](packages/texture/README.md#compress-a-runtime-page). Every sprite keeps its image ID. To expose a name for game code, turn off **Internal** in image details and click **Apply** before generating. Public names must be unique within the atlas. Keep all frames of a character on the same atlas.

## Repository layout

| Path | Purpose |
| --- | --- |
| `apps/desktop` | Electron main/preload processes and React renderer |
| `native` | Rust workspace, asset process, packing and compression |
| `packages/project` | Project persistence, asset import, and the asset worker |
| `packages/texture` | Atlas orchestration, page validation and shared renderer algorithms |
| `packages/bitmap-fonts` | Font parsing, rendering, and runtime export support |

Texture packages generally split browser-facing TypeScript code into `adapter/` and CPU-intensive Rust/WASM code into `core/`. The bitmap font editor UI itself lives in the desktop renderer. See [texture package notes](packages/texture/README.md) and [bitmap font notes](packages/bitmap-fonts/README.md) for details.

## Build and checks

Run these from the repository root:

```bash
npm run check         # workspace check scripts, including TypeScript and Rust checks
npm run lint          # workspace lint scripts
npm run test          # workspace test scripts
npm run format:check  # check Prettier formatting
npm run build         # build workspaces in dependency order
```

To run a script for one workspace, use `npm run <script> --workspace <package-name>` if that workspace defines it. For example, `npm run test --workspace @manticore/desktop` runs the desktop Jest suite.

Renderer WASM cores use [build-wasm.sh](build-wasm.sh) from its npm workspace. Run `npm run build --workspace ray-casting-algo` for a release build or `npm run dev --workspace ray-casting-algo` for a debug build. Both write `wasm/<npm-package-name>.wasm` in the repository root. Git ignores this shared directory. When packing a core with npm, the script temporarily stages its binary under `pkg/` inside the workspace. Run `npm run clean --workspace ray-casting-algo` to remove the binary and Cargo build directory.

The build command selects `cargo` for raw WASM or a wasm-pack target (`web` or `no-modules`) for wasm-bindgen. The second argument names the Rust artifact or generated bindings. Add `--simd` for SIMD128.

To package the desktop app on Linux x64:

```bash
npm run dist --workspace @manticore/desktop
```

This writes the AppImage to `apps/desktop/release/`. Build output goes to `apps/desktop/dist/` and package-specific `dist/` or WASM output directories.

For code conventions and test placement, see [CONTRIBUTING.md](CONTRIBUTING.md). For Codex and other coding agents, see [AGENTS.md](AGENTS.md).

## License

The project uses the [MIT license](LICENSE).

Leo’s [snowb-bmf](https://github.com/SilenceLeo/snowb-bmf) was the starting point for Manticore’s bitmap font editor.
