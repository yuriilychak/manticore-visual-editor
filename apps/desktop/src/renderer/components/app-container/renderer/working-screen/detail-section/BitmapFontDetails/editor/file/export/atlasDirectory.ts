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
export async function atlasDirectory(cache: StoredGlyphLayerCache, groups: GlyphGroup[], baked: boolean) {
  const { levels, packed } = cache;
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
