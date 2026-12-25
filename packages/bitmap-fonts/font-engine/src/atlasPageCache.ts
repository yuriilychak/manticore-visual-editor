import type { packBakedGlyphLevels, packCompositePage } from '@snowb/export-core/compositor-wasm';
import { unpackGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';

import type { FontWorkerPool } from './FontWorkerPool';
import type { CanvasSource } from './contracts';

type BakedEntries = Parameters<typeof packBakedGlyphLevels>[0];
type CompositeEntries = Parameters<typeof packCompositePage>[0];
type PageData = { placementData: Uint8Array } & (
  | {
      mode: 'baked';
      entries: BakedEntries;
      placements: NonNullable<Awaited<ReturnType<typeof packBakedGlyphLevels>>>['placements'];
    }
  | {
      mode: 'composite';
      entries: CompositeEntries;
      glyphs: Awaited<ReturnType<typeof packCompositePage>>['glyphs'];
      nextSprite: number;
    }
);

// A base preview page is only a hint. Mip pixels, crops and sprite numbering can change independently.
export function createPageCache(pool: FontWorkerPool) {
  const pages = new WeakMap<CanvasSource, PageData & { pixels: Uint8Array; finished: boolean }>();

  function pagePlacements(canvas: CanvasSource) {
    const data = pages.get(canvas);
    if (!data) throw new Error('Missing atlas worker placements');
    return data.placementData;
  }

  function equalBytes(a: Uint8Array, b: Uint8Array) {
    if (a === b) return true;
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }

  function display(width: number, height: number, pixels: Uint8Array, data: PageData) {
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not display font atlas');
    const image = context.createImageData(width, height);
    image.data.set(pixels);
    context.putImageData(image, 0, 0);
    pages.set(canvas, { ...data, pixels, finished: false });
    return canvas;
  }

  function rememberFinishedPage(raw: CanvasSource, canvas: OffscreenCanvas, pixels: Uint8Array) {
    const data = pages.get(raw);
    if (data) pages.set(canvas, { ...data, pixels, finished: true });
  }

  function hasFinishedPage(canvas: CanvasSource): canvas is OffscreenCanvas {
    return pages.get(canvas)?.finished === true;
  }

  async function bakedPage(entries: BakedEntries, previous?: CanvasSource) {
    const cached = previous && pages.get(previous);
    if (
      previous &&
      cached?.mode === 'baked' &&
      cached.entries.length === entries.length &&
      entries.every(({ binary, level, previewGlyphId, crop }, index) => {
        const old = cached.entries[index];
        return (
          old.level === level &&
          old.previewGlyphId === previewGlyphId &&
          old.crop?.x === crop?.x &&
          old.crop?.y === crop?.y &&
          old.crop?.width === crop?.width &&
          old.crop?.height === crop?.height &&
          equalBytes(binary, old.binary)
        );
      })
    )
      return { canvas: previous, pixels: cached.pixels, placements: cached.placements };
    const packed = await pool.run('baked', entries);
    if (!packed) throw new Error('Font glyphs cannot fit in one 4096 × 4096 px atlas.');
    const { width, height, pixels } = unpackGlyphPixels(packed.atlas);
    if (width !== height) throw new Error('Expected a square baked atlas');
    const { placements } = packed;
    const canvas = display(width, height, pixels, {
      mode: 'baked',
      entries,
      placements,
      placementData: packed.placementData
    });
    return { canvas, pixels, placements };
  }

  async function compositePage(entries: CompositeEntries, previous?: CanvasSource) {
    const cached = previous && pages.get(previous);
    if (
      previous &&
      cached?.mode === 'composite' &&
      cached.entries.length === entries.length &&
      entries.every(({ binary, x, y }, index) => {
        const old = cached.entries[index];
        return old.x === x && old.y === y && equalBytes(binary, old.binary);
      })
    )
      return { canvas: previous, pixels: cached.pixels, glyphs: cached.glyphs, nextSprite: cached.nextSprite };
    const { width, height, pixels, glyphs, nextSprite, placementData } = await pool.run('composite', entries);
    const canvas = display(width, height, pixels, { mode: 'composite', entries, glyphs, nextSprite, placementData });
    return { canvas, pixels, glyphs, nextSprite };
  }
  return { pagePlacements, rememberFinishedPage, hasFinishedPage, bakedPage, compositePage };
}
export type PageCache = ReturnType<typeof createPageCache>;
