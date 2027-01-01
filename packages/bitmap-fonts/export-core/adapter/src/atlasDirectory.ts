import { assembleAtlasDirectory, type ComposeFont, isValidAtlasDirectory } from './compositor';
import { ATLAS_PADDING, getAtlasPageByLetter } from './glyphGroups';
import type { CompositeGlyphEffect, CompositeGlyphLayerData, ExportProjectData, GlyphGroup } from './types';

/** MAQ1 carries compact glyph metadata and the untouched binary placements from each worker. */
export function atlasDirectory(
  levels: readonly ExportProjectData[],
  groups: GlyphGroup[],
  baked: boolean,
  pages: readonly { width: number; height: number; pixels: Uint8Array; placementData: Uint8Array }[],
  compose?: ComposeFont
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
  return compose ? compose('directory', [bytes]).then(([output]) => output) : assembleAtlasDirectory(bytes);
}

const HEADER_BYTES = 20;
const PAGE_BYTES = 8;
const GLYPH_BYTES = 20;
const QUAD_BYTES = 28;

// MATL is variable-length. Validate the whole directory before exposing its records.
export async function readAtlasDirectory(bytes: Uint8Array, compose?: ComposeFont) {
  const invalid = () => new Error('Invalid saved atlas placement directory');
  if (!(bytes instanceof Uint8Array) || !(await isValidAtlasDirectory(bytes, compose))) throw invalid();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const word = (at: number) => view.getUint16(at, true);
  const uint = (at: number) => view.getUint32(at, true);
  const float = (at: number) => view.getFloat32(at, true);
  let cursor = HEADER_BYTES;
  const pages = Array.from({ length: word(10) }, () => {
    const page = { width: word(cursor), height: word(cursor + 2), length: uint(cursor + 4) };
    cursor += PAGE_BYTES;
    return page;
  });
  const tints = new Map<CompositeGlyphEffect, Map<number, number>>();
  function readGlyph() {
    if (cursor + GLYPH_BYTES > bytes.byteLength) throw invalid();
    const glyph = {
      letter: String.fromCodePoint(uint(cursor)),
      page: word(cursor + 4),
      width: word(cursor + 8),
      height: word(cursor + 10),
      trimOffsetLeft: float(cursor + 12),
      trimOffsetTop: float(cursor + 16)
    };
    const count = word(cursor + 6);
    cursor += GLYPH_BYTES;
    const effects = new Map<CompositeGlyphEffect, CompositeGlyphLayerData[]>();
    for (let i = 0; i < count; i++, cursor += QUAD_BYTES) {
      const x = word(cursor + 12),
        y = word(cursor + 14);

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
  }
  return { mode: word(6), padding: word(8), pages, levelCount: word(12), glyphCount: uint(16), readGlyph, tints };
}
