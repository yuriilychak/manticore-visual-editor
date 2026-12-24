import { CompositeGlyphEffect, CompositeGlyphLayer, type ExportProjectData } from '@snowb/export-core';
import { calculateRasterOrigins, type RasterOriginInput } from '@snowb/export-core/compositor-wasm';
import { type GlyphLevelBuildSettings } from '@snowb/export-core/glyph-build-request';
import { MAX_GRADIENT_STOPS } from '@snowb/export-core/packed-glyph-pixels';
import { type FillRenderConfig } from '@snowb/font-renderer';
import { createStyleConfig, toGlyphRenderConfig } from 'src/store/legend/actions/packingActions';
import { getAtlasNames, getAtlasPageByLetter, type GlyphGroup } from 'src/store/legend/glyphGroups';
import { getGlyphList } from 'src/store/legend/glyphStore';
import { getImageGlyphPreview } from 'src/store/legend/imageGlyphCache';
import { scaleGlyphEffectStyle } from 'src/store/legend/imageGlyphEffects';
import { projectStore$ } from 'src/store/legend/projectStore';
import { getPatternImage } from 'src/store/legend/stores/styleSetterFactory';
import { styleStore$ } from 'src/store/legend/stores/styleStore';
import type { CanvasSource, ImageGlyphData } from 'src/store/legend/types';
import { characterChunks, prepareFont } from 'src/workers/fontChunks';
import { textRecords } from 'src/workers/glyphReuse';
import { runFontJob } from 'src/workers/fontPool';

import { patternSettings } from '../../utils/patternRaster';

import { compositePage } from './atlasPageCache';
import { combineRetainedAtlases, type RetainedPreview } from './combineMipAtlases';
import { packTint } from './packedTint';

function tintBytes(value: string) {
  const color = packTint(value);
  return new Uint8Array([color >>> 24, (color >>> 16) & 255, (color >>> 8) & 255, color & 255]);
}

function gradientSettings(fill: FillRenderConfig, solid: boolean): NonNullable<GlyphLevelBuildSettings['gradient']> {
  const { type, angle, palette } = solid
    ? { type: 0 as const, angle: 0, palette: [{ offset: 0, color: fill.color }] }
    : fill.gradient;
  if (
    (type !== 0 && type !== 1) ||
    !Number.isFinite(angle) ||
    palette.length < 1 ||
    palette.length > MAX_GRADIENT_STOPS ||
    palette.some(
      (stop, index) =>
        !Number.isFinite(stop.offset) ||
        stop.offset < 0 ||
        stop.offset > 1 ||
        (index > 0 && stop.offset < palette[index - 1].offset)
    )
  )
    throw new RangeError('Invalid glyph gradient');
  const stops = palette.map((stop) => ({ offset: stop.offset, color: tintBytes(stop.color) }));
  return { kind: type, angle, stops };
}

async function renderText(letters: string[], config: ReturnType<typeof toGlyphRenderConfig>) {
  let outline: GlyphLevelBuildSettings['outline'];
  if (config.stroke && config.stroke.width > 0) {
    const stroke = config.stroke;
    const gradient = stroke.type === 1 ? gradientSettings(stroke, false) : undefined;

    outline = {
      width: stroke.width,
      color: stroke.type === 0 ? tintBytes(stroke.color) : new Uint8Array(4),
      gradient,
      pattern:
        stroke.type === 2
          ? patternSettings(
              stroke.patternImage ?? getPatternImage('stroke'),
              stroke.patternTexture.scale,
              stroke.patternTexture.repetition
            )
          : undefined
    };
  }
  const { fill, shadow, innerShadow } = config;
  const gradient = fill.type === 2 ? undefined : gradientSettings(fill, fill.type === 0);

  const pattern =
    fill.type === 2
      ? patternSettings(
          fill.patternImage ?? getPatternImage('fill'),
          fill.patternTexture.scale,
          fill.patternTexture.repetition
        )
      : undefined;

  const settings = {
    outline,
    gradient,
    pattern,
    shadow: shadow && { ...shadow, color: tintBytes(shadow.color) },
    innerShadow: innerShadow && { ...innerShadow, color: tintBytes(innerShadow.color) }
  };
  const stroke = config.stroke && {
    width: config.stroke.width,
    strokeType: config.stroke.strokeType,
    lineCap: config.stroke.lineCap,
    lineJoin: config.stroke.lineJoin
  };
  const font = await prepareFont(config.font);
  return textRecords.render(characterChunks(letters, font.size), { font, stroke, settings }, async (chunk) => {
    const records = await runFontJob('text', { ...chunk, font, stroke, settings });
    return new Map(records.map((record) => [record.letter, record]));
  });
}

