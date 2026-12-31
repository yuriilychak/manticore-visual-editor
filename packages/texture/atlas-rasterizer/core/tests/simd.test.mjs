import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

function build(feature) {
  const target = 'wasm32-unknown-unknown';
  execFileSync('cargo', ['build', '--release', '--target', target], {
    env: { ...process.env, RUSTFLAGS: '-C target-feature=' + feature }
  });
  const file = join(process.env.CARGO_TARGET_DIR ?? 'target', target, 'release', 'atlas_rasterizer.wasm');
  return new WebAssembly.Instance(new WebAssembly.Module(readFileSync(file))).exports;
}

function render(wasm, width, height, angle, points) {
  assert.equal(wasm.start(32), 1);
  assert.equal(wasm.prepare(width, height, points.length / 2), 1);
  // Simulate other pieces occupying transparent lanes, including within a tile.
  new Uint8Array(wasm.memory.buffer, wasm.pixels(), 4096).fill(87);
  const src = new Uint8Array(wasm.memory.buffer, wasm.source(), width * height * 4);
  for (let i = 0; i < src.length; i++) src[i] = (i * 71 + (i >> 2)) & 255;
  for (let i = 3; i < src.length; i += 28) src[i] = 0;
  new Uint16Array(wasm.memory.buffer, wasm.points(), points.length).set(points);
  assert.equal(wasm.draw(3, 7, angle), 1);
  return new Uint8Array(wasm.memory.buffer, wasm.pixels(), 4096);
}

test('SIMD and scalar WASM agree on tiles, tails, transparency and edge coverage', () => {
  const scalar = build('-simd128');
  const simd = build('+simd128');
  for (const wasm of [scalar, simd]) {
    assert.equal(wasm.start(65536 + 32), 0);
    assert.equal(wasm.start(4096), 1);
    assert.equal(wasm.prepare(4096, 1, 256), 1);
    assert.equal(wasm.prepare(65537, 1, 0), 0);
    assert.equal(wasm.prepare(1, 1, 65536), 0);
    assert.equal(wasm.prepare(4096, 1, 0), 1);
    assert.equal(wasm.unpack(65536, 0, 4096, 1, 0), 0);
    assert.equal(wasm.draw(65536, 0, 0), 0);
    new Uint8Array(wasm.memory.buffer, wasm.source(), 4096 * 4).fill(255);
    assert.equal(wasm.draw(0, 4095, 0), 1);
    assert.equal(new Uint8Array(wasm.memory.buffer)[wasm.pixels() + 4096 ** 2 * 4 - 1], 255);
  }
  for (const flags of [0, 1, 2, 3, 4, 5]) {
    for (const width of [3, 4, 5, 6, 7, 8]) {
      const unpack = (wasm) => {
        assert.equal(wasm.start(32), 1);
        assert.equal(wasm.prepare(width + 2, 6, 0), 1);
        const bytes = new Uint8Array(wasm.memory.buffer, wasm.source(), (width + 2) * 6 * 4);
        for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 59) & 255;
        assert.equal(wasm.unpack(1, 1, width, 4, flags), 1);
        return bytes;
      };
      assert.deepEqual(unpack(simd), unpack(scalar));
    }
  }
  for (const angle of [0, 90, 180, 270]) {
    for (const w of [3, 4, 9, 18, 23]) {
      for (const h of [3, 4, 9, 18, 23]) {
        for (const points of [
          [],
          [0, 0, w, 0, w, 2, 2, 2, 2, h, 0, h],
          [0, 1, w, 0, w - 1, h, 1, h - 1],
          [0, 0, w, h, 0, h, w, 0]
        ]) {
          assert.deepEqual(render(simd, w, h, angle, points), render(scalar, w, h, angle, points));
        }
      }
    }
  }
});
