import { CompositeGlyphEffect, CompositeGlyphLayer, type ExportProjectData } from '@snowb/export-core';
import {
  encodeTextOutlineAutoRequest,
  getCompositeGlyphGradientLayer,
  getCompositeGlyphGradientLayers,
  getCompositeGlyphImageOverlayDescriptor,
  getCompositeGlyphInnerShadowDescriptor,
  getCompositeGlyphLayer,
  getCompositeGlyphOutlineDescriptor,
  getCompositeGlyphShadowDescriptor,
  gradientGlyphPixels,
  rasterizeTextOutlineAuto
} from '@snowb/export-core/compositor-wasm';
import { createCompositeGlyphFromSettings } from '@snowb/export-core/glyph-build-request';
import { packGlyphPixels, unpackGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';
import { pathDoSharp } from '@snowb/font-core';
import { type FillRenderConfig, getFontGlyphs, resolveGlyphFont } from '@snowb/font-renderer';
import { createStyleConfig, toGlyphRenderConfig } from 'src/store/legend/actions/packingActions';
import { ATLAS_PADDING } from 'src/store/legend/atlasLimits';
import { getAtlasNames, getAtlasPageByLetter, type GlyphGroup } from 'src/store/legend/glyphGroups';
import { getGlyphList } from 'src/store/legend/glyphStore';
import {
  IMAGE_FILL,
  IMAGE_INNER_SHADOW,
  IMAGE_SHADOW,
  IMAGE_STROKE,
  scaleImageBicubic,
  scaleImageEffectStyle
} from 'src/store/legend/imageGlyphEffects';
import { renderImageGlyphEffectsAsync } from 'src/store/legend/imageGlyphWorker';
import { projectStore$ } from 'src/store/legend/projectStore';
import { getPatternImage } from 'src/store/legend/stores/styleSetterFactory';
import { styleStore$ } from 'src/store/legend/stores/styleStore';
import type { CanvasSource, ImageGlyphData } from 'src/store/legend/types';

import { buildPatternLayerDescriptor } from '../../utils/patternRaster';

import { bakeGlyphComposites } from './bakeGlyphComposites';
import { type BakedImageMip, bakeImageMipWithRust } from './bakeImageMipWithRust';
import { combineMipAtlases } from './combineMipAtlases';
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

function setTint(
  tints: Map<CompositeGlyphEffect, Map<number, number>>,
  effect: CompositeGlyphEffect,
  sprite: number,
  color: string
): void {
  setPackedTint(tints, effect, sprite, packTint(color));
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

async function imageOutlineMask(source: CanvasSource, width: number, color: string, retainedBinary?: Uint8Array) {
  if (retainedBinary) {
    try {
      const descriptor = await getCompositeGlyphOutlineDescriptor(retainedBinary, 0);
      return { ...descriptor, canvas: canvasFromPackedMask(descriptor.pixels) };
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
    }
  }
  const context = source.getContext('2d', { willReadFrequently: true }) as
    CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!context) throw new Error('Could not read image outline source');
  const tint = packTint(color);
  const binary = await createCompositeGlyphFromSettings(
    0,
    [
      {
        basic: packGlyphPixels({
          width: source.width,
          height: source.height,
          pixels: new Uint8Array(context.getImageData(0, 0, source.width, source.height).data)
        }),
        outline: { width, color: new Uint8Array([tint >>> 24, (tint >>> 16) & 255, (tint >>> 8) & 255, tint & 255]) }
      }
    ],
    'image'
  );
  const descriptor = await getCompositeGlyphOutlineDescriptor(binary, 0);
  return { ...descriptor, canvas: canvasFromPackedMask(descriptor.pixels) };
}

async function createGradientBinary(
  mask: CanvasSource,
  fill: FillRenderConfig,
  solid = false
): Promise<Uint8Array | null> {
  const { type, angle, palette } = solid
    ? { type: 0 as const, angle: 0, palette: [{ offset: 0, color: fill.color }] }
    : fill.gradient;
  if (
    (type !== 0 && type !== 1) ||
    !Number.isFinite(angle) ||
    palette.length < 1 ||
    palette.length > 16 ||
    palette.some(
      (stop, index) =>
        !Number.isFinite(stop.offset) ||
        stop.offset < 0 ||
        stop.offset > 1 ||
        (index > 0 && stop.offset < palette[index - 1].offset)
    )
  )
    return null;
  const source = mask.getContext('2d', { willReadFrequently: true }) as
    CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!source) throw new Error('Could not read composite gradient mask');
  const stops = palette.map((stop) => {
    const color = packTint(stop.color);
    return {
      offset: stop.offset,
      color: new Uint8Array([color >>> 24, (color >>> 16) & 255, (color >>> 8) & 255, color & 255])
    };
  });
  return createCompositeGlyphFromSettings(
    0,
    [
      {
        basic: packGlyphPixels({
          width: mask.width,
          height: mask.height,
          pixels: new Uint8Array(source.getImageData(0, 0, mask.width, mask.height).data)
        }),
        gradient: { kind: type, angle, stops }
      }
    ],
    'text'
  );
}

