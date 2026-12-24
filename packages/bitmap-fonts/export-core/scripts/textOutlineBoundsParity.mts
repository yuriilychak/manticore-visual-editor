import { readFile } from 'node:fs/promises';
import { createCanvas } from '@napi-rs/canvas';
import { createAdaptedFont, pathDoSharp } from '@snowb/font-core';
import { getFontGlyphs } from '@snowb/font-renderer';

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
const font = createAdaptedFont(
  await readFile(process.env.MANTICORE_SMOKE_FONT ?? '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf')
);
const letters = Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,!?БЯЖ');
const fill = {
  type: 0,
  color: '#fff',
  gradient: { type: 0, angle: 0, palette: [] },
  patternTexture: { repetition: 'repeat', scale: 1 }
};
for (const strokeWidth of [0.5, 1, 2, 4.5, 8]) {
  const config = {
    font: { fonts: [{ opentype: font }], size: 72, lineHeight: 90, sharp: 0 },
    fill,
    stroke: {
      ...fill,
      width: strokeWidth,
      strokeType: 0 as const,
      lineCap: 'round' as const,
      lineJoin: 'round' as const
    }
  };
  const rendered = getFontGlyphs(letters, config);
  let exact = 0,
    withinOne = 0,
    withinTwo = 0,
    larger = 0;
  const mismatches: string[] = [];
  for (const letter of letters) {
    const canvas = rendered.glyphs.get(letter);
    if (!canvas || canvas.width <= 0 || canvas.height <= 0) continue;
    const path = font.charToGlyph(letter).getPath(0, Math.ceil((font.ascender * 72) / font.unitsPerEm), 72);
    pathDoSharp(path, 0);
    const result = await rasterizeTextOutlineAuto(
      encodeTextOutlineAutoRequest({ strokeWidth, lineCap: 'round', lineJoin: 'round', commands: path.commands })
    );
    const rust = unpackGlyphPixels(result.pixels);
    const values = [
      rust.width - canvas.width,
      rust.height - canvas.height,
      result.trimOffsetLeft - canvas.trimOffsetLeft,
      result.trimOffsetTop - canvas.trimOffsetTop
    ];
    const max = Math.max(...values.map(Math.abs));
    if (max === 0) exact++;
    else if (max === 1) withinOne++;
    else if (max === 2) withinTwo++;
    else larger++;
    if (max > 0) mismatches.push(`${letter}:${values.join(',')}`);
  }
  process.stdout.write(
    `${strokeWidth}px exact=${exact} withinOne=${withinOne} withinTwo=${withinTwo} larger=${larger} mismatches=${mismatches.join(' ')}\n`
  );
  if (larger) process.exitCode = 1;
}
