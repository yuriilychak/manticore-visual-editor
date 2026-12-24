import type { CompositeGlyphEffect, CompositeGlyphLayerData, ExportProjectData } from '@snowb/export-core';
import { assembleAtlasDirectory, isValidAtlasDirectory } from '@snowb/export-core/compositor-wasm';

import { ATLAS_PADDING } from '../../store/legend/atlasLimits';
import { getAtlasPageByLetter, type GlyphGroup } from '../../store/legend/glyphGroups';

import type { StoredGlyphLayerCache } from './glyphLayerCache';

const HEADER_BYTES = 20;
const PAGE_BYTES = 8;
const GLYPH_BYTES = 20;
const QUAD_BYTES = 28;

/** MAQ1 carries compact glyph metadata and the untouched binary placements from each worker. */
export function atlasDirectory(
  levels: readonly ExportProjectData[],
  groups: GlyphGroup[],
  baked: boolean,
  pages: readonly { width: number; height: number; pixels: Uint8Array; placementData: Uint8Array }[]
) {
  const count = levels[0]?.glyphList.length ?? 0;
  const padding = baked ? levels[0]?.layout.padding : ATLAS_PADDING;
  if (!levels.length || levels.length > 64 || count > 65535 || !pages.length || pages.length > 65)
    throw new Error('Invalid atlas counts');
  const size = 16 + levels.length * count * 18 + pages.reduce((n, page) => n + 12 + page.placementData.length, 0);
  const bytes = new Uint8Array(size);
  const view = new DataView(bytes.buffer);
  bytes.set([77, 65, 81, 49]);
  let cursor = 4;
  function word(n: number) {
    if (!Number.isInteger(n) || n < 0 || n > 65535) throw new RangeError('Invalid atlas field');
    view.setUint16(cursor, n, true);
    cursor += 2;
  }
  function uint(n: number) {
    view.setUint32(cursor, n, true);
    cursor += 4;
  }
  word(Number(!baked));
  word(padding);
  word(pages.length);
  word(levels.length);
  uint(count);
  for (const page of pages) {
    word(page.width);
    word(page.height);
    uint(page.pixels.length);
    uint(page.placementData.length);
    bytes.set(page.placementData, cursor);
    cursor += page.placementData.length;
  }
  const byLetter = getAtlasPageByLetter(groups);
  for (const level of levels) {
    if (level.glyphList.length !== count || (baked && level.layout.padding !== padding))
      throw new Error('Inconsistent atlas levels');
    for (const glyph of level.glyphList) {
      const page = byLetter.get(glyph.letter) ?? 0;
      if (Array.from(glyph.letter).length !== 1 || glyph.page !== page) throw new Error('Invalid atlas glyph identity');
      uint(glyph.letter.codePointAt(0)!);
      word(page);
      const visible = glyph.width && glyph.height;
      word(visible ? glyph.width : 0);
      word(visible ? glyph.height : 0);
      view.setFloat32(cursor, glyph.trimOffsetLeft, true);
      view.setFloat32(cursor + 4, glyph.trimOffsetTop, true);
      cursor += 8;
    }
  }
  return assembleAtlasDirectory(bytes);
}

/** Read quads only after Rust checks the whole buffer, including every variable-length record. */
export async function restoreAtlasDirectory(
  cache: StoredGlyphLayerCache,
  groups: GlyphGroup[],
  baked: boolean
): Promise<StoredGlyphLayerCache> {
  const packed = cache.packed;
  const bytes = packed?.directory;
  const invalid = () => new Error('Invalid saved atlas placement directory');
  if (!packed || !(bytes instanceof Uint8Array) || !(await isValidAtlasDirectory(bytes))) throw invalid();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const word = (at: number) => view.getUint16(at, true);
  const uint = (at: number) => view.getUint32(at, true);
  const float = (at: number) => view.getFloat32(at, true);
  const padding = word(8);
  if (
    word(6) !== Number(!baked) ||
    (!baked && padding !== ATLAS_PADDING) ||
    word(10) !== packed.pages.length ||
    word(12) !== cache.levels.length
  )
    throw invalid();
  let cursor = HEADER_BYTES;
  for (const page of packed.pages) {
    if (word(cursor) !== page.width || word(cursor + 2) !== page.height || uint(cursor + 4) !== page.pixels.byteLength)
      throw invalid();
    cursor += PAGE_BYTES;
  }
  const pages = getAtlasPageByLetter(groups);
  const tints = new Map<CompositeGlyphEffect, Map<number, number>>();
  const levels = cache.levels.map((level) => {
    if ((baked && level.layout.padding !== padding) || level.glyphs.length !== uint(16)) throw invalid();
    const glyphs = level.glyphs.map((glyph) => {
      const page = word(cursor + 4);
      const count = word(cursor + 6);
      const visible = Boolean(glyph.width && glyph.height);
      if (
        String.fromCodePoint(uint(cursor)) !== glyph.letter ||
        page !== (pages.get(glyph.letter) ?? 0) ||
        page !== glyph.page ||
        word(cursor + 8) !== (visible ? glyph.width : 0) ||
        word(cursor + 10) !== (visible ? glyph.height : 0) ||
        float(cursor + 12) !== Math.fround(glyph.trimOffsetLeft) ||
        float(cursor + 16) !== Math.fround(glyph.trimOffsetTop)
      )
        throw invalid();
      cursor += GLYPH_BYTES;
      const effects = new Map<CompositeGlyphEffect, CompositeGlyphLayerData[]>();
      for (let i = 0; i < count; i++, cursor += QUAD_BYTES) {
        const x = word(cursor + 12),
          y = word(cursor + 14);
        if (baked) {
          if (glyph.x !== x - padding || glyph.y !== y - padding) throw invalid();
          continue;
        }
        const sprite = uint(cursor);
        const kind = word(cursor + 4) as CompositeGlyphEffect;
        let layers = effects.get(kind);
        if (!layers) {
          layers = [];
          effects.set(kind, layers);
        } else if (word(cursor - QUAD_BYTES + 4) !== kind) throw invalid();
        layers.push({
          sprite,
          x,
          y,
          width: word(cursor + 16),
          height: word(cursor + 18),
          xOffset: float(cursor + 20),
          yOffset: float(cursor + 24)
        });
        if (word(cursor + 6)) {
          let colors = tints.get(kind);
          if (!colors) {
            colors = new Map();
            tints.set(kind, colors);
          }
          const tint = uint(cursor + 8);
          if (colors.has(sprite) && colors.get(sprite) !== tint) throw invalid();
          colors.set(sprite, tint);
        }
      }
      return { ...glyph, effects: [...effects] };
    });
    return { ...level, glyphs };
  });
  return { ...cache, levels, tints: Array.from(tints, ([effect, colors]) => [effect, [...colors]]) };
}
