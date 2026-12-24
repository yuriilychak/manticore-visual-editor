import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { getMipSizes, selectBitmapFontLevel } from './fixtures/mipLevels.ts';
import {
  calculateRasterOrigins,
  calculateRuntimeGlyphMetrics,
  getFontMipPlan,
  getFontMipSizes,
  measureBaseImages,
  scaleMipMetrics,
  writeRuntimeFontWithRust
} from '../src/compositorWasm.ts';
import { getRuntimeGlyphMetrics, getRuntimeKerning } from './fixtures/runtimeMetrics.ts';
import { getRuntimeKerningWithRust } from '../src/runtimeMetrics.ts';
import { writeRuntimeFont } from './fixtures/runtimeBinary.ts';
import { type RuntimeFont, type RuntimeGlyph, type RuntimeLayer } from '../src/runtimeBinary.ts';
import {
  CompositeGlyphEffect,
  CompositeGlyphLayer,
  type ExportGlyphData,
  type ExportProjectData
} from '../src/type.ts';

// Node does not fetch file: URLs; the browser and Vite use their normal fetch.
globalThis.fetch = (async (input: RequestInfo | URL) => {
  const bytes = await readFile(input instanceof URL ? input : String(input));
  return {
    ok: true,
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  } as Response;
}) as typeof fetch;

for (let base = 4; base <= 255; base++) {
  for (const [min, max] of [
    [1, 255],
    [base, base],
    [9, 100]
  ]) {
    assert.deepEqual(await getFontMipSizes(base, min, max), getMipSizes(base, min, max));
  }
}
for (const baseSize of [4, 7, 24, 64, 73, 128]) {
  const { sizes, selectIndex } = await getFontMipPlan(baseSize, 4, 128);
  const family = {
    version: 1 as const,
    baseSize,
    selection: 'nearest-logarithmic' as const,
    atlas: '',
    levels: sizes.map((size) => ({ size, lineHeight: 0, file: '' }))
  };
  for (let requested = 0; requested <= 160; requested += 0.25) {
    assert.equal(sizes[selectIndex(requested)], selectBitmapFontLevel(family, requested).size);
  }
}
await assert.rejects(getFontMipSizes(24, 1, Infinity), /size range/);

const origins = [
  { kind: 'text' as const, trimLeft: 2, trimTop: -1, fillLeft: 3, fillTop: -4 },
  { kind: 'image' as const, width: 9, height: 13, displayWidth: 12, displayHeight: 10, padding: 2 }
];
assert.deepEqual(await calculateRasterOrigins(origins, false), [
  { x: -1, y: 3 },
  { x: 1, y: 4 }
]);
assert.deepEqual(await calculateRasterOrigins(origins, true), [
  { x: 1, y: -3 },
  { x: -1, y: -4 }
]);
const fractional = [{ kind: 'text' as const, trimLeft: 1.25, trimTop: 2, fillLeft: 2, fillTop: 1.5 }];
assert.deepEqual(await calculateRasterOrigins(fractional, false), [{ x: -0.75, y: 0.5 }]);
await assert.rejects(calculateRasterOrigins(fractional, true), /origins/);

const sourceFont = {
  unitsPerEm: 1000,
  charToGlyphIndex: (letter: string) => letter.codePointAt(0) ?? 0,
  getKerningValue: (first: number, second: number) => (first === 65 && second === 1041 ? -12 : 0)
};

function glyph(letter: string, size: number, options: Partial<ExportGlyphData> = {}): ExportGlyphData {
  return {
    type: 'text',
    letter,
    x: letter === 'Б' ? 24 : 8,
    y: size === 8 ? 4 : 20,
    page: letter === 'Б' ? 1 : 0,
    width: size / 2,
    height: size / 2,
    fontWidth: size * 0.61,
    trimOffsetLeft: -0.25,
    trimOffsetTop: 0.5,
    adjustMetric: { xAdvance: 0.111, xOffset: 0.25, yOffset: -0.125 },
    kerning: letter === 'A' ? { Б: -0.125 } : {},
    ...options
  };
}

