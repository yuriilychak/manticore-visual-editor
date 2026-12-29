import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { createCanvas } from '@napi-rs/canvas';

import {
  createCompositeGlyphFromSettings,
  createGlyphFromSettings,
  createMultiLevelGlyphFromSettings,
  encodeCompositeGlyphBuildRequest,
  encodeGlyphBuildRequest,
  encodeMultiLevelGlyphBuildRequest
} from '../src/glyphBuildRequest';
import { packGlyphPixels, unpackGlyphPixels } from '../src/packedGlyphPixels';
import { CompositeGlyphEffect } from '../src/types';
import { getRuntimeGlyphMetrics, getRuntimeKerning } from './fixtures/runtimeMetrics';
import { getRuntimeKerningWithRust } from '../src/runtimeMetrics';
import type { ExportGlyphData, ExportProjectData } from '../src/types';

// Node does not fetch file: URLs; the browser and Vite use their normal fetch.
globalThis.fetch = (async (input: RequestInfo | URL) => {
  const bytes = await readFile(input instanceof URL ? input : String(input));
  return {
    ok: true,
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  } as Response;
}) as typeof fetch;

const {
  bakeCompositeGlyphs,
  calculateRuntimeGlyphMetrics,
  layoutGlyphPreview,
  createPreviewRenderer,
  joinPreviewLevels,
  applyInnerShadowGlyphPixels,
  applyGlyphChanges,
  buildEditorFontBinary,
  encodeMetricDirectory,
  decodeMetricDirectory,
  encodeKerningDirectory,
  extractSourceKerning,
  extractTextGrid,
  decodeKerningDirectory,
  packCompositePage,
  isValidAtlasDirectory,
  buildGlyphBinary,
  blurGlyphPixels,
  blurCompositeMaskPixels,
  createBasicGlyphBinaries,
  createBasicGlyphBinary,
  getBakedGlyphPreview,
  getTextGlyphBounds,
  getCompositeGlyphFillLayers,
  getCompositeGlyphDrawLayers,
  getCompositeGlyphGradientLayer,
  getCompositeGlyphGradientLayers,
  getCompositeGlyphImageOverlayDescriptor,
  getCompositeGlyphInnerShadowDescriptor,
  getCompositeGlyphLayer,
  getCompositeGlyphOutlineDescriptor,
  getCompositeGlyphPatternDescriptor,
  getCompositeGlyphShadowDescriptor,
  getGlyphPreviewDrawList,
  fillPatternGlyphPixels,
  gradientGlyphPixels,
  innerShadowGlyphPixels,
  isValidGlyphBinary,
  outlineGlyphPixels,
  packBakedGlyphs,
  packBakedGlyphLevels,
  scaleImageRaster,
  setGlyphOutline,
  setGlyphShadow,
  setGlyphInnerShadow,
  setGlyphPatternFill,
  setImageGlyphGradient,
  setImageGlyphGradientEffects,
  setImageGlyphOutlineShadow,
  setImageGlyphOutlineShadowGradient,
  setMipImageGlyphEffects
} = await import('../src/compositorWasm');
// Add one format-0 legacy pair to the small repository font in memory.
// Its first two Lycian letters have glyph IDs 4 and 5.
const lycian = await readFile(new URL('../../../../project/src/import-asset-file-pool/__tests__/fixtures/NotoSansLycian-Regular.ttf', import.meta.url));
const kernTable = Buffer.from('00000001000000140001000100060000000000040005ffe2', 'hex');
const fixture = Buffer.concat([lycian, kernTable]);
const record = fixture.indexOf('DSIG');
assert.ok(record >= 12);
fixture.write('kern', record);
fixture.writeUInt32BE(lycian.length, record + 8);
fixture.writeUInt32BE(kernTable.length, record + 12);
const fontBytes = Uint8Array.from(fixture).buffer;
const sample = '𐊀?𐊁';
assert.deepEqual(await extractSourceKerning(fontBytes, sample, 0, 1), [
  { first: 0x10280, target: 0x10281, amount: -30, unitsPerEm: 1000 }
]);
assert.deepEqual(await extractSourceKerning(fontBytes, sample, 1, 3), []);
assert.equal(await extractSourceKerning(fontBytes, sample, 0, 4), null);
assert.equal(await extractSourceKerning(fontBytes.slice(0, 9), sample, 0, 3), null);
assert.equal(await extractSourceKerning(fontBytes, sample, 0, 3, { wght: 640 }), null);

const grid = { width: 4, height: 1, data: new Uint8ClampedArray([0,0,0,0, 1,2,3,1, 0,0,0,0, 8,7,6,255]) };
const cells = [4, 6].map((canvasX) => ({
  canvasX, canvasY: 7, width: 2, height: 1, trimOffsetLeft: -1, trimOffsetTop: 0.5
}));
const extracted = await extractTextGrid(grid, 4, 7, cells, true);
const measured = await extractTextGrid(grid, 4, 7, cells, false);
assert.deepEqual(measured, extracted.map((cell) => ({ ...cell, basic: undefined })));
assert.deepEqual(measured.map((cell) => cell.canvasX), [5, 7]);
assert.equal(measured[0].trimOffsetLeft, -2);
assert.deepEqual([...extracted[0].basic!], [1,0,1,0,1,2,3,1]);
assert.deepEqual([...extracted[1].basic!], [1,0,1,0,8,7,6,255]);
assert.equal(extracted[0].basic!.buffer, extracted[1].basic!.buffer);
await assert.rejects(extractTextGrid(grid, 5, 7, cells, true), RangeError);
await assert.rejects(extractTextGrid(grid, 4, 7, [{ ...cells[0], width: 5 }], true), RangeError);

const metricLevel = { globalAdjustMetric: { xAdvance: 0.111, xOffset: 0.111, yOffset: -0.111 } } as ExportProjectData;
const metricGlyph = {
  type: 'text',
  width: 5,
  height: 6,
  fontWidth: 7.234,
  trimOffsetLeft: 0,
  trimOffsetTop: 0,
  adjustMetric: { xAdvance: 0.111, xOffset: 0.111, yOffset: -0.111 }
} as ExportGlyphData;
const metricRecords = [
  { level: metricLevel, glyph: metricGlyph },
  {
    level: { globalAdjustMetric: { xAdvance: 0, xOffset: 0, yOffset: 0 } } as ExportProjectData,
    glyph: {
      ...metricGlyph,
      type: 'image',
      width: 10,
      height: 10,
      fontWidth: 20,
      trimOffsetLeft: -5,
      adjustMetric: { xAdvance: 0, xOffset: 8, yOffset: 0 }
    } as ExportGlyphData
  },
  { level: metricLevel, glyph: { ...metricGlyph, width: 0, height: 0, trimOffsetLeft: NaN, trimOffsetTop: NaN } }
];
assert.deepEqual(
  await calculateRuntimeGlyphMetrics(metricRecords),
  metricRecords.map(({ level, glyph }) => getRuntimeGlyphMetrics(level, glyph))
);
const directorySettings = {
  composit: true, size: 16, sizeRange: [8, 16],
  levels: [{ size: 8, lineHeight: 10 }, { size: 16, lineHeight: 20 }],
  groups: [{ name: 'Latin', text: 'A', useOwnAtlas: false }, { name: 'Б', text: 'Б', useOwnAtlas: true }],
  letters: ['Б', 'A']
};
// One empty glyph on a transparent 1x1 baked page.
const emptyAtlas = new Uint8Array(48);
emptyAtlas.set([77, 65, 84, 76, 1, 0, 0, 0, 2, 0, 1, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 4, 0, 0, 0, 32]);
assert.equal(await isValidAtlasDirectory(emptyAtlas), true);
assert.equal(await isValidAtlasDirectory(emptyAtlas.subarray(0, 47)), false);
// Two baked pages, one glyph each. Positions are fractional and the text revisits page zero.
const previewDirectory = new Uint8Array(36 + 2 * 48);
previewDirectory.set([77,65,84,76,1,0,0,0,0,0,2,0,1,0,0,0,2]);
for (const i of [0, 1]) {
  previewDirectory.set([1,0,1,0,4], 20+i*8);
  const pos = 36+i*48;
  previewDirectory.set([65+i,0,0,0,i,0,1,0,1,0,1],pos);
  previewDirectory[pos+24]=5;
  previewDirectory.set([1,0,1],pos+36);
}
const redPage = new Uint8Array([255,0,0,255]);
const bluePage = new Uint8Array([0,0,255,128]);
await assert.rejects(createPreviewRenderer(previewDirectory, [redPage]), RangeError);
await assert.rejects(createPreviewRenderer(previewDirectory.slice(1), [bluePage,redPage]), RangeError);
const renderer = await createPreviewRenderer(previewDirectory, [redPage,bluePage]);
const frameRequest = {
  level: 0, scale: 1, drawYOffset: 0,
  layout: {
    width: 4, height: 1, xOffset: -0.5, yOffset: 0,
    list: ['A','B','A'].map((letter,i) => ({ letter, x: i, y: 0, width: 1, height: 1, next: '' }))
  }
};
const firstFrame = renderer.render(frameRequest);
assert.deepEqual([...firstFrame.pixels], [255,0,0,128,153,0,102,160,204,0,51,160,255,0,0,128]);
const largeFrame = renderer.render({
  ...frameRequest, scale: 2, layout: { ...frameRequest.layout, xOffset: 0, width: 100, height: 2 }
});
assert.deepEqual([...largeFrame.pixels.slice(0,8)], [255,0,0,255,127,0,128,255]);
assert.deepEqual(renderer.render(frameRequest),firstFrame);
assert.ok(renderer.render({...frameRequest,layout:{...frameRequest.layout,list:[]}}).pixels.every(n=>n===0));
assert.throws(()=>renderer.render({...frameRequest,level:1}),RangeError);
assert.throws(()=>renderer.render({...frameRequest,scale:NaN}),RangeError);
assert.throws(()=>renderer.render({...frameRequest,layout:{...frameRequest.layout,width:40000}}),RangeError);
assert.deepEqual([...redPage],[255,0,0,255]);
// A zoom-out frees large scratch buffers without clearing the retained source.
const zoomed = { ...frameRequest.layout, width: 2048, height: 1024 };
renderer.render({ ...frameRequest, layout: zoomed });
const peakScratch = renderer.scratchByteLength;
assert.ok(peakScratch >= 8 * 1024 * 1024);
renderer.render({ ...frameRequest, layout: { ...zoomed, width: 1536 } });
assert.equal(renderer.scratchByteLength, peakScratch);
assert.deepEqual(renderer.render(frameRequest), firstFrame);
assert.equal(renderer.scratchByteLength, 48 + frameRequest.layout.list.length * 20 + firstFrame.pixels.length);
renderer.dispose();
assert.equal(renderer.scratchByteLength, 0);
renderer.dispose();
assert.throws(()=>renderer.render(frameRequest),/closed/);
const directory = await buildEditorFontBinary(directorySettings);
assert.equal(String.fromCharCode(...directory.subarray(0, 4)), 'MFNT');
assert.deepEqual(directory.slice(-16), new Uint8Array([65, 0, 0, 0, 0, 0, 0, 0, 17, 4, 0, 0, 1, 0, 0, 0]));
await assert.rejects(buildEditorFontBinary({ ...directorySettings, letters: ['A', 'A'] }), RangeError);
const previewLevel = { ...metricLevel, glyphList: [{ ...metricGlyph, letter: 'A', kerning: { A: -0.5 } }] };
const previewLayout = await layoutGlyphPreview(previewLevel, 'AA\nA', 0.5, 12, 10);
const previewMetric = getRuntimeGlyphMetrics(metricLevel, metricGlyph);
assert.equal(previewLayout.list[1].x, (previewMetric.advance - 0.5 + previewMetric.xOffset) / 2);
assert.equal(previewLayout.list[2].y, 12 + previewMetric.yOffset / 2);
await assert.rejects(layoutGlyphPreview(previewLevel, 'A', NaN, 12, 10), RangeError);
await assert.rejects(
  calculateRuntimeGlyphMetrics([{ level: metricLevel, glyph: { ...metricGlyph, width: NaN } }]),
  /invalid width: NaN/
);
await assert.rejects(
  calculateRuntimeGlyphMetrics([{ level: metricLevel, glyph: { ...metricGlyph, trimOffsetLeft: NaN } }]),
  /invalid trim left: NaN/
);
const kerningFont = {
  unitsPerEm: 1000,
  charToGlyphIndex: (letter: string) => letter.codePointAt(0) ?? 0,
  getKerningValue: (first: number, second: number) => (first === 65 && second === 86 ? -12 : 0)
};
const kerningProject = {
  glyphList: [
    { letter: 'A', kerning: { V: -0.1234 } },
    { letter: 'V', kerning: {} }
  ],
  style: { font: { opentype: kerningFont, size: 10, variationSettings: {} } }
} as unknown as ExportProjectData;
const combinedPairs = await getRuntimeKerningWithRust(kerningProject);
assert.deepEqual(combinedPairs, getRuntimeKerning(kerningProject));
const pairDirectory = await encodeKerningDirectory(combinedPairs, 10);
assert.deepEqual(await decodeKerningDirectory(pairDirectory, 10), combinedPairs);
await assert.rejects(decodeKerningDirectory(pairDirectory, 11), RangeError);
await assert.rejects(decodeKerningDirectory(pairDirectory.slice(0, -1), 10), RangeError);
const pairedLevel = {
  ...previewLevel,
  outputFont: { size: 5, lineHeight: 6 },
  glyphList: ['A', 'V'].map((letter) => ({ ...metricGlyph, letter, kerning: { V: -9 } })),
  runtimeKerning: { baseSize: 10, pairs: new Map([[65, new Map([[86, combinedPairs.get(65)![0].amount]])]]) }
};
const metricLevels = [{ ...pairedLevel, runtimeMetrics: new Map([['A', previewMetric], ['V', previewMetric]]) }];
const metricDirectory = await encodeMetricDirectory(metricLevels);
assert.deepEqual(await decodeMetricDirectory(metricDirectory, [pairedLevel]), metricLevels);
await assert.rejects(decodeMetricDirectory(metricDirectory.slice(0, -1), metricLevels), RangeError);
await assert.rejects(decodeMetricDirectory(metricDirectory, [{ ...pairedLevel, glyphList: [...pairedLevel.glyphList].reverse() }]), RangeError);
const paired = await layoutGlyphPreview(pairedLevel, 'AV', 1, 12, 10);
assert.equal(paired.list[1].x, previewMetric.advance - 0.1 + previewMetric.xOffset);

