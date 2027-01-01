import { isColor, resolve } from '@asamuzakjp/css-color';
import type { ExportProjectData } from '@snowb/export-core';
import {
  type ComposeFont,
  encodeTextOutlineAutoRequest,
  extractTextGrid,
  getBakedGlyphPreview,
  getImageGlyphBounds,
  getTextGlyphBounds,
  type MipImageMetrics,
  rasterizeTextOutlineAuto,
  scaleGlyphEffects,
  scaleImageRaster,
  scaleMipMetrics
} from '@snowb/export-core/compositor';
import {
  createCompositeGlyphFromSettings,
  createGlyphFromSettings,
  encodeCompositeGlyphBuildRequest,
  encodeGlyphBuildRequest
} from '@snowb/export-core/glyph-build-request';
import { unpackGlyphPixels } from '@snowb/export-core/packed-glyph-pixels';
import { pathDoSharp } from '@snowb/font-core';
import { type FontRenderConfig, GlyphItem, GlyphRenderBuilder, resolveGlyphFont } from '@snowb/font-renderer';

import type {
  CharacterRange,
  NativeGlyph,
  ChunkFont,
  FontResource,
  GenerationInput,
  GlyphRegion,
  IFontWorkerPool,
  ImageJob,
  ImageMipSource,
  PreviewGeometry,
  PreviewOutput,
  PreviewSource,
  StyleData,
  TextChunk,
  TextOutlineConfig
} from './types';

export function previewGeometry(
  font: PreviewSource | null,
  fontSize: number,
  zoom: number,
  output: PreviewOutput
): PreviewGeometry {
  const levelIndex = font?.selectIndex(fontSize * zoom) ?? 0;
  const sizeRatio = fontSize / output.size;
  const lineHeight = fontSize * (output.lineHeight / output.size);
  return {
    levelIndex,
    level: font?.levels[levelIndex] ?? null,
    sizeRatio,
    lineHeight,
    drawYOffset: Math.max((lineHeight - fontSize) / 2, 0),
    layerScale: fontSize / (font?.sizes[levelIndex] ?? output.size)
  };
}

const byte = (value: number): number => Math.max(0, Math.min(255, Math.round(value)));

/** RGBA bytes packed in display order: 0xRRGGBBAA. */
export function packTint(value: string): number {
  let red: number;
  let green: number;
  let blue: number;
  let alpha: number;
  if (value === 'transparent') {
    red = green = blue = alpha = 0;
  } else if (value.startsWith('#')) {
    const hex = value.slice(1);
    if (![3, 4, 6, 8].includes(hex.length) || !/^[0-9a-f]+$/i.test(hex))
      throw new Error(`Unsupported glyph tint: ${value}`);
    const expanded = hex.length <= 4 ? Array.from(hex, (digit) => digit + digit).join('') : hex;
    red = parseInt(expanded.slice(0, 2), 16);
    green = parseInt(expanded.slice(2, 4), 16);
    blue = parseInt(expanded.slice(4, 6), 16);
    alpha = expanded.length === 8 ? parseInt(expanded.slice(6, 8), 16) : 255;
  } else {
    const match = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(value);
    if (!match) {
      const hex = isColor(value) && resolve(value, { format: 'hexAlpha' });
      if (typeof hex !== 'string' || !/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(hex))
        throw new Error(`Unsupported glyph tint: ${value}`);
      return packTint(hex);
    }
    red = byte(Number(match[1]));
    green = byte(Number(match[2]));
    blue = byte(Number(match[3]));
    alpha = match[4] === undefined ? 255 : byte(Number(match[4]) * 255);
  }
  return ((red << 24) | (green << 16) | (blue << 8) | alpha) >>> 0;
}

export function workerBudget(concurrency?: number) {
  return Math.max(1, (concurrency || 2) - 1);
}

export async function prepareFont(
  pool: IFontWorkerPool,
  { size, lineHeight, sharp, family, variationSettings, fonts }: FontRenderConfig
): Promise<ChunkFont> {
  const sources = await Promise.all(
    fonts.map(async (source) => {
      const { font, family, variationAxes } = source as FontResource;
      return {
        id:
          source.opentype && 'nativeId' in source.opentype
            ? source.opentype.nativeId
            : await pool.register(font, family),
        variationAxes: variationAxes?.map(({ tag, defaultValue }) => ({ tag, defaultValue }))
      };
    })
  );
  return {
    size,
    lineHeight,
    sharp,
    family,
    variationSettings: variationSettings && { ...variationSettings },
    fonts: sources
  };
}