function level(size: number): ExportProjectData {
  const image = glyph('★', size, {
    type: 'image',
    width: size,
    height: size,
    fontWidth: size * 0.6,
    trimOffsetLeft: -2,
    groupYOffset: 1.25,
    adjustMetric: { xAdvance: 0.125, xOffset: 1.25, yOffset: -0.375 },
    effects: new Map([
      [
        CompositeGlyphEffect.Shadow,
        [
          new CompositeGlyphLayer({
            sprite: 0,
            x: 40,
            y: size === 8 ? 4 : 20,
            width: size + 2,
            height: size + 2,
            xOffset: -1.25,
            yOffset: 1.5
          })
        ]
      ],
      [
        CompositeGlyphEffect.Image,
        [
          new CompositeGlyphLayer({
            sprite: 0,
            x: 60,
            y: size === 8 ? 4 : 20,
            width: size,
            height: size,
            xOffset: 0.25,
            yOffset: -0.5
          })
        ]
      ]
    ])
  });
  return {
    name: 'Parity',
    outputFont: { size, lineHeight: size + 2 },
    layout: { page: 0, padding: 2, spacing: 1 },
    globalAdjustMetric: { xAdvance: 0.111, xOffset: 0.125, yOffset: -0.125 },
    glyphList: [
      glyph('A', size),
      image,
      glyph(' ', size, { width: 0, height: 0, trimOffsetLeft: 20, trimOffsetTop: 20 }),
      glyph('Б', size, { groupYOffset: -0.25 })
    ],
    style: { font: { opentype: sourceFont, size, variationSettings: {} } },
    glyphFonts: [{ text: 'AБ', size, opentype: sourceFont }]
  } as unknown as ExportProjectData;
}

const baseMetrics = level(16);
baseMetrics.style.font.top = -0.25;
baseMetrics.style.font.alphabetic = 13;
const scaled = await scaleMipMetrics(
  baseMetrics,
  8,
  new Map([
    ['★', { width: 9, height: 8, trimOffsetLeft: -3, trimOffsetTop: 2, source: { scale: 1, padding: 2 } }],
    ['?', { width: 9, height: 8, trimOffsetLeft: -3, trimOffsetTop: 2 }]
  ])
);
const baseImages = await measureBaseImages(new Map([
  [9, { width: 9, height: 8, trimOffsetLeft: -3, trimOffsetTop: 2, source: { scale: 0.5, padding: 2 } }],
  [2, { width: 4, height: 6, trimOffsetLeft: 2, trimOffsetTop: -1, source: { scale: 1.5, padding: 0 } }]
]));
assert.deepEqual(baseImages.get(9), scaled.dimensions.get('★'));
assert.deepEqual(baseImages.get(2), { width: 4, height: 6, trimOffsetLeft: 3, trimOffsetTop: -1 });
assert.deepEqual(scaled.dimensions.get('★'), { width: 9, height: 8, trimOffsetLeft: 1, trimOffsetTop: 3 });
assert.deepEqual(scaled.dimensions.get('?'), { width: 5, height: 4, trimOffsetLeft: -1.5, trimOffsetTop: 1 });
assert.equal(scaled.outputFont.lineHeight, 9);
assert.equal(scaled.glyphFonts?.[0].size, 8);
assert.equal(scaled.style.font.top, -0.12);
assert.equal(scaled.style.font.alphabetic, 6.5);
assert.equal(scaled.glyphList[0].kerning.Б, -0.06);
assert.equal(scaled.glyphList[1].adjustMetric.xOffset, 0.63);
assert.equal(scaled.glyphList[3].groupYOffset, -0.12);

const levels = [level(8), level(16)];
const records = levels.flatMap((current) =>
  current.glyphList.map((currentGlyph) => ({ level: current, glyph: currentGlyph }))
);
const previousMetrics = records.map(({ level: current, glyph: currentGlyph }) =>
  getRuntimeGlyphMetrics(current, currentGlyph)
);
const rustMetrics = await calculateRuntimeGlyphMetrics(records);
assert.deepEqual(rustMetrics, previousMetrics);

const previousKerning = getRuntimeKerning(levels[1]);
const rustKerning = await getRuntimeKerningWithRust(levels[1]);
assert.deepEqual(rustKerning, previousKerning);
assert.deepEqual(rustKerning.get('A'.codePointAt(0)!), [{ target: 'Б'.codePointAt(0)!, amount: -0.31 }]);

const kinds = {
  [CompositeGlyphEffect.Fill]: 'fill',
  [CompositeGlyphEffect.Stroke]: 'outline',
  [CompositeGlyphEffect.Shadow]: 'shadow',
  [CompositeGlyphEffect.InnerShadow]: 'innerShadow',
  [CompositeGlyphEffect.Image]: 'image'
} as const;

