import { readFile, writeFile } from 'node:fs/promises';
import { createCanvas } from '@napi-rs/canvas';
import { createAdaptedFont, pathDoSharp } from '@snowb/font-core';
import { getFontGlyphs } from '@snowb/font-renderer';
import { fillOutlineInterior } from '../../../../apps/desktop/src/renderer/components/app-container/renderer/working-screen/detail-section/BitmapFontDetails/editor/file/export/__tests__/legacyFillOutlineInterior.ts';

globalThis.OffscreenCanvas = createCanvas as unknown as typeof OffscreenCanvas;
globalThis.fetch = (async (input: RequestInfo | URL) => {
  const bytes = await readFile(input instanceof URL ? input : String(input));
  return {
    ok: true,
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  } as Response;
}) as typeof fetch;
const { encodeTextOutlineAutoRequest, rasterizeTextOutlineAuto, unpackGlyphPixels } =
  await import('../src/compositorWasm.ts');
const fontPath = process.env.MANTICORE_SMOKE_FONT ?? '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';
const font = createAdaptedFont(await readFile(fontPath));
const fill = {
  type: 0,
  color: '#fff',
  gradient: { type: 0, angle: 0, palette: [] },
  patternTexture: { repetition: 'repeat', scale: 1 }
};
const base = { font: { fonts: [{ opentype: font }], size: 72, lineHeight: 90, sharp: 0 }, fill };
const strokeWidth = Number(process.env.MANTICORE_OUTLINE_WIDTH ?? 4.5);
const letters = ['A', 'B', 'O', 'S', 'Б', '8'];
const canvas = createCanvas(1110, 6 * 160 + 75);
const ctx = canvas.getContext('2d');
ctx.fillStyle = '#171b24';
ctx.fillRect(0, 0, canvas.width, canvas.height);
ctx.fillStyle = '#fff';
ctx.font = '22px sans-serif';
ctx.fillText('Canvas current', 120, 35);
ctx.fillText('Rust vector (renderer aligned)', 460, 35);
ctx.fillText('Alpha difference', 835, 35);
ctx.font = '15px sans-serif';
ctx.fillStyle = '#aab5c8';
ctx.fillText(`${fontPath.split('/').at(-1)} · 72 px · ${strokeWidth} px outside outline · enlarged 2×`, 20, 58);
for (const [row, letter] of letters.entries()) {
  const basic = getFontGlyphs([letter], base);
  const outlined = getFontGlyphs([letter], {
    ...base,
    stroke: {
      ...fill,
      width: strokeWidth,
      strokeType: 0 as const,
      lineCap: 'round' as const,
      lineJoin: 'round' as const
    }
  });
  const a = basic.glyphs.get(letter)!;
  const b = outlined.glyphs.get(letter)!;
  const fillMask = createCanvas(a.width, a.height);
  fillMask.getContext('2d').drawImage(basic.canvas, a.canvasX, a.canvasY, a.width, a.height, 0, 0, a.width, a.height);
  const strokeMask = createCanvas(b.width, b.height);
  strokeMask
    .getContext('2d')
    .drawImage(outlined.canvas, b.canvasX, b.canvasY, b.width, b.height, 0, 0, b.width, b.height);
  const fillX = b.trimOffsetLeft - a.trimOffsetLeft;
  const fillY = b.trimOffsetTop - a.trimOffsetTop;
  fillOutlineInterior(strokeMask as unknown as OffscreenCanvas, fillMask as unknown as OffscreenCanvas, fillX, fillY);
  const old = strokeMask.getContext('2d').getImageData(0, 0, b.width, b.height);
  const tintOutline = (pixels: Uint8Array | Uint8ClampedArray) => {
    const preview = createCanvas(b.width, b.height);
    const previewContext = preview.getContext('2d');
    const image = previewContext.createImageData(b.width, b.height);
    for (let i = 0; i < pixels.length; i += 4) {
      image.data[i] = 25;
      image.data[i + 1] = 198;
      image.data[i + 2] = 242;
      image.data[i + 3] = pixels[i + 3];
    }
    previewContext.putImageData(image, 0, 0);
    previewContext.drawImage(fillMask, fillX, fillY);
    return preview;
  };
  const canvasPreview = tintOutline(old.data);
  const path = font.charToGlyph(letter).getPath(0, Math.ceil((font.ascender * 72) / font.unitsPerEm), 72);
  pathDoSharp(path, 0);
  const auto = await rasterizeTextOutlineAuto(
    encodeTextOutlineAutoRequest({
      strokeWidth,
      lineCap: 'round',
      lineJoin: 'round',
      commands: path.commands
    })
  );
  const autoPixels = unpackGlyphPixels(auto.pixels);
  console.log(
    letter,
    `canvas=${b.width}x${b.height}@${b.trimOffsetLeft},${b.trimOffsetTop}`,
    `rust=${autoPixels.width}x${autoPixels.height}@${auto.trimOffsetLeft},${auto.trimOffsetTop}`
  );
  const autoCanvas = createCanvas(autoPixels.width, autoPixels.height);
  const autoContext = autoCanvas.getContext('2d');
  const autoImage = autoContext.createImageData(autoPixels.width, autoPixels.height);
  autoImage.data.set(autoPixels.pixels);
  autoContext.putImageData(autoImage, 0, 0);
  const aligned = createCanvas(b.width, b.height);
  const alignedContext = aligned.getContext('2d');
  alignedContext.drawImage(autoCanvas, b.trimOffsetLeft - auto.trimOffsetLeft, b.trimOffsetTop - auto.trimOffsetTop);
  const alignedPixels = alignedContext.getImageData(0, 0, b.width, b.height).data;
  const rust = tintOutline(alignedPixels);
  const diff = createCanvas(b.width, b.height);
  const diffContext = diff.getContext('2d');
  const diffImage = diffContext.createImageData(b.width, b.height);
  let max = 0,
    aboveTwo = 0;
  for (let i = 0; i < old.data.length; i += 4) {
    const difference = Math.abs(old.data[i + 3] - alignedPixels[i + 3]);
    diffImage.data[i] = 255;
    diffImage.data[i + 1] = 70;
    diffImage.data[i + 2] = 70;
    diffImage.data[i + 3] = Math.min(255, difference * 3);
    max = Math.max(max, difference);
    if (difference > 2) aboveTwo++;
  }
  diffContext.putImageData(diffImage, 0, 0);
  const top = 88 + row * 160;
  ctx.fillStyle = '#fff';
  ctx.font = '30px sans-serif';
  ctx.fillText(letter, 25, top + 65);
  ctx.fillStyle = '#30394b';
  for (const x of [115, 455, 830]) ctx.fillRect(x, top, 230, 122);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(canvasPreview, 145, top + 5, b.width * 2, b.height * 2);
  ctx.drawImage(rust, 485, top + 5, b.width * 2, b.height * 2);
  ctx.drawImage(diff, 860, top + 5, b.width * 2, b.height * 2);
  ctx.fillStyle = '#aab5c8';
  ctx.font = '14px sans-serif';
  ctx.fillText(`max Δ ${max}; ${aboveTwo} pixels >2; origin ${b.trimOffsetLeft},${b.trimOffsetTop}`, 455, top + 143);
}
const output = process.env.MANTICORE_OUTLINE_PREVIEW ?? '/tmp/text-outline-rust-comparison.png';
await writeFile(output, await canvas.encode('png'));
console.log(output);