export function characterChunks(letters: string[], size: number, fontWorkerCount: number) {
  // Keep each glyph at the same canvas coordinates regardless of worker count.
  // Moving an outline between cells can change antialiased edge pixels in Chromium.
  const chunks: CharacterRange[] = [];
  const limit = Math.max(1, Math.min(128, Math.floor(4194304 / (3 * size) ** 2)));
  const grids = Math.ceil(letters.length / limit);
  for (let i = 0; i < grids; i++) {
    const grid = letters.slice(i * limit, (i + 1) * limit);
    const count = Math.min(grid.length, Math.ceil(fontWorkerCount / grids));
    for (let k = 0; k < count; k++)
      chunks.push({
        letters: grid,
        start: Math.floor((k * grid.length) / count),
        end: Math.floor(((k + 1) * grid.length) / count)
      });
  }
  return chunks;
}

export async function rasterize(
  { letters, start, end, native }: CharacterRange & { native?: (NativeGlyph | null)[] },
  font: FontRenderConfig,
  masks: boolean,
  compose?: ComposeFont
) {
  if (native) {
    if (native.length !== end - start) throw new Error('Incomplete native glyph batch');
    const missing = letters.slice(start, end).filter((_, i) => !native[i]);
    const result = missing.length
      ? await rasterizeFallback(missing, 0, missing.length, font, masks, compose)
      : { font, glyphs: new Map<string, GlyphItem>(), fills: new Map<string, Uint8Array>() };
    for (const item of native) {
      if (!item) continue;
      const { letter, width, height, alpha } = item;
      result.glyphs.set(letter, new GlyphItem(item));
      if (!alpha) continue;
      if (alpha.length !== width * height) throw new Error('Invalid native glyph mask');
      const basic = new Uint8Array(4 + alpha.length * 4);
      const header = new DataView(basic.buffer);
      header.setUint16(0, width, true);
      header.setUint16(2, height, true);
      for (let i = 0; i < alpha.length; i++) if (alpha[i]) header.setUint32(4 + i * 4, 0xffffff00 | alpha[i]);
      result.fills.set(letter, basic);
    }
    return result;
  }
  return rasterizeFallback(letters, start, end, font, masks, compose);
}

async function rasterizeFallback(
  letters: string[],
  start: number,
  end: number,
  font: FontRenderConfig,
  masks: boolean,
  compose?: ComposeFont
) {
  const { canvas, glyphs } = new GlyphRenderBuilder(letters, font, { start, end }).build();
  const { cells, x, y, right, bottom } = Array.from(glyphs.values()).reduce<GlyphRegion>(
    (region, cell) => {
      if (!cell.visible) return region;
      region.cells.push(cell);
      region.x = Math.min(region.x, cell.canvasX);
      region.y = Math.min(region.y, cell.canvasY);
      region.right = Math.max(region.right, cell.right);
      region.bottom = Math.max(region.bottom, cell.bottom);
      return region;
    },
    { cells: [], x: canvas.width, y: canvas.height, right: 0, bottom: 0 }
  );
  const fills = new Map<string, Uint8Array>();
  if (cells.length) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Cannot read text coverage');
    const region = ctx.getImageData(x, y, right - x, bottom - y);
    const results = await extractTextGrid(region, x, y, cells, masks, compose);
    results.forEach(({ basic, ...bounds }, index) => {
      const cell = cells[index];
      Object.assign(cell, bounds);
      if (basic) fills.set(cell.letter, basic);
    });
  }
  return { font, glyphs, fills };
}

function outlineRequest(letter: string, config: TextOutlineConfig, native?: NativeGlyph | null) {
  const stroke = config.stroke;
  if (!stroke || stroke.strokeType !== 0 || stroke.width <= 0) return null;
  if (native?.commands)
    return encodeTextOutlineAutoRequest({
      strokeWidth: stroke.width,
      lineCap: stroke.lineCap,
      lineJoin: stroke.lineJoin,
      commands: native.commands
    });
  const font = resolveGlyphFont(letter, config.font);
  if (!font) return null;
  const baseline = Math.ceil((font.ascender * config.font.size) / font.unitsPerEm);
  const path = font.charToGlyph(letter).getPath(0, baseline, config.font.size);
  pathDoSharp(path, config.font.sharp);
  return encodeTextOutlineAutoRequest({
    strokeWidth: stroke.width,
    lineCap: stroke.lineCap,
    lineJoin: stroke.lineJoin,
    commands: path.commands
  });
}

