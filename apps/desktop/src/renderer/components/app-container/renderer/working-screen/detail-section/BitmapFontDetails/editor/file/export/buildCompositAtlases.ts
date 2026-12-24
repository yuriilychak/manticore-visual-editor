import { CompositeGlyphEffect, CompositeGlyphLayer, type ExportProjectData } from '@snowb/export-core';
import {
  encodeTextOutlineAutoRequest,
  getCompositeGlyphDrawLayers,
  rasterizeTextOutlineAuto
} from '@snowb/export-core/compositor-wasm';
import { createCompositeGlyphFromSettings, type GlyphLevelBuildSettings } from '@snowb/export-core/glyph-build-request';
import { MAX_GRADIENT_STOPS, packGlyphPixels, unpackGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';
import { pathDoSharp } from '@snowb/font-core';
import { type FillRenderConfig, getFontGlyphs, resolveGlyphFont } from '@snowb/font-renderer';
import { createStyleConfig, toGlyphRenderConfig } from 'src/store/legend/actions/packingActions';
import { ATLAS_PADDING } from 'src/store/legend/atlasLimits';
import { getAtlasNames, getAtlasPageByLetter, type GlyphGroup } from 'src/store/legend/glyphGroups';
import { getGlyphList } from 'src/store/legend/glyphStore';
import { getImageGlyphPreview } from 'src/store/legend/imageGlyphCache';
import { scaleImageEffectStyle } from 'src/store/legend/imageGlyphEffects';
import { projectStore$ } from 'src/store/legend/projectStore';
import { getPatternImage } from 'src/store/legend/stores/styleSetterFactory';
import { styleStore$ } from 'src/store/legend/stores/styleStore';
import type { CanvasSource, ImageGlyphData } from 'src/store/legend/types';

import { patternSettings } from '../../utils/patternRaster';

import { bakeGlyphComposites } from './bakeGlyphComposites';
import { combineMipAtlases, combineRetainedAtlases, type RetainedPreview } from './combineMipAtlases';
import { GlyphComposite } from './GlyphComposite';
import { packTint } from './packedTint';
import { type GlyphAtlasRectangle, packGlyphRectangles } from './packGlyphRectangles';

const DRAW_EFFECT = {
  outlineShadow: CompositeGlyphEffect.Shadow,
  shadow: CompositeGlyphEffect.Shadow,
  outline: CompositeGlyphEffect.Stroke,
  basic: CompositeGlyphEffect.Image,
  gradient: CompositeGlyphEffect.Fill,
  imageOverlay: CompositeGlyphEffect.Fill,
  pattern: CompositeGlyphEffect.Fill,
  innerShadow: CompositeGlyphEffect.InnerShadow
} as const;

type Sprite = { layer: CompositeGlyphLayer; page: number; pixels: Uint8Array };
type Rect = GlyphAtlasRectangle & { sprite: number };

function appendEffectLayers(
  effects: Map<CompositeGlyphEffect, CompositeGlyphLayer[]>,
  effect: CompositeGlyphEffect,
  layers: CompositeGlyphLayer[]
): void {
  if (!layers.length) return;
  const existing = effects.get(effect);
  if (existing) existing.push(...layers);
  else effects.set(effect, layers);
}

function setPackedTint(
  tints: Map<CompositeGlyphEffect, Map<number, number>>,
  effect: CompositeGlyphEffect,
  sprite: number,
  tint: number
): void {
  let colors = tints.get(effect);
  if (!colors) {
    colors = new Map();
    tints.set(effect, colors);
  }
  if (!colors.has(sprite)) colors.set(sprite, tint);
}

const WHITE = 'rgba(255,255,255,1)';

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
  if (textStroke) {
    const stroke = config.stroke!;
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

function renderTextMasks(letters: string[], config: ReturnType<typeof toGlyphRenderConfig>) {
  const fill = getFontGlyphs(letters, {
    ...config,
    fill: { ...config.fill, type: 0, color: WHITE },
    stroke: undefined,
    shadow: undefined,
    innerShadow: undefined
  });
  const fallbackLetters =
    config.stroke?.strokeType === 0 && config.stroke.width > 0
      ? letters.filter((letter) => !resolveGlyphFont(letter, config.font))
      : letters;
  const stroke =
    config.stroke && fallbackLetters.length
      ? getFontGlyphs(fallbackLetters, {
          ...config,
          fill: { ...config.fill, type: 0, color: WHITE },
          stroke: { ...config.stroke, type: 0, color: WHITE },
          shadow: undefined,
          innerShadow: undefined
        })
      : null;
  return { fill, stroke };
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
  levels: ExportProjectData[],
  groups: GlyphGroup[],
  baseSize: number,
  baked = false,
  reuse?: { atlases: CanvasSource[]; pages: ReadonlySet<number> }
) {
  const atlasNames = getAtlasNames(groups);
  const pageByLetter = getAtlasPageByLetter(groups);
  const sprites: Sprite[] = [];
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
  function appendCommands(
    commands: Awaited<ReturnType<typeof getCompositeGlyphDrawLayers>>,
    effects: Map<CompositeGlyphEffect, CompositeGlyphLayer[]>,
    page: number,
    x: number,
    y: number
  ) {
    for (const command of commands) {
      const { width, height, pixels } = unpackGlyphPixels(command.pixels);
      const effect = DRAW_EFFECT[command.kind];
      const sprite = sprites.length;
      const layer = new CompositeGlyphLayer({
        sprite,
        x: 0,
        y: 0,
        width,
        height,
        xOffset: x + command.xOffset,
        yOffset: y + command.yOffset
      });
      sprites.push({ layer, page, pixels });
      appendEffectLayers(effects, effect, [layer]);
      if (!command.intrinsicColor) setPackedTint(tints, effect, sprite, command.tint);
    }
  }

  for (const [levelIndex, level] of levels.entries()) {
    const size = level.outputFont?.size ?? level.style.font.size;
    const scale = size / baseSize;
    const imageStyle = scaleImageEffectStyle(styleStore$.style.get(), scale);
    const textRenders = new Map<string, ReturnType<typeof renderTextMasks>>();
    for (const [glyphIndex, glyph] of level.glyphList.entries()) {
      if (!glyph.width || !glyph.height) continue;
      const page = pageByLetter.get(glyph.letter) ?? 0;
      const group = groups.find((item) => item.text.includes(glyph.letter));
      const config = toGlyphRenderConfig(createStyleConfig(group, scale));
      const image = imageGlyphs.get(glyph.letter);
      if (image) {
        if (!image.rawSource) throw new Error('Missing image glyph source');
        const preview = await getImageGlyphPreview(image.rawSource, image.effectFlags, imageStyle, image.scale * scale);
        if (!preview.binary) throw new Error('Missing image glyph binary');
        imagePreviews[levelIndex].set(glyph.letter, preview.binary);
        const commands = await getCompositeGlyphDrawLayers(preview.binary, 0);
        const basic = commands.find(({ kind }) => kind === 'basic')!;
        const origin = unpackGlyphPixels(basic.pixels);
        const x = Math.round((glyph.width - origin.width) / 2);
        const y = Math.round((glyph.height - origin.height) / 2);
        if (baked) retained[levelIndex].set(glyph.letter, { binary: preview.binary, x, y });
        appendCommands(commands, glyphEffects[levelIndex][glyphIndex], page, x, y);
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
        rendered = renderTextMasks(letters, config);
        textRenders.set(groupKey, rendered);
      }
      const fill = extractTextMask(glyph.letter, rendered.fill);
      if (!fill) continue;

      const fillX = glyph.trimOffsetLeft - fill.trimOffsetLeft;
      const fillY = glyph.trimOffsetTop - fill.trimOffsetTop;
      const vectorMask = await vectorTextOutlineMask(glyph.letter, config);
      const canvasStroke =
        !vectorMask && rendered.stroke && config.stroke?.width ? extractTextMask(glyph.letter, rendered.stroke) : null;
      const stroke = vectorMask ?? canvasStroke;
      const textStroke = stroke
        ? {
            fillTrimLeft: fill.trimOffsetLeft,
            fillTrimTop: fill.trimOffsetTop,
            trimOffsetLeft: stroke.trimOffsetLeft,
            trimOffsetTop: stroke.trimOffsetTop,
            pixels: 'pixels' in stroke ? stroke.pixels : readMask(stroke.canvas),
            repairInterior: Boolean(canvasStroke)
          }
        : undefined;
      const binary = await buildTextStack(glyph.letter, fill.canvas, config, textStroke);
      textPreviews[levelIndex].set(glyph.letter, binary);
      if (baked) retained[levelIndex].set(glyph.letter, { binary, x: fillX, y: fillY });
      appendCommands(
        await getCompositeGlyphDrawLayers(binary, 0),
        glyphEffects[levelIndex][glyphIndex],
        page,
        fillX,
        fillY
      );
    }
  }
  const composites = glyphEffects.map((glyphs, levelIndex) =>
    glyphs.map((effects, glyphIndex) => {
      const glyph = levels[levelIndex].glyphList[glyphIndex];
      const composite = new GlyphComposite(glyph.width, glyph.height, tints);
      for (const [effect, layers] of effects) {
        for (const layer of layers) composite.add(effect, layer, sprites[layer.sprite].pixels);
      }
      return composite;
    })
  );

  if (baked) {
    const atlas = await combineRetainedAtlases(levels, groups, retained, reuse);
    if (atlas) return { ...atlas, composites, tints, imagePreviews, textPreviews };
    const bakedComposites = await bakeGlyphComposites(composites);
    const bakedPixels = levels.map(
      (level, levelIndex) =>
        new Map(
          level.glyphList.flatMap((glyph, glyphIndex) =>
            glyph.width && glyph.height
              ? [
                  [
                    glyph.letter,
                    { pixels: bakedComposites[levelIndex][glyphIndex], width: glyph.width, height: glyph.height }
                  ] as const
                ]
              : []
          )
        )
    );
    return {
      ...(await combineMipAtlases(levels, groups, reuse, bakedPixels)),
      composites,
      tints,
      imagePreviews,
      textPreviews
    };
  }

  const rectangles: Rect[] = sprites.map((sprite, index) => ({
    sprite: index,
    page: sprite.page,
    x: 0,
    y: 0,
    width: sprite.layer.width + ATLAS_PADDING * 2,
    height: sprite.layer.height + ATLAS_PADDING * 2,
    source: { pixels: sprite.pixels, width: sprite.layer.width, height: sprite.layer.height },
    sourceX: 0,
    sourceY: 0,
    pixelWidth: sprite.layer.width,
    pixelHeight: sprite.layer.height
  }));
  const { atlases, placed, largest } = await packGlyphRectangles(rectangles, atlasNames);
  placed.forEach((rect) => {
    sprites[rect.sprite].layer.x = rect.x + ATLAS_PADDING;
    sprites[rect.sprite].layer.y = rect.y + ATLAS_PADDING;
  });
  return {
    atlas: atlases[0],
    atlases,
    atlasNames,
    composites,
    imagePreviews,
    textPreviews,
    tints,
    levels: levels.map((level, index) => ({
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
