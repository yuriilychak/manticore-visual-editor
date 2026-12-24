import { type KerningGroup, sourceKerningRows } from '@snowb/export-core';
import { extractSourceKerning, extractTextGrid } from '@snowb/export-core/compositor-wasm';
import { createAdaptedFont } from '@snowb/font-core';
import { type FontRenderConfig, getFontGlyphs } from '@snowb/font-renderer';

import type { ChunkFont } from './fontChunks';

const parsed = new Map<number, { bytes: ArrayBuffer; font: ReturnType<typeof createAdaptedFont> }>();

export async function register({ id, bytes, family }: { id: number; bytes: ArrayBuffer; family: string }) {
  const font = createAdaptedFont(bytes);
  const scope = self as typeof self & { fonts?: FontFaceSet };
  if (scope.fonts && typeof FontFace !== 'undefined') {
    try {
      const face = await new FontFace(family, bytes).load();
      scope.fonts.add(face);
    } catch {
      // Chromium may reject a source that fontkit can still render as outlines.
    }
  }
  parsed.set(id, { bytes, font });
}

export interface CharacterChunk {
  letters: string[];
  start: number;
  end: number;
  font: ChunkFont;
}

export async function rasterize({ letters, font, start, end }: CharacterChunk, masks: boolean) {
  const resolved: FontRenderConfig = {
    ...font,
    fonts: font.fonts.map(({ id, variationAxes }) => {
      const opentype = parsed.get(id)?.font;
      if (!opentype) throw new Error('Unregistered bitmap font source');
      return { opentype, variationAxes };
    })
  };
  const { canvas, glyphs } = getFontGlyphs(
    letters,
    {
      font: resolved,
      fill: {
        type: 0,
        color: 'rgba(255,255,255,1)',
        gradient: { type: 0, angle: 0, palette: [] },
        patternTexture: { repetition: 'repeat', scale: 1 }
      }
    },
    { start, end, rawCells: true }
  );
  const visible = [...glyphs].filter(([, cell]) => cell.width > 0 && cell.height > 0);
  const fills = new Map<string, Uint8Array>();
  if (visible.length) {
    const cells = visible.map(([, cell]) => cell);
    const x = Math.min(...cells.map((cell) => cell.canvasX));
    const y = Math.min(...cells.map((cell) => cell.canvasY));
    const right = Math.max(...cells.map((cell) => cell.canvasX + cell.width));
    const bottom = Math.max(...cells.map((cell) => cell.canvasY + cell.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Cannot read text coverage');
    const region = ctx.getImageData(x, y, right - x, bottom - y);
    const results = await extractTextGrid(region, x, y, cells, masks);
    results.forEach(({ basic, ...bounds }, index) => {
      const [letter, cell] = visible[index];
      Object.assign(cell, bounds);
      if (basic) fills.set(letter, basic);
    });
  }
  return { font: resolved, glyphs, fills };
}

export async function measure(chunk: CharacterChunk) {
  return (await rasterize(chunk, false)).glyphs;
}

export async function kerning({
  id,
  start,
  end,
  ...group
}: Omit<KerningGroup, 'font'> & { id: number; start: number; end: number }) {
  const source = parsed.get(id);
  if (!source) throw new Error('Unregistered kerning source');
  const rows = await extractSourceKerning(source.bytes, group.text, start, end, group.variationSettings);
  // An empty vector is a successful scan. Only unsupported inputs need fontkit.
  const pairs =
    rows === null
      ? sourceKerningRows({ ...group, font: source.font }, start, end)
      : rows.map((row) => ({ ...row, size: group.size }));
  return { pairs };
}
