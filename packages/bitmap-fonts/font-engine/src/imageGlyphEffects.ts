import type { GlyphBuildSettings } from '@snowb/export-core/glyph-build-request';
import { packGlyphPixels, unpackGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';

import { FillType, GradientType, ImageEffectFlag } from './enums';
import type {
  CanvasSource,
  IFontWorkerPool,
  IImageGlyphRenderer,
  IPatternRaster,
  PatternImages,
  Resources,
  StyleData
} from './types';
import { packTint } from './utils';

export class ImageGlyphRenderer implements IImageGlyphRenderer {
  readonly #pool: IFontWorkerPool;
  readonly #getPatternImage: Resources['getPatternImage'];
  readonly #patternRaster: IPatternRaster;

  constructor(pool: IFontWorkerPool, getPatternImage: Resources['getPatternImage'], patternRaster: IPatternRaster) {
    this.#pool = pool;
    this.#getPatternImage = getPatternImage;
    this.#patternRaster = patternRaster;
  }

  static #captureRaster(raw: CanvasSource) {
    const context = raw.getContext('2d', { willReadFrequently: true }) as
      CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (!context) throw new Error('Could not read basic image pixels');
    const pixels = new Uint8Array(context.getImageData(0, 0, raw.width, raw.height).data);
    return packGlyphPixels({ width: raw.width, height: raw.height, pixels });
  }

  static #displayRaster(packed: Uint8Array, width: number, height: number, x: number, y: number) {
    const raster = unpackGlyphPixels(packed);
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not display image glyph');
    const data = context.createImageData(raster.width, raster.height);
    data.data.set(raster.pixels);
    context.putImageData(data, x, y);
    return canvas;
  }

  static #tintBytes(value: string): Uint8Array {
    const color = packTint(value);
    return new Uint8Array([color >>> 24, (color >>> 16) & 255, (color >>> 8) & 255, color & 255]);
  }

  #fillSettings(
    fill: StyleData['fill'] | StyleData['stroke'],
    pattern?: ImageBitmap | null,
    target: 'fill' | 'stroke' = 'fill'
  ): Pick<GlyphBuildSettings, 'gradient' | 'pattern'> {
    if (fill.type !== FillType.SOLID && fill.type !== FillType.GRADIENT && fill.type !== FillType.IMAGE)
      throw new RangeError('Invalid glyph paint type');
    if (fill.type === FillType.IMAGE) {
      const { scale, repetition } = fill.patternTexture;
      return {
        pattern: {
          ...this.#patternRaster.settings(pattern ?? this.#getPatternImage(target), scale, repetition),
          ...(target === 'fill' ? { imageOverlay: true } : {})
        }
      };
    }
    const { type, angle, palette } =
      fill.type === FillType.SOLID
        ? { type: GradientType.LINEAR as const, angle: 0, palette: [{ offset: 0, color: fill.color }] }
        : fill.gradient;
    return {
      gradient: {
        kind: type,
        angle,
        ...(target === 'fill' ? { imageOverlay: true } : {}),
        stops: palette.map(({ offset, color }) => ({ offset, color: ImageGlyphRenderer.#tintBytes(color) }))
      }
    };
  }

  #settings(flags: number, style: StyleData, patterns?: PatternImages) {
    if (
      !Number.isInteger(flags) ||
      flags < 0 ||
      flags > (ImageEffectFlag.FILL | ImageEffectFlag.SHADOW | ImageEffectFlag.STROKE | ImageEffectFlag.INNER_SHADOW)
    )
      throw new RangeError('Invalid image glyph effect flags');
    const strokeWidth = flags & ImageEffectFlag.STROKE ? Math.max(0, style.stroke.width) : 0;
    const shadow = flags & ImageEffectFlag.SHADOW ? { ...style.shadow } : null;
    const inner = flags & ImageEffectFlag.INNER_SHADOW ? { ...style.innerShadow } : null;
    // Capture enabled paints and settings before yielding to another editor change.
    const stroke = strokeWidth > 0 ? style.stroke : undefined;
    return {
      glyphId: 0,
      ...(flags & ImageEffectFlag.FILL ? this.#fillSettings(style.fill, patterns?.fill) : {}),
      outline: stroke
        ? {
            width: strokeWidth,
            color: stroke.type === FillType.SOLID ? ImageGlyphRenderer.#tintBytes(stroke.color) : new Uint8Array(4),
            ...(stroke.type === FillType.SOLID ? {} : this.#fillSettings(stroke, patterns?.stroke, 'stroke'))
          }
        : undefined,
      shadow: shadow
        ? {
            blur: shadow.blur,
            offsetX: shadow.offsetX,
            offsetY: shadow.offsetY,
            color: ImageGlyphRenderer.#tintBytes(shadow.color),
            baseOnly: Boolean(stroke || flags & ImageEffectFlag.FILL)
          }
        : undefined,
      innerShadow: inner
        ? {
            blur: inner.blur,
            offsetX: inner.offsetX,
            offsetY: inner.offsetY,
            color: ImageGlyphRenderer.#tintBytes(inner.color),
            ...(flags !== ImageEffectFlag.INNER_SHADOW ? { composed: true } : {})
          }
        : undefined
    };
  }

  readonly render = async (raw: CanvasSource, flags: number, style: StyleData, scale = 1, patterns?: PatternImages) => {
    const settings = this.#settings(flags, style, patterns);
    const preview = await this.#pool.run('image', { source: ImageGlyphRenderer.#captureRaster(raw), scale, settings });
    const { width, height, padding, binary } = preview;
    const canvas = ImageGlyphRenderer.#displayRaster(
      preview.pixels,
      width,
      height,
      padding + preview.xOffset,
      padding + preview.yOffset
    );
    return { canvas, padding, binary };
  };
}