function section(binary: Uint8Array, kind: number): Uint8Array | undefined {
  const view = new DataView(binary.buffer, binary.byteOffset, binary.byteLength);
  for (let index = 0; index < view.getUint16(6, true); index++) {
    const entry = 20 + index * 12;
    if (view.getUint16(entry, true) !== kind || view.getUint16(entry + 2, true) !== 0) continue;
    const offset = view.getUint32(entry + 4, true);
    return binary.subarray(offset, offset + view.getUint32(entry + 8, true));
  }
}
const raster = packGlyphPixels({ width: 1, height: 1, pixels: new Uint8Array([70, 80, 90, 255]) });
const inner = unpackGlyphPixels(await innerShadowGlyphPixels(raster, 0, 1, 0));
assert.deepEqual({ width: inner.width, height: inner.height }, { width: 1, height: 1 });
assert.deepEqual(Array.from(inner.pixels), [255, 255, 255, 255]);
await assert.rejects(innerShadowGlyphPixels(raster, Number.NaN, 0, 0), /Invalid inner shadow/);
const compositeBlur = unpackGlyphPixels(await blurCompositeMaskPixels(raster, 0));
assert.deepEqual(Array.from(compositeBlur.pixels), [255, 255, 255, 255]);
const tintedInner = unpackGlyphPixels(await applyInnerShadowGlyphPixels(raster, 0, 1, 0, 0x000000ff));
assert.deepEqual(Array.from(tintedInner.pixels), [0, 0, 0, 255]);
const patternMask = packGlyphPixels({
  width: 3,
  height: 1,
  pixels: new Uint8Array([255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255])
});
const patternTile = packGlyphPixels({ width: 2, height: 1, pixels: new Uint8Array([255, 0, 0, 255, 0, 0, 255, 128]) });
const patterned = unpackGlyphPixels(await fillPatternGlyphPixels(patternMask, patternTile, 1, 'repeat'));
assert.deepEqual(Array.from(patterned.pixels), [255, 0, 0, 255, 0, 0, 255, 128, 255, 0, 0, 255]);
const scaled = unpackGlyphPixels(await scaleImageRaster(raster, 3));
assert.deepEqual({ width: scaled.width, height: scaled.height }, { width: 3, height: 3 });
assert.deepEqual(Array.from(scaled.pixels), Array.from({ length: 9 }, () => [70, 80, 90, 255]).flat());
await assert.rejects(scaleImageRaster(raster, 0), /Invalid scaled image dimensions/);
const glyph = await createBasicGlyphBinary('A'.codePointAt(0)!, raster);
assert.equal(new TextDecoder().decode(glyph.subarray(0, 4)), 'MGLY');
assert.deepEqual(section(glyph, 1), raster);
assert.deepEqual(section(glyph, 3)?.subarray(4), raster);
assert.equal(await isValidGlyphBinary(glyph), true);
assert.deepEqual(await getBakedGlyphPreview(glyph), { xOffset: 0, yOffset: 0, pixels: raster });
assert.deepEqual(await getTextGlyphBounds(glyph, -2, 1), {
  width: 1, height: 1, trimOffsetLeft: -2, trimOffsetTop: 1
});
await assert.rejects(getTextGlyphBounds(glyph.subarray(1), 0, 0), RangeError);
await assert.rejects(getTextGlyphBounds(glyph, 0.5, 0), RangeError);
const innerBinary = await setGlyphInnerShadow(glyph, 65, {
  blur: 0,
  offsetX: 1,
  offsetY: 0,
  color: new Uint8Array([0, 0, 0, 255])
});
assert.deepEqual(await createGlyphFromSettings({
  glyphId: 65,
  basic: raster,
  innerShadow: { blur: 0, offsetX: 1, offsetY: 0, color: new Uint8Array([0, 0, 0, 255]) }
}), innerBinary);
assert.equal(section(innerBinary, 10)?.length, 16);
assert.deepEqual(
  (await getBakedGlyphPreview(innerBinary)).pixels,
  await applyInnerShadowGlyphPixels(raster, 0, 1, 0, 0x000000ff)
);
assert.equal(section(await setGlyphInnerShadow(innerBinary, 65, null), 10), undefined);
await assert.rejects(
  setGlyphInnerShadow(glyph, 65, { blur: Number.NaN, offsetX: 0, offsetY: 0, color: new Uint8Array(4) }),
  RangeError
);
const patternRaster = packGlyphPixels({ width: 1, height: 1, pixels: new Uint8Array([20, 40, 60, 128]) });
// Compare source-in pattern masking and source-over image composition independently.
for (const [repetition, mode] of (['repeat', 'repeat-x', 'repeat-y', 'no-repeat'] as const).entries()) {
  const base = createCanvas(3, 2);
  const context = base.getContext('2d');
  context.fillStyle = 'rgba(0, 80, 240, 0.5)';
  context.fillRect(0, 0, 3, 2);
  const basic = packGlyphPixels({ width: 3, height: 2, pixels: new Uint8Array(context.getImageData(0, 0, 3, 2).data) });
  const tile = createCanvas(1, 1);
  tile.getContext('2d').fillStyle = 'rgba(20, 40, 60, 0.5)';
  tile.getContext('2d').fillRect(0, 0, 1, 1);
  const mask = createCanvas(3, 2);
  const paint = mask.getContext('2d');
  paint.drawImage(base, 0, 0);
  paint.globalCompositeOperation = 'source-in';
  paint.fillStyle = paint.createPattern(tile, mode)!;
  paint.fillRect(0, 0, 3, 2);
  context.drawImage(mask, 0, 0);
  const expected = context.getImageData(0, 0, 3, 2).data;
  const pattern = { scale: 1, repetition: repetition as 0 | 1 | 2 | 3, raster: patternRaster, imageOverlay: true };
  const built = await createGlyphFromSettings({ glyphId: 65, basic, pattern });
  assert.deepEqual(built, await setGlyphPatternFill(await createBasicGlyphBinary(65, basic), 65, pattern));
  const levels = await createMultiLevelGlyphFromSettings(65, [{ basic }, { basic, pattern }]);
  const layers = await getCompositeGlyphDrawLayers(levels, 1);
  assert.deepEqual(layers.map(({ kind }) => kind), ['basic', 'pattern']);
  assert.deepEqual(layers[0].pixels, basic);
  assert.deepEqual(layers[1].pixels, await fillPatternGlyphPixels(basic, patternRaster, 1, mode));
  const preview = await getBakedGlyphPreview(built);
  assert.deepEqual(await getBakedGlyphPreview(levels, 1), preview);
  const actual = unpackGlyphPixels(preview.pixels).pixels;
  for (let i = 0; i < actual.length; i += 4) {
    assert.ok(Math.abs(expected[i + 3] - actual[i + 3]) <= 2, mode);
    for (let c = i; c < i + 3; c++)
      assert.ok(Math.abs(expected[c] * expected[i + 3] - actual[c] * actual[i + 3]) <= 2 * 255, mode);
  }
}
const patternedGlyph = await setGlyphPatternFill(glyph, 65, { scale: 1, repetition: 0, raster: patternRaster });
assert.ok(section(patternedGlyph, 11));
assert.deepEqual((await getBakedGlyphPreview(patternedGlyph)).pixels.subarray(4, 8), new Uint8Array([20, 40, 60, 128]));
assert.equal(section(await setGlyphPatternFill(patternedGlyph, 65, null), 11), undefined);
await assert.rejects(setGlyphPatternFill(glyph, 65, { scale: 0, repetition: 0, raster: patternRaster }), RangeError);
const builtGlyph = await createGlyphFromSettings({
  glyphId: 65,
  basic: raster,
  pattern: { scale: 1, repetition: 0, raster: patternRaster },
  innerShadow: { blur: 0, offsetX: 1, offsetY: 0, color: new Uint8Array([0, 0, 0, 255]) }
});
assert.deepEqual(
  builtGlyph,
  await setGlyphInnerShadow(patternedGlyph, 65, {
    blur: 0,
    offsetX: 1,
    offsetY: 0,
    color: new Uint8Array([0, 0, 0, 255])
  })
);
for (const offset of [0, 0.5, 1]) {
  const canvas = createCanvas(5, 1);
  const ctx = canvas.getContext('2d');
  const paint = ctx.createLinearGradient(0, 0, 5, 0);
  paint.addColorStop(offset, 'red');
  paint.addColorStop(offset, 'blue');
  ctx.fillStyle = paint;
  ctx.fillRect(0, 0, 5, 1);
  const expected = new Uint8Array(ctx.getImageData(0, 0, 5, 1).data);
  const basic = packGlyphPixels({ width: 5, height: 1, pixels: new Uint8Array(20).fill(255) });
  const gradient = {
    kind: 0 as const,
    angle: 0,
    stops: [
      { offset, color: new Uint8Array([255, 0, 0, 255]) },
      { offset, color: new Uint8Array([0, 0, 255, 255]) }
    ]
  };
  const overlay = await createGlyphFromSettings({ glyphId: 65, basic, gradient: { ...gradient, imageOverlay: true } });
  assert.deepEqual(unpackGlyphPixels((await getBakedGlyphPreview(overlay)).pixels).pixels, expected);
  const stroke = await createCompositeGlyphFromSettings(65, [{
    basic,
    gradient,
    outline: { width: 1, color: new Uint8Array(4), gradient },
    textStroke: { fillTrimLeft: 0, fillTrimTop: 0, trimOffsetLeft: 0, trimOffsetTop: 0, pixels: basic }
  }], 'textMask');
  assert.deepEqual(unpackGlyphPixels((await getCompositeGlyphOutlineDescriptor(stroke, 0)).pixels).pixels, expected);
}

