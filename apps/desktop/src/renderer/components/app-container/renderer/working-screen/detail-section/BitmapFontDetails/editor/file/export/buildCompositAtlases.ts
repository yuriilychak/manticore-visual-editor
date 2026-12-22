import { CompositeGlyphEffect, CompositeGlyphLayer, type ExportProjectData } from '@snowb/export-core';
import { getCanvasStyle } from '@snowb/font-core';
import { type FillRenderConfig, getFontGlyphs } from '@snowb/font-renderer';
import { createStyleConfig, toGlyphRenderConfig } from 'src/store/legend/actions/packingActions';
import { ATLAS_PADDING } from 'src/store/legend/atlasLimits';
import { getAtlasNames, getAtlasPageByLetter, type GlyphGroup } from 'src/store/legend/glyphGroups';
import { getGlyphList } from 'src/store/legend/glyphStore';
import {
  createStrokeMask,
  IMAGE_FILL,
  IMAGE_INNER_SHADOW,
  IMAGE_SHADOW,
  IMAGE_STROKE,
  scaleImageBicubic,
  scaleImageEffectStyle
} from 'src/store/legend/imageGlyphEffects';
import { projectStore$ } from 'src/store/legend/projectStore';
import { getPatternImage } from 'src/store/legend/stores/styleSetterFactory';
import { styleStore$ } from 'src/store/legend/stores/styleStore';
import type { CanvasSource, ImageGlyphData } from 'src/store/legend/types';

import { combineMipAtlases } from './combineMipAtlases';
import { renderCompositMask } from './compositMaskWorkers';
import { fillOutlineInterior } from './fillOutlineInterior';
import { GlyphComposite } from './GlyphComposite';
import { packTint } from './packedTint';
import { type GlyphAtlasRectangle, packGlyphRectangles } from './packGlyphRectangles';

type Sprite = { canvas: CanvasSource; layer: CompositeGlyphLayer; page: number };
type Rect = GlyphAtlasRectangle & { sprite: number };
type SpriteIndex = WeakMap<CanvasSource, Map<number, number>>;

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

function setTint(
  tints: Map<CompositeGlyphEffect, Map<number, number>>,
  effect: CompositeGlyphEffect,
  sprite: number,
  color: string
): void {
  let colors = tints.get(effect);
  if (!colors) {
    colors = new Map();
    tints.set(effect, colors);
  }
  if (!colors.has(sprite)) colors.set(sprite, packTint(color));
}

function findSprite(index: SpriteIndex, canvas: CanvasSource, page: number): number {
  return index.get(canvas)?.get(page) ?? -1;
}

function pushSprite(sprites: Sprite[], index: SpriteIndex, sprite: Sprite): number {
  const position = sprites.length;
  sprites.push(sprite);
  let pages = index.get(sprite.canvas);
  if (!pages) {
    pages = new Map();
    index.set(sprite.canvas, pages);
  }
  pages.set(sprite.page, position);
  return position;
}

const white = 'rgba(255,255,255,1)';
const transparent = 'rgba(255,255,255,0)';

function maskFrom(source: CanvasSource): OffscreenCanvas {
  const canvas = new OffscreenCanvas(source.width, source.height);
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(source, 0, 0);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = white;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.globalCompositeOperation = 'source-over';
  return canvas;
}

function crop(source: CanvasSource, x: number, y: number, width: number, height: number): OffscreenCanvas {
  const canvas = new OffscreenCanvas(width, height);
  canvas.getContext('2d')!.drawImage(source, x, y, width, height, 0, 0, width, height);
  return canvas;
}

export function gradientLayer(mask: CanvasSource, fill: FillRenderConfig, index: number): OffscreenCanvas {
  const canvas = new OffscreenCanvas(mask.width, mask.height);
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(mask, 0, 0);
  const stops = fill.gradient.palette;
  const base = Math.floor((stops.length - 1) / 2);
  if (index === base) return maskFrom(mask);
  const palette = stops.map((stop, stopIndex) => ({
    offset: stop.offset,
    color: (index > base ? stopIndex >= index : stopIndex <= index) ? white : transparent
  }));
  ctx.globalCompositeOperation = 'destination-in';
  ctx.fillStyle = getCanvasStyle(ctx, 0, 0, canvas.width, canvas.height, {
    ...fill,
    type: 1,
    gradient: { ...fill.gradient, palette }
  });
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return canvas;
}

