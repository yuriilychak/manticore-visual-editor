import type { FontRenderConfig } from '@snowb/font-renderer';
import type { FontResource } from 'src/store/legend/stores/styleStore';
import { fontWorkerCount, registerFont } from 'src/workers/fontPool';

export type ChunkFont = Omit<FontRenderConfig, 'fonts'> & {
  fonts: { id: number; variationAxes?: { tag: string; defaultValue: number }[] }[];
};

export async function prepareFont({
  size,
  lineHeight,
  sharp,
  family,
  variationSettings,
  fonts
}: FontRenderConfig): Promise<ChunkFont> {
  const sources = await Promise.all(
    fonts.map(async (source) => {
      const { font, family, variationAxes } = source as FontResource;
      return {
        id: await registerFont(font, family),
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

export function characterChunks(letters: string[], size: number) {
  if (!letters.length) return [];
  // Basic coverage has a one-em margin on every side. Bound each scratch canvas to about 4M pixels.
  const limit = Math.max(1, Math.min(128, Math.floor(4194304 / (3 * size) ** 2)));
  const count = Math.min(letters.length, Math.max(fontWorkerCount, Math.ceil(letters.length / limit)));
  return Array.from({ length: count }, (_, i) =>
    letters.slice(Math.floor((i * letters.length) / count), Math.floor(((i + 1) * letters.length) / count))
  );
}
