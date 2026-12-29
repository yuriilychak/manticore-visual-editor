import { encodeAtlasPage, prepareAtlasPage } from '../../../../texture/atlas-output-pipeline/src/index';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas';
import { build } from 'esbuild';

import {
  dxt5_compress_chunk,
  dxt5_prepare,
  etc2_compress_chunk,
  etc2_prepare,
  initSync as initCompressor,
  tex_finalize,
  tex_init
} from '../../../../texture/texture-compressor/adapter/src/wasm_glue';
import { TextureCompressor } from '../../../../texture/texture-compressor/adapter/src/texture-compressor';
import {
  apply_color_margin,
  initSync as initMargins
} from '../../../../texture/texture-atlas-clusterizer/adapter/src/wasm_glue';
import { TextureAtlasClusterizer } from '../../../../texture/texture-atlas-clusterizer/adapter/src/index';
import { BrowserWorkerThread } from './browserWorkerThreadHost.mts';
import { packGlyphPixels, unpackGlyphPixels } from '../src/packedGlyphPixels';
import { writeRuntimeFont } from './fixtures/runtimeBinary';
import { type RuntimeGlyph } from '../src/types';

const FONT_PATH = process.env.MANTICORE_SMOKE_FONT ?? '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';
const PADDING = 2;
const SIZES = [8, 16] as const;
const CHARACTERS = [
  { letter: 'A', page: 0 },
  { letter: 'Б', page: 1 }
] as const;

globalThis.fetch = (async (input: RequestInfo | URL) => {
  const bytes = await readFile(input instanceof URL ? input : String(input));
  return {
    ok: true,
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  } as Response;
}) as typeof fetch;