function runtimeGlyphs(metrics: typeof previousMetrics, kerning: typeof previousKerning): RuntimeGlyph[] {
  return levels[0].glyphList.map((first, index) => ({
    codePoint: first.letter.codePointAt(0)!,
    binaryId: first.page,
    levels: levels.map((current, levelIndex) => {
      const currentGlyph = current.glyphList[index];
      const { advance, xOffset, yOffset } = metrics[levelIndex * levels[0].glyphList.length + index];
      const layers: RuntimeLayer[] = currentGlyph.effects
        ? Array.from(currentGlyph.effects, ([effect, effectLayers]) =>
            effectLayers.map((layer) => ({
              kind: kinds[effect],
              x: layer.x,
              y: layer.y,
              width: layer.width,
              height: layer.height,
              xOffset: xOffset + layer.xOffset,
              yOffset: yOffset + layer.yOffset
            }))
          ).flat()
        : currentGlyph.width && currentGlyph.height
          ? [
              {
                kind: 'fill',
                x: currentGlyph.x + current.layout.padding,
                y: currentGlyph.y + current.layout.padding,
                width: currentGlyph.width,
                height: currentGlyph.height,
                xOffset,
                yOffset
              }
            ]
          : [];
      return {
        advance,
        xOffset: 0,
        yOffset: 0,
        layers: layers.map((layer) => ({
          ...layer,
          x: layer.x - 1,
          y: layer.y - 1,
          width: layer.width + 2,
          height: layer.height + 2
        }))
      };
    }),
    kerning: kerning.get(first.letter.codePointAt(0)!) ?? []
  }));
}

for (const composit of [false, true]) {
  const font: Omit<RuntimeFont, 'glyphs'> = {
    name: 'Parity',
    composit,
    baseSize: 16,
    minSize: 8,
    maxSize: 16,
    lineHeights: [10, 18],
    sideBinaryIds: [1]
  };
  const previous = writeRuntimeFont({ ...font, glyphs: runtimeGlyphs(previousMetrics, previousKerning) });
  const migrated = writeRuntimeFont({ ...font, glyphs: runtimeGlyphs(rustMetrics, rustKerning) });
  const rustWritten = await writeRuntimeFontWithRust({ ...font, glyphs: runtimeGlyphs(rustMetrics, rustKerning) });
  const atlasGlyphs = runtimeGlyphs(rustMetrics, rustKerning);
  for (const glyph of atlasGlyphs) {
    for (const level of glyph.levels) {
      level.xOffset = 0.25;
      level.yOffset = -0.5;
      for (const layer of level.layers) {
        layer.x += composit ? 1 : -1;
        layer.y += composit ? 1 : -1;
        layer.width -= 2;
        layer.height -= 2;
        layer.xOffset -= level.xOffset;
        layer.yOffset -= level.yOffset;
      }
    }
  }
  await assert.rejects(
    writeRuntimeFontWithRust({ ...font, glyphs: atlasGlyphs, sideBinaryIds: [1, 1] }, [2, 2]),
    /Rust runtime font writer rejected/
  );
  const fromAtlas = await writeRuntimeFontWithRust({ ...font, glyphs: atlasGlyphs }, [2, 2]);
  assert.deepEqual(fromAtlas.main, previous.main, 'Atlas main .mbf differs');
  assert.deepEqual(fromAtlas.sides, previous.sides, 'Atlas side .mbf differs');
  assert.deepEqual(migrated.main, previous.main, `Main .mbf differs (composit=${composit})`);
  assert.deepEqual(migrated.sides, previous.sides, `Side .mbf differs (composit=${composit})`);
  assert.deepEqual(rustWritten.main, previous.main, `Rust main .mbf differs (composit=${composit})`);
  assert.deepEqual(rustWritten.sides, previous.sides, `Rust side .mbf differs (composit=${composit})`);
  assert.equal(new TextDecoder().decode(migrated.main.subarray(0, 4)), 'MBF1');
  assert.deepEqual(
    migrated.sides.map(({ id }) => id),
    [1]
  );
  assert.ok(migrated.sides[0].data.length > 6);
}

console.log('Runtime main and side .mbf parity passed for baked and composite fonts.');
