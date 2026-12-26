import type { ExportProjectData } from '@snowb/export-core';
import { ATLAS_PADDING, getAtlasNames, getAtlasPageByLetter, type GlyphGroup } from '@snowb/export-core/glyphGroups';

import type { PageCache } from './atlasPageCache';
import type { AtlasReuse, BakedPage, GlyphPosition, PackedBakedPage, RetainedPreview } from './types';

export class MipAtlasBuilder {
  readonly #cache: PageCache;
  readonly #atlasNames: string[];
  readonly #pageByLetter: Map<string, number>;

  constructor(cache: PageCache, groups: GlyphGroup[]) {
    this.#cache = cache;
    this.#atlasNames = getAtlasNames(groups);
    this.#pageByLetter = getAtlasPageByLetter(groups);
  }

  async build(levels: ExportProjectData[], previews: ReadonlyMap<number, RetainedPreview>[], reuse?: AtlasReuse) {
    const pages = this.#groupPages(levels, previews);
    const packed = await Promise.all(
      pages.map(({ entries }, page) =>
        this.#cache.bakedPage(entries, reuse?.pages.has(page) ? reuse.atlases[page] : undefined)
      )
    );
    const positions = this.#resolvePositions(pages, packed);
    return this.#assembleLevels(levels, packed, positions);
  }

  #groupPages(levels: ExportProjectData[], previews: ReadonlyMap<number, RetainedPreview>[]) {
    const pages: BakedPage[] = this.#atlasNames.map(() => ({ entries: [], keyed: new Map() }));
    for (const [level, data] of levels.entries()) {
      for (const [glyph, { letter, width, height }] of data.glyphList.entries()) {
        if (!width || !height) continue;
        const preview = previews[level]?.get(glyph);
        if (!preview) throw new Error(`Missing retained preview for ${letter} at level ${level}`);
        if (Array.from(letter).length !== 1) throw new Error('Expected a single Unicode scalar per glyph');
        const { binary, x, y } = preview;
        const previewGlyphId = letter.codePointAt(0)!;
        const page = this.#pageByLetter.get(letter) ?? 0;
        const { entries, keyed } = pages[page];
        const key = MipAtlasBuilder.#placementKey(level, previewGlyphId);
        if (keyed.has(key)) throw new Error('Duplicate retained glyph level');
        keyed.set(key, { glyph, width, height });
        entries.push({ binary, previewGlyphId, level, crop: { x, y, width, height } });
      }
    }
    return pages;
  }

  #resolvePositions(pages: BakedPage[], packed: PackedBakedPage[]) {
    const positions = new Map<number, GlyphPosition>();
    for (const [page, { canvas, placements }] of packed.entries()) {
      const { keyed } = pages[page];
      if (placements.length !== keyed.size) throw new Error('Incomplete baked glyph level atlas');
      for (const { level, glyphId, width, height, x, y } of placements) {
        const key = MipAtlasBuilder.#placementKey(level, glyphId);
        const rectangle = keyed.get(key);
        if (
          !rectangle ||
          width !== rectangle.width ||
          height !== rectangle.height ||
          x < ATLAS_PADDING ||
          y < ATLAS_PADDING ||
          x + width + ATLAS_PADDING > canvas.width ||
          y + height + ATLAS_PADDING > canvas.height
        )
          throw new Error('Invalid baked glyph level atlas placement');
        keyed.delete(key);
        positions.set(MipAtlasBuilder.#placementKey(level, rectangle.glyph), {
          x: x - ATLAS_PADDING,
          y: y - ATLAS_PADDING,
          page
        });
      }
    }
    return positions;
  }

  #assembleLevels(
    levels: ExportProjectData[],
    packed: PackedBakedPage[],
    positions: ReadonlyMap<number, GlyphPosition>
  ) {
    const atlases = packed.map(({ canvas }) => canvas);
    const largest = Math.max(...atlases.map(({ width }) => width));
    return {
      atlasPixels: packed.map(({ pixels }) => pixels),
      atlas: atlases[0],
      atlases,
      atlasNames: this.#atlasNames,
      levels: levels.map<ExportProjectData>((level, levelIndex) => ({
        ...level,
        glyphList: level.glyphList.map((glyph, glyphIndex) => {
          const position = positions.get(MipAtlasBuilder.#placementKey(levelIndex, glyphIndex));
          return { ...glyph, ...position, page: position?.page ?? this.#pageByLetter.get(glyph.letter) ?? 0 };
        }),
        layout: {
          ...level.layout,
          padding: ATLAS_PADDING,
          page: atlases.length,
          packWidth: largest,
          packHeight: largest
        },
        ui: { width: largest, height: largest },
        packCanvases: atlases
      }))
    };
  }

  // The high byte holds the mip level. The low 24 bits fit both glyph indices and Unicode code points.
  static #placementKey(level: number, glyph: number) {
    if ((level & 0xff) !== level || (glyph & 0xffffff) !== glyph)
      throw new RangeError('Invalid baked atlas placement key');
    return ((level << 24) | glyph) >>> 0;
  }
}
