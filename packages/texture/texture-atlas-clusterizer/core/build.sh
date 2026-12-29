#!/usr/bin/env bash
set -euo pipefail

cargo build --target wasm32-unknown-unknown --release
mkdir -p pkg
cp target/wasm32-unknown-unknown/release/texture_atlas_clusterizer_algo.wasm pkg/