function queueGradientLayer(
  mask: CanvasSource,
  fill: FillRenderConfig,
  index: number,
  pending: Promise<void>[],
  parallel: boolean
): OffscreenCanvas {
  if (!parallel) return gradientLayer(mask, fill, index);
  const canvas = new OffscreenCanvas(mask.width, mask.height);
  const base = Math.floor((fill.gradient.palette.length - 1) / 2);
  if (index === base) return maskFrom(mask);
  const gradient = {
    type: fill.gradient.type,
    angle: fill.gradient.angle,
    offsets: fill.gradient.palette.map((stop) => stop.offset),
    index,
    base
  };
  pending.push(
    renderCompositMask(mask, 'gradient', 0, 0, 0, gradient)
      .then((bitmap) => {
        if (bitmap) {
          canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
          bitmap.close();
        } else canvas.getContext('2d')!.drawImage(gradientLayer(mask, fill, index), 0, 0);
      })
      .catch(() => {
        canvas.getContext('2d')!.drawImage(gradientLayer(mask, fill, index), 0, 0);
      })
  );
  return canvas;
}

function imageLayer(mask: CanvasSource, fill: FillRenderConfig, effect: 'fill' | 'stroke'): OffscreenCanvas {
  const canvas = new OffscreenCanvas(mask.width, mask.height);
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(mask, 0, 0);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = getCanvasStyle(ctx, 0, 0, canvas.width, canvas.height, {
    ...fill,
    patternImage: fill.patternImage ?? getPatternImage(effect)
  });
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return canvas;
}

function blurMask(mask: CanvasSource, blur: number): OffscreenCanvas {
  const radius = Math.ceil(blur * 3);
  const canvas = new OffscreenCanvas(mask.width + radius * 2, mask.height + radius * 2);
  const ctx = canvas.getContext('2d')!;
  ctx.filter = `blur(${blur}px)`;
  ctx.drawImage(mask, radius, radius);
  ctx.filter = 'none';
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = white;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return canvas;
}

function queueBlurMask(mask: CanvasSource, blur: number, pending: Promise<void>[], parallel: boolean): OffscreenCanvas {
  if (!parallel) return blurMask(mask, blur);
  const radius = Math.ceil(blur * 3);
  const canvas = new OffscreenCanvas(mask.width + radius * 2, mask.height + radius * 2);
  pending.push(
    renderCompositMask(mask, 'blur', blur)
      .then((bitmap) => {
        if (bitmap) {
          canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
          bitmap.close();
        } else canvas.getContext('2d')!.drawImage(blurMask(mask, blur), 0, 0);
      })
      .catch(() => {
        canvas.getContext('2d')!.drawImage(blurMask(mask, blur), 0, 0);
      })
  );
  return canvas;
}

export function innerShadowMask(mask: CanvasSource, blur: number, offsetX: number, offsetY: number): OffscreenCanvas {
  const pad = Math.ceil(blur * 3 + Math.max(Math.abs(offsetX), Math.abs(offsetY)) + 1);
  const inverse = new OffscreenCanvas(mask.width + pad * 2, mask.height + pad * 2);
  const inverseCtx = inverse.getContext('2d')!;
  inverseCtx.fillStyle = white;
  inverseCtx.fillRect(0, 0, inverse.width, inverse.height);
  inverseCtx.globalCompositeOperation = 'destination-out';
  inverseCtx.drawImage(mask, pad, pad);
  const canvas = new OffscreenCanvas(mask.width, mask.height);
  const ctx = canvas.getContext('2d')!;
  ctx.filter = blur > 0 ? `blur(${blur}px)` : 'none';
  ctx.drawImage(inverse, offsetX - pad, offsetY - pad);
  ctx.filter = 'none';
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(mask, 0, 0);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = white;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return canvas;
}