const builtGradient = await createGlyphFromSettings({
  glyphId: 65,
  basic: raster,
  outline: { width: 1, color: new Uint8Array([255, 0, 0, 255]) },
  shadow: { blur: 0, offsetX: 1, offsetY: 1, color: new Uint8Array([0, 0, 0, 128]), baseOnly: true },
  gradient: {
    kind: 0,
    angle: 0,
    imageOverlay: true,
    stops: [{ offset: 0, color: new Uint8Array([0, 0, 255, 255]) }]
  }
});
assert.equal(await isValidGlyphBinary(builtGradient), true);
assert.ok(section(builtGradient, 2) && section(builtGradient, 4) && section(builtGradient, 5));
const malformedBuild = encodeGlyphBuildRequest({ glyphId: 65, basic: raster });
assert.deepEqual([...malformedBuild.slice(4, 8)], [3, 0, 0, 0]);
assert.deepEqual([...malformedBuild.slice(18, 20)], [1, 0]);
for (const version of [1, 2]) {
  const old = malformedBuild.slice();
  old[4] = version;
  old[18] = 0;
  await assert.rejects(buildGlyphBinary(old), RangeError);
}
const invalidWidth = encodeGlyphBuildRequest({
  glyphId: 65, basic: raster, outline: { width: 1, color: new Uint8Array(4) }
});
for (const width of [0, -1, 1025, NaN, Infinity]) {
  new DataView(invalidWidth.buffer).setFloat32(36 + raster.length, width, true);
  await assert.rejects(buildGlyphBinary(invalidWidth), RangeError);
}
malformedBuild[4] = 4;
await assert.rejects(buildGlyphBinary(malformedBuild), RangeError);
const multiLevelGlyph = await createMultiLevelGlyphFromSettings(65, [
  { basic: raster },
  {
    basic: packGlyphPixels({ width: 1, height: 1, pixels: new Uint8Array([255, 255, 255, 128]) }),
    pattern: { scale: 1, repetition: 0, raster: patternRaster }
  },
  { basic: raster, shadow: { blur: 0, offsetX: 1, offsetY: 0, color: new Uint8Array([0, 0, 0, 255]) } }
]);
assert.deepEqual((await getBakedGlyphPreview(multiLevelGlyph, 0)).pixels, raster);
assert.deepEqual((await getBakedGlyphPreview(multiLevelGlyph, 1)).pixels.subarray(4), new Uint8Array([20, 40, 60, 64]));
assert.ok((await getBakedGlyphPreview(multiLevelGlyph, 2)).pixels.length > raster.length);
const alternateBasic = packGlyphPixels({ width: 1, height: 1, pixels: new Uint8Array([30, 50, 70, 192]) });
const bakedLevels = await createMultiLevelGlyphFromSettings(65, [{ basic: raster }, { basic: alternateBasic }]);
const previousBakedLevels = await setMipImageGlyphEffects(glyph, 65, 1, alternateBasic, {});
assert.deepEqual(await getBakedGlyphPreview(bakedLevels, 0), await getBakedGlyphPreview(previousBakedLevels, 0));
assert.deepEqual(await getBakedGlyphPreview(bakedLevels, 1), await getBakedGlyphPreview(previousBakedLevels, 1));
const malformedMultiLevel = encodeMultiLevelGlyphBuildRequest(65, [{ basic: raster }, { basic: raster }]);
new DataView(malformedMultiLevel.buffer).setUint16(30, 2, true);
await assert.rejects(buildGlyphBinary(malformedMultiLevel), RangeError);
const compositeSettings = {
  basic: raster,
  outline: { width: 1, color: new Uint8Array([255, 0, 0, 255]) },
  shadow: { blur: 0, offsetX: 1, offsetY: 0, color: new Uint8Array([0, 0, 0, 255]) }
};
const compositeBuilt = await createCompositeGlyphFromSettings(65, [compositeSettings, compositeSettings], 'image');
assert.ok(section(compositeBuilt, 8) && section(compositeBuilt, 9));
const singlePreview = await createCompositeGlyphFromSettings(0, [compositeSettings], 'image');
assert.deepEqual(await joinPreviewLevels('A', [singlePreview, singlePreview]), compositeBuilt);
await assert.rejects(joinPreviewLevels('A', [compositeBuilt]), RangeError);
await assert.rejects(joinPreviewLevels('A', [singlePreview.slice(0, -1)]), RangeError);
assert.equal(await isValidGlyphBinary(compositeBuilt, 'A', 2), true);
assert.equal(await isValidGlyphBinary(compositeBuilt, 'B', 2), false);
assert.equal(await isValidGlyphBinary(compositeBuilt, 'A', 1), false);
const compositeDraw = await getCompositeGlyphDrawLayers(compositeBuilt, 0);
assert.deepEqual(compositeDraw.map(({ kind }) => kind), ['outlineShadow', 'shadow', 'outline', 'basic']);
assert.deepEqual(compositeDraw[3].pixels, raster);
assert.deepEqual(compositeDraw[0].pixels, (await getCompositeGlyphDrawLayers(compositeBuilt, 1))[0].pixels);
await assert.rejects(getGlyphPreviewDrawList(compositeBuilt), RangeError);
const previousCompositeMip = await setMipImageGlyphEffects(glyph, 65, 1, raster, {
  composite: true,
  outline: compositeSettings.outline,
  shadow: compositeSettings.shadow
});
assert.deepEqual(await getBakedGlyphPreview(compositeBuilt, 1), await getBakedGlyphPreview(previousCompositeMip, 1));
const compositeGradient = {
  kind: 0 as const,
  angle: 0,
  stops: [
    { offset: 0, color: new Uint8Array([0, 0, 255, 255]) },
    { offset: 1, color: new Uint8Array([255, 255, 0, 255]) }
  ]
};
const gradientComposite = await createCompositeGlyphFromSettings(
  65,
  [
    compositeSettings,
    {
      ...compositeSettings,
      gradient: compositeGradient
    }
  ],
  'image'
);
assert.deepEqual((await getCompositeGlyphDrawLayers(gradientComposite, 1)).map(({ kind }) => kind), [
  'outlineShadow', 'shadow', 'outline', 'basic', 'gradient', 'gradient'
]);
const previousGradientMip = await setMipImageGlyphEffects(glyph, 65, 1, raster, {
  composite: true,
  outline: compositeSettings.outline,
  shadow: compositeSettings.shadow,
  gradient: compositeGradient
});
assert.deepEqual(await getBakedGlyphPreview(gradientComposite, 1), await getBakedGlyphPreview(previousGradientMip, 1));
for (const index of [0, 1]) {
  assert.deepEqual(
    await getCompositeGlyphGradientLayer(gradientComposite, 1, index),
    await gradientGlyphPixels(raster, 0, 0, [0, 1], index)
  );
}
await assert.rejects(getCompositeGlyphGradientLayer(gradientComposite, 1, 2), RangeError);
const nineOffsets = Array.from({ length: 9 }, (_, index) => index / 8);
const nineStopGradient = await createCompositeGlyphFromSettings(65, [{
  basic: raster,
  gradient: {
    kind: 0,
    angle: 0,
    stops: nineOffsets.map((offset, index) => ({ offset, color: new Uint8Array([index * 20, 0, 255, 255]) }))
  }
}], 'text');
assert.equal(await isValidGlyphBinary(nineStopGradient), true);
for (const index of nineOffsets.keys()) {
  assert.deepEqual(
    await getCompositeGlyphGradientLayer(nineStopGradient, 0, index),
    await gradientGlyphPixels(raster, 0, 0, nineOffsets, index)
  );
}
const orderedNine = await getCompositeGlyphGradientLayers(nineStopGradient, 0);
const orderedNineFill = await getCompositeGlyphFillLayers(nineStopGradient, 0);
assert.deepEqual(orderedNineFill.map(({ kind, ...layer }) => layer), orderedNine);
assert.ok(orderedNineFill.every((layer) => layer.kind === 'gradient'));
assert.deepEqual(orderedNine.map((layer) => layer.index), [4, 5, 6, 7, 8, 3, 2, 1, 0]);
for (const layer of orderedNine) {
  assert.equal(layer.tint, ((layer.index * 20 * 0x1000000) + 0xffff) >>> 0);
  assert.equal(layer.xOffset, 0);
  assert.equal(layer.yOffset, 0);
  assert.equal(layer.blend, 'source-over');
  assert.equal(layer.intrinsicColor, false);
  assert.deepEqual(layer.pixels, await getCompositeGlyphGradientLayer(nineStopGradient, 0, layer.index));
}
for (const count of [17, 256]) {
  const stops = Array.from({ length: count }, (_, index) => ({
    offset: index / (count - 1),
    color: new Uint8Array([index, 0, 255, 255])
  }));
  const gradient = { kind: 0 as const, angle: 0, stops };
  const text = await createCompositeGlyphFromSettings(65, [{ basic: raster, gradient }], 'textMask');
  const layers = await getCompositeGlyphDrawLayers(text, 0);
  assert.equal(layers.length, count);
  assert.equal((await getCompositeGlyphFillLayers(text, 0)).length, count);
  assert.equal(new Set(layers.map(({ index }) => index)).size, count);
  const image = await createGlyphFromSettings({ glyphId: 65, basic: raster, gradient: { ...gradient, imageOverlay: true } });
  assert.deepEqual((await getCompositeGlyphDrawLayers(image, 0)).map(({ kind }) => kind), ['basic', 'imageOverlay']);
  if (count === 256) {
    assert.throws(() => encodeGlyphBuildRequest({
      glyphId: 65, basic: raster, gradient: { ...gradient, stops: [...stops, stops[count - 1]] }
    }), RangeError);
  }
}
const thirdLevelComposite = await createCompositeGlyphFromSettings(
  65,
  [{ basic: raster }, { basic: raster }, { basic: raster, outline: compositeSettings.outline,
    shadow: compositeSettings.shadow, gradient: compositeGradient }],
  'image'
);
const previousThirdLevelMip = await setMipImageGlyphEffects(glyph, 65, 2, raster, {
  composite: true,
  outline: compositeSettings.outline,
  shadow: compositeSettings.shadow,
  gradient: compositeGradient
});
assert.deepEqual(await getBakedGlyphPreview(thirdLevelComposite, 2), await getBakedGlyphPreview(previousThirdLevelMip, 2));
const compositePattern = await createCompositeGlyphFromSettings(
  65,
  [
    { basic: raster },
    {
      basic: raster,
      pattern: { scale: 1, repetition: 0, raster: patternRaster },
      innerShadow: { blur: 0, offsetX: 1, offsetY: 0, color: new Uint8Array([0, 0, 0, 255]) }
    }
  ],
  'image'
);
assert.deepEqual(
  await getCompositeGlyphLayer(compositePattern, 1, 'pattern'),
  await fillPatternGlyphPixels(raster, patternRaster, 1, 'repeat')
);
const patternDescriptor = await getCompositeGlyphPatternDescriptor(compositePattern, 1);
const orderedPattern = await getCompositeGlyphFillLayers(compositePattern, 1);
assert.equal(orderedPattern.length, 1);
assert.equal(orderedPattern[0].kind, 'pattern');
assert.equal(orderedPattern[0].intrinsicColor, true);
assert.equal(orderedPattern[0].tint, 0);
assert.deepEqual(orderedPattern[0].pixels, patternDescriptor.pixels);
assert.deepEqual(patternDescriptor.pixels, await getCompositeGlyphLayer(compositePattern, 1, 'pattern'));
assert.equal(patternDescriptor.xOffset, 0);
assert.equal(patternDescriptor.yOffset, 0);
assert.equal(patternDescriptor.intrinsicColor, true);
assert.equal(patternDescriptor.blend, 'source-over');
await assert.rejects(getCompositeGlyphPatternDescriptor(compositePattern, 0), RangeError);
await assert.rejects(getCompositeGlyphFillLayers(compositePattern, 0), RangeError);
assert.deepEqual(
  await getCompositeGlyphLayer(compositePattern, 1, 'innerShadow'),
  await innerShadowGlyphPixels(raster, 0, 1, 0)
);
const textInnerMask = await createCompositeGlyphFromSettings(65, [
  { basic: raster, innerShadow: { blur: 0, offsetX: 1, offsetY: 0, color: new Uint8Array([0, 0, 0, 255]) } }
], 'text');
assert.deepEqual(await getCompositeGlyphLayer(textInnerMask, 0, 'innerShadow'), await innerShadowGlyphPixels(raster, 0, 1, 0));
const innerDescriptor = await getCompositeGlyphInnerShadowDescriptor(textInnerMask, 0);
assert.deepEqual(innerDescriptor.pixels, await getCompositeGlyphLayer(textInnerMask, 0, 'innerShadow'));
assert.equal(innerDescriptor.xOffset, 0);
assert.equal(innerDescriptor.yOffset, 0);
assert.equal(innerDescriptor.tint, 0x000000ff);
assert.equal(innerDescriptor.blend, 'source-over');
await assert.rejects(getCompositeGlyphInnerShadowDescriptor(compositePattern, 0), RangeError);
const textSolid = await createCompositeGlyphFromSettings(65, [
  { basic: raster, gradient: { kind: 0, angle: 0, stops: [{ offset: 0, color: new Uint8Array([12, 34, 56, 78]) }] } }
], 'text');
const textSolidLayers = await getCompositeGlyphGradientLayers(textSolid, 0);
assert.equal(textSolidLayers.length, 1);
assert.equal(textSolidLayers[0].tint, 0x0c22384e);
assert.deepEqual(textSolidLayers[0].pixels, new Uint8Array([1, 0, 1, 0, 255, 255, 255, 255]));
assert.equal(textSolidLayers[0].xOffset, 0);
assert.equal(textSolidLayers[0].yOffset, 0);
assert.equal(textSolidLayers[0].blend, 'source-over');
const textShadowMask = await createCompositeGlyphFromSettings(65, [
  { basic: raster, shadow: { blur: 1, offsetX: 0, offsetY: 0, color: new Uint8Array([0, 0, 0, 255]) } }
], 'text');
assert.deepEqual(await getCompositeGlyphLayer(textShadowMask, 0, 'shadow'), await blurCompositeMaskPixels(raster, 1));
const shadowDescriptor = await getCompositeGlyphShadowDescriptor(textShadowMask, 0);
assert.deepEqual(shadowDescriptor.pixels, await getCompositeGlyphLayer(textShadowMask, 0, 'shadow'));
assert.equal(shadowDescriptor.xOffset, -3);
assert.equal(shadowDescriptor.yOffset, -3);
assert.equal(shadowDescriptor.tint, 0x000000ff);
assert.equal(shadowDescriptor.blend, 'source-over');
await assert.rejects(getCompositeGlyphShadowDescriptor(compositePattern, 0), RangeError);
const imageOutlineMask = await createCompositeGlyphFromSettings(65, [
  { basic: raster, outline: { width: 1, color: new Uint8Array([0, 0, 0, 255]) } }
], 'image');
const extractedOutline = unpackGlyphPixels(await getCompositeGlyphLayer(imageOutlineMask, 0, 'outline'));
const outlineDescriptor = await getCompositeGlyphOutlineDescriptor(imageOutlineMask, 0);
assert.deepEqual(outlineDescriptor.pixels, await getCompositeGlyphLayer(imageOutlineMask, 0, 'outline'));
assert.equal(outlineDescriptor.xOffset, -1);
assert.equal(outlineDescriptor.yOffset, -1);
assert.equal(outlineDescriptor.tint, 0x000000ff);
assert.equal(outlineDescriptor.blend, 'source-over');
assert.deepEqual([extractedOutline.width, extractedOutline.height], [3, 3]);
assert.deepEqual(extractedOutline.pixels.subarray(4 * 4, 4 * 5), new Uint8Array([255, 255, 255, 255]));
await assert.rejects(getCompositeGlyphLayer(compositePattern, 0, 'pattern'), RangeError);
const translucentText = {
  basic: packGlyphPixels({ width: 1, height: 1, pixels: new Uint8Array([255, 255, 255, 128]) }),
  gradient: { kind: 0 as const, angle: 0, stops: [{ offset: 0, color: new Uint8Array([255, 0, 0, 128]) }] }
};
const textStack = await createCompositeGlyphFromSettings(65, [
  translucentText,
  { basic: raster, pattern: { scale: 1, repetition: 0, raster: patternRaster },
    shadow: { blur: 1, offsetX: -0.5, offsetY: 0.25, color: new Uint8Array([1, 2, 3, 128]) },
    innerShadow: { blur: 0, offsetX: 1, offsetY: 0, color: new Uint8Array([10, 20, 30, 200]) } }
], 'textMask');
assert.deepEqual([...unpackGlyphPixels((await getBakedGlyphPreview(textStack)).pixels).pixels], [255, 0, 0, 64]);
for (const level of [0, 1]) {
  const commands = await getCompositeGlyphDrawLayers(textStack, level);
  assert.deepEqual(commands.map(({kind}) => kind), level === 0 ? ['gradient'] : ['shadow', 'pattern', 'innerShadow']);
  const preview = await getBakedGlyphPreview(textStack, level);
  const { width, height, pixels } = unpackGlyphPixels(preview.pixels);
  const [atlas] = await bakeCompositeGlyphs([{width, height, layers: commands.reverse().map(layer => ({
    ...unpackGlyphPixels(layer.pixels), xOffset: layer.xOffset - preview.xOffset,
    yOffset: layer.yOffset - preview.yOffset, tint: layer.intrinsicColor ? undefined : layer.tint, sampleShadow: layer.kind === 'shadow'
  }))}]);
  assert.deepEqual(atlas, pixels);
}
await assert.rejects(createCompositeGlyphFromSettings(65, [{basic: raster}], 'textMask'), RangeError);
const replacedText = (await applyGlyphChanges([textStack], oneChange(65, 1, raster)))[0].binary!;
assert.deepEqual((await getCompositeGlyphDrawLayers(replacedText, 0)).map(layer => layer.kind), ['gradient']);
assert.deepEqual(await getBakedGlyphPreview(replacedText, 1), await getBakedGlyphPreview(textStack, 1));
const croppedStroke = {
  ...translucentText,
  outline: { width: 4.5, color: new Uint8Array([0, 0, 255, 200]) },
  textStroke: {
    fillTrimLeft: -7,
    fillTrimTop: -8,
    trimOffsetLeft: -5,
    trimOffsetTop: -9,
    pixels: packGlyphPixels({ width: 2, height: 1, pixels: new Uint8Array([255, 255, 255, 77, 255, 255, 255, 255]) })
  },
  shadow: { blur: 1, offsetX: -0.5, offsetY: 0.25, color: new Uint8Array([1, 2, 3, 128]) }
};
const strokeGradient = {
  kind: 1 as const,
  angle: 0,
  stops: [
    { offset: 0, color: new Uint8Array([255, 0, 0, 128]) },
    { offset: 0.4, color: new Uint8Array([0, 255, 0, 255]) },
    { offset: 1, color: new Uint8Array([0, 0, 255, 255]) }
  ]
};
const layeredText = await createCompositeGlyphFromSettings(65, [{
  ...croppedStroke,
  gradient: strokeGradient,
  outline: { ...croppedStroke.outline, gradient: strokeGradient }
}], 'textMask');
const layeredDraw = await getCompositeGlyphDrawLayers(layeredText, 0);
assert.deepEqual(layeredDraw.map(({ kind, index }) => [kind, index]), [
  ['outlineShadow', 0], ['shadow', 0], ['outline', 1], ['outline', 2], ['outline', 0],
  ['gradient', 1], ['gradient', 2], ['gradient', 0]
]);
const layeredPage = await packCompositePage([{ binary: layeredText, x: 10, y: 20 }], 0);
assert.deepEqual(layeredPage.glyphs[0].slice(2, 5).map(({ effect, tint, layer }) =>
  [effect, tint, layer.xOffset, layer.yOffset]), [
  [CompositeGlyphEffect.Stroke, 0x00ff00ff, 8, 21],
  [CompositeGlyphEffect.Stroke, 0x0000ffff, 8, 21],
  [CompositeGlyphEffect.Stroke, 0xff000080, 8, 21]
]);
const strokedText = await createCompositeGlyphFromSettings(
  65,
  [
    croppedStroke,
    {
      ...croppedStroke,
      outline: { ...croppedStroke.outline, pattern: { scale: 1, repetition: 0, raster: patternRaster } }
    }
  ],
  'textMask'
);
for (const level of [0, 1]) {
  const commands = await getCompositeGlyphDrawLayers(strokedText, level);
  assert.deepEqual(
    commands.map(({ kind }) => kind),
    ['outlineShadow', 'shadow', 'outline', 'gradient']
  );
  const stroke = commands[2];
  assert.deepEqual([stroke.xOffset, stroke.yOffset, stroke.intrinsicColor], [-2, 1, level === 1]);
  if (!level) assert.deepEqual(stroke.pixels, croppedStroke.textStroke.pixels);
  const preview = await getBakedGlyphPreview(strokedText, level);
  const { width, height, pixels } = unpackGlyphPixels(preview.pixels);
  const [atlas] = await bakeCompositeGlyphs([
    {
      width,
      height,
      layers: commands.reverse().map((layer) => ({
        ...unpackGlyphPixels(layer.pixels),
        xOffset: layer.xOffset - preview.xOffset,
        yOffset: layer.yOffset - preview.yOffset,
        tint: layer.intrinsicColor ? undefined : layer.tint,
        sampleShadow: layer.kind === 'shadow' || layer.kind === 'outlineShadow'
      }))
    }
  ]);
  assert.deepEqual(atlas, pixels);
}
assert.equal(await isValidGlyphBinary(strokedText, 'A', 2, 'text'), true);
assert.equal(await isValidGlyphBinary(strokedText, 'A', 2, 'image'), false);
const mixedSources = await joinPreviewLevels('A', [
  imageOutlineMask,
  await createCompositeGlyphFromSettings(65, [translucentText], 'textMask')
]);
assert.equal(await isValidGlyphBinary(mixedSources, 'A', 2), true);
assert.equal(await isValidGlyphBinary(mixedSources, 'A', 2, 'text'), false);
assert.equal(await isValidGlyphBinary(mixedSources, 'A', 2, 'image'), false);
assert.equal(await isValidGlyphBinary(imageOutlineMask, 'A', 1, 'image'), true);
assert.equal(await isValidGlyphBinary(imageOutlineMask, 'A', 1.5, 'image'), false);
const retainedEntry = {
  binary: imageOutlineMask,
  previewGlyphId: 65,
  level: 3,
  crop: { x: -1, y: -1, width: 3, height: 3 }
};
const retainedAtlas = await packBakedGlyphLevels([retainedEntry]);
const baseAtlas = await packBakedGlyphLevels([{ ...retainedEntry, previewGlyphId: undefined, level: 0 }]);
assert.ok(retainedAtlas && baseAtlas);
assert.deepEqual(retainedAtlas.atlas, baseAtlas.atlas);
assert.deepEqual(retainedAtlas.placements, [{ ...baseAtlas.placements[0], level: 3 }]);
await assert.rejects(packBakedGlyphLevels([retainedEntry, retainedEntry]), RangeError);
await assert.rejects(packBakedGlyphLevels([{ ...retainedEntry, previewGlyphId: 66 }]), RangeError);
await assert.rejects(packBakedGlyphLevels([{ ...retainedEntry, binary: strokedText }]), RangeError);
await assert.rejects(packBakedGlyphLevels([{ ...retainedEntry, level: 64 }]), RangeError);
const sharedImage = await createGlyphFromSettings({ glyphId: 0, basic: raster });
const sharedAtlas = await packBakedGlyphLevels(
  [65, 1041].map((previewGlyphId) => ({
    ...retainedEntry,
    binary: sharedImage,
    previewGlyphId
  }))
);
assert.deepEqual(
  sharedAtlas?.placements.map(({ glyphId }) => glyphId),
  [65, 1041]
);
const rebuiltStroke = (await applyGlyphChanges([strokedText], oneChange(65, 1, raster)))[0].binary!;
assert.deepEqual(
  await getCompositeGlyphOutlineDescriptor(rebuiltStroke, 0),
  await getCompositeGlyphOutlineDescriptor(strokedText, 0)
);
const wrongSource = encodeCompositeGlyphBuildRequest(65, [croppedStroke], 'textMask');
new DataView(wrongSource.buffer).setUint16(18, 1, true);
await assert.rejects(buildGlyphBinary(wrongSource), RangeError);
const overflowStroke = { ...croppedStroke.textStroke, fillTrimLeft: 32767, trimOffsetLeft: -1 };
await assert.rejects(
  createCompositeGlyphFromSettings(65, [{ ...croppedStroke, textStroke: overflowStroke }], 'textMask'),
  RangeError
);
const invalidComposite = encodeCompositeGlyphBuildRequest(65, [compositeSettings], 'image');
new DataView(invalidComposite.buffer).setUint16(18, 3, true);
await assert.rejects(buildGlyphBinary(invalidComposite), RangeError);
await assert.rejects(getBakedGlyphPreview(glyph, 1), RangeError);
await assert.rejects(getBakedGlyphPreview(glyph, -1), RangeError);

const damaged = glyph.slice();
damaged[0] = 0;
assert.equal(await isValidGlyphBinary(damaged), false);
await assert.rejects(createBasicGlyphBinary(0xd800, raster), RangeError);
await assert.rejects(createBasicGlyphBinary(65, new Uint8Array([1, 0, 1, 0])), RangeError);
const batchedBasics = await createBasicGlyphBinaries([
  { glyphId: 66, raster },
  { glyphId: 65, raster }
]);
assert.deepEqual(
  batchedBasics.map((binary) => new DataView(binary.buffer).getUint32(12, true)),
  [66, 65]
);
assert.deepEqual(
  batchedBasics.map((binary) => section(binary, 1)),
  [raster, raster]
);
assert.deepEqual(await createBasicGlyphBinaries([]), []);
await assert.rejects(
  createBasicGlyphBinaries([
    { glyphId: 65, raster },
    { glyphId: 65, raster }
  ]),
  RangeError
);
await assert.rejects(createBasicGlyphBinaries([{ glyphId: 0xd800, raster }]), RangeError);

const oldB = await createBasicGlyphBinary(66, raster);
const untouchedD = await createBasicGlyphBinary(68, raster);
const changedRaster = packGlyphPixels({ width: 1, height: 1, pixels: new Uint8Array([1, 2, 3, 255]) });
const newC = await createBasicGlyphBinary(67, raster);
const batchLength = 16 + 3 * 12 + changedRaster.length + newC.length;
const batch = new Uint8Array(batchLength);
const batchView = new DataView(batch.buffer);
batch.set([77, 67, 72, 71]); // MCHG
batchView.setUint16(4, 1, true);
batchView.setUint16(6, 3, true);
batchView.setUint32(8, batchLength, true);
for (const [index, glyphId, operation, length] of [
  [0, 65, 1, changedRaster.length],
  [1, 66, 2, 0],
  [2, 67, 3, newC.length]
]) {
  const entry = 16 + index * 12;
  batchView.setUint32(entry, glyphId, true);
  batchView.setUint16(entry + 4, operation, true);
  batchView.setUint32(entry + 8, length, true);
}
batch.set(changedRaster, 52);
batch.set(newC, 52 + changedRaster.length);
const changed = await applyGlyphChanges([glyph, oldB, untouchedD], batch);
assert.deepEqual(
  changed.map(({ glyphId }) => glyphId),
  [65, 66, 67]
);
assert.deepEqual(changed[0].binary && section(changed[0].binary, 1), changedRaster);
assert.equal(changed[1].binary, null);
assert.deepEqual(changed[2].binary, newC);
await assert.rejects(applyGlyphChanges([glyph], batch), RangeError);

const outlineBatch = new Uint8Array(36);
const outlineView = new DataView(outlineBatch.buffer);
outlineBatch.set([77, 67, 72, 71]);
outlineView.setUint16(4, 1, true);
outlineView.setUint16(6, 1, true);
outlineView.setUint32(8, outlineBatch.length, true);
outlineView.setUint32(16, 65, true);
outlineView.setUint16(20, 4, true);
outlineView.setUint32(24, 8, true);
outlineView.setFloat32(28, 1, true);
outlineBatch.set([200, 10, 20, 255], 32);
const outlined = (await applyGlyphChanges([glyph], outlineBatch))[0].binary;
assert.ok(outlined);
assert.deepEqual(await setGlyphOutline(glyph, 65, { width: 1, color: new Uint8Array([200, 10, 20, 255]) }), outlined);
await assert.rejects(setGlyphOutline(glyph, 65, { width: -1, color: new Uint8Array(4) }), RangeError);
assert.equal(await isValidGlyphBinary(outlined), true);
assert.equal(section(outlined, 2)?.length, 52);
const baked = section(outlined, 3);
assert.ok(baked);
assert.deepEqual(baked.subarray(0, 8), new Uint8Array([255, 255, 255, 255, 3, 0, 3, 0]));
assert.deepEqual(baked.subarray(8, 12), new Uint8Array([200, 10, 20, 255]));
const outlinedPreview = await getBakedGlyphPreview(outlined);
assert.deepEqual({ xOffset: outlinedPreview.xOffset, yOffset: outlinedPreview.yOffset }, { xOffset: -1, yOffset: -1 });
assert.deepEqual(outlinedPreview.pixels, baked.subarray(4));
assert.deepEqual(baked.subarray(24, 28), new Uint8Array([70, 80, 90, 255]));
outlineView.setFloat32(28, 0, true);
const cleared = (await applyGlyphChanges([outlined], outlineBatch))[0].binary;
assert.ok(cleared);
assert.equal(section(cleared, 2), undefined);
assert.deepEqual(section(cleared, 3)?.subarray(4), raster);
outlineView.setFloat32(28, Number.NaN, true);
await assert.rejects(applyGlyphChanges([glyph], outlineBatch), RangeError);
outlineView.setFloat32(28, 0, true);

