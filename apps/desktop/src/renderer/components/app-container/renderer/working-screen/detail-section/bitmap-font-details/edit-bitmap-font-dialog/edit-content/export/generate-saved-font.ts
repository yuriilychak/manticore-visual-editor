import { getGroupsText, includeCharactersInLatin, parseGlyphGroups } from '@bitmap-font/store/glyph-groups';
import type { ExportProjectData } from '@snowb/export-core';
import { getFontMipSizes } from '@snowb/export-core/compositor-wasm';
import { FontSourceBuilder } from '@snowb/font-core';
import { type Operation, writeRuntimeFamily } from '@snowb/font-engine';
import { glyphLayerCache, projectCodec } from '@snowb/project-core';

export async function generateSavedFont(
  assetId: number,
  data: ArrayBuffer,
  fonts: readonly { name: string; buffer: ArrayBuffer }[],
  options: Operation = {}
) {
  const { signal, onProgress } = options;
  signal?.throwIfAborted();
  const saved = projectCodec.decode(data);
  const ext = saved.extensions;
  const cache = glyphLayerCache.from(ext?.glyphLayerCache);
  const { metricBinary, kerningBinary } = cache.data;
  if (!metricBinary || !kerningBinary) throw new Error('Missing saved bitmap font runtime directories.');
  for (const [index, font] of fonts.entries()) {
    onProgress?.(`Loading font source ${index + 1}/${fonts.length}: ${font.name}`, 0, 4);
    try {
      new FontSourceBuilder(font.buffer).build();
    } catch (error) {
      throw new Error(`Could not load font "${font.name}": ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  onProgress?.('Restoring saved bitmap font atlas pages', 0, 4);
  const size = ext?.outputFontSize;
  const lineHeight = ext?.outputLineHeight;
  if (!size || !lineHeight) throw new Error('Missing saved bitmap font dimensions.');
  const sizeRange: [number, number] = [ext.minFontSize ?? size, ext.maxFontSize ?? size];
  const sizes = await getFontMipSizes(size, ...sizeRange);
  signal?.throwIfAborted();
  const base = cache.data.levels.find((level) => level.size === size);
  if (!base) throw new Error('Missing base font size');
  const images = new Set(
    (saved.glyphImages ?? []).flatMap((image) => (image.selected && image.letter ? [image.letter] : []))
  );
  const groups = includeCharactersInLatin(parseGlyphGroups(ext.glyphGroups, saved.text ?? ''), [...images]);
  const text = getGroupsText(groups);
  const letters = [...new Set(Array.from(saved.glyphs?.[' '] || text.includes(' ') ? ' ' + text : text))];
  const composit = saved.style?.render?.mode === 1;
  const metric = saved.globalAdjustMetric;
  // Recheck the saved project identities and settings against the cached placements.
  const project: ExportProjectData = {
    name: saved.name ?? 'Unnamed',
    outputFont: { size, lineHeight, sizeRange },
    style: {
      font: {
        size: base.fontSize,
        lineHeight,
        top: base.fontTop,
        alphabetic: base.fontAlphabetic,
        mainFamily: '',
        opentype: null
      }
    },
    layout: base.layout,
    globalAdjustMetric: {
      xOffset: metric?.xOffset ?? 0,
      yOffset: metric?.yOffset ?? 0,
      xAdvance: metric?.xAdvance ?? 0
    },
    glyphList: letters.map((letter, index) => {
      const glyph = base.glyphs[index];
      if (!glyph) throw new Error('Missing saved bitmap font glyph.');
      return { ...glyph, effects: undefined, letter, type: images.has(letter) ? 'image' : 'text' };
    }),
    ui: { width: 512, height: 512 },
    packCanvases: null
  };
  const family = await cache.restoreForGeneration(project, sizes, groups, !composit);
  const { files, pages } = await writeRuntimeFamily(
    project.name,
    { size, lineHeight, sizeRange, composit },
    { ...family, metricBinary, kerningBinary },
    options
  );
  return { files, jobs: pages.map((page) => ({ ...page, assetId, subfolder: 'generated' })) };
}
