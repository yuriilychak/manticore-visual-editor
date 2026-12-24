import type { CompositeGlyphEffect, CompositeGlyphLayerData } from '@snowb/export-core';
import { isValidAtlasDirectory } from '@snowb/export-core/compositor-wasm';

import { ATLAS_PADDING } from '../../store/legend/atlasLimits';
import { getAtlasPageByLetter, type GlyphGroup } from '../../store/legend/glyphGroups';

import type { StoredGlyphLayerCache } from './glyphLayerCache';

const HEADER_BYTES = 20;
const PAGE_BYTES = 8;
const GLYPH_BYTES = 20;
const QUAD_BYTES = 28;
const BAKED = 5;

/** Encode the placement records in the same order as the preview and runtime writer. */
export async function atlasDirectory(
  cache: StoredGlyphLayerCache,
  groups: GlyphGroup[],
  baked: boolean,
  packed: Pick<NonNullable<StoredGlyphLayerCache['packed']>, 'pages'> | undefined = cache.packed
) {
  const { levels } = cache;
  if (!packed || !levels.length) throw new Error('Missing atlas snapshot');
  const pages = getAtlasPageByLetter(groups);
  const glyphCount = levels[0].glyphs.length;
  const padding = baked ? levels[0].layout.padding : ATLAS_PADDING;
  let size = HEADER_BYTES + PAGE_BYTES * packed.pages.length;
  for (const level of levels) {
    if (level.glyphs.length !== glyphCount || (baked && level.layout.padding !== padding))
      throw new Error('Inconsistent atlas levels');
    for (const glyph of level.glyphs) {
      size += GLYPH_BYTES;
      if (baked) size += glyph.width && glyph.height ? QUAD_BYTES : 0;
      else for (const [, layers] of glyph.effects) size += QUAD_BYTES * layers.length;
    }
  }
  if (size > 0xffffffff) throw new RangeError('Atlas directory is too large');
  const bytes = new Uint8Array(size);
  const view = new DataView(bytes.buffer);
  let cursor = 4;
  function word(value: number) {
    if (!Number.isInteger(value) || value < 0 || value > 65535) throw new RangeError('Invalid atlas placement field');
    view.setUint16(cursor, value, true);
    cursor += 2;
  }
  function uint(value: number) {
    if (!Number.isInteger(value) || value < 0 || value > 0xffffffff)
      throw new RangeError('Invalid atlas identifier or tint');
    view.setUint32(cursor, value, true);
    cursor += 4;
  }
  function offset(value: number) {
    view.setFloat32(cursor, value, true);
    cursor += 4;
  }
  const tints = new Map(cache.tints.map(([effect, colors]) => [effect, new Map(colors)]));
  bytes.set([77, 65, 84, 76]);
  word(1);
  word(Number(!baked));
  word(padding);
  word(packed.pages.length);
  word(levels.length);
  word(0);
  uint(glyphCount);
  for (const page of packed.pages) {
    word(page.width);
    word(page.height);
    uint(page.pixels.byteLength);
  }
  for (const level of levels) {
    for (const glyph of level.glyphs) {
      if (Array.from(glyph.letter).length !== 1 || glyph.page !== (pages.get(glyph.letter) ?? 0))
        throw new Error('Invalid atlas glyph identity');
      const visible = Boolean(glyph.width && glyph.height);
      uint(glyph.letter.codePointAt(0)!);
      word(glyph.page);
      word(baked ? Number(visible) : glyph.effects.reduce((sum, [, layers]) => sum + layers.length, 0));
      word(visible ? glyph.width : 0);
      word(visible ? glyph.height : 0);
      offset(glyph.trimOffsetLeft);
      offset(glyph.trimOffsetTop);
      if (baked) {
        if (visible) {
          uint(0);
          word(BAKED);
          word(0);
          uint(0);
          word(glyph.x + padding);
          word(glyph.y + padding);
          word(glyph.width);
          word(glyph.height);
          offset(0);
          offset(0);
        }
        continue;
      }
      for (const [effect, layers] of glyph.effects) {
        for (const layer of layers) {
          const tint = tints.get(effect)?.get(layer.sprite);
          uint(layer.sprite);
          word(effect);
          word(Number(tint !== undefined));
          uint(tint ?? 0);
          word(layer.x);
          word(layer.y);
          word(layer.width);
          word(layer.height);
          offset(layer.xOffset);
          offset(layer.yOffset);
        }
      }
    }
  }
  if (cursor !== size || !(await isValidAtlasDirectory(bytes)))
    throw new Error('Invalid saved atlas placement directory');
  return bytes;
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