const shadowBatch = new Uint8Array(48);
const shadowView = new DataView(shadowBatch.buffer);
shadowBatch.set([77, 67, 72, 71]);
shadowView.setUint16(4, 1, true);
shadowView.setUint16(6, 1, true);
shadowView.setUint32(8, shadowBatch.length, true);
shadowView.setUint32(16, 65, true);
shadowView.setUint16(20, 5, true);
shadowView.setUint32(24, 20, true);
shadowView.setFloat32(28, 0, true);
shadowView.setFloat32(32, 2, true);
shadowView.setFloat32(36, 0, true);
shadowBatch.set([0, 0, 0, 255], 40);
shadowView.setUint32(44, 1, true);
const withShadow = (await applyGlyphChanges([outlined], shadowBatch))[0].binary;
assert.ok(withShadow);
assert.equal(await isValidGlyphBinary(withShadow), true);
assert.ok(section(withShadow, 2));
assert.equal(section(withShadow, 4)?.length, 60);
assert.deepEqual(section(withShadow, 3)?.subarray(0, 8), new Uint8Array([255, 255, 255, 255, 5, 0, 3, 0]));
shadowView.setFloat32(28, 1, true);
const blurred = (await applyGlyphChanges([outlined], shadowBatch))[0].binary;
assert.ok(blurred);
const shadowMask = section(blurred, 4);
assert.ok(shadowMask);
assert.deepEqual(shadowMask.subarray(20, 24), new Uint8Array([9, 0, 9, 0]));
assert.ok(shadowMask[24 + (4 * 9 + 3) * 4 + 3] > 0);
shadowView.setFloat32(28, 0, true);
const noOutline = (await applyGlyphChanges([withShadow], outlineBatch))[0].binary;
assert.ok(noOutline);
assert.equal(section(noOutline, 2), undefined);
assert.ok(section(noOutline, 4));
shadowView.setUint32(44, 0, true);
const noShadow = (await applyGlyphChanges([noOutline], shadowBatch))[0].binary;
assert.ok(noShadow);
assert.equal(section(noShadow, 4), undefined);
assert.deepEqual(section(noShadow, 3)?.subarray(4), raster);
shadowView.setFloat32(28, Number.NaN, true);
await assert.rejects(applyGlyphChanges([glyph], shadowBatch), RangeError);

function oneChange(glyphId: number, operation: number, payload: Uint8Array): Uint8Array {
  const batch = new Uint8Array(28 + payload.length);
  const view = new DataView(batch.buffer);
  batch.set([77, 67, 72, 71]);
  view.setUint16(4, 1, true);
  view.setUint16(6, 1, true);
  view.setUint32(8, batch.length, true);
  view.setUint32(16, glyphId, true);
  view.setUint16(20, operation, true);
  view.setUint32(24, payload.length, true);
  batch.set(payload, 28);
  return batch;
}

const wideRaster = packGlyphPixels({ width: 3, height: 1, pixels: new Uint8Array(12).fill(255) });
const wideGlyph = await createBasicGlyphBinary(71, wideRaster);
const gradientPayload = new Uint8Array(32);
const gradientView = new DataView(gradientPayload.buffer);
gradientView.setUint32(0, 1, true); // enabled
gradientView.setUint16(12, 2, true); // two stops
gradientView.setFloat32(16, 0, true);
gradientPayload.set([255, 0, 0, 255], 20);
gradientView.setFloat32(24, 1, true);
gradientPayload.set([0, 0, 255, 255], 28);
const gradientBatch = oneChange(71, 6, gradientPayload);
const filled = (await applyGlyphChanges([wideGlyph], gradientBatch))[0].binary;
assert.ok(filled);
assert.equal(await isValidGlyphBinary(filled), true);
assert.equal(section(filled, 5)?.length, 60);
const gradientBaked = section(filled, 3);
assert.ok(gradientBaked);
assert.ok(gradientBaked[8] > gradientBaked[10]);
assert.ok(gradientBaked[16] < gradientBaked[18]);
const outlinePayload = new Uint8Array(8);
new DataView(outlinePayload.buffer).setFloat32(0, 1, true);
outlinePayload.set([0, 255, 0, 255], 4);
const filledOutline = (await applyGlyphChanges([filled], oneChange(71, 4, outlinePayload)))[0].binary;
assert.ok(filledOutline);
assert.ok(section(filledOutline, 5));
const clearedGradient = (await applyGlyphChanges([filledOutline], oneChange(71, 6, new Uint8Array(16))))[0].binary;
assert.ok(clearedGradient);
assert.equal(section(clearedGradient, 5), undefined);
assert.ok(section(clearedGradient, 2));
gradientView.setFloat32(16, 1, true);
gradientView.setFloat32(24, 0, true);
await assert.rejects(applyGlyphChanges([wideGlyph], oneChange(71, 6, gradientPayload)), RangeError);

const referenceModule =
  await import('../../../../../apps/desktop/src/renderer/components/app-container/renderer/working-screen/detail-section/bitmap-font-details/edit-bitmap-font-dialog/edit-content/export/__tests__/glyph-composite');
const GlyphComposite = referenceModule.GlyphComposite ?? referenceModule.default?.GlyphComposite;
const bakeModule =
  await import('../../../../../apps/desktop/src/renderer/components/app-container/renderer/working-screen/detail-section/bitmap-font-details/edit-bitmap-font-dialog/edit-content/export/__tests__/bake-glyph-composites');
const bakeGlyphComposites = bakeModule.bakeGlyphComposites ?? bakeModule.default?.bakeGlyphComposites;
const legacyModule =
  await import('../../../../../apps/desktop/src/renderer/components/app-container/renderer/working-screen/detail-section/bitmap-font-details/edit-bitmap-font-dialog/edit-content/export/__tests__/legacy-glyph-bake');
const legacyGlyphBake = legacyModule.legacyGlyphBake ?? legacyModule.default?.legacyGlyphBake;
assert.ok(GlyphComposite);
assert.ok(bakeGlyphComposites);
assert.ok(legacyGlyphBake);
const parityShadow = new Uint8Array(20);
const parityShadowView = new DataView(parityShadow.buffer);
parityShadowView.setFloat32(4, 2, true);
parityShadow.set([0, 0, 0, 255], 12);
parityShadowView.setUint32(16, 1, true);
const parityGlyph = (await applyGlyphChanges([filledOutline], oneChange(71, 5, parityShadow)))[0].binary;
assert.ok(parityGlyph);
const parityBaked = section(parityGlyph, 3);
const parityOutline = section(parityGlyph, 2);
const parityGradient = section(parityGlyph, 5);
assert.ok(parityBaked && parityOutline && parityGradient);
const bakedView = new DataView(parityBaked.buffer, parityBaked.byteOffset, parityBaked.byteLength);
let originX = bakedView.getInt16(0, true);
let originY = bakedView.getInt16(2, true);
const tints = new Map([
  [
    CompositeGlyphEffect.Shadow,
    new Map([
      [0, 0x000000ff],
      [1, 0x000000ff]
    ])
  ],
  [CompositeGlyphEffect.Stroke, new Map([[2, 0x00ff00ff]])],
  [
    CompositeGlyphEffect.Fill,
    new Map([
      [4, 0xff0000ff],
      [5, 0x0000ffff]
    ])
  ]
]);
let reference = new GlyphComposite(bakedView.getUint16(4, true), bakedView.getUint16(6, true), tints);
function addReference(effect: number, sprite: number, packedPixels: Uint8Array, x: number, y: number): void {
  const view = new DataView(packedPixels.buffer, packedPixels.byteOffset, packedPixels.byteLength);
  reference.add(
    effect,
    {
      sprite,
      x: 0,
      y: 0,
      width: view.getUint16(0, true),
      height: view.getUint16(2, true),
      xOffset: x - originX,
      yOffset: y - originY
    },
    packedPixels.subarray(4)
  );
}
const outlineViewForParity = new DataView(parityOutline.buffer, parityOutline.byteOffset, parityOutline.byteLength);
const outlineX = outlineViewForParity.getInt16(8, true);
const outlineY = outlineViewForParity.getInt16(10, true);
const outlinePacked = parityOutline.subarray(12);
const fullStroke = outlinePacked.slice();
const fullStrokeView = new DataView(fullStroke.buffer, fullStroke.byteOffset, fullStroke.byteLength);
const strokeWidth = fullStrokeView.getUint16(0, true);
for (let x = 0; x < 3; x++) fullStroke[4 + (-outlineY * strokeWidth + x - outlineX) * 4 + 3] = 255;
addReference(CompositeGlyphEffect.Shadow, 0, wideRaster, 2, 0);
addReference(CompositeGlyphEffect.Shadow, 1, fullStroke, outlineX + 2, outlineY);
addReference(CompositeGlyphEffect.Stroke, 2, outlinePacked, outlineX, outlineY);
addReference(CompositeGlyphEffect.Image, 3, wideRaster, 0, 0);
addReference(CompositeGlyphEffect.Fill, 4, parityGradient.subarray(28, 44), 0, 0);
addReference(CompositeGlyphEffect.Fill, 5, parityGradient.subarray(44, 60), 0, 0);
const expected = legacyGlyphBake(reference);
const actual = parityBaked.subarray(8);
assert.equal(actual.length, expected.length);
for (let index = 0; index < actual.length; index++) {
  assert.ok(
    Math.abs(actual[index] - expected[index]) <= 2,
    `composite parity differs at byte ${index}: ${actual[index]} vs ${expected[index]}`
  );
}

parityShadowView.setFloat32(0, 1, true);
const softGlyph = (await applyGlyphChanges([filledOutline], oneChange(71, 5, parityShadow)))[0].binary;
assert.ok(softGlyph);
const softBaked = section(softGlyph, 3);
assert.ok(softBaked);
const softBakedView = new DataView(softBaked.buffer, softBaked.byteOffset, softBaked.byteLength);
originX = softBakedView.getInt16(0, true);
originY = softBakedView.getInt16(2, true);
reference = new GlyphComposite(softBakedView.getUint16(4, true), softBakedView.getUint16(6, true), tints);
addReference(CompositeGlyphEffect.Shadow, 0, await blurGlyphPixels(wideRaster, 1), 2 - 3, -3);
addReference(CompositeGlyphEffect.Shadow, 1, await blurGlyphPixels(fullStroke, 1), outlineX + 2 - 3, outlineY - 3);
addReference(CompositeGlyphEffect.Stroke, 2, outlinePacked, outlineX, outlineY);
addReference(CompositeGlyphEffect.Image, 3, wideRaster, 0, 0);
addReference(CompositeGlyphEffect.Fill, 4, parityGradient.subarray(28, 44), 0, 0);
addReference(CompositeGlyphEffect.Fill, 5, parityGradient.subarray(44, 60), 0, 0);
const softExpected = legacyGlyphBake(reference);
const softActual = softBaked.subarray(8);
assert.equal(softActual.length, softExpected.length);
for (let index = 0; index < softActual.length; index++) {
  assert.ok(
    Math.abs(softActual[index] - softExpected[index]) <= 2,
    `soft composite parity differs at byte ${index}: ${softActual[index]} vs ${softExpected[index]}`
  );
}

const imageRaster = packGlyphPixels({
  width: 2,
  height: 2,
  pixels: new Uint8Array([220, 30, 10, 255, 10, 180, 50, 128, 0, 0, 0, 0, 30, 70, 210, 200])
});
const imageBasic = await createBasicGlyphBinary(73, imageRaster);
const imageShadowCommand = new Uint8Array(20);
const imageShadowView = new DataView(imageShadowCommand.buffer);
imageShadowView.setFloat32(0, 1, true);
imageShadowView.setFloat32(4, 1, true);
imageShadowView.setFloat32(8, 1, true);
imageShadowCommand.set([9, 30, 80, 200], 12);
imageShadowView.setUint32(16, 1, true);
const imageWithShadow = (await applyGlyphChanges([imageBasic], oneChange(73, 5, imageShadowCommand)))[0].binary;
assert.ok(imageWithShadow);
assert.deepEqual(
  await setGlyphShadow(imageBasic, 73, {
    blur: 1,
    offsetX: 1,
    offsetY: 1,
    color: new Uint8Array([9, 30, 80, 200])
  }),
  imageWithShadow
);
await assert.rejects(
  setGlyphShadow(imageBasic, 73, { blur: -1, offsetX: 1, offsetY: 1, color: new Uint8Array(4) }),
  RangeError
);
const compositePage = await packCompositePage([{ binary: imageWithShadow, x: 2.5, y: -1 }], 31);
assert.equal(compositePage.nextSprite, 33);
assert.deepEqual(compositePage.glyphs[0].map(({ effect, tint }) => [effect, tint]), [
  [CompositeGlyphEffect.Shadow, 0x091e50c8], [CompositeGlyphEffect.Image, undefined]
]);
const imageQuad = compositePage.glyphs[0][1].layer;
assert.equal(imageQuad.xOffset, 2.5);
assert.equal(imageQuad.yOffset, -1);
assert.equal((await packCompositePage([])).width, 1);
await assert.rejects(packCompositePage([{ binary: imageWithShadow, x: NaN, y: 0 }]), RangeError);
await assert.rejects(packCompositePage([{ binary: imageWithShadow, x: 0, y: 0 }], 65535), RangeError);
const imagePreview = await getBakedGlyphPreview(imageWithShadow);
const imageShadowSection = section(imageWithShadow, 4);
assert.ok(imageShadowSection);
const imageShadowMask = imageShadowSection.subarray(20);
const imageBlurReference = await blurGlyphPixels(imageRaster, 1);
assert.deepEqual(imageShadowMask, imageBlurReference);
const imageShadowMaskView = new DataView(
  imageShadowMask.buffer,
  imageShadowMask.byteOffset,
  imageShadowMask.byteLength
);
const imageShadowSectionView = new DataView(
  imageShadowSection.buffer,
  imageShadowSection.byteOffset,
  imageShadowSection.byteLength
);
const imagePreviewPixels = unpackGlyphPixels(imagePreview.pixels);
const imageReference = new GlyphComposite(
  imagePreviewPixels.width,
  imagePreviewPixels.height,
  new Map([[CompositeGlyphEffect.Shadow, new Map([[0, 0x091e50c8]])]])
);
imageReference.add(
  CompositeGlyphEffect.Shadow,
  {
    sprite: 0,
    x: 0,
    y: 0,
    width: imageShadowMaskView.getUint16(0, true),
    height: imageShadowMaskView.getUint16(2, true),
    xOffset: imageShadowSectionView.getInt16(16, true) - imagePreview.xOffset,
    yOffset: imageShadowSectionView.getInt16(18, true) - imagePreview.yOffset
  },
  imageShadowMask.subarray(4)
);
imageReference.add(
  CompositeGlyphEffect.Image,
  {
    sprite: 1,
    x: 0,
    y: 0,
    width: 2,
    height: 2,
    xOffset: -imagePreview.xOffset,
    yOffset: -imagePreview.yOffset
  },
  imageRaster.subarray(4)
);
const imageExpected = legacyGlyphBake(imageReference);
const rustComposites = await bakeGlyphComposites([[reference, new GlyphComposite(0, 0)], [imageReference]]);
for (const [actual, expected] of [
  [rustComposites[0][0], softExpected],
  [rustComposites[1][0], imageExpected]
] as Array<[Uint8Array, Uint8Array]>) {
  assert.equal(actual.length, expected.length);
  for (let index = 0; index < expected.length; index++)
    assert.ok(Math.abs(actual[index] - expected[index]) <= 2, `Rust composite bake differs at byte ${index}`);
}
assert.equal(rustComposites[0][1].length, 0);
assert.equal(imagePreviewPixels.pixels.length, imageExpected.length);
for (let index = 0; index < imageExpected.length; index++) {
  assert.ok(
    Math.abs(imagePreviewPixels.pixels[index] - imageExpected[index]) <= 2,
    `colored image parity differs at byte ${index}: ${imagePreviewPixels.pixels[index]} vs ${imageExpected[index]}`
  );
}

const canvasPadding = 4;
const canvasSide = 2 + canvasPadding * 2;
const imageCanvas = createCanvas(2, 2);
const imageContext = imageCanvas.getContext('2d');
const imageData = imageContext.createImageData(2, 2);
imageData.data.set(imageRaster.subarray(4));
imageContext.putImageData(imageData, 0, 0);
const canvasShadow = createCanvas(8, 8);
const canvasShadowContext = canvasShadow.getContext('2d');
const shadowData = canvasShadowContext.createImageData(8, 8);
shadowData.data.set(imageBlurReference.subarray(4));
canvasShadowContext.putImageData(shadowData, 0, 0);
canvasShadowContext.globalCompositeOperation = 'source-in';
canvasShadowContext.fillStyle = '#091e50c8';
canvasShadowContext.fillRect(0, 0, 8, 8);
const canvasResult = createCanvas(canvasSide, canvasSide);
const canvasContext = canvasResult.getContext('2d');
canvasContext.drawImage(canvasShadow, canvasPadding - 3 + 1, canvasPadding - 3 + 1);
canvasContext.drawImage(imageCanvas, canvasPadding, canvasPadding);
const rustResult = createCanvas(canvasSide, canvasSide);
const rustContext = rustResult.getContext('2d');
const rustData = rustContext.createImageData(imagePreviewPixels.width, imagePreviewPixels.height);
rustData.data.set(imagePreviewPixels.pixels);
rustContext.putImageData(rustData, canvasPadding + imagePreview.xOffset, canvasPadding + imagePreview.yOffset);
const canvasPixels = canvasContext.getImageData(0, 0, canvasSide, canvasSide).data;
const rustPixels = rustContext.getImageData(0, 0, canvasSide, canvasSide).data;
for (let index = 0; index < canvasPixels.length; index += 4) {
  assert.ok(
    Math.abs(canvasPixels[index + 3] - rustPixels[index + 3]) <= 2,
    `canvas shadow alpha differs at pixel ${index / 4}`
  );
  for (let channel = 0; channel < 3; channel++) {
    const canvasPremultiplied = Math.round((canvasPixels[index + channel] * canvasPixels[index + 3]) / 255);
    const rustPremultiplied = Math.round((rustPixels[index + channel] * rustPixels[index + 3]) / 255);
    assert.ok(
      Math.abs(canvasPremultiplied - rustPremultiplied) <= 2,
      `canvas shadow color differs at pixel ${index / 4}, channel ${channel}`
    );
  }
}

