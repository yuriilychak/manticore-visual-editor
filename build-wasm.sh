#!/usr/bin/env bash
set -euo pipefail

root=$(cd "$(dirname "$0")" && pwd)
filename="${npm_package_name:?Run through npm}.wasm"
output="$root/wasm/$filename"

# npm only packs files inside the workspace. Stage the binary for the duration of npm pack.
case "$1" in
    prepack) mkdir -p pkg; cp "$output" "pkg/$filename"; exit ;;
    postpack) rm -f "pkg/$filename"; exit ;;
    clean) rm -f "$output"; rm -rf target; exit ;;
esac

# npm runs this in the core workspace. Keep the binding name independent of the published filename.
mode=${1:?Expected cargo, no-modules or web}
name=${2:?Expected a crate or wasm-pack output name}
shift 2

profile=release
for option in "$@"; do
    case "$option" in
        --simd) export RUSTFLAGS="${RUSTFLAGS:+$RUSTFLAGS }-C target-feature=+simd128" ;;
        --dev) profile=dev ;;
        *) echo "Unknown option: $option" >&2; exit 2 ;;
    esac
done

# Shared Cargo workspace members keep renderer artifacts and release settings
# separate from the native binary and from each other.
case "$npm_package_name" in
    image-polygonizer-algo|texture-atlas-clusterizer-algo)
        export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$PWD/target}"
        export CARGO_PROFILE_RELEASE_LTO=true CARGO_PROFILE_RELEASE_PANIC=abort
        export CARGO_PROFILE_RELEASE_OPT_LEVEL=z CARGO_PROFILE_RELEASE_CODEGEN_UNITS=1
        export CARGO_PROFILE_RELEASE_STRIP=debuginfo
        ;;
esac

case "$mode" in
    cargo)
        target=wasm32-unknown-unknown
        cargo build --target "$target" --profile "$profile"
        # Cargo places dev profile artifacts in debug/.
        binary="${CARGO_TARGET_DIR:-target}/$target/${profile/dev/debug}/$name.wasm"
        ;;
    no-modules|web)
        # Stage wasm-pack's JS, declarations and package metadata outside the published directory.
        build_dir=$(mktemp -d)
        trap 'rm -rf "$build_dir"' EXIT
        wasm-pack build "--$profile" --target "$mode" --out-dir "$build_dir" --out-name "$name"
        binary="$build_dir/${name}_bg.wasm"
        ;;
    *) echo "Unknown WASM build mode: $mode" >&2; exit 2 ;;
esac

mkdir -p "$root/wasm"
cp "$binary" "$output"