function readOutline(output: Uint8Array) {
  const view = new DataView(output.buffer, output.byteOffset, output.byteLength);
  const pixels = output.subarray(8);
  unpackGlyphPixels(pixels);
  return { pixels, trimOffsetLeft: view.getInt32(0, true), trimOffsetTop: view.getInt32(4, true) };
}

export async function applyTextEffects(
  chunk: TextChunk,
  { font, glyphs, fills }: Awaited<ReturnType<typeof rasterize>>,
  compose?: ComposeFont
) {
  const outlines: Uint8Array[] = [];
  const cells = chunk.letters.slice(chunk.start, chunk.end).flatMap((letter, index) => {
    const basic = fills.get(letter);
    if (!basic) return [];
    const request = outlineRequest(letter, { font, stroke: chunk.stroke }, chunk.native?.[index]);
    return [{ letter, basic, fill: glyphs.get(letter)!, outline: request ? outlines.push(request) - 1 : -1 }];
  });
  if (!cells.length) return [];
  const strokes =
    compose && outlines.length
      ? (await compose('outline', outlines)).map(readOutline)
      : await Promise.all(outlines.map((request) => rasterizeTextOutlineAuto(request)));
  const inputs = cells.map(({ letter, basic, fill, outline }) => {
    const stroke = strokes[outline];
    const textStroke = stroke
      ? {
          fillTrimLeft: fill.trimOffsetLeft,
          fillTrimTop: fill.trimOffsetTop,
          trimOffsetLeft: stroke.trimOffsetLeft,
          trimOffsetTop: stroke.trimOffsetTop,
          pixels: stroke.pixels
        }
      : undefined;
    return { id: letter.codePointAt(0)!, level: { ...chunk.settings, basic, textStroke } };
  });
  const needsBounds = !!(chunk.stroke || chunk.settings.shadow);
  if (compose) {
    const requests = inputs.map(({ id, level }, i) => {
      const glyph = encodeCompositeGlyphBuildRequest(id, [level], 'textMask');
      if (!needsBounds) return glyph;
      const { trimOffsetLeft, trimOffsetTop } = cells[i].fill;
      if (![trimOffsetLeft, trimOffsetTop].every((v) => Number.isInteger(v) && v >= -2147483648 && v <= 2147483647))
        throw new RangeError('Invalid basic glyph trim');
      const bytes = new Uint8Array(8 + glyph.length);
      const header = new DataView(bytes.buffer);
      header.setInt32(0, trimOffsetLeft, true);
      header.setInt32(4, trimOffsetTop, true);
      bytes.set(glyph, 8);
      return bytes;
    });
    const results = await compose(needsBounds ? 'textGlyph' : 'glyph', requests);
    return cells.map(({ letter, fill }, i) => {
      const bytes = results[i];
      const record = { letter, fillLeft: fill.trimOffsetLeft, fillTop: fill.trimOffsetTop };
      if (!needsBounds) return { ...record, binary: bytes, bounds: undefined };
      const view = new DataView(bytes.buffer, bytes.byteOffset + bytes.length - 16, 16);
      const bounds = {
        trimOffsetLeft: view.getInt32(0, true),
        trimOffsetTop: view.getInt32(4, true),
        width: view.getUint32(8, true),
        height: view.getUint32(12, true)
      };
      return { ...record, binary: bytes.subarray(0, -16), bounds };
    });
  }
  const binaries = await Promise.all(
    inputs.map(({ id, level }) => createCompositeGlyphFromSettings(id, [level], 'textMask'))
  );
  const records = [];
  for (const [i, { letter, fill }] of cells.entries()) {
    const binary = binaries[i];
    const bounds =
      chunk.stroke || chunk.settings.shadow
        ? await getTextGlyphBounds(binary, fill.trimOffsetLeft, fill.trimOffsetTop)
        : undefined;
    records.push({ letter, binary, bounds, fillLeft: fill.trimOffsetLeft, fillTop: fill.trimOffsetTop });
  }
  return records;
}