export async function gradientLayer(
  mask: CanvasSource,
  fill: FillRenderConfig,
  index: number,
  binary?: Promise<Uint8Array | null>
): Promise<OffscreenCanvas> {
  const canvas = new OffscreenCanvas(mask.width, mask.height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not draw composite gradient mask');
  const built = await (binary ?? createGradientBinary(mask, fill));
  let packed;
  if (built) {
    packed = await getCompositeGlyphGradientLayer(built, 0, index);
  } else {
    const source = mask.getContext('2d', { willReadFrequently: true }) as
      CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (!source) throw new Error('Could not read composite gradient mask');
    const pixels = new Uint8Array(source.getImageData(0, 0, mask.width, mask.height).data);
    packed = await gradientGlyphPixels(
      packGlyphPixels({ pixels, width: mask.width, height: mask.height }),
      fill.gradient.type,
      fill.gradient.angle,
      fill.gradient.palette.map((stop) => stop.offset),
      index
    );
  }
  const result = unpackGlyphPixels(packed);
  const image = context.createImageData(mask.width, mask.height);
  image.data.set(result.pixels);
  context.putImageData(image, 0, 0);
  return canvas;
}

function queueGradientLayer(
  mask: CanvasSource,
  fill: FillRenderConfig,
  index: number,
  pending: Promise<void>[],
  binary: Promise<Uint8Array | null>
): OffscreenCanvas {
  const canvas = new OffscreenCanvas(mask.width, mask.height);
  pending.push(
    gradientLayer(mask, fill, index, binary).then((layer) => {
      canvas.getContext('2d')!.drawImage(layer, 0, 0);
    })
  );
  return canvas;
}

function canvasFromPackedMask(packed: Uint8Array): OffscreenCanvas {
  const result = unpackGlyphPixels(packed);
  const canvas = new OffscreenCanvas(result.width, result.height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not draw packed gradient mask');
  const image = context.createImageData(result.width, result.height);
  image.data.set(result.pixels);
  context.putImageData(image, 0, 0);
  return canvas;
}

export async function blurMask(mask: CanvasSource, blur: number): Promise<OffscreenCanvas> {
  const source = mask.getContext('2d', { willReadFrequently: true }) as
    CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!source) throw new Error('Could not read blur-mask source');
  const binary = await createCompositeGlyphFromSettings(
    0,
    [
      {
        basic: packGlyphPixels({
          width: mask.width,
          height: mask.height,
          pixels: new Uint8Array(source.getImageData(0, 0, mask.width, mask.height).data)
        }),
        shadow: { blur, offsetX: 0, offsetY: 0, color: new Uint8Array([0, 0, 0, 255]) }
      }
    ],
    'text'
  );
  const result = unpackGlyphPixels(await getCompositeGlyphLayer(binary, 0, 'shadow'));
  const canvas = new OffscreenCanvas(result.width, result.height);
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(result.width, result.height);
  image.data.set(result.pixels);
  ctx.putImageData(image, 0, 0);
  return canvas;
}

async function compositeShadowLayer(
  mask: CanvasSource,
  shadow: { blur: number; offsetX: number; offsetY: number; color: string }
) {
  const context = mask.getContext('2d', { willReadFrequently: true }) as
    CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!context) throw new Error('Could not read composite shadow source');
  const tint = packTint(shadow.color);
  const binary = await createCompositeGlyphFromSettings(
    0,
    [
      {
        basic: packGlyphPixels({
          width: mask.width,
          height: mask.height,
          pixels: new Uint8Array(context.getImageData(0, 0, mask.width, mask.height).data)
        }),
        shadow: {
          blur: shadow.blur,
          offsetX: shadow.offsetX,
          offsetY: shadow.offsetY,
          color: new Uint8Array([tint >>> 24, (tint >>> 16) & 255, (tint >>> 8) & 255, tint & 255])
        }
      }
    ],
    'text'
  );
  return getCompositeGlyphShadowDescriptor(binary, 0);
}