const fractionalShadowGlyph = await setGlyphShadow(imageBasic, 73, {
  blur: 1,
  offsetX: 0.5,
  offsetY: 0.5,
  color: new Uint8Array([9, 30, 80, 200])
});
for (const [dx, dy] of [[0.5, 0.5], [-0.25, 0.75], [0.125, -0.625], [-0.5, -0.5]]) {
  const sampled = await setGlyphShadow(imageBasic, 73, {
    blur: 1, offsetX: dx, offsetY: dy, color: new Uint8Array([9, 30, 80, 200])
  });
  const fractionalPreview = await getBakedGlyphPreview(sampled);
  const fractionalPixels = unpackGlyphPixels(fractionalPreview.pixels);
  const fractionalCanvas = createCanvas(canvasSide, canvasSide);
  const fractionalCanvasContext = fractionalCanvas.getContext('2d');
  fractionalCanvasContext.drawImage(canvasShadow, canvasPadding - 3 + dx, canvasPadding - 3 + dy);
  fractionalCanvasContext.drawImage(imageCanvas, canvasPadding, canvasPadding);
  const fractionalRustCanvas = createCanvas(canvasSide, canvasSide);
  const fractionalRustContext = fractionalRustCanvas.getContext('2d');
  const fractionalData = fractionalRustContext.createImageData(fractionalPixels.width, fractionalPixels.height);
  fractionalData.data.set(fractionalPixels.pixels);
  fractionalRustContext.putImageData(
    fractionalData,
    canvasPadding + fractionalPreview.xOffset,
    canvasPadding + fractionalPreview.yOffset
  );
  const fractionalCanvasPixels = fractionalCanvasContext.getImageData(0, 0, canvasSide, canvasSide).data;
  const fractionalRustPixels = fractionalRustContext.getImageData(0, 0, canvasSide, canvasSide).data;
  const [fractionalBatch] = await bakeCompositeGlyphs([{
    width: canvasSide, height: canvasSide,
    layers: (await getCompositeGlyphDrawLayers(sampled, 0)).reverse().map(layer => ({
      ...unpackGlyphPixels(layer.pixels),
      xOffset: canvasPadding + layer.xOffset, yOffset: canvasPadding + layer.yOffset,
      tint: layer.intrinsicColor ? undefined : layer.tint, sampleShadow: layer.kind === 'shadow'
    }))
  }]);
  for (const actual of [fractionalRustPixels, fractionalBatch]) {
    for (let i = 0; i < actual.length; i += 4) {
      assert.ok(Math.abs(fractionalCanvasPixels[i + 3] - actual[i + 3]) <= 2, 'fractional baked alpha');
      for (let c = i; c < i + 3; c++)
        assert.ok(Math.abs(fractionalCanvasPixels[c] * fractionalCanvasPixels[i + 3] - actual[c] * actual[i + 3]) <= 2 * 255, 'fractional baked color');
    }
  }
}
const fractionalCanvas = createCanvas(canvasSide, canvasSide);
const fractionalCanvasContext = fractionalCanvas.getContext('2d');
fractionalCanvasContext.drawImage(canvasShadow, canvasPadding - 3 + 0.5, canvasPadding - 3 + 0.5);
fractionalCanvasContext.drawImage(imageCanvas, canvasPadding, canvasPadding);
const fractionalCanvasPixels = fractionalCanvasContext.getImageData(0, 0, canvasSide, canvasSide).data;
const fractionalDrawList = await getGlyphPreviewDrawList(fractionalShadowGlyph);
assert.deepEqual(
  fractionalDrawList.map((command) => command.kind),
  ['shadow', 'basic']
);
assert.equal(fractionalDrawList[0].x, -2.5);
assert.equal(fractionalDrawList[0].y, -2.5);
const drawListCanvas = createCanvas(canvasSide, canvasSide);
const drawListContext = drawListCanvas.getContext('2d');
for (const command of fractionalDrawList) {
  const unpacked = unpackGlyphPixels(command.pixels);
  const layer = createCanvas(unpacked.width, unpacked.height);
  const context = layer.getContext('2d');
  const data = context.createImageData(unpacked.width, unpacked.height);
  data.data.set(unpacked.pixels);
  context.putImageData(data, 0, 0);
  if (command.kind !== 'basic') {
    context.globalCompositeOperation = 'source-in';
    context.fillStyle = `#${[...command.color].map((value) => value.toString(16).padStart(2, '0')).join('')}`;
    context.fillRect(0, 0, unpacked.width, unpacked.height);
  }
  drawListContext.drawImage(layer, canvasPadding + command.x, canvasPadding + command.y);
}
const drawListPixels = drawListContext.getImageData(0, 0, canvasSide, canvasSide).data;
for (let index = 0; index < drawListPixels.length; index += 4) {
  assert.ok(
    Math.abs(drawListPixels[index + 3] - fractionalCanvasPixels[index + 3]) <= 2,
    `fractional draw list alpha differs at pixel ${index / 4}`
  );
  for (let channel = 0; channel < 3; channel++) {
    const actual = Math.round((drawListPixels[index + channel] * drawListPixels[index + 3]) / 255);
    const expected = Math.round((fractionalCanvasPixels[index + channel] * fractionalCanvasPixels[index + 3]) / 255);
    assert.ok(
      Math.abs(actual - expected) <= 2,
      `fractional draw list color differs at pixel ${index / 4}, channel ${channel}`
    );
  }
}

const imageGradientPayload = new Uint8Array(32);
const imageGradientView = new DataView(imageGradientPayload.buffer);
imageGradientView.setUint32(0, 1, true);
imageGradientView.setUint16(12, 2, true);
imageGradientView.setFloat32(16, 0, true);
imageGradientPayload.set([255, 0, 0, 255], 20);
imageGradientView.setFloat32(24, 1, true);
imageGradientPayload.set([0, 0, 255, 255], 28);
const imageGradientGlyph = (await applyGlyphChanges([imageBasic], oneChange(73, 6, imageGradientPayload)))[0].binary;
assert.ok(imageGradientGlyph);
await assert.rejects(getGlyphPreviewDrawList(imageGradientGlyph), RangeError);
const imageGradientPreview = unpackGlyphPixels((await getBakedGlyphPreview(imageGradientGlyph)).pixels);
const gradientLayer = createCanvas(2, 2);
const gradientLayerContext = gradientLayer.getContext('2d');
gradientLayerContext.drawImage(imageCanvas, 0, 0);
gradientLayerContext.globalCompositeOperation = 'source-in';
const canvasGradient = gradientLayerContext.createLinearGradient(0, 1, 2, 1);
canvasGradient.addColorStop(0, '#ff0000ff');
canvasGradient.addColorStop(1, '#0000ffff');
gradientLayerContext.fillStyle = canvasGradient;
gradientLayerContext.fillRect(0, 0, 2, 2);
const imageGradientCanvas = createCanvas(2, 2);
const imageGradientCanvasContext = imageGradientCanvas.getContext('2d');
imageGradientCanvasContext.drawImage(imageCanvas, 0, 0);
imageGradientCanvasContext.drawImage(gradientLayer, 0, 0);
const gradientCanvasPixels = imageGradientCanvasContext.getImageData(0, 0, 2, 2).data;
assert.ok(
  gradientCanvasPixels.some(
    (value, index) => index % 4 === 3 && Math.abs(value - imageGradientPreview.pixels[index]) > 2
  ),
  'partially transparent image gradient should expose the current Rust blend difference'
);
const imageOverlayGlyph = await setImageGlyphGradient(imageBasic, 73, {
  kind: 0,
  angle: 0,
  stops: [
    { offset: 0, color: new Uint8Array([255, 0, 0, 255]) },
    { offset: 1, color: new Uint8Array([0, 0, 255, 255]) }
  ]
});
assert.deepEqual(await createGlyphFromSettings({
  glyphId: 73,
  basic: imageRaster,
  gradient: {
    kind: 0,
    angle: 0,
    imageOverlay: true,
    stops: [
      { offset: 0, color: new Uint8Array([255, 0, 0, 255]) },
      { offset: 1, color: new Uint8Array([0, 0, 255, 255]) }
    ]
  }
}), imageOverlayGlyph);
assert.deepEqual(section(imageOverlayGlyph, 7), new Uint8Array([1, 0, 0, 0]));
const imageOverlayPreview = unpackGlyphPixels((await getBakedGlyphPreview(imageOverlayGlyph)).pixels);
const imageOverlayDescriptor = await getCompositeGlyphImageOverlayDescriptor(imageOverlayGlyph, 0);
assert.equal(imageOverlayDescriptor.intrinsicColor, true);
assert.equal(imageOverlayDescriptor.xOffset, 0);
assert.equal(imageOverlayDescriptor.yOffset, 0);
assert.equal(imageOverlayDescriptor.blend, 'source-over');
const imageOverlayPixels = unpackGlyphPixels(imageOverlayDescriptor.pixels);
const orderedOverlay = await getCompositeGlyphGradientLayers(imageOverlayGlyph, 0);
const orderedOverlayFill = await getCompositeGlyphFillLayers(imageOverlayGlyph, 0);
assert.equal(orderedOverlayFill.length, 1);
assert.equal(orderedOverlayFill[0].kind, 'imageOverlay');
assert.deepEqual(orderedOverlayFill[0].pixels, imageOverlayDescriptor.pixels);
assert.equal(orderedOverlay.length, 1);
assert.equal(orderedOverlay[0].index, 0);
assert.equal(orderedOverlay[0].tint, 0);
assert.equal(orderedOverlay[0].intrinsicColor, true);
assert.deepEqual(orderedOverlay[0].pixels, imageOverlayDescriptor.pixels);
const compositeOverlayCanvas = createCanvas(2, 2);
const compositeOverlayContext = compositeOverlayCanvas.getContext('2d');
compositeOverlayContext.drawImage(imageCanvas, 0, 0);
const overlayImageData = compositeOverlayContext.createImageData(2, 2);
overlayImageData.data.set(imageOverlayPixels.pixels);
const overlayLayerCanvas = createCanvas(2, 2);
overlayLayerCanvas.getContext('2d').putImageData(overlayImageData, 0, 0);
compositeOverlayContext.drawImage(overlayLayerCanvas, 0, 0);
const composedOverlayPixels = compositeOverlayContext.getImageData(0, 0, 2, 2).data;
for (let index = 0; index < composedOverlayPixels.length; index++)
  assert.ok(Math.abs(composedOverlayPixels[index] - imageOverlayPreview.pixels[index]) <= 2);
await assert.rejects(getCompositeGlyphImageOverlayDescriptor(imageGradientGlyph, 0), RangeError);
for (let index = 0; index < gradientCanvasPixels.length; index += 4) {
  assert.ok(
    Math.abs(gradientCanvasPixels[index + 3] - imageOverlayPreview.pixels[index + 3]) <= 2,
    `image gradient alpha differs at pixel ${index / 4}`
  );
  for (let channel = 0; channel < 3; channel++) {
    const actual = Math.round(
      (imageOverlayPreview.pixels[index + channel] * imageOverlayPreview.pixels[index + 3]) / 255
    );
    const expected = Math.round((gradientCanvasPixels[index + channel] * gradientCanvasPixels[index + 3]) / 255);
    assert.ok(
      Math.abs(actual - expected) <= 2,
      `image gradient color differs at pixel ${index / 4}, channel ${channel}`
    );
  }
}
const solidColor = new Uint8Array([100, 50, 25, 128]);
const solidOverlayGlyph = await createGlyphFromSettings({
  glyphId: 73,
  basic: imageRaster,
  gradient: { kind: 0, angle: 0, imageOverlay: true, stops: [{ offset: 0, color: solidColor }] }
});
const retainedSolidLayers = await getCompositeGlyphGradientLayers(solidOverlayGlyph, 0);
assert.equal(retainedSolidLayers.length, 1);
assert.equal(retainedSolidLayers[0].tint, 0);
assert.equal(retainedSolidLayers[0].intrinsicColor, true);
assert.deepEqual(retainedSolidLayers[0].pixels, (await getCompositeGlyphImageOverlayDescriptor(solidOverlayGlyph, 0)).pixels);
const retainedSolidMask = unpackGlyphPixels(await getCompositeGlyphGradientLayer(solidOverlayGlyph, 0, 0));
const basicSolidPixels = unpackGlyphPixels(imageRaster).pixels;
for (let index = 0; index < retainedSolidMask.pixels.length; index += 4) {
  if (basicSolidPixels[index + 3] > 0)
    assert.deepEqual(Array.from(retainedSolidMask.pixels.subarray(index, index + 3)), [255, 255, 255]);
  assert.equal(retainedSolidMask.pixels[index + 3], basicSolidPixels[index + 3]);
}
const solidOverlayPreview = unpackGlyphPixels((await getBakedGlyphPreview(solidOverlayGlyph)).pixels);
const canvasSolidLayer = createCanvas(2, 2);
const canvasSolidLayerContext = canvasSolidLayer.getContext('2d');
canvasSolidLayerContext.drawImage(imageCanvas, 0, 0);
canvasSolidLayerContext.globalCompositeOperation = 'source-in';
canvasSolidLayerContext.fillStyle = '#64321980';
canvasSolidLayerContext.fillRect(0, 0, 2, 2);
const canvasSolidPreview = createCanvas(2, 2);
const canvasSolidPreviewContext = canvasSolidPreview.getContext('2d');
canvasSolidPreviewContext.drawImage(imageCanvas, 0, 0);
canvasSolidPreviewContext.drawImage(canvasSolidLayer, 0, 0);
const canvasSolidPixels = canvasSolidPreviewContext.getImageData(0, 0, 2, 2).data;
for (let index = 0; index < canvasSolidPixels.length; index += 4) {
  assert.ok(
    Math.abs(canvasSolidPixels[index + 3] - solidOverlayPreview.pixels[index + 3]) <= 2,
    `solid image fill alpha differs at pixel ${index / 4}`
  );
  for (let channel = 0; channel < 3; channel++) {
    const actual = Math.round(
      (solidOverlayPreview.pixels[index + channel] * solidOverlayPreview.pixels[index + 3]) / 255
    );
    const expected = Math.round((canvasSolidPixels[index + channel] * canvasSolidPixels[index + 3]) / 255);
    assert.ok(
      Math.abs(actual - expected) <= 2,
      `solid image fill color differs at pixel ${index / 4}, channel ${channel}`
    );
  }
}
const multiStopSource = createCanvas(9, 7);
const multiStopSourceContext = multiStopSource.getContext('2d');
const multiStopSourceData = multiStopSourceContext.createImageData(9, 7);
for (let pixel = 0; pixel < 9 * 7; pixel++) {
  const offset = pixel * 4;
  multiStopSourceData.data.set([
    (pixel * 37) % 256,
    (pixel * 53) % 256,
    (pixel * 71) % 256,
    [0, 1, 32, 64, 128, 192, 255][pixel % 7]
  ], offset);
}
multiStopSourceContext.putImageData(multiStopSourceData, 0, 0);
const multiStopBasic = packGlyphPixels({
  width: 9,
  height: 7,
  pixels: new Uint8Array(multiStopSourceContext.getImageData(0, 0, 9, 7).data)
});
for (const scenario of [
  { kind: 0 as const, angle: 0, count: 3 },
  { kind: 0 as const, angle: 37, count: 5 },
  { kind: 1 as const, angle: 0, count: 9 },
  { kind: 0 as const, angle: 121, count: 16 }
]) {
  const stops = Array.from({ length: scenario.count }, (_, index) => ({
    offset: index / (scenario.count - 1),
    color: new Uint8Array([
      (index * 61) % 256,
      (255 - index * 29 + 256) % 256,
      (index * 97) % 256,
      [255, 64, 0, 192][index % 4]
    ])
  }));
  const binary = await createGlyphFromSettings({
    glyphId: 73,
    basic: multiStopBasic,
    gradient: { kind: scenario.kind, angle: scenario.angle, imageOverlay: true, stops }
  });
  const preview = await getBakedGlyphPreview(binary);
  const baked = unpackGlyphPixels(preview.pixels);
  assert.deepEqual([preview.xOffset, preview.yOffset, baked.width, baked.height], [0, 0, 9, 7]);
  const maskLayer = createCanvas(9, 7);
  const maskContext = maskLayer.getContext('2d');
  maskContext.drawImage(multiStopSource, 0, 0);
  maskContext.globalCompositeOperation = 'source-in';
  const radius = 9 / 2;
  const centerX = 9 / 2;
  const centerY = 7 / 2;
  const radians = scenario.angle * Math.PI / 180;
  const gradient = scenario.kind === 0
    ? maskContext.createLinearGradient(
      centerX - Math.cos(radians) * radius, centerY - Math.sin(radians) * radius,
      centerX + Math.cos(radians) * radius, centerY + Math.sin(radians) * radius
    )
    : maskContext.createRadialGradient(centerX, centerY, 0, centerX, centerY, radius);
  for (const stop of stops)
    gradient.addColorStop(stop.offset, `#${Array.from(stop.color, value => value.toString(16).padStart(2, '0')).join('')}`);
  maskContext.fillStyle = gradient;
  maskContext.fillRect(0, 0, 9, 7);
  const canvasPreview = createCanvas(9, 7);
  const canvasContext = canvasPreview.getContext('2d');
  canvasContext.drawImage(multiStopSource, 0, 0);
  canvasContext.drawImage(maskLayer, 0, 0);
  const expected = canvasContext.getImageData(0, 0, 9, 7).data;
  for (let index = 0; index < expected.length; index += 4) {
    assert.ok(Math.abs(expected[index + 3] - baked.pixels[index + 3]) <= 2,
      `${scenario.count}-stop overlay alpha differs at pixel ${index / 4}`);
    for (let channel = 0; channel < 3; channel++) {
      const actual = Math.round(baked.pixels[index + channel] * baked.pixels[index + 3] / 255);
      const reference = Math.round(expected[index + channel] * expected[index + 3] / 255);
      assert.ok(Math.abs(actual - reference) <= 2,
        `${scenario.count}-stop overlay color differs at pixel ${index / 4}, channel ${channel}`);
    }
  }
}
const imageOverlayReplaced = (await applyGlyphChanges([imageOverlayGlyph], oneChange(73, 1, imageRaster)))[0].binary;
assert.ok(imageOverlayReplaced);
assert.deepEqual(section(imageOverlayReplaced, 7), new Uint8Array([1, 0, 0, 0]));
await assert.rejects(
  setImageGlyphGradient(imageBasic, 73, {
    kind: 0,
    angle: 0,
    stops: [{ offset: 0, color: new Uint8Array([255, 0, 0]) }]
  }),
  RangeError
);
const duplicateOverlayCommand = imageGradientPayload.slice();
new DataView(duplicateOverlayCommand.buffer).setFloat32(24, 0, true);
await assert.rejects(applyGlyphChanges([imageBasic], oneChange(73, 8, duplicateOverlayCommand)), RangeError);