export async function buildCompositAtlases(
  inputs: ExportProjectData[],
  groups: GlyphGroup[],
  baseSize: number,
  baked = false,
  reuse?: { atlases: CanvasSource[]; pages: ReadonlySet<number> }
) {
  const levels = inputs.map((level) => ({ ...level, glyphList: [...level.glyphList] }));
  const atlasNames = getAtlasNames(groups);
  const pageByLetter = getAtlasPageByLetter(groups);
  const pages = atlasNames.map(
    () => [] as { preview: RetainedPreview; effects: Map<CompositeGlyphEffect, CompositeGlyphLayer[]> }[]
  );
  const tints = new Map<CompositeGlyphEffect, Map<number, number>>();
  const imageGlyphs = new Map(
    getGlyphList(projectStore$.current.text.get())
      .filter((glyph): glyph is ImageGlyphData => glyph.type === 'image')
      .map((glyph) => [glyph.letter, glyph])
  );
  const glyphEffects = levels.map((level) =>
    level.glyphList.map(() => new Map<CompositeGlyphEffect, CompositeGlyphLayer[]>())
  );
  const imagePreviews = levels.map(() => new Map<string, Uint8Array>());
  const textPreviews = levels.map(() => new Map<string, Uint8Array>());
  const retained = levels.map(() => new Map<string, RetainedPreview>());
  for (const [levelIndex, level] of levels.entries()) {
    const size = level.outputFont?.size ?? level.style.font.size;
    const scale = size / baseSize;
    const levelStyle = await scaleGlyphEffectStyle(styleStore$.style.get(), scale);
    const pending: Array<{ glyphIndex: number; binary: Uint8Array; origin: RasterOriginInput }> = [];
    const byGroup = new Map<GlyphGroup | undefined, string[]>();
    for (const glyph of level.glyphList) {
      if (imageGlyphs.has(glyph.letter)) continue;
      const group = groups.find((item) => item.text.includes(glyph.letter));
      const letters = byGroup.get(group) ?? [];
      letters.push(glyph.letter);
      byGroup.set(group, letters);
    }
    const textRenders = new Map(
      await Promise.all(
        [...byGroup].map(async ([group, letters]) => {
          const config = toGlyphRenderConfig(createStyleConfig(group, scale, levelStyle));
          return [group, await renderText(letters, config)] as const;
        })
      )
    );
    for (const [glyphIndex, glyph] of level.glyphList.entries()) {
      if (!glyph.width || !glyph.height) continue;
      const group = groups.find((item) => item.text.includes(glyph.letter));

      const image = imageGlyphs.get(glyph.letter);
      if (image) {
        if (!image.rawSource) throw new Error('Missing image glyph source');
        const preview = await getImageGlyphPreview(image.rawSource, image.effectFlags, levelStyle, image.scale * scale);
        if (!preview.binary) throw new Error('Missing image glyph binary');
        imagePreviews[levelIndex].set(glyph.letter, preview.binary);
        pending.push({
          glyphIndex,
          binary: preview.binary,
          origin: {
            kind: 'image',
            width: glyph.width,
            height: glyph.height,
            displayWidth: preview.canvas.width,
            displayHeight: preview.canvas.height,
            padding: preview.padding
          }
        });
        continue;
      }
      const record = textRenders.get(group)?.get(glyph.letter);
      if (!record) continue;
      const { binary, fillLeft, fillTop } = record;
      const bounds = record.bounds ?? glyph;
      if (record.bounds) level.glyphList[glyphIndex] = { ...glyph, ...record.bounds };
      textPreviews[levelIndex].set(glyph.letter, binary);
      pending.push({
        glyphIndex,
        binary,
        origin: {
          kind: 'text',
          trimLeft: bounds.trimOffsetLeft,
          trimTop: bounds.trimOffsetTop,
          fillLeft,
          fillTop
        }
      });
    }
    const origins = await calculateRasterOrigins(
      pending.map((entry) => entry.origin),
      baked
    );
    pending.forEach(({ binary, glyphIndex }, index) => {
      const { letter } = level.glyphList[glyphIndex];
      const preview = { binary, ...origins[index] };
      if (baked) retained[levelIndex].set(letter, preview);
      else pages[pageByLetter.get(letter) ?? 0].push({ preview, effects: glyphEffects[levelIndex][glyphIndex] });
    });
  }
  if (baked) {
    const atlas = await combineRetainedAtlases(levels, groups, retained, reuse);
    return { ...atlas, tints, imagePreviews, textPreviews };
  }

  const atlases: CanvasSource[] = [];
  const atlasPixels: Uint8Array[] = [];
  // Page-local sprite numbers stay in the cache. Only the published layers use global IDs.
  const packedPages = await Promise.all(
    pages.map((page, pageIndex) =>
      compositePage(
        page.map((entry) => entry.preview),
        reuse?.pages.has(pageIndex) ? reuse.atlases[pageIndex] : undefined
      )
    )
  );
  let firstSprite = 0;
  for (const [pageIndex, packed] of packedPages.entries()) {
    const page = pages[pageIndex];
    if (firstSprite + packed.nextSprite > 65536) throw new RangeError('Too many composite sprites');
    atlases.push(packed.canvas);
    atlasPixels.push(packed.pixels);
    packed.glyphs.forEach((quads, index) => {
      const { effects } = page[index];
      for (const { layer, effect, tint } of quads) {
        let layers = effects.get(effect);
        if (!layers) {
          layers = [];
          effects.set(effect, layers);
        }
        const sprite = firstSprite + layer.sprite;
        layers.push(new CompositeGlyphLayer({ ...layer, sprite }));
        if (tint !== undefined) {
          let colors = tints.get(effect);
          if (!colors) {
            colors = new Map();
            tints.set(effect, colors);
          }
          colors.set(sprite, tint);
        }
      }
    });
    firstSprite += packed.nextSprite;
  }
  const largest = Math.max(...atlases.map((canvas) => canvas.width));
  return {
    atlasPixels,
    atlas: atlases[0],
    atlases,
    atlasNames,
    imagePreviews,
    textPreviews,
    tints,
    levels: levels.map<ExportProjectData>((level, index) => ({
      ...level,
      glyphList: level.glyphList.map((glyph, glyphIndex) => ({
        ...glyph,
        page: pageByLetter.get(glyph.letter) ?? 0,
        effects: glyphEffects[index][glyphIndex]
      })),
      layout: { ...level.layout, page: atlases.length, packWidth: largest, packHeight: largest },
      packCanvases: atlases
    }))
  };
}