const {
  createBasicGlyphBinary,
  encodeAtlasPng,
  packBakedGlyphLevels,
  setMipImageGlyphEffects,
  writeRuntimeFontWithRust
} = await import('../src/compositorWasm');
assert.ok(GlobalFonts.registerFromPath(FONT_PATH, 'ExportSmoke'));
const compressorWasm = await readFile(
  new URL('../../../../texture/texture-compressor/core/dist/texture-compressor.wasm', import.meta.url)
);
const marginWasm = await readFile(new URL('../../../../texture/texture-atlas-clusterizer/core/pkg/texture_atlas_clusterizer_algo.wasm', import.meta.url));
async function workerModule(path: string): Promise<URL> {
  const result = await build({
    entryPoints: [fileURLToPath(new URL(path, import.meta.url))],
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    external: ['node:worker_threads'],
    write: false
  });
  return new URL(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].contents).toString('base64')}`);
}
// Node 20 workers need a JavaScript entry point even when the parent uses tsx.
const workerBootstrap = await workerModule('./browserWorkerThread.mts');
const compressorWorker = await workerModule('../../../../texture/texture-compressor/adapter/src/worker.ts');
const marginWorker = await workerModule('../../../../texture/texture-atlas-clusterizer/adapter/src/worker.ts');
initCompressor(compressorWasm);
initMargins(marginWasm);
const compressor = await TextureCompressor.create({
  wasmBinary: Uint8Array.from(compressorWasm).buffer,
  numWorkers: 2,
  workerSource: () => new BrowserWorkerThread(workerBootstrap, compressorWorker) as unknown as Worker
});
const clusterizer = await TextureAtlasClusterizer.create({
  wasmBinary: Uint8Array.from(marginWasm).buffer,
  numWorkers: 2,
  workerSource: () => new BrowserWorkerThread(workerBootstrap, marginWorker) as unknown as Worker
});

function render(letter: string, size: number): { pixels: Uint8Array; advance: number } {
  const canvas = createCanvas(size * 2, size * 2);
  const context = canvas.getContext('2d');
  context.font = `${size}px ExportSmoke`;
  context.fillStyle = '#ffffff';
  context.textBaseline = 'alphabetic';
  context.fillText(letter, 2, size + 2);
  const pixels = new Uint8Array(context.getImageData(0, 0, canvas.width, canvas.height).data);
  assert.ok(
    pixels.some((value, index) => index % 4 === 3 && value > 0),
    `Font did not rasterize ${letter}`
  );
  return {
    pixels,
    advance: context.measureText(letter).width
  };
}

function compress(format: 'dxt5' | 'etc2', pixels: Uint8Array, side: number): Uint8Array {
  const id = format === 'dxt5' ? 1 : 0;
  tex_init(id);
  const prepared =
    format === 'dxt5' ? dxt5_prepare(pixels, side, side, false) : etc2_prepare(pixels, side, side, false, false);
  const headerSize = format === 'dxt5' ? 8 : 4;
  const blockSize = format === 'dxt5' ? 64 : 80;
  const dimensions = new DataView(prepared.buffer, prepared.byteOffset, prepared.byteLength);
  const chunks: Uint8Array[] = [];
  for (let offset = headerSize; offset < prepared.length; offset += blockSize) {
    const block = prepared.subarray(offset, offset + blockSize);
    assert.equal(block.length, blockSize);
    chunks.push(format === 'dxt5' ? dxt5_compress_chunk(block, false) : etc2_compress_chunk(block));
  }
  const joined = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    joined.set(chunk, offset);
    offset += chunk.length;
  }
  const finalized = tex_finalize(joined, dimensions.getUint16(0, true), dimensions.getUint16(2, true), id, false);
  const view = new DataView(finalized.buffer, finalized.byteOffset, finalized.byteLength);
  const result = finalized.subarray(4, 4 + view.getUint32(0, true));
  assert.ok(result.length > 16);
  return result;
}

const glyphs: RuntimeGlyph[] = [];
const rasterByGlyph = new Map<number, Array<{ pixels: Uint8Array; width: number; height: number }>>();
const pngByPage = new Map<number, Buffer>();
for (const { letter, page } of CHARACTERS) {
  const glyphId = letter.codePointAt(0)!;
  const rendered = SIZES.map((size) => render(letter, size));
  rasterByGlyph.set(
    glyphId,
    rendered.map(({ pixels }, level) => ({ pixels, width: SIZES[level] * 2, height: SIZES[level] * 2 }))
  );
  let binary = await createBasicGlyphBinary(
    glyphId,
    packGlyphPixels({
      pixels: rendered[0].pixels,
      width: SIZES[0] * 2,
      height: SIZES[0] * 2
    })
  );
  binary = await setMipImageGlyphEffects(
    binary,
    glyphId,
    1,
    packGlyphPixels({
      pixels: rendered[1].pixels,
      width: SIZES[1] * 2,
      height: SIZES[1] * 2
    }),
    {}
  );
  const packed = await packBakedGlyphLevels(SIZES.map((_, level) => ({ binary, level })));
  assert.ok(packed);
  const atlas = unpackGlyphPixels(packed.atlas);
  const placements = [...packed.placements].sort((a, b) => a.level - b.level);
  assert.equal(placements.length, SIZES.length);
  const pixels = new Uint8ClampedArray(atlas.pixels);
  for (const placement of placements) {
    const width = placement.width + PADDING * 2;
    const height = placement.height + PADDING * 2;
    const x = placement.x - PADDING;
    const y = placement.y - PADDING;
    const cluster = new Uint8Array(width * height * 4);
    for (let row = 0; row < height; row++)
      cluster.set(
        pixels.subarray(((y + row) * atlas.width + x) * 4, ((y + row) * atlas.width + x + width) * 4),
        row * width * 4
      );
    const expanded = apply_color_margin(cluster, width, height, PADDING, false);
    for (let row = 0; row < height; row++)
      pixels.set(expanded.subarray(row * width * 4, (row + 1) * width * 4), ((y + row) * atlas.width + x) * 4);
  }
  const workerPixels = new Uint8ClampedArray(atlas.pixels);
  const source = { width: atlas.width, height: atlas.height, pixels: new Uint8Array(workerPixels.buffer) };
  await prepareAtlasPage(
    {
      ...source,
      marginsApplied: false,
      sprites: placements.map(({ x, y, width, height }) => ({ x, y, width, height, scaleFix: false }))
    },
    clusterizer
  );
  assert.deepEqual(workerPixels, pixels, `${letter} worker color margins differ`);
  assert.notDeepEqual(workerPixels, new Uint8ClampedArray(atlas.pixels), `${letter} margins did not change the atlas`);
  const output = await encodeAtlasPage(
    { ...source, marginsApplied: true },
    {
      encodePng: (page) => encodeAtlasPng(packGlyphPixels(page)),
      compress: compressor.compress.bind(compressor)
    }
  );
  const png = Buffer.from(output.png);
  pngByPage.set(page, png);
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  const dxt5 = compress('dxt5', new Uint8Array(pixels), atlas.width);
  const etc2 = compress('etc2', new Uint8Array(pixels), atlas.width);
  assert.deepEqual(output.dxt5.data, dxt5);
  assert.deepEqual(output.etc2.data, etc2);
  assert.deepEqual(workerPixels, pixels, 'Encoding mutated the preview');
  assert.ok(dxt5.length > 0 && etc2.length > 0);
  glyphs.push({
    codePoint: glyphId,
    binaryId: page,
    kerning: [],
    levels: placements.map((placement, level) => ({
      advance: Math.round(rendered[level].advance * 10) / 10,
      xOffset: 0,
      yOffset: 0,
      layers: [
        {
          kind: 'fill',
          x: placement.x,
          y: placement.y,
          width: placement.width,
          height: placement.height,
          xOffset: 0,
          yOffset: 0
        }
      ]
    }))
  });
  console.log(`${letter}: ${atlas.width}x${atlas.width}, PNG ${png.length}, DXT5 ${dxt5.length}, ETC2 ${etc2.length}`);
}
clusterizer.terminate();

const runtimeFont = {
  name: 'ExportSmoke',
  composit: false,
  baseSize: 16,
  minSize: 8,
  maxSize: 16,
  lineHeights: [10, 20],
  sideBinaryIds: [1],
  glyphs
};
const font = await writeRuntimeFontWithRust(runtimeFont);
const previous = writeRuntimeFont(runtimeFont);
assert.deepEqual(font, previous);
assert.deepEqual([...font.main.subarray(0, 4)], [77, 66, 70, 49]);
assert.equal(font.sides.length, 1);
assert.deepEqual([...font.sides[0].data.subarray(0, 4)], [77, 66, 70, 49]);
console.log(`runtime binaries: main ${font.main.length}, side ${font.sides[0].data.length}`);

// Read the real runtime directory and first layer of each level, then draw
// the referenced PNG quad. This checks the writer's offsets against rendered pixels.
const main = font.main;
const mainView = new DataView(main.buffer, main.byteOffset, main.byteLength);
let directory = 7 + main[6] + 5 + SIZES.length;
const sideCount = main[directory++];
assert.equal(sideCount, 1);
directory += sideCount * 4;
const characterCount = mainView.getUint16(directory, true);
directory += 2;
const refs = directory + characterCount * 12;
for (const { letter, page } of CHARACTERS) {
  const codePoint = letter.codePointAt(0)!;
  const index = Array.from({ length: characterCount }, (_, current) => current).find(
    (current) => mainView.getUint32(directory + current * 12, true) === codePoint
  );
  assert.notEqual(index, undefined);
  const refBit = index! * 7;
  const reference = ((main[refs + (refBit >> 3)] | ((main[refs + (refBit >> 3) + 1] ?? 0) << 8)) >> (refBit & 7)) & 127;
  assert.equal(reference, page);
  const recordOffset = mainView.getUint32(directory + index! * 12 + 4, true);
  const recordLength = mainView.getUint32(directory + index! * 12 + 8, true);
  const file = page === 0 ? main : font.sides[page - 1].data;
  const record = file.subarray(recordOffset, recordOffset + recordLength);
  let byte = 0;
  for (const [level, source] of rasterByGlyph.get(codePoint)!.entries()) {
    let bit = 0;
    const read = (width: number): number => {
      let value = 0;
      for (let position = 0; position < width; position++) {
        value |= ((record[byte + (bit >> 3)] >> (bit & 7)) & 1) << position;
        bit++;
      }
      return value;
    };
    read(13);
    read(12);
    read(12);
    assert.equal(read(8), 1);
    assert.equal(read(3), 0);
    assert.equal(read(2), 0);
    const x = read(12);
    const y = read(12);
    const width = read(10);
    const height = read(10);
    read(12);
    read(12);
    byte += Math.ceil(bit / 8);
    assert.equal(width, source.width, `${letter} level ${level} width`);
    assert.equal(height, source.height, `${letter} level ${level} height`);
    const image = await loadImage(pngByPage.get(page)!);
    const canvas = createCanvas(width, height);
    const context = canvas.getContext('2d');
    context.drawImage(image, x, y, width, height, 0, 0, width, height);
    const drawn = context.getImageData(0, 0, width, height).data;
    for (let pixel = 0; pixel < width * height; pixel++) {
      const offset = pixel * 4;
      assert.ok(
        Math.abs(drawn[offset + 3] - source.pixels[offset + 3]) <= 2,
        `${letter} level ${level} alpha differs at pixel ${pixel}`
      );
      for (let channel = 0; channel < 3; channel++) {
        const actual = (drawn[offset + channel] * drawn[offset + 3]) / 255;
        const expected = (source.pixels[offset + channel] * source.pixels[offset + 3]) / 255;
        assert.ok(Math.abs(actual - expected) <= 2, `${letter} level ${level} color differs at pixel ${pixel}`);
      }
    }
  }
}
console.log('Runtime record quads render the source glyph alpha and color at both levels and on both pages.');