export async function innerShadowMask(
  mask: CanvasSource,
  blur: number,
  offsetX: number,
  offsetY: number
): Promise<OffscreenCanvas> {
  const source = mask.getContext('2d', { willReadFrequently: true }) as
    CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!source) throw new Error('Could not read inner-shadow source');
  const binary = await createCompositeGlyphFromSettings(
    0,
    [
      {
        basic: packGlyphPixels({
          width: mask.width,
          height: mask.height,
          pixels: new Uint8Array(source.getImageData(0, 0, mask.width, mask.height).data)
        }),
        innerShadow: { blur, offsetX, offsetY, color: new Uint8Array([0, 0, 0, 255]) }
      }
    ],
    'text'
  );
  const result = unpackGlyphPixels(await getCompositeGlyphLayer(binary, 0, 'innerShadow'));
  const canvas = new OffscreenCanvas(mask.width, mask.height);
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(result.width, result.height);
  image.data.set(result.pixels);
  ctx.putImageData(image, 0, 0);
  return canvas;
}

async function compositeInnerShadowLayer(
  mask: CanvasSource,
  inner: { blur: number; offsetX: number; offsetY: number; color: string },
  retainedBinary?: Uint8Array
) {
  if (retainedBinary) {
    try {
      return await getCompositeGlyphInnerShadowDescriptor(retainedBinary, 0);
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
    }
  }
  const context = mask.getContext('2d', { willReadFrequently: true }) as
    CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!context) throw new Error('Could not read composite inner-shadow source');
  const tint = packTint(inner.color);
  const binary = await createCompositeGlyphFromSettings(
    0,
    [
      {
        basic: packGlyphPixels({
          width: mask.width,
          height: mask.height,
          pixels: new Uint8Array(context.getImageData(0, 0, mask.width, mask.height).data)
        }),
        innerShadow: {
          blur: inner.blur,
          offsetX: inner.offsetX,
          offsetY: inner.offsetY,
          color: new Uint8Array([tint >>> 24, (tint >>> 16) & 255, (tint >>> 8) & 255, tint & 255])
        }
      }
    ],
    'text'
  );
  return getCompositeGlyphInnerShadowDescriptor(binary, 0);
}

