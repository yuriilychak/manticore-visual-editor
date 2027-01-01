import assert from 'node:assert/strict';
import test from 'node:test';

import { projectCodec } from '../codec';

test('project file preserves metadata and raw binary assets', () => {
  const id = 1796226084421;
  const source = {
    id,
    name: 'Test',
    text: 'A',
    glyphs: { A: { letter: 'A', kerning: { V: -2 } } },
    glyphImages: [{ letter: '★', buffer: new Uint8Array([0, 1, 128, 255]) }],
    style: {
      font: { fonts: [{ font: new Uint8Array([4, 5, 6]) }] },
      fill: { patternTexture: { buffer: new Uint8Array([7, 8]).buffer } }
    }
  };
  const data = projectCodec.encode(source);
  const buffer = data.slice().buffer;
  const restored = projectCodec.decode(buffer);

  assert.deepEqual(projectCodec.isBitmapFontProjectFile(buffer), true);
  assert.deepEqual(projectCodec.getVersion(buffer), 3);
  assert.deepEqual(restored.id, id);
  assert.deepEqual(restored.name, 'Test');
  assert.deepEqual(restored.glyphs?.A.kerning?.V, -2);
  assert.deepEqual(restored.glyphImages?.[0].buffer, source.glyphImages[0].buffer);
  assert.deepEqual(restored.style?.font?.fonts?.[0].font, source.style.font.fonts[0].font);
  assert.deepEqual(restored.style?.fill?.patternTexture?.buffer, new Uint8Array([7, 8]));
});

test('project file rejects truncated or unsupported data', () => {
  const data = projectCodec.encode({ id: 1 });
  assert.throws(() => projectCodec.decode(data.slice(0, 8).buffer));
  for (const version of [1, 2, 4]) {
    const unsupported = data.slice();
    unsupported[4] = version;
    assert.deepEqual(projectCodec.isBitmapFontProjectFile(unsupported.buffer), false);
    assert.throws(() => projectCodec.decode(unsupported.buffer), /Unsupported/);
    const metadata = new TextEncoder().encode(JSON.stringify({ extensions: { glyphLayerCache: { version } } }));
    const mixed = new Uint8Array(9 + metadata.length);
    mixed.set(data.slice(0, 5));
    new DataView(mixed.buffer).setUint32(5, metadata.length, true);
    mixed.set(metadata, 9);
    assert.throws(() => projectCodec.decode(mixed.buffer), /Unsupported bitmap font cache/);
  }
  assert.deepEqual(projectCodec.isBitmapFontProjectFile(new TextEncoder().encode('SnowBambooBMF').buffer), false);
});

test('binary references cannot address bytes outside the payload', () => {
  const bytes = projectCodec.encode({ glyphImages: [{ buffer: new Uint8Array([1, 2, 3]) }] });
  assert.throws(() => projectCodec.decode(bytes.slice(0, -1).buffer), /out of bounds/);
});

test('the shared codec preserves the MBFP header and starts each payload at offset zero', () => {
  const project = { glyphImages: [{ buffer: Uint8Array.of(42) }] };
  const metadata = new TextEncoder().encode('{"glyphImages":[{"buffer":{"$binary":[0,1]}}]}');
  const expected = Uint8Array.of(0x4d, 0x42, 0x46, 0x50, 3, metadata.length, 0, 0, 0, ...metadata, 42);
  assert.deepEqual(projectCodec.encode(project), expected);
  projectCodec.encode({ glyphImages: [{ buffer: Uint8Array.of(1, 2, 3) }] });
  assert.deepEqual(projectCodec.encode(project), expected);
});

test('native framing keeps payloads local and snapshots sliced views before awaiting IPC', async () => {
  const pixels = Uint8Array.of(0, 10, 13, 255, 0).subarray(1, 4);
  const project = { name: '★', glyphImages: [{ buffer: pixels }, { buffer: new ArrayBuffer(0) }] };
  const expected = projectCodec.encode(project);
  const prefix = expected.slice(0, -3);
  const pending = projectCodec.save(project, async (operation, [input]) => {
    assert.equal(operation, 'encodeProject');
    assert.equal(new DataView(input.buffer).getUint32(0, true), 3);
    assert.deepEqual(input.subarray(4), prefix.subarray(9));
    return [prefix];
  });
  pixels.fill(0);
  const bytes = await pending;
  assert.deepEqual(bytes, expected);
  const restored = await projectCodec.open(bytes.slice().buffer, async (operation, [input]) => {
    assert.equal(operation, 'decodeProject');
    assert.equal(new DataView(input.buffer).getUint32(0, true), bytes.length);
    assert.deepEqual(input.subarray(4), prefix);
    return [prefix.slice(9)];
  });
  assert.deepEqual(restored, projectCodec.decode(expected.slice().buffer));
});
