# Texture atlas clusterizer

Run `npm run build --workspace texture-atlas-clusterizer` from the repository root. The adapter delegates to the Rust core, which generates `wasm/texture-atlas-clusterizer-algo.wasm`. Git ignores this build output.

The browser adapter, atlas output worker, and bitmap font live export test use the same binary. The adapter provides its own raw WASM bindings, so the core builds directly with Cargo.