async function addFillLayers(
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
  retainedBinary?: Uint8Array,
  solidTint?: number,
  imageOverlay = false
): Promise<CompositeGlyphLayer[]> {
  const added: CompositeGlyphLayer[] = [];
  const solidFromBinary = fill.type === 0 && solidTint === undefined;
  let overlayDescriptor: Awaited<ReturnType<typeof getCompositeGlyphImageOverlayDescriptor>> | null = null;
  if (imageOverlay && retainedBinary) {
    try {
      overlayDescriptor = await getCompositeGlyphImageOverlayDescriptor(retainedBinary, 0);
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
    }
  }
  if (overlayDescriptor && !overlayDescriptor.intrinsicColor) throw new Error('Invalid image gradient overlay');
  const stops = fill.type === 1 ? fill.gradient.palette : solidFromBinary ? [{ offset: 0, color: fill.color }] : [];
  const gradientBinary =
    !overlayDescriptor && (fill.type === 1 || solidFromBinary)
      ? (retainedBinary ?? (await createGradientBinary(mask, fill, solidFromBinary)))
      : null;
  const ordered = gradientBinary ? await getCompositeGlyphGradientLayers(gradientBinary, 0) : null;
  const patternDescriptor =
    fill.type === 2
      ? await buildPatternLayerDescriptor(
          mask,
          fill.patternImage ?? getPatternImage(effect === CompositeGlyphEffect.Fill ? 'fill' : 'stroke'),
          fill.patternTexture.scale,
          fill.patternTexture.repetition
        )
      : null;
  if (patternDescriptor && !patternDescriptor.intrinsicColor) throw new Error('Invalid colored pattern layer');
  if (ordered && ordered.length !== stops.length) throw new Error('Incomplete composite gradient masks');
  const base = Math.floor((stops.length - 1) / 2);
  const indices = overlayDescriptor
    ? [0]
    : ordered
      ? ordered.map((layer) => layer.index)
      : fill.type === 1
        ? [
            base,
            ...stops.map((_, index) => index).filter((index) => index > base),
            ...stops
              .map((_, index) => index)
              .filter((index) => index < base)
              .reverse()
          ]
        : [0];
  indices.forEach((index, position) => {
    const color =
      overlayDescriptor || ordered || fill.type === 2 ? undefined : fill.type === 1 ? stops[index].color : fill.color;
    const canvas = overlayDescriptor
      ? canvasFromPackedMask(overlayDescriptor.pixels)
      : patternDescriptor
        ? canvasFromPackedMask(patternDescriptor.pixels)
        : ordered
          ? canvasFromPackedMask(ordered[position].pixels)
          : fill.type === 1
            ? queueGradientLayer(mask, fill, index, pending, Promise.resolve(null))
            : mask;
    const layerX =
      xOffset + (overlayDescriptor?.xOffset ?? patternDescriptor?.xOffset ?? ordered?.[position].xOffset ?? 0);
    const layerY =
      yOffset + (overlayDescriptor?.yOffset ?? patternDescriptor?.yOffset ?? ordered?.[position].yOffset ?? 0);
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
          xOffset: layerX,
          yOffset: layerY
        })
      });
    }
    if (ordered) setPackedTint(tints, effect, sprite, ordered[position].tint);
    else if (fill.type === 0 && solidTint !== undefined) setPackedTint(tints, effect, sprite, solidTint);
    else if (color) setTint(tints, effect, sprite, color);
    added.push(
      new CompositeGlyphLayer({
        sprite,
        x: 0,
        y: 0,
        width: canvas.width,
        height: canvas.height,
        xOffset: layerX,
        yOffset: layerY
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
  const fallbackLetters =
    config.stroke?.strokeType === 0 && config.stroke.width > 0
      ? letters.filter((letter) => !resolveGlyphFont(letter, config.font))
      : letters;
  const stroke =
    config.stroke && fallbackLetters.length
      ? getFontGlyphs(fallbackLetters, {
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

async function vectorTextOutlineMask(
  letter: string,
  config: ReturnType<typeof toGlyphRenderConfig>
): Promise<{ canvas: OffscreenCanvas; trimOffsetLeft: number; trimOffsetTop: number } | null> {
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
  const cropped = await rasterizeTextOutlineAuto(request);
  const result = unpackGlyphPixels(cropped.pixels);
  const canvas = new OffscreenCanvas(result.width, result.height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not draw text outline mask');
  const image = context.createImageData(result.width, result.height);
  image.data.set(result.pixels);
  context.putImageData(image, 0, 0);
  return { canvas, trimOffsetLeft: cropped.trimOffsetLeft, trimOffsetTop: cropped.trimOffsetTop };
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
  const imageGlyphs = new Map(
    getGlyphList(projectStore$.current.text.get())
      .filter((glyph): glyph is ImageGlyphData => glyph.type === 'image')
      .map((glyph) => [glyph.letter, glyph])
  );
  const glyphEffects = levels.map((level) =>
    level.glyphList.map(() => new Map<CompositeGlyphEffect, CompositeGlyphLayer[]>())
  );
  const imageMipCandidates: Array<{
    levelIndex: number;
    glyphIndex: number;
    sprite: number;
    x: number;
    y: number;
    flags: number;
    style: ReturnType<typeof scaleImageEffectStyle>;
  }> = [];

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
      let fillMask: CanvasSource | null = null;
      let strokeMask: CanvasSource | null = null;
      let fillX = 0;
      let fillY = 0;
      let strokeX = 0;
      let strokeY = 0;
      let strokeTint: number | undefined;
      let vectorOutline = false;
      let imageLayer: CompositeGlyphLayer | null = null;
      let retainedImageBinary: Uint8Array | undefined;
      if (image?.rawSource) {
        const source = await scaleImageBicubic(image.rawSource, image.scale * scale);
        if (
          (image.effectFlags & IMAGE_STROKE) !== 0 ||
          (image.effectFlags & IMAGE_INNER_SHADOW) !== 0 ||
          ((image.effectFlags & IMAGE_FILL) !== 0 && (imageStyle.fill.type === 0 || imageStyle.fill.type === 1))
        ) {
          try {
            retainedImageBinary = (
              await renderImageGlyphEffectsAsync(image.rawSource, image.effectFlags, imageStyle, image.scale * scale)
            ).binary;
          } catch {
            /* Build the effect from its mask when the preview worker is unavailable. */
          }
        }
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
        if (
          baked &&
          levelIndex > 0 &&
          image.effectFlags !== 0 &&
          (image.effectFlags & ~(IMAGE_FILL | IMAGE_STROKE | IMAGE_SHADOW)) === 0
        )
          imageMipCandidates.push({
            levelIndex,
            glyphIndex,
            sprite,
            x: fillX,
            y: fillY,
            flags: image.effectFlags,
            style: imageStyle
          });
        if (image.effectFlags & IMAGE_STROKE && imageStyle.stroke.width > 0) {
          const outline = await imageOutlineMask(
            source,
            imageStyle.stroke.width,
            imageStyle.stroke.type === 0 ? imageStyle.stroke.color : '#000',
            retainedImageBinary
          );
          strokeMask = outline.canvas;
          strokeX = fillX + outline.xOffset;
          strokeY = fillY + outline.yOffset;
          strokeTint = outline.tint;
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
        if (!fill) continue;
        fillMask = fill.canvas;
        fillX = glyph.trimOffsetLeft - fill.trimOffsetLeft;
        fillY = glyph.trimOffsetTop - fill.trimOffsetTop;
        const vectorMask = await vectorTextOutlineMask(glyph.letter, config);
        if (vectorMask) {
          vectorOutline = true;
          strokeMask = vectorMask.canvas;
          strokeX = glyph.trimOffsetLeft - vectorMask.trimOffsetLeft;
          strokeY = glyph.trimOffsetTop - vectorMask.trimOffsetTop;
        } else if (rendered.stroke) {
          const stroke = extractTextMask(glyph.letter, rendered.stroke);
          if (stroke) {
            strokeMask = stroke.canvas;
            strokeX = glyph.trimOffsetLeft - stroke.trimOffsetLeft;
            strokeY = glyph.trimOffsetTop - stroke.trimOffsetTop;
          }
        }
      }
      if (!fillMask) continue;
      if (strokeMask && !image && !vectorOutline)
        fillOutlineInterior(strokeMask, fillMask, fillX - strokeX, fillY - strokeY);
      const effects = glyphEffects[levelIndex][glyphIndex];
      const shadow = image ? imageStyle.shadow : config.shadow;
      if (shadow && (!image || image.effectFlags & IMAGE_SHADOW)) {
        const shadowFill = fillMask;
        for (const [mask, x, y] of [
          [shadowFill, fillX, fillY],
          ...(strokeMask ? [[strokeMask, strokeX, strokeY]] : [])
        ] as Array<[CanvasSource, number, number]>) {
          const descriptor = await compositeShadowLayer(mask, shadow);
          const canvas = canvasFromPackedMask(descriptor.pixels);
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
              xOffset: x + descriptor.xOffset,
              yOffset: y + descriptor.yOffset
            })
          });
          appendEffectLayers(effects, CompositeGlyphEffect.Shadow, [
            new CompositeGlyphLayer({
              ...sprites[sprite].layer.toObject()
            })
          ]);
          setPackedTint(tints, CompositeGlyphEffect.Shadow, sprite, descriptor.tint);
        }
      }
      const fill = image ? imageStyle.fill : config.fill;
      const strokeStyle = image ? imageStyle.stroke : config.stroke;
      const inner = image ? imageStyle.innerShadow : config.innerShadow;
      const strokeLayers =
        strokeMask && strokeStyle && (!image || image.effectFlags & IMAGE_STROKE)
          ? await addFillLayers(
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
              undefined,
              strokeTint
            )
          : [];
      appendEffectLayers(effects, CompositeGlyphEffect.Stroke, strokeLayers);
      if (imageLayer) appendEffectLayers(effects, CompositeGlyphEffect.Image, [imageLayer]);
      if (!image || image.effectFlags & IMAGE_FILL) {
        const fillLayers = await addFillLayers(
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
          retainedImageBinary,
          undefined,
          Boolean(image && fill.type === 1)
        );
        appendEffectLayers(effects, CompositeGlyphEffect.Fill, fillLayers);
      }
      if (inner && (!image || image.effectFlags & IMAGE_INNER_SHADOW)) {
        const descriptor = await compositeInnerShadowLayer(fillMask, inner, retainedImageBinary);
        const canvas = canvasFromPackedMask(descriptor.pixels);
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
            xOffset: fillX + descriptor.xOffset,
            yOffset: fillY + descriptor.yOffset
          })
        });
        setPackedTint(tints, CompositeGlyphEffect.InnerShadow, sprite, descriptor.tint);
        appendEffectLayers(effects, CompositeGlyphEffect.InnerShadow, [sprites[sprite].layer]);
      }
    }
  }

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
    const rawImageMips: Array<Map<string, BakedImageMip>> = levels.map(() => new Map());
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
    for (const candidate of imageMipCandidates) {
      const glyph = levels[candidate.levelIndex].glyphList[candidate.glyphIndex];
      const codePoints = Array.from(glyph.letter);
      const reference = bakedPixels[candidate.levelIndex].get(glyph.letter);
      if (codePoints.length !== 1 || !reference) continue;
      const sprite = sprites[candidate.sprite];
      try {
        const result = await bakeImageMipWithRust({
          glyphId: codePoints[0].codePointAt(0)!,
          level: candidate.levelIndex,
          source: { pixels: spritePixels[candidate.sprite], width: sprite.canvas.width, height: sprite.canvas.height },
          width: glyph.width,
          height: glyph.height,
          x: candidate.x,
          y: candidate.y,
          flags: candidate.flags,
          style: candidate.style
        });
        if (result) {
          bakedPixels[candidate.levelIndex].set(glyph.letter, { ...reference, pixels: result.pixels });
          rawImageMips[candidate.levelIndex].set(glyph.letter, result);
        }
      } catch {
        /* Keep the existing composite pixels if this binary effect cannot be baked. */
      }
    }
    return { ...(await combineMipAtlases(levels, groups, reuse, bakedPixels, rawImageMips)), composites, tints };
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