function queueInnerShadowMask(
  mask: CanvasSource,
  blur: number,
  offsetX: number,
  offsetY: number,
  pending: Promise<void>[],
  parallel: boolean
): OffscreenCanvas {
  if (!parallel) return innerShadowMask(mask, blur, offsetX, offsetY);
  const canvas = new OffscreenCanvas(mask.width, mask.height);
  pending.push(
    renderCompositMask(mask, 'innerShadow', blur, offsetX, offsetY)
      .then((bitmap) => {
        if (bitmap) {
          canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
          bitmap.close();
        } else canvas.getContext('2d')!.drawImage(innerShadowMask(mask, blur, offsetX, offsetY), 0, 0);
      })
      .catch(() => {
        canvas.getContext('2d')!.drawImage(innerShadowMask(mask, blur, offsetX, offsetY), 0, 0);
      })
  );
  return canvas;
}

function addFillLayers(
  sprites: Sprite[],
  spriteIndex: SpriteIndex,
  tints: Map<CompositeGlyphEffect, Map<number, number>>,
  mask: CanvasSource,
  fill: FillRenderConfig,
  effect: CompositeGlyphEffect.Fill | CompositeGlyphEffect.Stroke,
  page: number,
  xOffset: number,
  yOffset: number,
  pending: Promise<void>[],
  parallel: boolean
): CompositeGlyphLayer[] {
  const added: CompositeGlyphLayer[] = [];
  const stops = fill.type === 1 ? fill.gradient.palette : [];
  const base = Math.floor((stops.length - 1) / 2);
  const indices =
    fill.type === 1
      ? [
          base,
          ...stops.map((_, index) => index).filter((index) => index > base),
          ...stops
            .map((_, index) => index)
            .filter((index) => index < base)
            .reverse()
        ]
      : [0];
  indices.forEach((index) => {
    const color = fill.type === 1 ? stops[index].color : fill.type === 2 ? undefined : fill.color;
    const canvas =
      fill.type === 1
        ? queueGradientLayer(mask, fill, index, pending, parallel)
        : fill.type === 2
          ? imageLayer(mask, fill, effect === CompositeGlyphEffect.Fill ? 'fill' : 'stroke')
          : mask;
    let sprite = findSprite(spriteIndex, canvas, page);
    if (sprite < 0) {
      sprite = sprites.length;
      pushSprite(sprites, spriteIndex, {
        canvas,
        page,
        layer: new CompositeGlyphLayer({
          sprite,
          x: 0,
          y: 0,
          width: canvas.width,
          height: canvas.height,
          xOffset,
          yOffset
        })
      });
    }
    if (color) setTint(tints, effect, sprite, color);
    added.push(
      new CompositeGlyphLayer({
        sprite,
        x: 0,
        y: 0,
        width: canvas.width,
        height: canvas.height,
        xOffset,
        yOffset
      })
    );
  });
  return added;
}

