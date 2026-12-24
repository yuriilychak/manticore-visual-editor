import { readFile } from 'node:fs/promises';
import { createCanvas } from '@napi-rs/canvas';
import { createAdaptedFont, pathDoSharp } from '@snowb/font-core';
import { getFontGlyphs } from '@snowb/font-renderer';
import { fillOutlineInterior } from '../../../../apps/desktop/src/renderer/components/app-container/renderer/working-screen/detail-section/BitmapFontDetails/editor/file/export/__tests__/legacyFillOutlineInterior.ts';

// Characterize the editor's vector text stroke against a filled GBRQ raster outline.
// The font can be replaced with MANTICORE_SMOKE_FONT for another local fixture.
const FONT_PATH = process.env.MANTICORE_SMOKE_FONT ?? '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';
globalThis.OffscreenCanvas = createCanvas as unknown as typeof OffscreenCanvas;
globalThis.fetch = (async (input: RequestInfo | URL) => {
  const bytes = await readFile(input instanceof URL ? input : String(input));
  return {
    ok: true,
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  } as Response;
}) as typeof fetch;
const { createCompositeGlyphFromSettings } = await import('../src/glyphBuildRequest.ts');
const { getCompositeGlyphLayer, rasterizeTextOutline } = await import('../src/compositorWasm.ts');
const { encodeTextOutlineRequest } = await import('../src/textOutlineRequest.ts');
const { packGlyphPixels, unpackGlyphPixels } = await import('../src/packedGlyphPixels.ts');
const font = createAdaptedFont(await readFile(FONT_PATH));
const fill = {
  type: 0,
  color: '#fff',
  gradient: { type: 0, angle: 0, palette: [] },
  patternTexture: { repetition: 'repeat', scale: 1 }
};
const base = { font: { fonts: [{ opentype: font }], size: 72, lineHeight: 90, sharp: 0 }, fill };
for (const letter of ['A', 'B', 'O', 'S', 'Б', '8']) {
  const basic = getFontGlyphs([letter], base);
  const outlined = getFontGlyphs([letter], {
    ...base,
    stroke: { ...fill, width: 1, strokeType: 0 as const, lineCap: 'round' as const, lineJoin: 'round' as const }
  });
  const a = basic.glyphs.get(letter)!;
  const b = outlined.glyphs.get(letter)!;
  const fillMask = createCanvas(a.width, a.height);
  fillMask.getContext('2d').drawImage(basic.canvas, a.canvasX, a.canvasY, a.width, a.height, 0, 0, a.width, a.height);
  const strokeMask = createCanvas(b.width, b.height);
  strokeMask
    .getContext('2d')
    .drawImage(outlined.canvas, b.canvasX, b.canvasY, b.width, b.height, 0, 0, b.width, b.height);
  fillOutlineInterior(strokeMask as unknown as OffscreenCanvas, fillMask as unknown as OffscreenCanvas, 1, 1);
  const fillPixels = new Uint8Array(fillMask.getContext('2d').getImageData(0, 0, a.width, a.height).data);
  const binary = await createCompositeGlyphFromSettings(
    65,
    [
      {
        basic: packGlyphPixels({ width: a.width, height: a.height, pixels: fillPixels }),
        outline: { width: 1, color: new Uint8Array([0, 0, 0, 255]) }
      }
    ],
    'image'
  );
  const rust = unpackGlyphPixels(await getCompositeGlyphLayer(binary, 0, 'outline'));
  const path = font.charToGlyph(letter).getPath(0, Math.ceil((font.ascender * 72) / font.unitsPerEm), 72);
  pathDoSharp(path, 0);
  const bounds = path.getBoundingBox();
  const old = strokeMask.getContext('2d').getImageData(0, 0, b.width, b.height).data;
  if (rust.width !== b.width || rust.height !== b.height) throw new Error(`Outline dimensions differ for ${letter}`);
  const aligned = b.trimOffsetLeft === a.trimOffsetLeft + 1 && b.trimOffsetTop === a.trimOffsetTop + 1;
  let max = 0;
  let aboveTwo = 0;
  for (let i = 3; i < old.length; i += 4) {
    const difference = Math.abs(old[i] - rust.pixels[i]);
    max = Math.max(max, difference);
    if (difference > 2) aboveTwo++;
  }
  let best = { aboveTwo: Number.MAX_SAFE_INTEGER, max: 0, x: 0, y: 0 };
  for (let y = 0; y <= 3; y++)
    for (let x = 0; x <= 3; x++) {
      const vector = unpackGlyphPixels(
        await rasterizeTextOutline(
          encodeTextOutlineRequest({
            width: b.width,
            height: b.height,
            strokeWidth: 1,
            lineCap: 'round',
            lineJoin: 'round',
            commands: path.commands,
            translateX: -Math.round(bounds.x1) + x,
            translateY: -Math.round(bounds.y1) + y
          })
        )
      );
      let maxDifference = 0;
      let count = 0;
      for (let i = 3; i < old.length; i += 4) {
        const difference = Math.abs(old[i] - vector.pixels[i]);
        maxDifference = Math.max(maxDifference, difference);
        if (difference > 2) count++;
      }
      if (count < best.aboveTwo) best = { aboveTwo: count, max: maxDifference, x, y };
    }
  process.stdout.write(
    `${letter} fill=${a.width}x${a.height} stroke=${b.width}x${b.height} aligned=${aligned} rasterMax=${max} rasterAbove2=${aboveTwo} vectorMax=${best.max} vectorAbove2=${best.aboveTwo} offset=${best.x},${best.y}\n`
  );
}
