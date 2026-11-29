#!/usr/bin/env bash
set -euo pipefail

wasm-pack build --target no-modules --out-dir pkg --out-name delaunay_triangulation_algo
