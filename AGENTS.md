# Agent guide

This file applies to the whole repository. Read `README.md` for setup and `CONTRIBUTING.md` for code style and test conventions before changing code. Follow any more specific `AGENTS.md` in a subdirectory if one is added later.

## Project map

- `apps/desktop`: Electron main and preload processes, Vite/React renderer, and desktop tests.
- `packages/project`: project data, asset import, and the asset worker.
- `packages/texture`: texture pipeline. `adapter` packages expose TypeScript/browser APIs; `core` packages contain Rust/WASM algorithms. `atlas-packer` coordinates packing.
- `packages/bitmap-fonts`: bitmap font support packages. The editor UI is in `apps/desktop/src/renderer/components/app-container/renderer/working-screen/detail-section/bitmap-font-details/edit-bitmap-font-dialog/edit-content`.
- `lib/`, package `dist/` directories, and `apps/desktop/dist/` are build outputs. Do not hand-edit generated bundles or WASM artifacts.

## Working in this repo

1. Check `git status --short` before editing. Preserve unrelated worktree changes; do not revert, overwrite, or reformat them.
2. Find the owning workspace and read nearby code and tests before making a change. Keep edits scoped to the task and use existing public APIs and patterns.
3. Follow `CONTRIBUTING.md`, including import order, React component structure, and test placement. Add or update tests when behavior changes, using the test runner of the affected workspace.
4. Run the smallest relevant checks first, then broader checks when the change crosses workspaces. Report what ran and any failures, including failures that predate your change.

## Commands

Use npm from the repository root. The lockfile is `package-lock.json`; Node.js 20.19+ or 22.12+ is required.

| Task | Command |
| --- | --- |
| Desktop development | `npm run dev` |
| All workspace type checks and other `check` scripts | `npm run check` |
| All workspace lint scripts | `npm run lint` |
| All workspace tests | `npm run test` |
| Build workspaces in dependency order | `npm run build` |
| Check formatting without editing files | `npm run format:check` |

For a focused check, use `npm run <script> --workspace <package-name>` when that package defines the script. Examples: `npm run test --workspace @manticore/desktop` and `npm run check --workspace @manticore/project`. Check the package's `package.json` first: scripts vary across workspaces. `npm run format` writes across the repository, so use targeted formatting for scoped changes.

Desktop `dev` and `build` prepare the project worker and mesh WASM packages. Texture core packages may require Rust, the `wasm32-unknown-unknown` target, or `wasm-pack`; inspect the package's build script before rebuilding generated artifacts.

## Completion

Summarize changed files, behavior, and checks. Call out any unverified area or relevant pre-existing failure. Do not commit or publish unless the user asks.