export async function applyImageEffects({ source, scale, settings }: ImageJob, compose?: ComposeFont) {
  const basic = scale === 1 ? source : await scaleImageRaster(source, scale, compose);
  if (compose) {
    const { width, height } = unpackGlyphPixels(basic);
    const glyph = encodeGlyphBuildRequest({ ...settings, basic });
    const request = new Uint8Array(24 + glyph.length);
    const header = new DataView(request.buffer);
    header.setUint32(0, width, true);
    header.setUint32(4, height, true);
    header.setFloat32(8, settings.outline?.width ?? 0, true);
    header.setFloat32(12, settings.shadow?.blur ?? 0, true);
    header.setFloat32(16, settings.shadow?.offsetX ?? 0, true);
    header.setFloat32(20, settings.shadow?.offsetY ?? 0, true);
    request.set(glyph, 24);
    const [result] = await compose('imageGlyph', [request]);
    const binary = result.subarray(0, -20);
    const trailer = new DataView(result.buffer, result.byteOffset + binary.length, 20);
    const start = trailer.getUint32(12, true);
    const end = start + trailer.getUint32(16, true);
    if (end > binary.length || end < start + 8) throw new RangeError('Invalid image preview');
    const offsets = new DataView(binary.buffer, binary.byteOffset + start, 4);
    const pixels = binary.subarray(start + 4, end);
    unpackGlyphPixels(pixels);
    return {
      binary,
      pixels,
      xOffset: offsets.getInt16(0, true),
      yOffset: offsets.getInt16(2, true),
      width: trailer.getUint32(0, true),
      height: trailer.getUint32(4, true),
      padding: trailer.getUint32(8, true)
    };
  }
  const { width, height, padding, canRetain } = await getImageGlyphBounds(
    unpackGlyphPixels(basic),
    settings.outline?.width ?? 0,
    settings.shadow ?? null
  );
  if (!canRetain) throw new RangeError('Image glyph exceeds the supported effect or 4096 × 4096 raster bounds');
  const binary = await createGlyphFromSettings({ ...settings, basic });
  const preview = await getBakedGlyphPreview(binary);
  return { ...preview, width, height, padding, binary };
}

export async function scaleGlyphEffectStyle(
  style: StyleData,
  ratio: number,
  compose?: ComposeFont
): Promise<StyleData> {
  if (ratio === 1) return style;
  const { stroke, shadow, innerShadow } = style;
  const scaled = await scaleGlyphEffects(ratio, stroke, shadow, innerShadow, compose);
  return {
    ...style,
    stroke: { ...stroke, width: scaled.width },
    shadow: { ...shadow, ...scaled.shadow },
    innerShadow: { ...innerShadow, ...scaled.innerShadow }
  };
}

export async function renderMipLevel(
  base: ExportProjectData,
  size: number,
  input: GenerationInput,
  imageSources: ReadonlyMap<string, ImageMipSource> = new Map(),
  compose?: ComposeFont
): Promise<ExportProjectData> {
  const baseSize = base.outputFont?.size ?? base.style.font.size;
  const scale = size / baseSize;
  const { glyphs } = await input.measure(scale);
  const images = new Map<string, MipImageMetrics>();
  for (const glyph of input.images) {
    const image = imageSources.get(glyph.letter);
    images.set(glyph.letter, {
      width: image?.canvas.width ?? glyph.width,
      height: image?.canvas.height ?? glyph.height,
      trimOffsetLeft: image ? glyph.naturalTrimOffsetLeft : glyph.trimOffsetLeft,
      trimOffsetTop: image ? glyph.naturalTrimOffsetTop : glyph.trimOffsetTop,
      source: image ? { scale: glyph.scale, padding: image.padding } : undefined
    });
  }
  const { dimensions, glyphList, ...metrics } = await scaleMipMetrics(base, size, images, compose);
  return {
    ...base,
    ...metrics,
    glyphList: glyphList.map((glyph) => {
      const image = dimensions.get(glyph.letter);
      const rendered = image ?? glyphs.get(glyph.letter);
      return {
        ...glyph,
        x: 0,
        y: 0,
        page: 0,
        width: rendered?.width ?? 0,
        height: rendered?.height ?? 0,
        fontWidth: image ? glyph.fontWidth : (glyphs.get(glyph.letter)?.fontWidth ?? glyph.fontWidth),
        trimOffsetLeft: rendered?.trimOffsetLeft ?? 0,
        trimOffsetTop: rendered?.trimOffsetTop ?? 0
      };
    }),
    packCanvases: []
  };
}