async function compareImageGradient(
  kind: 0 | 1,
  angle: number,
  stops: Array<{ offset: number; color: Uint8Array }>
): Promise<void> {
  const width = 5;
  const height = 5;
  const pixels = new Uint8Array(width * height * 4);
  for (let index = 0; index < width * height; index++) {
    pixels.set(
      [25 + index * 3, 150 - index * 2, 40 + index * 4, index % 3 === 0 ? 128 : index % 3 === 1 ? 200 : 255],
      index * 4
    );
  }
  const source = packGlyphPixels({ width, height, pixels });
  const binary = await createBasicGlyphBinary(74, source);
  const filled = await setImageGlyphGradient(binary, 74, { kind, angle, stops });
  const rust = unpackGlyphPixels((await getBakedGlyphPreview(filled)).pixels).pixels;
  const sourceCanvas = createCanvas(width, height);
  const sourceContext = sourceCanvas.getContext('2d');
  const sourceData = sourceContext.createImageData(width, height);
  sourceData.data.set(pixels);
  sourceContext.putImageData(sourceData, 0, 0);
  const layer = createCanvas(width, height);
  const layerContext = layer.getContext('2d');
  layerContext.drawImage(sourceCanvas, 0, 0);
  layerContext.globalCompositeOperation = 'source-in';
  const radius = Math.max(width, height) / 2;
  const centerX = width / 2;
  const centerY = height / 2;
  const radians = (angle * Math.PI) / 180;
  const gradient =
    kind === 0
      ? layerContext.createLinearGradient(
          centerX - radius * Math.cos(radians),
          centerY - radius * Math.sin(radians),
          centerX + radius * Math.cos(radians),
          centerY + radius * Math.sin(radians)
        )
      : layerContext.createRadialGradient(centerX, centerY, 0, centerX, centerY, radius);
  for (const stop of stops)
    gradient.addColorStop(
      stop.offset,
      `#${[...stop.color].map((value) => value.toString(16).padStart(2, '0')).join('')}`
    );
  layerContext.fillStyle = gradient;
  layerContext.fillRect(0, 0, width, height);
  const expectedCanvas = createCanvas(width, height);
  const expectedContext = expectedCanvas.getContext('2d');
  expectedContext.drawImage(sourceCanvas, 0, 0);
  expectedContext.drawImage(layer, 0, 0);
  const expected = expectedContext.getImageData(0, 0, width, height).data;
  for (let index = 0; index < expected.length; index += 4) {
    assert.ok(
      Math.abs(expected[index + 3] - rust[index + 3]) <= 2,
      `gradient ${kind} alpha differs at pixel ${index / 4}`
    );
    for (let channel = 0; channel < 3; channel++) {
      const actual = Math.round((rust[index + channel] * rust[index + 3]) / 255);
      const canvas = Math.round((expected[index + channel] * expected[index + 3]) / 255);
      assert.ok(
        Math.abs(actual - canvas) <= 2,
        `gradient ${kind} color differs at pixel ${index / 4}, channel ${channel}: ${actual} vs ${canvas}`
      );
    }
  }
}
const opaqueStops = [
  { offset: 0, color: new Uint8Array([255, 0, 0, 255]) },
  { offset: 0.35, color: new Uint8Array([0, 255, 0, 255]) },
  { offset: 1, color: new Uint8Array([0, 0, 255, 255]) }
];
await compareImageGradient(0, 37, opaqueStops);
await compareImageGradient(1, 0, opaqueStops);
await compareImageGradient(0, 0, [
  { offset: 0, color: new Uint8Array([255, 0, 0, 64]) },
  { offset: 1, color: new Uint8Array([0, 0, 255, 255]) }
]);
await compareImageGradient(1, 0, [
  { offset: 0, color: new Uint8Array([255, 0, 0, 64]) },
  { offset: 0.35, color: new Uint8Array([0, 255, 0, 128]) },
  { offset: 1, color: new Uint8Array([0, 0, 255, 255]) }
]);
await compareImageGradient(0, 0, [
  { offset: 0, color: new Uint8Array([255, 0, 0, 0]) },
  { offset: 1, color: new Uint8Array([0, 0, 255, 255]) }
]);

const imageOutline = await setGlyphOutline(imageBasic, 73, {
  width: 1,
  color: new Uint8Array([9, 30, 80, 200])
});
const outlinePreview = await getBakedGlyphPreview(imageOutline);
const outlinePixels = unpackGlyphPixels(outlinePreview.pixels);
const outlineMask = await outlineGlyphPixels(imageRaster, 1);
const outlineMaskPixels = unpackGlyphPixels(outlineMask);
const filledImageStroke = await createCompositeGlyphFromSettings(73, [{
  basic: imageRaster, outline: { width: 1, color: new Uint8Array([255, 255, 255, 255]) }
}], 'image');
const filledMask = await getCompositeGlyphLayer(filledImageStroke, 0, 'outline');
const filledPixels = unpackGlyphPixels(filledMask).pixels;
assert.equal(filledPixels[(4 + 1) * 4 + 3], 255);
assert.deepEqual(await getCompositeGlyphLayer(imageOutline, 0, 'outline'), filledMask);
for (const type of ['pattern', 'linear', 'radial'] as const) {
  const outline = {
    width: 1,
    color: new Uint8Array(4),
    ...(type === 'pattern'
      ? { pattern: { scale: 1, repetition: 0 as const, raster: patternRaster } }
      : { gradient: {
          kind: type === 'linear' ? 0 as const : 1 as const, angle: 0,
          stops: [{ offset: 0, color: new Uint8Array([255, 0, 0, 128]) }, { offset: 1, color: new Uint8Array([0, 0, 255, 255]) }]
        } })
  };
  const painted = await createGlyphFromSettings({ glyphId: 73, basic: imageRaster, outline });
  const mip = await createMultiLevelGlyphFromSettings(73, [{ basic: raster }, { basic: imageRaster, outline }]);
  const commands = await getCompositeGlyphDrawLayers(painted, 0);
  assert.deepEqual(await getCompositeGlyphDrawLayers(mip, 1), commands);
  const descriptor = await getCompositeGlyphOutlineDescriptor(painted, 0);
  assert.equal(commands.at(-1)?.kind, 'basic');
  const strokes = commands.slice(0, -1);
  assert.deepEqual(strokes.map(({ kind, xOffset, yOffset, intrinsicColor, tint }) =>
    [kind, xOffset, yOffset, intrinsicColor, tint]), type === 'pattern'
      ? [['outline', -1, -1, true, 0]]
      : [['outline', -1, -1, false, 0xff000080], ['outline', -1, -1, false, 0x0000ffff]]);
  if (type === 'pattern') assert.deepEqual(descriptor.pixels, strokes[0].pixels);
  else for (const [index, layer] of strokes.entries()) {
    assert.equal(layer.index, index);
    assert.deepEqual(layer.pixels, await gradientGlyphPixels(filledMask, type === 'linear' ? 0 : 1, 0, [0, 1], index));
  }
  const reference = createCanvas(4, 4).getContext('2d');
  const data = reference.createImageData(4, 4);
  data.data.set(filledPixels);
  reference.putImageData(data, 0, 0);
  reference.globalCompositeOperation = 'source-in';
  if (type === 'pattern') reference.fillStyle = '#14283c80';
  else {
    const gradient = type === 'linear' ? reference.createLinearGradient(0, 2, 4, 2) : reference.createRadialGradient(2, 2, 0, 2, 2, 2);
    gradient.addColorStop(0, '#ff000080');
    gradient.addColorStop(1, '#0000ffff');
    reference.fillStyle = gradient;
  }
  reference.fillRect(0, 0, 4, 4);
  reference.globalCompositeOperation = 'source-over';
  const checkPaint = (packed: Uint8Array) => {
    const expected = reference.getImageData(0, 0, 4, 4).data;
    const actual = unpackGlyphPixels(packed).pixels;
    assert.equal(actual.length, expected.length);
    for (let i = 0; i < expected.length; i += 4) {
      assert.ok(Math.abs(expected[i + 3] - actual[i + 3]) <= 2, type + ' stroke alpha');
      for (let c = i; c < i + 3; c++)
        assert.ok(Math.abs(expected[c] * expected[i + 3] - actual[c] * actual[i + 3]) <= 2 * 255, type + ' stroke color');
    }
  };
  checkPaint(descriptor.pixels);
  // Baked images keep the original outer ring under translucent source pixels.
  data.data.set(outlineMaskPixels.pixels);
  reference.putImageData(data, 0, 0);
  reference.globalCompositeOperation = 'source-in';
  reference.fillRect(0, 0, 4, 4);
  reference.globalCompositeOperation = 'source-over';
  reference.drawImage(imageCanvas, 0, 0, 2, 2, 1, 1, 2, 2);
  checkPaint((await getBakedGlyphPreview(painted)).pixels);
  assert.deepEqual(await setGlyphOutline(painted, 73, { width: 1, color: new Uint8Array([9, 30, 80, 200]) }), imageOutline);
  const replaced = (await applyGlyphChanges([painted], oneChange(73, 1, raster)))[0].binary;
  assert.deepEqual(replaced, await createGlyphFromSettings({ glyphId: 73, basic: raster, outline }));
}
const canvasOutline = createCanvas(outlineMaskPixels.width, outlineMaskPixels.height);
const canvasOutlineContext = canvasOutline.getContext('2d');
const outlineData = canvasOutlineContext.createImageData(outlineMaskPixels.width, outlineMaskPixels.height);
outlineData.data.set(outlineMaskPixels.pixels);
canvasOutlineContext.putImageData(outlineData, 0, 0);
canvasOutlineContext.globalCompositeOperation = 'source-in';
canvasOutlineContext.fillStyle = '#091e50c8';
canvasOutlineContext.fillRect(0, 0, outlineMaskPixels.width, outlineMaskPixels.height);
const canvasOutlineResult = createCanvas(4, 4);
const canvasOutlineResultContext = canvasOutlineResult.getContext('2d');
canvasOutlineResultContext.drawImage(canvasOutline, 0, 0);
canvasOutlineResultContext.drawImage(imageCanvas, 1, 1);
const rustOutlineResult = createCanvas(4, 4);
const rustOutlineContext = rustOutlineResult.getContext('2d');
const rustOutlineData = rustOutlineContext.createImageData(outlinePixels.width, outlinePixels.height);
rustOutlineData.data.set(outlinePixels.pixels);
rustOutlineContext.putImageData(rustOutlineData, 1 + outlinePreview.xOffset, 1 + outlinePreview.yOffset);
const canvasOutlinePixels = canvasOutlineResultContext.getImageData(0, 0, 4, 4).data;
const rustOutlinePixels = rustOutlineContext.getImageData(0, 0, 4, 4).data;
for (let index = 0; index < canvasOutlinePixels.length; index += 4) {
  assert.ok(Math.abs(canvasOutlinePixels[index + 3] - rustOutlinePixels[index + 3]) <= 2);
  for (let channel = 0; channel < 3; channel++) {
    const canvasPremultiplied = Math.round(
      (canvasOutlinePixels[index + channel] * canvasOutlinePixels[index + 3]) / 255
    );
    const rustPremultiplied = Math.round((rustOutlinePixels[index + channel] * rustOutlinePixels[index + 3]) / 255);
    assert.ok(Math.abs(canvasPremultiplied - rustPremultiplied) <= 2);
  }
}
const combinedGlyph = await setImageGlyphOutlineShadow(
  imageBasic,
  73,
  {
    width: 1,
    color: new Uint8Array([200, 10, 20, 255])
  },
  {
    blur: 1,
    offsetX: 1,
    offsetY: 1,
    color: new Uint8Array([9, 30, 80, 200])
  }
);
assert.deepEqual(await createGlyphFromSettings({
  glyphId: 73,
  basic: imageRaster,
  outline: { width: 1, color: new Uint8Array([200, 10, 20, 255]) },
  shadow: { blur: 1, offsetX: 1, offsetY: 1, color: new Uint8Array([9, 30, 80, 200]), baseOnly: true }
}), combinedGlyph);
const combinedFractionalGlyph = await setImageGlyphOutlineShadow(
  imageBasic,
  73,
  { width: 1, color: new Uint8Array([200, 10, 20, 255]) },
  { blur: 1, offsetX: 0.5, offsetY: 0.5, color: new Uint8Array([9, 30, 80, 200]) }
);
assert.deepEqual(await createGlyphFromSettings({
  glyphId: 73,
  basic: imageRaster,
  outline: { width: 1, color: new Uint8Array([200, 10, 20, 255]) },
  shadow: { blur: 1, offsetX: 0.5, offsetY: 0.5, color: new Uint8Array([9, 30, 80, 200]), baseOnly: true }
}), combinedFractionalGlyph);
const combinedFractionalDrawList = await getGlyphPreviewDrawList(combinedFractionalGlyph);
assert.deepEqual(
  combinedFractionalDrawList.map((command) => command.kind),
  ['shadow', 'outline', 'basic']
);
assert.deepEqual(
  combinedFractionalDrawList.map((command) => [command.x, command.y]),
  [
    [-2.5, -2.5],
    [-1, -1],
    [0, 0]
  ]
);
assert.deepEqual(section(combinedGlyph, 6), new Uint8Array([1, 0, 0, 0]));
const combinedReplaced = (await applyGlyphChanges([combinedGlyph], oneChange(73, 1, imageRaster)))[0].binary;
assert.ok(combinedReplaced);
assert.deepEqual(section(combinedReplaced, 6), new Uint8Array([1, 0, 0, 0]));
await assert.rejects(
  setImageGlyphOutlineShadow(
    imageBasic,
    73,
    { width: 0, color: new Uint8Array(4) },
    { blur: 1, offsetX: 0, offsetY: 0, color: new Uint8Array(4) }
  ),
  RangeError
);
await assert.rejects(applyGlyphChanges([imageBasic], oneChange(73, 7, new Uint8Array(23))), RangeError);
const combinedPreview = await getBakedGlyphPreview(combinedGlyph);
const combinedPixels = unpackGlyphPixels(combinedPreview.pixels);
canvasOutlineContext.putImageData(outlineData, 0, 0);
canvasOutlineContext.fillStyle = '#c80a14ff';
canvasOutlineContext.fillRect(0, 0, outlineMaskPixels.width, outlineMaskPixels.height);
const canvasCombined = createCanvas(canvasSide, canvasSide);
const canvasCombinedContext = canvasCombined.getContext('2d');
canvasCombinedContext.drawImage(canvasShadow, canvasPadding - 3 + 1, canvasPadding - 3 + 1);
canvasCombinedContext.drawImage(canvasOutline, canvasPadding - 1, canvasPadding - 1);
canvasCombinedContext.drawImage(imageCanvas, canvasPadding, canvasPadding);
const rustCombined = createCanvas(canvasSide, canvasSide);
const rustCombinedContext = rustCombined.getContext('2d');
const combinedData = rustCombinedContext.createImageData(combinedPixels.width, combinedPixels.height);
combinedData.data.set(combinedPixels.pixels);
rustCombinedContext.putImageData(
  combinedData,
  canvasPadding + combinedPreview.xOffset,
  canvasPadding + combinedPreview.yOffset
);
const canvasCombinedPixels = canvasCombinedContext.getImageData(0, 0, canvasSide, canvasSide).data;
const rustCombinedPixels = rustCombinedContext.getImageData(0, 0, canvasSide, canvasSide).data;
for (let index = 0; index < canvasCombinedPixels.length; index += 4) {
  assert.ok(
    Math.abs(canvasCombinedPixels[index + 3] - rustCombinedPixels[index + 3]) <= 2,
    `combined alpha differs at pixel ${index / 4}`
  );
  for (let channel = 0; channel < 3; channel++) {
    const canvasPremultiplied = Math.round(
      (canvasCombinedPixels[index + channel] * canvasCombinedPixels[index + 3]) / 255
    );
    const rustPremultiplied = Math.round((rustCombinedPixels[index + channel] * rustCombinedPixels[index + 3]) / 255);
    assert.ok(
      Math.abs(canvasPremultiplied - rustPremultiplied) <= 2,
      `combined color differs at pixel ${index / 4}, channel ${channel}`
    );
  }
}
const patternedCombined = await createGlyphFromSettings({
  glyphId: 73,
  basic: imageRaster,
  outline: { width: 1, color: new Uint8Array([200, 10, 20, 255]) },
  shadow: { blur: 1, offsetX: 1, offsetY: 1, color: new Uint8Array([9, 30, 80, 200]), baseOnly: true },
  pattern: { scale: 1, repetition: 0, raster: patternRaster, imageOverlay: true }
});
assert.deepEqual(
  (await getCompositeGlyphDrawLayers(patternedCombined, 0)).map(({ kind }) => kind),
  ['shadow', 'outline', 'basic', 'pattern']
);
const combinedPatternPreview = await getBakedGlyphPreview(patternedCombined);
const combinedPatternPixels = unpackGlyphPixels(combinedPatternPreview.pixels);
const patternedCanvas = createCanvas(canvasSide, canvasSide);
const patternedContext = patternedCanvas.getContext('2d');
patternedContext.drawImage(canvasCombined, 0, 0);
const patternLayer = createCanvas(2, 2);
const patternContext = patternLayer.getContext('2d');
patternContext.drawImage(imageCanvas, 0, 0);
patternContext.globalCompositeOperation = 'source-in';
patternContext.fillStyle = '#14283c80';
patternContext.fillRect(0, 0, 2, 2);
patternedContext.drawImage(patternLayer, canvasPadding, canvasPadding);
const expectedPattern = patternedContext.getImageData(
  canvasPadding + combinedPatternPreview.xOffset,
  canvasPadding + combinedPatternPreview.yOffset,
  combinedPatternPixels.width,
  combinedPatternPixels.height
).data;
for (let i = 0; i < expectedPattern.length; i += 4) {
  const actual = combinedPatternPixels.pixels;
  assert.ok(Math.abs(expectedPattern[i + 3] - actual[i + 3]) <= 2);
  for (let c = i; c < i + 3; c++)
    assert.ok(Math.abs(expectedPattern[c] * expectedPattern[i + 3] - actual[c] * actual[i + 3]) <= 2 * 255);
}
const composedInnerSettings = {
  blur: 1, offsetX: -0.5, offsetY: 1, color: new Uint8Array([10, 20, 30, 180]), composed: true
};
const composedInner = await setGlyphInnerShadow(patternedCombined, 73, composedInnerSettings);
assert.deepEqual(composedInner, await createGlyphFromSettings({
  glyphId: 73,
  basic: imageRaster,
  outline: { width: 1, color: new Uint8Array([200, 10, 20, 255]) },
  shadow: { blur: 1, offsetX: 1, offsetY: 1, color: new Uint8Array([9, 30, 80, 200]), baseOnly: true },
  pattern: { scale: 1, repetition: 0, raster: patternRaster, imageOverlay: true },
  innerShadow: composedInnerSettings
}));
const composedMask = await getCompositeGlyphInnerShadowDescriptor(composedInner, 0);
assert.equal(composedMask.xOffset, combinedPatternPreview.xOffset);
assert.equal(composedMask.yOffset, combinedPatternPreview.yOffset);
assert.deepEqual(composedMask.pixels, await innerShadowGlyphPixels(combinedPatternPreview.pixels, 1, -0.5, 1));
assert.deepEqual((await getBakedGlyphPreview(composedInner)).pixels,
  await applyInnerShadowGlyphPixels(combinedPatternPreview.pixels, 1, -0.5, 1, 0x0a141eb4));
