import { expect, test } from '@jest/globals';

import { type AtlasMetadata, decodeAtlasMetadata, encodeAtlasMetadata, type RuntimeSprite } from '../metadata';

const quad = (id: number) => ({
  kind: 'quad' as const,
  id,
  x: 2,
  y: 2,
  width: 10,
  height: 8,
  rotation: 0,
  border: false
});
function sample(): AtlasMetadata {
  return {
    size: 128,
    sprites: [quad(7), quad(8), quad(9)],
    characters: [
      {
        name: 'Hero',
        key: 1,
        width: 32,
        height: 48,
        skins: [
          {
            key: 2,
            name: 'Default',
            clips: [
              {
                key: 3,
                name: 'Run',
                fps: 12,
                frames: [7, 8, 9].map((spriteId, i) => ({ spriteId, x: 2, y: i === 1 ? 6 : 7 }))
              }
            ]
          }
        ]
      }
    ]
  };
}

test('preserves unsigned 32-bit image IDs and animation references', () => {
  const data = sample();
  const ids = [65535, 65536, 0xffffffff];
  data.sprites = ids.map(quad);
  data.characters[0].skins[0].clips[0].frames = ids.map((spriteId) => ({ spriteId, x: 0, y: 0 }));
  expect(decodeAtlasMetadata(encodeAtlasMetadata(data))).toEqual(data);
  data.sprites.push(quad(0x100000000));
  expect(() => encodeAtlasMetadata(data)).toThrow();
});

test('matches the v1 header and exact animation example', () => {
  const data = sample();
  const bytes = encodeAtlasMetadata(data);
  expect(Array.from(bytes.slice(0, 6))).toEqual([77, 84, 65, 1, 10, 3]);
  expect(Buffer.from(bytes.slice(27)).toString('hex')).toBe(
    '0101486572ef2030010244656661756cf401035275ee0b03002400040e0102'
  );
  expect(decodeAtlasMetadata(bytes)).toEqual(data);
  for (let i = 0; i < bytes.length; i++) expect(() => decodeAtlasMetadata(bytes.slice(0, i))).toThrow();
  expect(() => decodeAtlasMetadata(Uint8Array.of(...bytes, 0))).toThrow();
});
test.each([32, 64, 128, 256, 512, 1024, 2048, 4096])('round trips %i px with named and internal quads', (size) => {
  const sprites = [0, 90, 180, 270].map((rotation, i) => ({
    ...quad([0, 127, 128, 65535][i]),
    rotation,
    border: !!(i % 2),
    slice9: { left: 5, right: 5, top: 3, bottom: 0 },
    name: i ? 'x'.repeat(i === 3 ? 32 : i) : undefined
  }));
  const meta = { size, sprites, characters: [] };
  expect(decodeAtlasMetadata(encodeAtlasMetadata(meta))).toEqual(meta);
});
test.each([3, 32, 33, 256])('vertex count %i selects triangle width for polygons and meshes', (n) => {
  const piece = {
    x: 2,
    y: 2,
    rotation: 270,
    mesh: false,
    offsetX: 0,
    offsetY: 0,
    points: Array.from({ length: n }, (_, i) => [i, i === 0 ? 0 : 1]).flat(),
    indices: [0, 1, n - 1]
  };
  const sprite: RuntimeSprite = {
    kind: 'pieces',
    id: 5,
    name: 'Body',
    boxX: -128,
    boxY: 127,
    width: 4096,
    height: 1,
    pieces: [piece, { ...piece, offsetX: 512, mesh: true }]
  };
  const meta = { size: 4096, sprites: [sprite], characters: [] };
  const bytes = encodeAtlasMetadata(meta);
  expect(decodeAtlasMetadata(bytes)).toEqual(meta);
  expect(Array.from(bytes.slice(n > 32 ? -3 : -2))).toEqual(n > 32 ? [0, 1, n - 1] : [32 + n - 1, 0]);
});
test('reordered references, sparse exceptions, signed deltas and 256 FPS survive decoding', () => {
  const data = sample(),
    clip = data.characters[0].skins[0].clips[0];
  clip.frames = Array.from({ length: 256 }, (_, i) => ({
    spriteId: [9, 7, 8, 9][i % 4],
    x: i === 132 ? -9999 : 1,
    y: i - 150
  }));
  clip.fps = 256;
  expect(decodeAtlasMetadata(encodeAtlasMetadata(data))).toEqual(data);
  data.sprites = [quad(7)];
  clip.frames = Array.from({ length: 65535 }, () => ({ spriteId: 7, x: 0, y: 0 }));
  const bytes = encodeAtlasMetadata(data);
  expect(bytes.length).toBeLessThan(50);
  expect(decodeAtlasMetadata(bytes).characters[0].skins[0].clips[0].frames).toHaveLength(65535);
  clip.frames.push(clip.frames[0]);
  expect(() => encodeAtlasMetadata(data)).toThrow();
});
test('validates page size, shared keys, names, slice bounds and fps', () => {
  for (const size of [16, 33, 8192]) expect(() => encodeAtlasMetadata({ ...sample(), size })).toThrow();
  for (const name of ['', 'é', 'x'.repeat(33)])
    expect(() => encodeAtlasMetadata({ ...sample(), sprites: [{ ...quad(7), name }] })).toThrow();
  const data = sample(),
    clip = data.characters[0].skins[0].clips[0];
  clip.key = 1;
  expect(() => encodeAtlasMetadata(data)).toThrow(/Duplicate/);
  clip.key = 3;
  clip.fps = 257;
  expect(() => encodeAtlasMetadata(data)).toThrow();
  expect(() =>
    encodeAtlasMetadata({ ...data, sprites: [{ ...quad(7), slice9: { left: 6, right: 5, top: 0, bottom: 0 } }] })
  ).toThrow(/Slice9/);
});
