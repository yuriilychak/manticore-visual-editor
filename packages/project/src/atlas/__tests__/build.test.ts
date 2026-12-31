import { expect, test } from '@jest/globals';

import { AssetType } from '../../asset-type';
import { createQuadPolygonSettings } from '../../image-polygon-settings';
import { buildCharacters, buildSprite } from '../build';

const box = { x: 4, y: 6, width: 12, height: 10 };
const settings = () =>
  createQuadPolygonSettings(
    { crop: box, alphaThreshold: 1, maxPointCount: 32, minimalDistance: 2, polygonsApplied: false },
    { format: 'png', width: 32, height: 32 }
  );
const placement = { id: 7, x: 40, y: 8, rotated: true };
test('rotation fix includes one transparent pixel, scale fix only affects pixels', () => {
  const s = settings();
  const generate = () => buildSprite(7, undefined, s, box, [placement]);
  const plain = generate();
  s.colorMargin = true;
  expect(generate()).toEqual(plain);
  s.colorMargin = false;
  s.transparentPadding = true;
  expect(generate()).toMatchObject({ kind: 'quad', x: 39, y: 7, width: 12, height: 10, rotation: 90, border: true });
  s.meshesEnabled = true;
  s.polygons[0].meshPoints = Uint16Array.of(10, 11);
  s.polygons[0].meshTriangles = Uint8Array.of(0, 1, 4, 1, 2, 4, 2, 3, 4, 3, 0, 4);
  expect(generate()).toMatchObject({
    kind: 'pieces',
    boxX: 1,
    boxY: 1,
    pieces: [{ x: 39, y: 7, mesh: true, points: [0, 0, 14, 0, 14, 12, 0, 12, 7, 6] }]
  });
});
test('reassembles out-of-order placements relative to their union, separately from the alpha box', () => {
  const s = settings();
  s.polygonsApplied = true;
  s.polygons = [0, 1].map((i) => ({
    ...s.polygons[0],
    points: Uint16Array.of(3 + i * 20, 7, 6 + i * 20, 7, 3 + i * 20, 10),
    triangles: Uint8Array.of(0, 1, 2)
  }));
  const items = [1, 0].map((i) => ({ ...placement, polygonIndex: i, localX: i * 20 - 1, localY: 1, x: 10 + i * 10 }));
  expect(buildSprite(7, 'Body', s, box, items)).toMatchObject({
    boxX: 1,
    boxY: -1,
    pieces: [
      { offsetX: 0, x: 10 },
      { offsetX: 20, x: 20 }
    ]
  });
  expect(() => buildSprite(7, 'Body', s, { ...box, x: 131 }, items)).toThrow(/offset/);
});
test('assigns stable atlas-local keys and rejects split characters and missing references', () => {
  const atlas = {
    id: 42,
    name: 'sheet',
    parentId: 2,
    version: 0,
    type: AssetType.TextureAtlas as const,
    spritesheetKeys: { 501: 3 }
  };
  const owners = new Map([
    [7, 42],
    [8, 42]
  ]);
  const anim = {
    id: 501,
    offsetX: -2,
    offsetY: 1,
    frames: [7, 8].map((spriteId) => ({ spriteId, id: 1000 + spriteId, offsetX: 0, offsetY: 1 })),
    fps: 12
  };
  const sheets = {
    characters: { Hero: { id: 500, height: 20, width: 12, skins: { Red: { id: 502, animations: { Run: anim } } } } }
  };
  const generate = () =>
    buildCharacters(
      atlas,
      owners,
      sheets,
      new Map([
        [7, box],
        [8, { ...box, y: 9 }]
      ])
    );
  expect(generate().keys).toEqual({ 500: 1, 501: 3, 502: 2 });
  expect(generate().characters[0].skins[0].clips[0].frames).toEqual([
    { spriteId: 7, x: 2, y: 8 },
    { spriteId: 8, x: 2, y: 11 }
  ]);
  owners.set(8, 43);
  expect(generate).toThrow(/spans atlases/);
  owners.delete(8);
  expect(generate).toThrow(/missing/);
});

test('each atlas has its own 255 keys shared by all three levels', () => {
  const frames = [{ id: 900, spriteId: 7, offsetX: 0, offsetY: 0 }];
  const animations = Object.fromEntries(
    Array.from({ length: 253 }, (_, i) => ['Run' + i, { id: i + 1000, offsetX: 0, offsetY: 0, frames, fps: 1 }])
  );
  const sheets = { characters: { Hero: { id: 400, height: 20, width: 12, skins: { Red: { id: 402, animations } } } } };
  const generate = (id: number) =>
    buildCharacters(
      { id, name: 'Actors', parentId: 2, type: AssetType.TextureAtlas, version: 0 },
      new Map([[7, id]]),
      sheets,
      new Map([[7, box]])
    );
  const a = generate(42);
  expect(new Set(Object.values(a.keys)).size).toBe(255);
  expect(generate(43).keys).toEqual(a.keys);
  animations.Extra = { ...animations.Run0, id: 2000 };
  expect(() => generate(42)).toThrow(/255 combined/);
});