assert.deepEqual(await setGlyphInnerShadow(composedInner, 73, null), patternedCombined);
assert.equal((await getCompositeGlyphDrawLayers(composedInner, 0)).at(-1)?.kind, 'innerShadow');
const fractionalPattern = await createGlyphFromSettings({
  glyphId: 73,
  basic: imageRaster,
  shadow: { blur: 1, offsetX: 0.5, offsetY: 0.5, color: new Uint8Array([9, 30, 80, 200]), baseOnly: true },
  pattern: { scale: 1, repetition: 0, raster: patternRaster, imageOverlay: true }
});
const fractionalLayers = await getCompositeGlyphDrawLayers(fractionalPattern, 0);
assert.deepEqual(
  fractionalLayers.map(({ kind, xOffset, yOffset, intrinsicColor }) => [kind, xOffset, yOffset, intrinsicColor]),
  [['shadow', -2.5, -2.5, false], ['basic', 0, 0, true], ['pattern', 0, 0, true]]
);
assert.equal(fractionalLayers[0].tint, 0x091e50c8);
// The composite mask is white and the preview mask black before tinting.
const maskAlpha = (bytes: Uint8Array) => bytes.filter((_, index) => index < 4 || index % 4 === 3);
assert.deepEqual(maskAlpha(fractionalLayers[0].pixels), maskAlpha(fractionalDrawList[0].pixels));
assert.deepEqual(fractionalLayers[1].pixels, imageRaster);
assert.deepEqual(fractionalLayers[2].pixels, await fillPatternGlyphPixels(imageRaster, patternRaster, 1, 'repeat'));
const combinedGradientGlyph = await setImageGlyphGradient(combinedGlyph, 73, {
  kind: 0,
  angle: 0,
  stops: [
    { offset: 0, color: new Uint8Array([255, 0, 0, 255]) },
    { offset: 1, color: new Uint8Array([0, 0, 255, 255]) }
  ]
});
const combinedOneBatch = await setImageGlyphOutlineShadowGradient(
  imageBasic,
  73,
  { width: 1, color: new Uint8Array([200, 10, 20, 255]) },
  { blur: 1, offsetX: 1, offsetY: 1, color: new Uint8Array([9, 30, 80, 200]) },
  {
    kind: 0,
    angle: 0,
    stops: [
      { offset: 0, color: new Uint8Array([255, 0, 0, 255]) },
      { offset: 1, color: new Uint8Array([0, 0, 255, 255]) }
    ]
  }
);
assert.deepEqual(combinedOneBatch, combinedGradientGlyph);
assert.deepEqual(await createGlyphFromSettings({
  glyphId: 73,
  basic: imageRaster,
  outline: { width: 1, color: new Uint8Array([200, 10, 20, 255]) },
  shadow: { blur: 1, offsetX: 1, offsetY: 1, color: new Uint8Array([9, 30, 80, 200]), baseOnly: true },
  gradient: {
    kind: 0,
    angle: 0,
    imageOverlay: true,
    stops: [
      { offset: 0, color: new Uint8Array([255, 0, 0, 255]) },
      { offset: 1, color: new Uint8Array([0, 0, 255, 255]) }
    ]
  }
}), combinedOneBatch);
await assert.rejects(applyGlyphChanges([imageBasic], oneChange(73, 9, new Uint8Array(39))), RangeError);
const combinedGradientPreview = await getBakedGlyphPreview(combinedGradientGlyph);
const combinedGradientPixels = unpackGlyphPixels(combinedGradientPreview.pixels);
const canvasCombinedGradient = createCanvas(canvasSide, canvasSide);
const canvasCombinedGradientContext = canvasCombinedGradient.getContext('2d');
canvasCombinedGradientContext.drawImage(canvasShadow, canvasPadding - 3 + 1, canvasPadding - 3 + 1);
canvasCombinedGradientContext.drawImage(canvasOutline, canvasPadding - 1, canvasPadding - 1);
canvasCombinedGradientContext.drawImage(imageCanvas, canvasPadding, canvasPadding);
canvasCombinedGradientContext.drawImage(gradientLayer, canvasPadding, canvasPadding);
const rustCombinedGradient = createCanvas(canvasSide, canvasSide);
const rustCombinedGradientContext = rustCombinedGradient.getContext('2d');
const combinedGradientData = rustCombinedGradientContext.createImageData(
  combinedGradientPixels.width,
  combinedGradientPixels.height
);
combinedGradientData.data.set(combinedGradientPixels.pixels);
rustCombinedGradientContext.putImageData(
  combinedGradientData,
  canvasPadding + combinedGradientPreview.xOffset,
  canvasPadding + combinedGradientPreview.yOffset
);
const expectedCombinedGradient = canvasCombinedGradientContext.getImageData(0, 0, canvasSide, canvasSide).data;
const actualCombinedGradient = rustCombinedGradientContext.getImageData(0, 0, canvasSide, canvasSide).data;
for (let index = 0; index < expectedCombinedGradient.length; index += 4) {
  assert.ok(
    Math.abs(expectedCombinedGradient[index + 3] - actualCombinedGradient[index + 3]) <= 2,
    `combined image gradient alpha differs at pixel ${index / 4}`
  );
  for (let channel = 0; channel < 3; channel++) {
    const expected = Math.round(
      (expectedCombinedGradient[index + channel] * expectedCombinedGradient[index + 3]) / 255
    );
    const actual = Math.round((actualCombinedGradient[index + channel] * actualCombinedGradient[index + 3]) / 255);
    assert.ok(
      Math.abs(expected - actual) <= 2,
      `combined image gradient color differs at pixel ${index / 4}, channel ${channel}`
    );
  }
}
for (const effect of ['outline', 'shadow'] as const) {
  const outline = effect === 'outline' ? { width: 1, color: new Uint8Array([200, 10, 20, 255]) } : undefined;
  const shadow =
    effect === 'shadow' ? { blur: 1, offsetX: 1, offsetY: 1, color: new Uint8Array([9, 30, 80, 200]) } : undefined;
  const gradient = {
    kind: 0 as const,
    angle: 0,
    stops: [
      { offset: 0, color: new Uint8Array([255, 0, 0, 255]) },
      { offset: 1, color: new Uint8Array([0, 0, 255, 255]) }
    ]
  };
  const binary = await setImageGlyphGradientEffects(imageBasic, 73, { outline, shadow }, gradient);
  assert.deepEqual(section(binary, 7), new Uint8Array([1, 0, 0, 0]));
  if (shadow) assert.deepEqual(section(binary, 6), new Uint8Array([1, 0, 0, 0]));
  const preview = await getBakedGlyphPreview(binary);
  const pixels = unpackGlyphPixels(preview.pixels);
  const expectedCanvas = createCanvas(canvasSide, canvasSide);
  const expectedContext = expectedCanvas.getContext('2d');
  if (shadow) expectedContext.drawImage(canvasShadow, canvasPadding - 3 + 1, canvasPadding - 3 + 1);
  if (outline) expectedContext.drawImage(canvasOutline, canvasPadding - 1, canvasPadding - 1);
  expectedContext.drawImage(imageCanvas, canvasPadding, canvasPadding);
  expectedContext.drawImage(gradientLayer, canvasPadding, canvasPadding);
  const actualCanvas = createCanvas(canvasSide, canvasSide);
  const actualContext = actualCanvas.getContext('2d');
  const data = actualContext.createImageData(pixels.width, pixels.height);
  data.data.set(pixels.pixels);
  actualContext.putImageData(data, canvasPadding + preview.xOffset, canvasPadding + preview.yOffset);
  const expected = expectedContext.getImageData(0, 0, canvasSide, canvasSide).data;
  const actual = actualContext.getImageData(0, 0, canvasSide, canvasSide).data;
  for (let index = 0; index < expected.length; index += 4) {
    assert.ok(Math.abs(expected[index + 3] - actual[index + 3]) <= 2, `${effect} alpha differs at pixel ${index / 4}`);
    for (let channel = 0; channel < 3; channel++) {
      const expectedColor = Math.round((expected[index + channel] * expected[index + 3]) / 255);
      const actualColor = Math.round((actual[index + channel] * actual[index + 3]) / 255);
      assert.ok(
        Math.abs(expectedColor - actualColor) <= 2,
        `${effect} color differs at pixel ${index / 4}, channel ${channel}`
      );
    }
  }
}
await assert.rejects(applyGlyphChanges([imageBasic], oneChange(73, 10, new Uint8Array(27))), RangeError);
let multiLevelImage = imageBasic;
let mipLevel = 0;
for (const mip of [
  { size: 1, outline: 0.5, blur: 0.5, offset: 1 },
  { size: 4, outline: 2, blur: 2, offset: 2 }
]) {
  const sourceCanvas = createCanvas(mip.size, mip.size);
  const sourceContext = sourceCanvas.getContext('2d');
  sourceContext.drawImage(imageCanvas, 0, 0, mip.size, mip.size);
  const sourcePixels = sourceContext.getImageData(0, 0, mip.size, mip.size).data;
  const sourceRaster = packGlyphPixels({ width: mip.size, height: mip.size, pixels: new Uint8Array(sourcePixels) });
  const sourceBinary = await createBasicGlyphBinary(73, sourceRaster);
  mipLevel++;
  multiLevelImage = await setMipImageGlyphEffects(multiLevelImage, 73, mipLevel, sourceRaster, {
    outline: { width: mip.outline, color: new Uint8Array([200, 10, 20, 255]) },
    shadow: { blur: mip.blur, offsetX: mip.offset, offsetY: mip.offset, color: new Uint8Array([9, 30, 80, 200]) },
    gradient: {
      kind: 0,
      angle: 0,
      stops: [
        { offset: 0, color: new Uint8Array([255, 0, 0, 255]) },
        { offset: 1, color: new Uint8Array([0, 0, 255, 255]) }
      ]
    }
  });
  const effected = await setImageGlyphOutlineShadowGradient(
    sourceBinary,
    73,
    { width: mip.outline, color: new Uint8Array([200, 10, 20, 255]) },
    { blur: mip.blur, offsetX: mip.offset, offsetY: mip.offset, color: new Uint8Array([9, 30, 80, 200]) },
    {
      kind: 0,
      angle: 0,
      stops: [
        { offset: 0, color: new Uint8Array([255, 0, 0, 255]) },
        { offset: 1, color: new Uint8Array([0, 0, 255, 255]) }
      ]
    }
  );
  const outlineMask = unpackGlyphPixels(await outlineGlyphPixels(sourceRaster, mip.outline));
  const outlineCanvas = createCanvas(outlineMask.width, outlineMask.height);
  const outlineContext = outlineCanvas.getContext('2d');
  const outlineData = outlineContext.createImageData(outlineMask.width, outlineMask.height);
  outlineData.data.set(outlineMask.pixels);
  outlineContext.putImageData(outlineData, 0, 0);
  outlineContext.globalCompositeOperation = 'source-in';
  outlineContext.fillStyle = '#c80a14ff';
  outlineContext.fillRect(0, 0, outlineMask.width, outlineMask.height);
  const shadowMask = unpackGlyphPixels(await blurGlyphPixels(sourceRaster, mip.blur));
  const shadowCanvas = createCanvas(shadowMask.width, shadowMask.height);
  const shadowContext = shadowCanvas.getContext('2d');
  const shadowData = shadowContext.createImageData(shadowMask.width, shadowMask.height);
  shadowData.data.set(shadowMask.pixels);
  shadowContext.putImageData(shadowData, 0, 0);
  shadowContext.globalCompositeOperation = 'source-in';
  shadowContext.fillStyle = '#091e50c8';
  shadowContext.fillRect(0, 0, shadowMask.width, shadowMask.height);
  const gradientCanvas = createCanvas(mip.size, mip.size);
  const gradientContext = gradientCanvas.getContext('2d');
  gradientContext.drawImage(sourceCanvas, 0, 0);
  gradientContext.globalCompositeOperation = 'source-in';
  const gradient = gradientContext.createLinearGradient(0, mip.size / 2, mip.size, mip.size / 2);
  gradient.addColorStop(0, '#ff0000ff');
  gradient.addColorStop(1, '#0000ffff');
  gradientContext.fillStyle = gradient;
  gradientContext.fillRect(0, 0, mip.size, mip.size);
  const padding = Math.ceil(mip.blur * 3) + mip.offset;
  const side = mip.size + padding * 2;
  const expectedCanvas = createCanvas(side, side);
  const expectedContext = expectedCanvas.getContext('2d');
  expectedContext.drawImage(
    shadowCanvas,
    padding - Math.ceil(mip.blur * 3) + mip.offset,
    padding - Math.ceil(mip.blur * 3) + mip.offset
  );
  expectedContext.drawImage(outlineCanvas, padding - Math.ceil(mip.outline), padding - Math.ceil(mip.outline));
  expectedContext.drawImage(sourceCanvas, padding, padding);
  expectedContext.drawImage(gradientCanvas, padding, padding);
  const preview = await getBakedGlyphPreview(effected);
  assert.deepEqual(await getBakedGlyphPreview(multiLevelImage, mipLevel), preview);
  const mipAtlas = await packBakedGlyphs([multiLevelImage], mipLevel);
  assert.ok(mipAtlas);
  assert.deepEqual(
    { xOffset: mipAtlas.placements[0].xOffset, yOffset: mipAtlas.placements[0].yOffset },
    { xOffset: preview.xOffset, yOffset: preview.yOffset }
  );
  const baked = unpackGlyphPixels(preview.pixels);
  const actualCanvas = createCanvas(side, side);
  const actualContext = actualCanvas.getContext('2d');
  const bakedData = actualContext.createImageData(baked.width, baked.height);
  bakedData.data.set(baked.pixels);
  actualContext.putImageData(bakedData, padding + preview.xOffset, padding + preview.yOffset);
  const expected = expectedContext.getImageData(0, 0, side, side).data;
  const actual = actualContext.getImageData(0, 0, side, side).data;
  for (let index = 0; index < expected.length; index += 4) {
    assert.ok(
      Math.abs(expected[index + 3] - actual[index + 3]) <= 2,
      `${mip.size}px mip alpha differs at pixel ${index / 4}`
    );
    for (let channel = 0; channel < 3; channel++) {
      const expectedColor = Math.round((expected[index + channel] * expected[index + 3]) / 255);
      const actualColor = Math.round((actual[index + channel] * actual[index + 3]) / 255);
      assert.ok(
        Math.abs(expectedColor - actualColor) <= 2,
        `${mip.size}px mip color differs at pixel ${index / 4}, channel ${channel}`
      );
    }
  }
  for (const effect of ['shadow', 'outline'] as const) {
    const binary = await setMipImageGlyphEffects(sourceBinary, 73, mipLevel, sourceRaster, {
      outline: effect === 'outline' ? { width: mip.outline, color: new Uint8Array([200, 10, 20, 255]) } : undefined,
      shadow:
        effect === 'shadow'
          ? { blur: mip.blur, offsetX: mip.offset, offsetY: mip.offset, color: new Uint8Array([9, 30, 80, 200]) }
          : undefined
    });
    const singlePreview = await getBakedGlyphPreview(binary, mipLevel);
    const singlePixels = unpackGlyphPixels(singlePreview.pixels);
    const canvas = createCanvas(side, side);
    const context = canvas.getContext('2d');
    if (effect === 'shadow')
      context.drawImage(
        shadowCanvas,
        padding - Math.ceil(mip.blur * 3) + mip.offset,
        padding - Math.ceil(mip.blur * 3) + mip.offset
      );
    else context.drawImage(outlineCanvas, padding - Math.ceil(mip.outline), padding - Math.ceil(mip.outline));
    context.drawImage(sourceCanvas, padding, padding);
    const actualCanvas = createCanvas(side, side);
    const actualContext = actualCanvas.getContext('2d');
    const data = actualContext.createImageData(singlePixels.width, singlePixels.height);
    data.data.set(singlePixels.pixels);
    actualContext.putImageData(data, padding + singlePreview.xOffset, padding + singlePreview.yOffset);
    const expectedPixels = context.getImageData(0, 0, side, side).data;
    const actualPixels = actualContext.getImageData(0, 0, side, side).data;
    for (let index = 0; index < expectedPixels.length; index += 4) {
      assert.ok(
        Math.abs(expectedPixels[index + 3] - actualPixels[index + 3]) <= 2,
        `${mip.size}px ${effect} mip alpha differs at pixel ${index / 4}`
      );
      for (let channel = 0; channel < 3; channel++) {
        const expectedColor = Math.round((expectedPixels[index + channel] * expectedPixels[index + 3]) / 255);
        const actualColor = Math.round((actualPixels[index + channel] * actualPixels[index + 3]) / 255);
        assert.ok(
          Math.abs(expectedColor - actualColor) <= 2,
          `${mip.size}px ${effect} mip color differs at pixel ${index / 4}, channel ${channel}`
        );
      }
    }
  }
}
assert.deepEqual(await getBakedGlyphPreview(multiLevelImage), await getBakedGlyphPreview(imageBasic));
assert.ok((await getBakedGlyphPreview(multiLevelImage, 1)).pixels.length > 0);
const multiLevelAtlas = await packBakedGlyphLevels([
  { binary: multiLevelImage, level: 0 },
  { binary: multiLevelImage, level: 1 },
  { binary: multiLevelImage, level: 2 }
]);
assert.ok(multiLevelAtlas);
assert.deepEqual(
  multiLevelAtlas.placements.map(({ level, glyphId }) => [level, glyphId]),
  [
    [0, 73],
    [1, 73],
    [2, 73]
  ]
);
const multiAtlasPixels = unpackGlyphPixels(multiLevelAtlas.atlas);
for (const placement of multiLevelAtlas.placements) {
  const preview = await getBakedGlyphPreview(multiLevelImage, placement.level);
  const pixels = unpackGlyphPixels(preview.pixels);
  assert.deepEqual(
    [placement.xOffset, placement.yOffset, placement.width, placement.height],
    [preview.xOffset, preview.yOffset, pixels.width, pixels.height]
  );
  for (let row = 0; row < pixels.height; row++) {
    const start = ((placement.y + row) * multiAtlasPixels.width + placement.x) * 4;
    assert.deepEqual(
      multiAtlasPixels.pixels.subarray(start, start + pixels.width * 4),
      pixels.pixels.subarray(row * pixels.width * 4, (row + 1) * pixels.width * 4)
    );
  }
}
const clippedAtlas = await packBakedGlyphLevels([
  { binary: multiLevelImage, level: 1, crop: { x: 0, y: 0, width: 1, height: 1 } }
]);
assert.ok(clippedAtlas);
assert.deepEqual(
  clippedAtlas.placements.map(({ xOffset, yOffset, width, height }) => [xOffset, yOffset, width, height]),
  [[0, 0, 1, 1]]
);
const clippedPixels = unpackGlyphPixels(clippedAtlas.atlas);
const clippedPlacement = clippedAtlas.placements[0];
const sourcePreview = await getBakedGlyphPreview(multiLevelImage, 1);
const sourcePreviewPixels = unpackGlyphPixels(sourcePreview.pixels);
const sourceX = -sourcePreview.xOffset;
const sourceY = -sourcePreview.yOffset;
assert.deepEqual(
  clippedPixels.pixels.subarray(
    (clippedPlacement.y * clippedPixels.width + clippedPlacement.x) * 4,
    (clippedPlacement.y * clippedPixels.width + clippedPlacement.x) * 4 + 4
  ),
  sourcePreviewPixels.pixels.subarray(
    (sourceY * sourcePreviewPixels.width + sourceX) * 4,
    (sourceY * sourcePreviewPixels.width + sourceX) * 4 + 4
  )
);
await assert.rejects(
  packBakedGlyphLevels([{ binary: multiLevelImage, level: 1, crop: { x: 0, y: 0, width: 4097, height: 1 } }]),
  RangeError
);
await assert.rejects(
  packBakedGlyphLevels([
    { binary: multiLevelImage, level: 1 },
    { binary: multiLevelImage, level: 1 }
  ]),
  RangeError
);
const levelTwoBefore = await getBakedGlyphPreview(multiLevelImage, 2);
const plainMipRaster = packGlyphPixels({ width: 1, height: 1, pixels: new Uint8Array([12, 34, 56, 128]) });
multiLevelImage = await setMipImageGlyphEffects(multiLevelImage, 73, 1, plainMipRaster, {});
assert.deepEqual(await getBakedGlyphPreview(multiLevelImage, 1), {
  xOffset: 0,
  yOffset: 0,
  pixels: plainMipRaster
});
assert.deepEqual(await getBakedGlyphPreview(multiLevelImage, 2), levelTwoBefore);

