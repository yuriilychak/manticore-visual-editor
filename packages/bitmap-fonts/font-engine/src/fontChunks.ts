import type { FontRenderConfig } from '@snowb/font-renderer';

import type { FontWorkerPool } from './FontWorkerPool';
import type { FontResource } from './contracts';

export type ChunkFont = Omit<FontRenderConfig, 'fonts'> & {
  fonts: { id: number; variationAxes?: { tag: string; defaultValue: number }[] }[];
};

export async function prepareFont(
  pool: FontWorkerPool,
  { size, lineHeight, sharp, family, variationSettings, fonts }: FontRenderConfig
): Promise<ChunkFont> {
  const sources = await Promise.all(
    fonts.map(async (source) => {
      const { font, family, variationAxes } = source as FontResource;
      return {
        id: await pool.register(font, family),
        variationAxes: variationAxes?.map(({ tag, defaultValue }) => ({ tag, defaultValue }))
      };
    })
  );
  return {
    size,
    lineHeight,
    sharp,
    family,
    variationSettings: variationSettings && { ...variationSettings },
    fonts: sources
  };
}

export function characterChunks(letters: string[], size: number, fontWorkerCount: number) {
  // Keep each glyph at the same canvas coordinates regardless of worker count.
  // Moving an outline between cells can change antialiased edge pixels in Chromium.
  const chunks: { letters: string[]; start: number; end: number }[] = [];
  const limit = Math.max(1, Math.min(128, Math.floor(4194304 / (3 * size) ** 2)));
  const grids = Math.ceil(letters.length / limit);
  for (let i = 0; i < grids; i++) {
    const grid = letters.slice(i * limit, (i + 1) * limit);
    const count = Math.min(grid.length, Math.ceil(fontWorkerCount / grids));
    for (let k = 0; k < count; k++)
      chunks.push({
        letters: grid,
        start: Math.floor((k * grid.length) / count),
        end: Math.floor(((k + 1) * grid.length) / count)
      });
  }
  return chunks;
}