function renderTextMasks(letters: string[], config: ReturnType<typeof toGlyphRenderConfig>) {
  const fill = getFontGlyphs(letters, {
    ...config,
    fill: { ...config.fill, type: 0, color: white },
    stroke: undefined,
    shadow: undefined,
    innerShadow: undefined
  });
  const stroke = config.stroke
    ? getFontGlyphs(letters, {
        ...config,
        fill: { ...config.fill, type: 0, color: white },
        stroke: { ...config.stroke, type: 0, color: white },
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
  const spriteIndex: SpriteIndex = new WeakMap();
  const pendingMaskRenders: Promise<void>[] = [];
  const parallel = levels.reduce((count, level) => count + level.glyphList.length, 0) >= 16;
  const imageGlyphs = new Map(
    getGlyphList(projectStore$.current.text.get())
      .filter((glyph): glyph is ImageGlyphData => glyph.type === 'image')
      .map((glyph) => [glyph.letter, glyph])
  );
  const glyphEffects = levels.map((level) =>
    level.glyphList.map(() => new Map<CompositeGlyphEffect, CompositeGlyphLayer[]>())
  );

  levels.forEach((level, levelIndex) => {
    const size = level.outputFont?.size ?? level.style.font.size;
    const scale = size / baseSize;
    const imageStyle = scaleImageEffectStyle(styleStore$.style.get(), scale);
    const textRenders = new Map<string, ReturnType<typeof renderTextMasks>>();
    level.glyphList.forEach((glyph, glyphIndex) => {
      if (!glyph.width || !glyph.height) return;
      const page = pageByLetter.get(glyph.letter) ?? 0;
      const group = groups.find((item) => item.text.includes(glyph.letter));
      const config = toGlyphRenderConfig(createStyleConfig(group, scale));
      const image = imageGlyphs.get(glyph.letter);
      let fillMask: CanvasSource | null = null;
      let strokeMask: CanvasSource | null = null;
      let fillX = 0;
      let fillY = 0;
      let strokeX = 0;
      let strokeY = 0;
      let imageLayer: CompositeGlyphLayer | null = null;
      if (image?.rawSource) {
        const source = scaleImageBicubic(image.rawSource, image.scale * scale);
        fillMask = maskFrom(source);
        fillX = Math.round((glyph.width - source.width) / 2);
        fillY = Math.round((glyph.height - source.height) / 2);
        const sprite = sprites.length;
        pushSprite(sprites, spriteIndex, {
          canvas: source,
          page,
          layer: new CompositeGlyphLayer({
            sprite,
            x: 0,
            y: 0,
            width: source.width,
            height: source.height,
            xOffset: fillX,
            yOffset: fillY
          })
        });
        imageLayer = sprites[sprite].layer;
        if (image.effectFlags & IMAGE_STROKE) {
          const radius = Math.max(1, Math.ceil(imageStyle.stroke.width));
          strokeMask = maskFrom(
            createStrokeMask(
              source,
              radius,
              source.width + radius * 2,
              source.height + radius * 2,
              imageStyle.stroke.width,
              imageStyle.stroke.strokeType
            )
          );
          strokeX = fillX - radius;
          strokeY = fillY - radius;
        }
      } else {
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
        if (!fill) return;
        fillMask = fill.canvas;
        fillX = glyph.trimOffsetLeft - fill.trimOffsetLeft;
        fillY = glyph.trimOffsetTop - fill.trimOffsetTop;
        if (rendered.stroke) {
          const stroke = extractTextMask(glyph.letter, rendered.stroke);
          if (stroke) {
            strokeMask = stroke.canvas;
            strokeX = glyph.trimOffsetLeft - stroke.trimOffsetLeft;
            strokeY = glyph.trimOffsetTop - stroke.trimOffsetTop;
          }
        }
      }
      if (!fillMask) return;
      if (strokeMask) fillOutlineInterior(strokeMask, fillMask, fillX - strokeX, fillY - strokeY);
      const effects = glyphEffects[levelIndex][glyphIndex];
      const shadow = image ? imageStyle.shadow : config.shadow;
      if (shadow && (!image || image.effectFlags & IMAGE_SHADOW)) {
        const shadowFill = imageLayer ? sprites[imageLayer.sprite].canvas : fillMask;
        for (const [mask, x, y] of [
          [shadowFill, fillX, fillY],
          ...(strokeMask ? [[strokeMask, strokeX, strokeY]] : [])
        ] as Array<[CanvasSource, number, number]>) {
          const canvas = shadow.blur > 0 ? queueBlurMask(mask, shadow.blur, pendingMaskRenders, parallel) : mask;
          const radius = shadow.blur > 0 ? Math.ceil(shadow.blur * 3) : 0;
          let sprite = shadow.blur > 0 ? -1 : findSprite(spriteIndex, mask, page);
          if (sprite < 0) {
            sprite = sprites.length;
            pushSprite(sprites, spriteIndex, {
              canvas,
              page,
              layer: new CompositeGlyphLayer({
                sprite,
                x: 0,
                y: 0,
                width: canvas.width,
                height: canvas.height,
                xOffset: x + shadow.offsetX - radius,
                yOffset: y + shadow.offsetY - radius
              })
            });
          }
          const sourceLayer = sprites[sprite].layer;
          appendEffectLayers(effects, CompositeGlyphEffect.Shadow, [
            new CompositeGlyphLayer({
              ...sourceLayer.toObject(),
              xOffset: x + shadow.offsetX - radius,
              yOffset: y + shadow.offsetY - radius
            })
          ]);
          setTint(tints, CompositeGlyphEffect.Shadow, sprite, shadow.color);
        }
      }
      const fill = image ? imageStyle.fill : config.fill;
      const strokeStyle = image ? imageStyle.stroke : config.stroke;
      const strokeLayers =
        strokeMask && strokeStyle && (!image || image.effectFlags & IMAGE_STROKE)
          ? addFillLayers(
              sprites,
              spriteIndex,
              tints,
              strokeMask,
              strokeStyle,
              CompositeGlyphEffect.Stroke,
              page,
              strokeX,
              strokeY,
              pendingMaskRenders,
              parallel
            )
          : [];
      appendEffectLayers(effects, CompositeGlyphEffect.Stroke, strokeLayers);
      if (imageLayer) appendEffectLayers(effects, CompositeGlyphEffect.Image, [imageLayer]);
      if (!image || image.effectFlags & IMAGE_FILL) {
        const fillLayers = addFillLayers(
          sprites,
          spriteIndex,
          tints,
          fillMask,
          fill,
          CompositeGlyphEffect.Fill,
          page,
          fillX,
          fillY,
          pendingMaskRenders,
          parallel
        );
        appendEffectLayers(effects, CompositeGlyphEffect.Fill, fillLayers);
      }
      const inner = image ? imageStyle.innerShadow : config.innerShadow;
      if (inner && (!image || image.effectFlags & IMAGE_INNER_SHADOW)) {
        const canvas = queueInnerShadowMask(
          fillMask,
          inner.blur,
          inner.offsetX,
          inner.offsetY,
          pendingMaskRenders,
          parallel
        );
        const sprite = sprites.length;
        pushSprite(sprites, spriteIndex, {
          canvas,
          page,
          layer: new CompositeGlyphLayer({
            sprite,
            x: 0,
            y: 0,
            width: canvas.width,
            height: canvas.height,
            xOffset: fillX,
            yOffset: fillY
          })
        });
        setTint(tints, CompositeGlyphEffect.InnerShadow, sprite, inner.color);
        appendEffectLayers(effects, CompositeGlyphEffect.InnerShadow, [sprites[sprite].layer]);
      }
    });
  });

  await Promise.all(pendingMaskRenders);

  const spritePixels = sprites.map(({ canvas }) => {
    const context = canvas.getContext('2d', { willReadFrequently: true }) as
      CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (!context) throw new Error('Could not read a glyph layer');
    return new Uint8Array(context.getImageData(0, 0, canvas.width, canvas.height).data);
  });
  const composites = glyphEffects.map((glyphs, levelIndex) =>
    glyphs.map((effects, glyphIndex) => {
      const glyph = levels[levelIndex].glyphList[glyphIndex];
      const composite = new GlyphComposite(glyph.width, glyph.height, tints);
      for (const [effect, layers] of effects) {
        for (const layer of layers) composite.add(effect, layer, spritePixels[layer.sprite]);
      }
      return composite;
    })
  );

  if (baked) {
    const bakedPixels = levels.map(
      (level, levelIndex) =>
        new Map(
          level.glyphList.flatMap((glyph, glyphIndex) =>
            glyph.width && glyph.height
              ? [
                  [
                    glyph.letter,
                    { pixels: composites[levelIndex][glyphIndex].bake(), width: glyph.width, height: glyph.height }
                  ] as const
                ]
              : []
          )
        )
    );
    return { ...(await combineMipAtlases(levels, groups, reuse, bakedPixels)), composites, tints };
  }

  const rectangles: Rect[] = sprites.map((sprite, index) => ({
    sprite: index,
    page: sprite.page,
    x: 0,
    y: 0,
    width: sprite.canvas.width + ATLAS_PADDING * 2,
    height: sprite.canvas.height + ATLAS_PADDING * 2,
    source: { pixels: spritePixels[index], width: sprite.canvas.width, height: sprite.canvas.height },
    sourceX: 0,
    sourceY: 0,
    pixelWidth: sprite.canvas.width,
    pixelHeight: sprite.canvas.height
  }));
  const { atlases, placed, largest } = await packGlyphRectangles(rectangles, atlasNames);
  placed.forEach((rect) => {
    sprites[rect.sprite].layer.x = rect.x + ATLAS_PADDING;
    sprites[rect.sprite].layer.y = rect.y + ATLAS_PADDING;
  });
  glyphEffects.forEach((glyphs) =>
    glyphs.forEach((effects) =>
      effects.forEach((layers) =>
        layers.forEach((layer) => {
          layer.x = sprites[layer.sprite].layer.x;
          layer.y = sprites[layer.sprite].layer.y;
        })
      )
    )
  );
  return {
    atlas: atlases[0],
    atlases,
    atlasNames,
    composites,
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