// Characterize the editor's composite bake against raw image mip effects.
globalThis.OffscreenCanvas = class {
  constructor(width: number, height: number) {
    return createCanvas(width, height);
  }
} as typeof OffscreenCanvas;
const { fillOutlineInterior } =
  await import('../../../../../apps/desktop/src/renderer/components/app-container/renderer/working-screen/detail-section/bitmap-font-details/edit-bitmap-font-dialog/edit-content/export/__tests__/legacy-fill-outline-interior');
const compositeParityResults: string[] = [];
for (const mip of [
  { size: 1, outline: 0.5, blur: 0.5, offset: 1 },
  { size: 4, outline: 2, blur: 2, offset: 2 }
]) {
  const sourceCanvas = createCanvas(mip.size, mip.size);
  const sourceContext = sourceCanvas.getContext('2d');
  sourceContext.drawImage(imageCanvas, 0, 0, mip.size, mip.size);
  const sourcePixels = new Uint8Array(sourceContext.getImageData(0, 0, mip.size, mip.size).data);
  const sourceRaster = packGlyphPixels({ width: mip.size, height: mip.size, pixels: sourcePixels });
  const outlineRaster = unpackGlyphPixels(await outlineGlyphPixels(sourceRaster, mip.outline));
  const outlineRadius = Math.ceil(mip.outline);
  const outlineCanvas = createCanvas(outlineRaster.width, outlineRaster.height);
  const outlineContext = outlineCanvas.getContext('2d');
  const outlineData = outlineContext.createImageData(outlineRaster.width, outlineRaster.height);
  outlineData.data.set(outlineRaster.pixels);
  outlineContext.putImageData(outlineData, 0, 0);
  const fillMask = createCanvas(mip.size, mip.size);
  const fillContext = fillMask.getContext('2d');
  fillContext.drawImage(sourceCanvas, 0, 0);
  fillContext.globalCompositeOperation = 'source-in';
  fillContext.fillStyle = '#ffffff';
  fillContext.fillRect(0, 0, mip.size, mip.size);
  fillOutlineInterior(outlineCanvas as OffscreenCanvas, fillMask as OffscreenCanvas, outlineRadius, outlineRadius);
  const fullOutline = new Uint8Array(outlineContext.getImageData(0, 0, outlineRaster.width, outlineRaster.height).data);
  const fullOutlineRaster = packGlyphPixels({
    width: outlineRaster.width,
    height: outlineRaster.height,
    pixels: fullOutline
  });
  const stops = [0, 1];
  const gradientMasks = await Promise.all(stops.map((index) => gradientGlyphPixels(sourceRaster, 0, 0, stops, index)));
  const padding = 16;
  const side = mip.size + padding * 2;
  for (const effects of [
    { outline: false, shadow: true, gradient: false },
    { outline: true, shadow: false, gradient: false },
    { outline: false, shadow: false, gradient: true },
    { outline: true, shadow: true, gradient: false },
    { outline: true, shadow: false, gradient: true },
    { outline: false, shadow: true, gradient: true },
    { outline: true, shadow: true, gradient: true }
  ]) {
    const tints = new Map<number, Map<number, number>>();
    if (effects.outline) tints.set(CompositeGlyphEffect.Stroke, new Map([[2, 0xc80a14ff]]));
    if (effects.shadow)
      tints.set(
        CompositeGlyphEffect.Shadow,
        new Map([
          [0, 0x091e50c8],
          [1, 0x091e50c8]
        ])
      );
    if (effects.gradient)
      tints.set(
        CompositeGlyphEffect.Fill,
        new Map([
          [4, 0xff0000ff],
          [5, 0x0000ffff]
        ])
      );
    const composite = new GlyphComposite(side, side, tints);
    const addLayer = (effect: number, sprite: number, packed: Uint8Array, x: number, y: number): void => {
      const raster = unpackGlyphPixels(packed);
      composite.add(
        effect,
        { sprite, x: 0, y: 0, width: raster.width, height: raster.height, xOffset: x, yOffset: y },
        raster.pixels
      );
    };
    if (effects.shadow) {
      const radius = Math.ceil(Math.fround(Math.fround(mip.blur) * 3));
      addLayer(
        CompositeGlyphEffect.Shadow,
        0,
        await blurGlyphPixels(sourceRaster, mip.blur),
        padding + mip.offset - radius,
        padding + mip.offset - radius
      );
      if (effects.outline)
        addLayer(
          CompositeGlyphEffect.Shadow,
          1,
          await blurGlyphPixels(fullOutlineRaster, mip.blur),
          padding - outlineRadius + mip.offset - radius,
          padding - outlineRadius + mip.offset - radius
        );
    }
    if (effects.outline)
      addLayer(CompositeGlyphEffect.Stroke, 2, fullOutlineRaster, padding - outlineRadius, padding - outlineRadius);
    addLayer(CompositeGlyphEffect.Image, 3, sourceRaster, padding, padding);
    if (effects.gradient)
      gradientMasks.forEach((mask, index) => addLayer(CompositeGlyphEffect.Fill, 4 + index, mask, padding, padding));
    const binary = await setMipImageGlyphEffects(imageBasic, 73, 1, sourceRaster, {
      composite: true,
      outline: effects.outline ? { width: mip.outline, color: new Uint8Array([200, 10, 20, 255]) } : undefined,
      shadow: effects.shadow
        ? { blur: mip.blur, offsetX: mip.offset, offsetY: mip.offset, color: new Uint8Array([9, 30, 80, 200]) }
        : undefined,
      gradient: effects.gradient
        ? {
            kind: 0,
            angle: 0,
            stops: [
              { offset: 0, color: new Uint8Array([255, 0, 0, 255]) },
              { offset: 1, color: new Uint8Array([0, 0, 255, 255]) }
            ]
          }
        : undefined
    });
    const binaryView = new DataView(binary.buffer, binary.byteOffset, binary.byteLength);
    const kinds = new Set<number>();
    let filledMarkerOffset = -1;
    let outlineShadowEntry = -1;
    for (let index = 0; index < binaryView.getUint16(6, true); index++) {
      const entry = 20 + index * 12;
      if (binaryView.getUint16(entry + 2, true) === 1) {
        const kind = binaryView.getUint16(entry, true);
        kinds.add(kind);
        if (kind === 8) filledMarkerOffset = binaryView.getUint32(entry + 4, true);
        if (kind === 9) outlineShadowEntry = entry;
      }
    }
    assert.equal(kinds.has(6), false);
    assert.equal(kinds.has(7), false);
    assert.equal(kinds.has(5), effects.gradient);
    assert.equal(kinds.has(8), effects.outline);
    assert.equal(kinds.has(9), effects.outline && effects.shadow);
    if (mip.size === 1 && effects.outline && !effects.shadow && !effects.gradient) {
      const damaged = binary.slice();
      damaged[filledMarkerOffset] = 2;
      assert.equal(await isValidGlyphBinary(damaged), false);
    }
    if (mip.size === 1 && effects.outline && effects.shadow && !effects.gradient) {
      const damaged = binary.slice();
      damaged[binaryView.getUint32(outlineShadowEntry + 4, true) + 12] ^= 1;
      assert.equal(await isValidGlyphBinary(damaged), false);
    }
    const preview = await getBakedGlyphPreview(binary, 1);
    const baked = unpackGlyphPixels(preview.pixels);
    const output = new Uint8Array(side * side * 4);
    for (let y = 0; y < baked.height; y++)
      for (let x = 0; x < baked.width; x++) {
        const targetX = padding + preview.xOffset + x;
        const targetY = padding + preview.yOffset + y;
        if (targetX < 0 || targetY < 0 || targetX >= side || targetY >= side) continue;
        output.set(
          baked.pixels.subarray((y * baked.width + x) * 4, (y * baked.width + x + 1) * 4),
          (targetY * side + targetX) * 4
        );
      }
    const croppedAtlas = await packBakedGlyphLevels([
      {
        binary,
        level: 1,
        crop: { x: -padding, y: -padding, width: side, height: side }
      }
    ]);
    assert.ok(croppedAtlas);
    const croppedPlacement = croppedAtlas.placements[0];
    assert.deepEqual(
      [croppedPlacement.xOffset, croppedPlacement.yOffset, croppedPlacement.width, croppedPlacement.height],
      [0, 0, side, side]
    );
    const croppedAtlasPixels = unpackGlyphPixels(croppedAtlas.atlas);
    for (let row = 0; row < side; row++) {
      const start = ((croppedPlacement.y + row) * croppedAtlasPixels.width + croppedPlacement.x) * 4;
      assert.deepEqual(
        croppedAtlasPixels.pixels.subarray(start, start + side * 4),
        output.subarray(row * side * 4, (row + 1) * side * 4)
      );
    }
    const expected = legacyGlyphBake(composite);
    const rustBaked = (await bakeGlyphComposites([[composite]]))[0][0] as Uint8Array;
    assert.equal(rustBaked.length, expected.length);
    for (let index = 0; index < expected.length; index++)
      assert.ok(
        Math.abs(rustBaked[index] - expected[index]) <= 2,
        `${mip.size}px Rust layer bake differs for ${JSON.stringify(effects)} at byte ${index}`
      );
    let maximum = 0;
    let maximumIndex = 0;
    for (let index = 0; index < output.length; index += 4) {
      const alphaDifference = Math.abs(output[index + 3] - expected[index + 3]);
      if (alphaDifference > maximum) {
        maximum = alphaDifference;
        maximumIndex = index;
      }
      for (let channel = 0; channel < 3; channel++) {
        const difference = Math.abs(
          Math.round((output[index + channel] * output[index + 3]) / 255) -
            Math.round((expected[index + channel] * expected[index + 3]) / 255)
        );
        if (difference > maximum) {
          maximum = difference;
          maximumIndex = index;
        }
      }
    }
    compositeParityResults.push(`${mip.size}px ${JSON.stringify(effects)} maximum=${maximum}`);
    assert.ok(
      maximum <= 2,
      `${mip.size}px composite parity changed for ${JSON.stringify(effects)}: ${maximum} at ${maximumIndex / 4} ${Array.from(output.subarray(maximumIndex, maximumIndex + 4))} vs ${Array.from(expected.subarray(maximumIndex, maximumIndex + 4))}`
    );
  }
}
process.stdout.write(`Image mip composite parity: ${compositeParityResults.join('; ')}\n`);
assert.deepEqual(await getBakedGlyphPreview(multiLevelImage), await getBakedGlyphPreview(imageBasic));
await assert.rejects(setMipImageGlyphEffects(imageBasic, 73, 0, imageRaster, {}), RangeError);
await assert.rejects(applyGlyphChanges([imageBasic], oneChange(73, 11, new Uint8Array(51))), RangeError);
const imageAtlas = await packBakedGlyphs([imageWithShadow]);
assert.ok(imageAtlas);
const imagePlacement = imageAtlas.placements[0];
assert.deepEqual(
  { xOffset: imagePlacement.xOffset, yOffset: imagePlacement.yOffset },
  { xOffset: imagePreview.xOffset, yOffset: imagePreview.yOffset }
);
const imageAtlasPixels = unpackGlyphPixels(imageAtlas.atlas);
for (let row = 0; row < imagePlacement.height; row++) {
  const start = ((imagePlacement.y + row) * imageAtlasPixels.width + imagePlacement.x) * 4;
  assert.deepEqual(
    imageAtlasPixels.pixels.subarray(start, start + imagePlacement.width * 4),
    imagePreviewPixels.pixels.subarray(row * imagePlacement.width * 4, (row + 1) * imagePlacement.width * 4)
  );
}

const replacementRaster = packGlyphPixels({
  width: 2,
  height: 1,
  pixels: new Uint8Array([10, 40, 90, 200, 200, 60, 20, 255])
});
const replaced = (await applyGlyphChanges([parityGlyph], oneChange(71, 1, replacementRaster)))[0].binary;
assert.ok(replaced);
assert.equal(await isValidGlyphBinary(replaced), true);
assert.deepEqual(section(replaced, 1), replacementRaster);
assert.ok(section(replaced, 2) && section(replaced, 4) && section(replaced, 5));
assert.deepEqual(section(replaced, 5)?.subarray(28, 32), new Uint8Array([2, 0, 1, 0]));
const emptyRaster = packGlyphPixels({ width: 0, height: 0, pixels: new Uint8Array() });
const emptyGlyph = await createBasicGlyphBinary(32, emptyRaster);
assert.deepEqual(await getBakedGlyphPreview(emptyGlyph), { xOffset: 0, yOffset: 0, pixels: emptyRaster });
const outlinedEmpty = (await applyGlyphChanges([emptyGlyph], oneChange(32, 4, outlinePayload)))[0].binary;
assert.ok(outlinedEmpty);
assert.equal(await isValidGlyphBinary(outlinedEmpty), true);
assert.deepEqual(section(outlinedEmpty, 3)?.subarray(4), emptyRaster);
const bakedAtlas = await packBakedGlyphs([outlined, emptyGlyph]);
assert.ok(bakedAtlas);
assert.equal(bakedAtlas.placements.length, 2);
const placedA = bakedAtlas.placements.find((placement) => placement.glyphId === 65);
const placedSpace = bakedAtlas.placements.find((placement) => placement.glyphId === 32);
assert.ok(placedA && placedSpace);
assert.deepEqual(
  { xOffset: placedA.xOffset, yOffset: placedA.yOffset, width: placedA.width, height: placedA.height },
  { xOffset: -1, yOffset: -1, width: 3, height: 3 }
);
assert.deepEqual({ width: placedSpace.width, height: placedSpace.height }, { width: 0, height: 0 });
const atlasPixels = unpackGlyphPixels(bakedAtlas.atlas);
const center = ((placedA.y + 1) * atlasPixels.width + placedA.x + 1) * 4;
assert.deepEqual(atlasPixels.pixels.subarray(center, center + 4), raster.subarray(4));
await assert.rejects(packBakedGlyphs([glyph, glyph]), RangeError);
await assert.rejects(packBakedGlyphs([glyph], 1), RangeError);

process.stdout.write('Glyph binary TypeScript/WASM bridge, batch update, baked atlas, and compositor parity passed\n');
