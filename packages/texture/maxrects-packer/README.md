# MaxRects Packer

`core/` contains the single-threaded Rust/WASM atlas packer. Atlas coordinates and rectangle dimensions use 12 bits each. Width or height encodes 4096 as zero; zero-size rectangles are invalid. Each result uses a 15-bit input index plus one rotation bit, allowing up to 32,768 rectangles. Input rectangles use 3 bytes each. Results contain an overflow flag, a placement count, and 5 bytes per placed rectangle. Rectangles that do not fit are skipped. Its build produces `wasm/maxrects-packer-algo.wasm`.

`adapter/` contains the TypeScript API, input/output serialization, and a small `WasmWrapper` that owns the WASM instance. The API is asynchronous because the browser loads the WASM binary on first use. It does not create workers; an application may call it from its own worker.

Build `core/` first, then `adapter/`. The desktop dev, build, and test scripts build the WASM core automatically.
