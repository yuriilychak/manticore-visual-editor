import { registerWorkerFace } from '@snowb/browser-core';
import { type KerningGroup, sourceKerningRows } from '@snowb/export-core';
import { extractSourceKerning, extractTextGrid } from '@snowb/export-core/compositor-wasm';
import { FontkitFontAdapter } from '@snowb/font-core';
import { type FontRenderConfig, type GlyphMetrics, GlyphRenderBuilder } from '@snowb/font-renderer';

import type { GlyphRegion } from './contracts';
import type { ChunkFont } from './fontChunks';

const parsed = new Map<number, { bytes: ArrayBuffer; font: ReturnType<typeof FontkitFontAdapter.create> }>();

export async function register({ id, bytes, family }: { id: number; bytes: ArrayBuffer; family: string }) {
  const font = FontkitFontAdapter.create(bytes);
  await registerWorkerFace(family, bytes);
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
  const { canvas, glyphs } = new GlyphRenderBuilder(letters, resolved, { start, end }).build();
  const { cells, x, y, right, bottom } = Array.from(glyphs.values()).reduce<GlyphRegion>(
    (region, cell) => {
      if (!cell.visible) return region;
      region.cells.push(cell);
      region.x = Math.min(region.x, cell.canvasX);
      region.y = Math.min(region.y, cell.canvasY);
      region.right = Math.max(region.right, cell.right);
      region.bottom = Math.max(region.bottom, cell.bottom);
      return region;
    },
    { cells: [], x: canvas.width, y: canvas.height, right: 0, bottom: 0 }
  );
  const fills = new Map<string, Uint8Array>();
  if (cells.length) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Cannot read text coverage');
    const region = ctx.getImageData(x, y, right - x, bottom - y);
    const results = await extractTextGrid(region, x, y, cells, masks);
    results.forEach(({ basic, ...bounds }, index) => {
      const cell = cells[index];
      Object.assign(cell, bounds);
      if (basic) fills.set(cell.letter, basic);
    });
  }
  return { font: resolved, glyphs, fills };
}

export async function measure(chunk: CharacterChunk): Promise<Map<string, GlyphMetrics>> {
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
