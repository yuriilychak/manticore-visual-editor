#!/usr/bin/env bash
set -euo pipefail

RUSTFLAGS='-C target-feature=+simd128' cargo build --target wasm32-unknown-unknown --release
mkdir -p pkg
cp target/wasm32-unknown-unknown/release/bitmap_font_compositor.wasm pkg/
