import { CompositeGlyphEffect, CompositeGlyphLayer, type ExportProjectData } from '@snowb/export-core';
import {
  calculateRasterOrigins,
  encodeTextOutlineAutoRequest,
  getTextGlyphBounds,
  rasterizeTextOutlineAuto,
  type RasterOriginInput
} from '@snowb/export-core/compositor-wasm';
import { createCompositeGlyphFromSettings, type GlyphLevelBuildSettings } from '@snowb/export-core/glyph-build-request';
import { MAX_GRADIENT_STOPS, packGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';
import { pathDoSharp } from '@snowb/font-core';
import { type FillRenderConfig, getFontGlyphs, resolveGlyphFont } from '@snowb/font-renderer';
import { createStyleConfig, toGlyphRenderConfig } from 'src/store/legend/actions/packingActions';
import { basicGlyphConfig } from 'src/store/legend/basicGlyphConfig';
import { getAtlasNames, getAtlasPageByLetter, type GlyphGroup } from 'src/store/legend/glyphGroups';
import { getGlyphList } from 'src/store/legend/glyphStore';
import { getImageGlyphPreview } from 'src/store/legend/imageGlyphCache';
import { scaleGlyphEffectStyle } from 'src/store/legend/imageGlyphEffects';
import { projectStore$ } from 'src/store/legend/projectStore';
import { getPatternImage } from 'src/store/legend/stores/styleSetterFactory';
import { styleStore$ } from 'src/store/legend/stores/styleStore';
import type { CanvasSource, ImageGlyphData } from 'src/store/legend/types';

import { patternSettings } from '../../utils/patternRaster';

import { compositePage } from './atlasPageCache';
import { combineRetainedAtlases, type RetainedPreview } from './combineMipAtlases';
import { packTint } from './packedTint';

function crop(source: CanvasSource, x: number, y: number, width: number, height: number): OffscreenCanvas {
  const canvas = new OffscreenCanvas(width, height);
  canvas.getContext('2d')!.drawImage(source, x, y, width, height, 0, 0, width, height);
  return canvas;
}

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

function readMask(mask: CanvasSource) {
  const source = mask.getContext('2d', { willReadFrequently: true }) as
    CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!source) throw new Error('Could not read composite gradient mask');
  return packGlyphPixels({
    width: mask.width,
    height: mask.height,
    pixels: new Uint8Array(source.getImageData(0, 0, mask.width, mask.height).data)
  });
}

async function buildTextStack(
  letter: string,
  mask: CanvasSource,
  config: ReturnType<typeof toGlyphRenderConfig>,
  textStroke?: GlyphLevelBuildSettings['textStroke']
) {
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
  const binary = await createCompositeGlyphFromSettings(
    letter.codePointAt(0)!,
    [
      {
        basic: readMask(mask),
        outline,
        textStroke,
        gradient,
        pattern,
        shadow: shadow && { ...shadow, color: tintBytes(shadow.color) },
        innerShadow: innerShadow && { ...innerShadow, color: tintBytes(innerShadow.color) }
      }
    ],
    'textMask'
  );
  return binary;
}

function extractTextMask(letter: string, rendered: ReturnType<typeof getFontGlyphs>) {
  const glyph = rendered.glyphs.get(letter);
  if (!glyph || glyph.width <= 0 || glyph.height <= 0) return null;
  const canvas = crop(rendered.canvas, glyph.canvasX, glyph.canvasY, glyph.width, glyph.height);
  return { canvas, trimOffsetLeft: glyph.trimOffsetLeft, trimOffsetTop: glyph.trimOffsetTop };
}

async function vectorTextOutlineMask(letter: string, config: ReturnType<typeof toGlyphRenderConfig>) {
  if (!config.stroke || config.stroke.strokeType !== 0 || config.stroke.width <= 0) return null;
  const font = resolveGlyphFont(letter, config.font);
  if (!font) return null;
  const baseline = Math.ceil((font.ascender * config.font.size) / font.unitsPerEm);
  const path = font.charToGlyph(letter).getPath(0, baseline, config.font.size);
  pathDoSharp(path, config.font.sharp);
  const request = encodeTextOutlineAutoRequest({
    strokeWidth: config.stroke.width,
    lineCap: config.stroke.lineCap,
    lineJoin: config.stroke.lineJoin,
    commands: path.commands
  });
  return rasterizeTextOutlineAuto(request);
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
    const textRenders = new Map<string, ReturnType<typeof getFontGlyphs>>();
    for (const [glyphIndex, glyph] of level.glyphList.entries()) {
      if (!glyph.width || !glyph.height) continue;
      const group = groups.find((item) => item.text.includes(glyph.letter));
      const config = toGlyphRenderConfig(createStyleConfig(group, scale, levelStyle));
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
      const groupKey = group?.name ?? '';
      let rendered = textRenders.get(groupKey);
      if (!rendered) {
        const letters = level.glyphList
          .filter(
            (candidate) =>
              !imageGlyphs.has(candidate.letter) &&
              (groups.find((item) => item.text.includes(candidate.letter))?.name ?? '') === groupKey
          )
          .map((candidate) => candidate.letter);
        rendered = getFontGlyphs(letters, basicGlyphConfig(config));
        textRenders.set(groupKey, rendered);
      }
      const fill = extractTextMask(glyph.letter, rendered);
      if (!fill) continue;

      const stroke = await vectorTextOutlineMask(glyph.letter, config);
      const textStroke = stroke
        ? {
            fillTrimLeft: fill.trimOffsetLeft,
            fillTrimTop: fill.trimOffsetTop,
            trimOffsetLeft: stroke.trimOffsetLeft,
            trimOffsetTop: stroke.trimOffsetTop,
            pixels: stroke.pixels
          }
        : undefined;
      const binary = await buildTextStack(glyph.letter, fill.canvas, config, textStroke);
      const bounds =
        config.stroke || config.shadow
          ? await getTextGlyphBounds(binary, fill.trimOffsetLeft, fill.trimOffsetTop)
          : glyph;
      if (bounds !== glyph) level.glyphList[glyphIndex] = { ...glyph, ...bounds };
      textPreviews[levelIndex].set(glyph.letter, binary);
      pending.push({
        glyphIndex,
        binary,
        origin: {
          kind: 'text',
          trimLeft: bounds.trimOffsetLeft,
          trimTop: bounds.trimOffsetTop,
          fillLeft: fill.trimOffsetLeft,
          fillTop: fill.trimOffsetTop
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
