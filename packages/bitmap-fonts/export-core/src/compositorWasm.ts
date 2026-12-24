import { loadCompositorBytes } from './compositorAsset';
import { MAX_GRADIENT_STOPS, packGlyphPixels, unpackGlyphPixels, type PackedGlyphPixels } from './packedGlyphPixels';
import type { RuntimeFont, RuntimeFontBinaries } from './runtimeBinary';
import type { CompositeGlyphEffect, CompositeGlyphLayerData, ExportGlyphData, ExportProjectData } from './type';

export { packGlyphPixels, unpackGlyphPixels } from './packedGlyphPixels';
export type { PackedGlyphPixels } from './packedGlyphPixels';
export { encodeTextOutlineAutoRequest, encodeTextOutlineRequest } from './textOutlineRequest';
export type { TextOutlineRequest } from './textOutlineRequest';

export interface AtlasSource {
  pixels: Uint8Array;
  width: number;
  height: number;
}

export interface BakedGlyphAtlas {
  atlas: PackedGlyphPixels;
  placements: Array<{
    glyphId: number;
    x: number;
    y: number;
    xOffset: number;
    yOffset: number;
    width: number;
    height: number;
  }>;
}

export interface BakedGlyphLevelAtlas {
  placementData: Uint8Array;
  atlas: PackedGlyphPixels;
  placements: Array<BakedGlyphAtlas['placements'][number] & { level: number }>;
}

interface CompositorExports extends WebAssembly.Exports {
  memory: WebAssembly.Memory;
  alloc: (length: number) => number;
  dealloc: (pointer: number, length: number) => void;
  select_font_mip: (packed: bigint, requested: number) => number;
  font_mip_sizes: (base: number, min: number, max: number) => bigint;
  scale_effects_packed: (pointer: number, length: number, ratio: number, flags: number) => number;
  scale_mip_packed: (pointer: number, length: number, base: number, size: number, images: number) => number;
  raster_origins_packed: (pointer: number, length: number, baked: number) => number;
  calculate_runtime_metrics_packed: (
    inputPointer: number,
    inputLength: number,
    outputPointer: number,
    outputLength: number
  ) => number;
  combine_runtime_kerning_packed: CompositorExports['calculate_runtime_metrics_packed'];
  source_kerning_packed: CompositorExports['calculate_runtime_metrics_packed'];
  write_runtime_font_packed: (
    inputPointer: number,
    inputLength: number,
    resultPointer: number,
    resultLength: number
  ) => number;
  join_preview_levels_packed: CompositorExports['write_runtime_font_packed'];
  assemble_atlas_directory_packed: CompositorExports['write_runtime_font_packed'];
  pack_composite_page_packed: CompositorExports['write_runtime_font_packed'];
  build_editor_font_packed: CompositorExports['write_runtime_font_packed'];
  encode_atlas_png_packed: CompositorExports['write_runtime_font_packed'];
  render_preview_packed: (
    directory: number, directoryLength: number, pixels: number, pixelsLength: number,
    request: number, requestLength: number, output: number, outputLength: number
  ) => number;
  layout_preview_packed: CompositorExports['write_runtime_font_packed'];
  bake_composite_glyphs_packed: CompositorExports['write_runtime_font_packed'];
  text_glyph_bounds: (input: number, length: number, left: number, top: number, output: number, capacity: number) => number;
  image_glyph_bounds: (
    width: number,
    height: number,
    stroke: number,
    blur: number,
    x: number,
    y: number,
    output: number,
    length: number
  ) => number;
  scale_image_raster_packed: (
    inputPointer: number,
    inputLength: number,
    factor: number,
    resultPointer: number,
    resultLength: number
  ) => number;
  create_basic_glyph_binary_packed: (
    inputPointer: number,
    inputLength: number,
    glyphId: number,
    resultPointer: number,
    resultLength: number
  ) => number;
  extract_text_grid_packed: CompositorExports['write_runtime_font_packed'];
  build_glyph_binary_packed: (
    inputPointer: number,
    inputLength: number,
    resultPointer: number,
    resultLength: number
  ) => number;
  validate_kerning_directory_packed: (pointer: number, length: number, base: number) => number;
  validate_metric_directory_packed: (pointer: number, length: number) => number;
  validate_atlas_directory_packed: (pointer: number, length: number) => number;
  validate_glyph_binary_packed: (
    inputPointer: number,
    inputLength: number,
    glyphId: number,
    levels: number,
    source: number
  ) => number;
  extract_baked_glyph_packed: (
    inputPointer: number,
    inputLength: number,
    level: number,
    resultPointer: number,
    resultLength: number
  ) => number;
  extract_composite_layer_packed: (
    inputPointer: number,
    inputLength: number,
    level: number,
    kind: number,
    resultPointer: number,
    resultLength: number
  ) => number;
  extract_composite_effect_descriptor_packed: CompositorExports['extract_composite_layer_packed'];
  rasterize_text_outline_packed: CompositorExports['write_runtime_font_packed'];
  rasterize_text_outline_auto_packed: CompositorExports['write_runtime_font_packed'];
  extract_composite_gradient_layer_packed: (
    inputPointer: number,
    inputLength: number,
    level: number,
    index: number,
    resultPointer: number,
    resultLength: number
  ) => number;
  extract_composite_gradient_layers_packed: CompositorExports['extract_baked_glyph_packed'];
  extract_composite_fill_layers_packed: CompositorExports['extract_baked_glyph_packed'];
  extract_composite_draw_layers_packed: CompositorExports['extract_baked_glyph_packed'];
  extract_preview_draw_list_packed: (
    inputPointer: number,
    inputLength: number,
    resultPointer: number,
    resultLength: number
  ) => number;
  apply_glyph_changes_packed: (
    inputPointer: number,
    inputLength: number,
    resultPointer: number,
    resultLength: number
  ) => number;
  pack_baked_glyph_levels_packed: (
    inputPointer: number,
    inputLength: number,
    resultPointer: number,
    resultLength: number
  ) => number;
  pack_baked_glyphs_packed: CompositorExports['pack_baked_glyph_levels_packed'];
  outline_rgba_packed: (
    inputPointer: number,
    inputLength: number,
    width: number,
    height: number,
    outlineWidth: number,
    outputPointer: number,
    outputLength: number
  ) => number;
  blur_rgba_packed: CompositorExports['outline_rgba_packed'];
  blur_composite_mask_packed: CompositorExports['outline_rgba_packed'];
  inner_shadow_rgba_packed: (
    inputPointer: number,
    inputLength: number,
    width: number,
    height: number,
    blur: number,
    offsetX: number,
    offsetY: number,
    outputPointer: number,
    outputLength: number
  ) => number;
  apply_inner_shadow_rgba_packed: (
    inputPointer: number,
    inputLength: number,
    width: number,
    height: number,
    blur: number,
    offsetX: number,
    offsetY: number,
    color: number,
    outputPointer: number,
    outputLength: number
  ) => number;
  fill_pattern_rgba_packed: (
    maskPointer: number,
    maskLength: number,
    width: number,
    height: number,
    patternPointer: number,
    patternLength: number,
    patternWidth: number,
    patternHeight: number,
    scale: number,
    repetition: number,
    outputPointer: number,
    outputLength: number
  ) => number;
  gradient_rgba_packed: (
    inputPointer: number,
    inputLength: number,
    width: number,
    height: number,
    kind: number,
    angle: number,
    offsetsPointer: number,
    offsetsLength: number,
    index: number,
    outputPointer: number,
    outputLength: number
  ) => number;
}

const RUNTIME_METRIC_FIELDS = [
  'width',
  'height',
  'font width',
  'trim left',
  'trim top',
  'glyph advance adjustment',
  'glyph x adjustment',
  'glyph y adjustment',
  'group y offset',
  'global advance adjustment',
  'global x adjustment',
  'global y adjustment'
] as const;
let modulePromise: Promise<WebAssembly.Module> | undefined;
let wasmPromise: Promise<CompositorExports> | undefined;

/** Compile once in the renderer. Each modal worker instantiates its own memory. */
export function getCompositorModule(): Promise<WebAssembly.Module> {
  modulePromise ??= loadCompositorBytes().then((bytes) => WebAssembly.compile(bytes)).catch((error: unknown) => {
    modulePromise = undefined;
    throw error;
  });
  return modulePromise;
}

export async function initializeCompositor(module: WebAssembly.Module) {
  modulePromise = Promise.resolve(module);
  await getWasm();
}

async function getWasm(): Promise<CompositorExports> {
  wasmPromise ??= getCompositorModule()
    .then(async (module) => (await WebAssembly.instantiate(module, {})).exports as CompositorExports)
    .catch((error: unknown) => {
      wasmPromise = undefined;
      throw error;
    });
  return wasmPromise;
}

/** Scales a basic RGBA image in Rust and returns another packed raster. */
export async function scaleImageRaster(source: PackedGlyphPixels, factor: number): Promise<PackedGlyphPixels> {
  const input = unpackGlyphPixels(source);
  if (
    !Number.isFinite(factor) ||
    factor <= 0 ||
    input.width < 1 ||
    input.height < 1 ||
    input.width > 4096 ||
    input.height > 4096
  )
    throw new RangeError('Invalid scaled image dimensions');
  const wasm = await getWasm();
  const inputPointer = wasm.alloc(source.length);
  const resultPointer = wasm.alloc(8);
  let outputPointer = 0;
  let outputLength = 0;
  try {
    new Uint8Array(wasm.memory.buffer, inputPointer, source.length).set(source);
    if (wasm.scale_image_raster_packed(inputPointer, source.length, factor, resultPointer, 8) !== 0)
      throw new Error('Rust image scaling failed');
    const result = new DataView(wasm.memory.buffer, resultPointer, 8);
    outputPointer = result.getUint32(0, true);
    outputLength = result.getUint32(4, true);
    const output = new Uint8Array(wasm.memory.buffer, outputPointer, outputLength).slice();
    unpackGlyphPixels(output);
    return output;
  } finally {
    if (outputPointer) wasm.dealloc(outputPointer, outputLength);
    wasm.dealloc(resultPointer, 8);
    wasm.dealloc(inputPointer, source.length);
  }
}

export interface MipImageMetrics {
  width: number;
  height: number;
  trimOffsetLeft: number;
  trimOffsetTop: number;
  source?: { scale: number; padding: number };
}

async function scaleMipBlock<K, T>(
  base: number,
  size: number,
  lineHeight: number,
  images: ReadonlyMap<K, MipImageMetrics>,
  values: number[],
  decode: (height: number, dimensions: Map<K, MipImageMetrics>, read: () => number) => T
) {
  const wasm = await getWasm();
  const length = 8 + images.size * 48 + values.length * 8;
  if (images.size > 65535 || length > 0xffffffff) throw new RangeError('Too many mip metrics');
  const pointer = wasm.alloc(length);
  try {
    const view = new DataView(wasm.memory.buffer, pointer, length);
    let at = 0;
    const write = (value: number) => {
      view.setFloat64(at, value, true);
      at += 8;
    };
    write(lineHeight);
    for (const image of images.values()) {
      write(image.width);
      write(image.height);
      write(image.trimOffsetLeft);
      write(image.trimOffsetTop);
      write(image.source?.scale ?? 1);
      write(image.source?.padding ?? -1);
    }
    values.forEach(write);
    if (wasm.scale_mip_packed(pointer, length, base, size, images.size) !== 0)
      throw new RangeError('Invalid mip metrics');
    at = 0;
    const read = () => {
      const value = view.getFloat64(at, true);
      at += 8;
      return value;
    };
    const height = read();
    const dimensions = new Map<K, MipImageMetrics>();
    for (const letter of images.keys()) {
      dimensions.set(letter, { width: read(), height: read(), trimOffsetLeft: read(), trimOffsetTop: read() });
      at += 16;
    }
    return decode(height, dimensions, read);
  } finally {
    wasm.dealloc(pointer, length);
  }
}

/** A base refresh has a 1:1 mip ratio and only image records. */
export function measureBaseImages(images: ReadonlyMap<number, MipImageMetrics>) {
  return scaleMipBlock(1, 1, 1, images, [], (_, dimensions) => dimensions);
}

/** One in-place WASM batch per size. Font parser results can override scaled defaults. */
export async function scaleMipMetrics(
  base: ExportProjectData,
  size: number,
  images: ReadonlyMap<string, MipImageMetrics>
) {
  const font = base.style.font;
  const adjustments = ({ xAdvance, xOffset, yOffset }: ExportProjectData['globalAdjustMetric']) => [
    xAdvance,
    xOffset,
    yOffset
  ];
  const values = [font.size, font.top, font.alphabetic, ...adjustments(base.globalAdjustMetric)];
  for (const entry of base.glyphFonts ?? []) values.push(entry.size);
  for (const glyph of base.glyphList) {
    values.push(glyph.fontWidth, glyph.groupYOffset ?? 0, ...adjustments(glyph.adjustMetric));
    for (const amount of Object.values(glyph.kerning)) values.push(amount);
  }
  const baseSize = base.outputFont?.size ?? font.size;
  const height = base.outputFont?.lineHeight ?? size;
  return scaleMipBlock(baseSize, size, height, images, values, (lineHeight, dimensions, read) => {
    const outputFont = { size, lineHeight };
    const readAdjustments = () => ({ xAdvance: read(), xOffset: read(), yOffset: read() });
    const style = { font: { ...font, size: read(), top: read(), alphabetic: read() } };
    const globalAdjustMetric = readAdjustments();
    const glyphFonts = base.glyphFonts?.map((entry) => ({ ...entry, size: read() }));
    const glyphList = base.glyphList.map((glyph) => ({
      ...glyph,
      fontWidth: read(),
      groupYOffset: read(),
      adjustMetric: readAdjustments(),
      kerning: Object.fromEntries(Object.keys(glyph.kerning).map((letter) => [letter, read()]))
    }));
    return { outputFont, style, globalAdjustMetric, glyphFonts, glyphList, dimensions };
  });
}

export type RasterOriginInput =
  | { kind: 'text'; trimLeft: number; trimTop: number; fillLeft: number; fillTop: number }
  | { kind: 'image'; width: number; height: number; displayWidth: number; displayHeight: number; padding: number };

/** Return basic raster draw origins for composite pages or source crop origins for baked pages. */
export async function calculateRasterOrigins(records: readonly RasterOriginInput[], baked: boolean) {
  if (!records.length) return [];
  if (records.length > 65535) throw new RangeError('Too many glyph origins');
  const wasm = await getWasm();
  const length = 48 * records.length;
  const pointer = wasm.alloc(length);
  try {
    const view = new DataView(wasm.memory.buffer, pointer, length);
    records.forEach((record, index) => {
      const offset = index * 48;
      const values =
        record.kind === 'image'
          ? [record.width, record.height, record.displayWidth, record.displayHeight, record.padding]
          : [record.trimLeft, record.trimTop, record.fillLeft, record.fillTop, 0];
      values.forEach((value, field) => view.setFloat64(offset + field * 8, value, true));
      view.setBigUint64(offset + 40, record.kind === 'image' ? 1n : 0n, true);
    });
    if (wasm.raster_origins_packed(pointer, length, Number(baked)) !== 0)
      throw new RangeError('Invalid glyph raster origins');
    return records.map((_, index) => ({
      x: view.getFloat64(index * 48, true),
      y: view.getFloat64(index * 48 + 8, true)
    }));
  } finally {
    wasm.dealloc(pointer, length);
  }
}

/** Calculates all runtime glyph advances and offsets in one Rust/WASM call. */
export async function calculateRuntimeGlyphMetrics(
  records: ReadonlyArray<{ level: ExportProjectData; glyph: ExportGlyphData }>
): Promise<Array<{ advance: number; xOffset: number; yOffset: number }>> {
  if (records.length > 0xffff) throw new RangeError('Too many runtime glyph metric records');
  if (records.length === 0) return [];
  const inputLength = records.length * 104;
  const outputLength = records.length * 24;
  const wasm = await getWasm();
  const inputPointer = wasm.alloc(inputLength);
  const outputPointer = wasm.alloc(outputLength);
  try {
    const view = new DataView(wasm.memory.buffer);
    records.forEach(({ level, glyph }, index) => {
      const offset = inputPointer + index * 104;
      const visible = glyph.width > 0 && glyph.height > 0;
      const values = [
        glyph.width,
        glyph.height,
        glyph.fontWidth,
        visible ? glyph.trimOffsetLeft : 0,
        visible ? glyph.trimOffsetTop : 0,
        glyph.adjustMetric.xAdvance,
        glyph.adjustMetric.xOffset,
        glyph.adjustMetric.yOffset,
        glyph.groupYOffset ?? 0,
        level.globalAdjustMetric.xAdvance,
        level.globalAdjustMetric.xOffset,
        level.globalAdjustMetric.yOffset
      ];
      values.forEach((value, field) => {
        if (!Number.isFinite(value) || (field < 2 && value < 0)) {
          const size = level.outputFont?.size ?? level.style?.font.size ?? 'unknown';
          throw new RangeError(
            `Runtime glyph ${glyph.letter ?? index} at ${size} px has invalid ${RUNTIME_METRIC_FIELDS[field]}: ${value}`
          );
        }
        view.setFloat64(offset + field * 8, value, true);
      });
      view.setUint8(offset + 96, glyph.type === 'image' ? 1 : 0);
    });
    const status = wasm.calculate_runtime_metrics_packed(inputPointer, inputLength, outputPointer, outputLength);
    if (status !== 0) throw new RangeError('Invalid runtime glyph metrics');
    const result = new DataView(wasm.memory.buffer);
    return records.map((_, index) => {
      const offset = outputPointer + index * 24;
      return {
        advance: result.getFloat64(offset, true),
        xOffset: result.getFloat64(offset + 8, true),
        yOffset: result.getFloat64(offset + 16, true)
      };
    });
  } finally {
    wasm.dealloc(outputPointer, outputLength);
    wasm.dealloc(inputPointer, inputLength);
  }
}

async function validateMetricDirectory(bytes: Uint8Array) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 16) throw new RangeError('Invalid metric directory');
  const wasm = await getWasm();
  const pointer = wasm.alloc(bytes.length);
  try {
    new Uint8Array(wasm.memory.buffer).set(bytes, pointer);
    if (wasm.validate_metric_directory_packed(pointer, bytes.length) !== 0)
      throw new RangeError('Invalid metric directory');
  } finally {
    wasm.dealloc(pointer, bytes.length);
  }
}

export async function encodeMetricDirectory(levels: readonly ExportProjectData[]) {
  const count = levels[0]?.glyphList.length ?? 0;
  if (!levels.length || levels.length > 64) throw new RangeError('Invalid metric levels');
  const bytes = new Uint8Array(12 + levels.length * (4 + count * 28));
  const view = new DataView(bytes.buffer);
  bytes.set([77, 77, 69, 84, 1, 0]);
  view.setUint16(6, levels.length, true);
  view.setUint32(8, count, true);
  let cursor = 12;
  for (const level of levels) {
    const size = level.outputFont?.size ?? level.style.font.size;
    if (level.glyphList.length !== count || !Number.isInteger(size) || size < 1 || size > 65535)
      throw new RangeError('Invalid metric level');
    view.setUint16(cursor, size, true);
    cursor += 4;
    for (const { letter } of level.glyphList) {
      const metric = level.runtimeMetrics?.get(letter);
      if (!metric || Array.from(letter).length !== 1) throw new RangeError('Invalid metric glyph');
      view.setUint32(cursor, letter.codePointAt(0)!, true);
      view.setFloat64(cursor + 4, metric.advance, true);
      view.setFloat64(cursor + 12, metric.xOffset, true);
      view.setFloat64(cursor + 20, metric.yOffset, true);
      cursor += 28;
    }
  }
  await validateMetricDirectory(bytes);
  return bytes;
}

export async function decodeMetricDirectory(bytes: Uint8Array, levels: readonly ExportProjectData[]) {
  await validateMetricDirectory(bytes);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint16(6, true) !== levels.length) throw new RangeError('Mismatched metric levels');
  let cursor = 12;
  return levels.map((level) => {
    if (view.getUint16(cursor, true) !== level.outputFont?.size || view.getUint32(8, true) !== level.glyphList.length)
      throw new RangeError('Mismatched metric level');
    cursor += 4;
    const runtimeMetrics = new Map<string, { advance: number; xOffset: number; yOffset: number }>();
    for (const { letter } of level.glyphList) {
      if (String.fromCodePoint(view.getUint32(cursor, true)) !== letter) throw new RangeError('Mismatched metric glyph');
      runtimeMetrics.set(letter, {
        advance: view.getFloat64(cursor + 4, true),
        xOffset: view.getFloat64(cursor + 12, true),
        yOffset: view.getFloat64(cursor + 20, true)
      });
      cursor += 28;
    }
    return { ...level, runtimeMetrics };
  });
}

export async function layoutGlyphPreview(
  level: ExportProjectData,
  text: string,
  scale: number,
  lineHeight: number,
  emptyHeight: number
) {
  const lines = text.split(/\r\n|\r|\n/);
  const byLetter = new Map(level.glyphList.map((glyph) => [glyph.letter, glyph]));
  const entries = lines.flatMap((line, row) =>
    Array.from(line).flatMap((letter, index, letters) => {
      const glyph = byLetter.get(letter);
      return glyph ? [{ row, glyph, next: letters[index + 1] ?? '' }] : [];
    })
  );
  if (entries.length > 1_000_000) throw new RangeError('Preview text is too long');
  const glyphs = [...new Set(entries.map((entry) => entry.glyph))];
  let byLetterMetrics = level.runtimeMetrics;
  if (!byLetterMetrics) {
    const metrics = await calculateRuntimeGlyphMetrics(glyphs.map((glyph) => ({ level, glyph })));
    byLetterMetrics = new Map(glyphs.map((glyph, index) => [glyph.letter, metrics[index]]));
  }
  const wasm = await getWasm();
  const inputLength = 40 + 56 * entries.length;
  const outputLength = 32 + 32 * entries.length;
  const input = wasm.alloc(inputLength);
  const output = wasm.alloc(outputLength);
  try {
    const view = new DataView(wasm.memory.buffer);
    const kerning = level.runtimeKerning;
    view.setUint32(input, kerning ? 0x504c5932 : 0x504c5931);
    if (kerning) {
      const size = level.outputFont?.size ?? level.style.font.size;
      if (![kerning.baseSize, size].every((v) => Number.isInteger(v) && v > 0 && v <= 65535))
        throw new RangeError('Invalid kerning scale');
      view.setUint16(input + 36, kerning.baseSize, true);
      view.setUint16(input + 38, size, true);
    }
    view.setUint32(input + 4, lines.length, true);
    view.setFloat64(input + 8, scale, true);
    view.setFloat64(input + 16, lineHeight, true);
    view.setFloat64(input + 24, emptyHeight, true);
    view.setUint32(input + 32, entries.length, true);
    entries.forEach(({ row, glyph, next }, index) => {
      const pos = input + 40 + index * 56;
      view.setUint32(pos, row, true);
      const metric = byLetterMetrics.get(glyph.letter);
      if (!metric) throw new Error('Missing preview glyph metrics');
      const { advance, xOffset, yOffset } = metric;
      const spacing = kerning
        ? kerning.pairs.get(glyph.letter.codePointAt(0)!)?.get(next.codePointAt(0)!) ?? 0
        : glyph.kerning?.[next] ?? 0;
      [advance, xOffset, yOffset, glyph.width, glyph.height, spacing].forEach((n, i) =>
        view.setFloat64(pos + 8 + i * 8, n, true)
      );
    });
    if (wasm.layout_preview_packed(input, inputLength, output, outputLength) !== 0)
      throw new RangeError('Invalid glyph preview layout');
    const result = new DataView(wasm.memory.buffer, output, outputLength);
    const rect = (pos: number) => ({
      x: result.getFloat64(pos, true),
      y: result.getFloat64(pos + 8, true),
      width: result.getFloat64(pos + 16, true),
      height: result.getFloat64(pos + 24, true)
    });
    const { x: xOffset, y: yOffset, width, height } = rect(0);
    return {
      lines: lines.length,
      xOffset,
      yOffset,
      width,
      height,
      list: entries.map(({ glyph, next }, index) => ({ ...rect(32 + index * 32), letter: glyph.letter, next }))
    };
  } finally {
    wasm.dealloc(output, outputLength);
    wasm.dealloc(input, inputLength);
  }
}

export interface PreviewFrameRequest {
  level: number;
  scale: number;
  drawYOffset: number;
  layout: Pick<Awaited<ReturnType<typeof layoutGlyphPreview>>, 'width' | 'height' | 'xOffset' | 'yOffset' | 'list'>;
}

/** One owner per snapshot. Returned frames may be transferred without detaching WASM memory. */
export async function createPreviewRenderer(directory: Uint8Array, pages: readonly Uint8Array[]) {
  if (!(await isValidAtlasDirectory(directory))) throw new RangeError('Invalid preview directory');
  const header = new DataView(directory.buffer, directory.byteOffset, directory.byteLength);
  if (pages.length !== header.getUint16(10, true) ||
      pages.some((page, i) => page.byteLength !== header.getUint32(24 + i * 8, true)))
    throw new RangeError('Invalid preview pages');
  const wasm = await getWasm();
  const length = pages.reduce((sum, page) => sum + page.byteLength, directory.byteLength);
  if (length > 512 * 1024 * 1024) throw new RangeError('Preview atlas exceeds 512 MiB');
  const directoryLength = directory.byteLength;
  const source = wasm.alloc(length);
  const storage = new Uint8Array(wasm.memory.buffer, source, length);
  storage.set(directory);
  let offset = directoryLength;
  for (const page of pages) {
    storage.set(page, offset);
    offset += page.byteLength;
  }
  let scratch = 0;
  let capacity = 0;
  let disposed = false;
  return {
    // Owned scratch bytes exclude the atlas and free space in WASM linear memory.
    get scratchByteLength() {
      return disposed ? 0 : capacity;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (capacity) wasm.dealloc(scratch, capacity);
      wasm.dealloc(source, length);
    },
    render({ level, scale, drawYOffset, layout }: PreviewFrameRequest) {
      if (disposed) throw new Error('Preview renderer is closed');
      const width = Math.max(1, Math.round(layout.width));
      const height = Math.max(1, Math.round(layout.height));
      if (!Number.isInteger(level) || level < 0 || level >= 64 ||
          ![layout.width, layout.height].every((v) => Number.isFinite(v) && v >= 0 && v <= 32767) ||
          width * height > 16777216 || layout.list.length > 1000000)
        throw new RangeError('Invalid preview frame dimensions');
      const inputLength = 48 + layout.list.length * 20;
      const outputLength = width * height * 4;
      const needed = inputLength + outputLength;
      // Preserve fast reuse during typing and small zoom changes. A large
      // zoom-out can otherwise pin a full 64 MiB frame until the next atlas.
      const oversized = capacity >= 8 * 1024 * 1024 && needed <= capacity / 4;
      if (needed > capacity || oversized) {
        if (capacity) wasm.dealloc(scratch, capacity);
        capacity = 0;
        scratch = wasm.alloc(needed);
        capacity = needed;
      }
      const view = new DataView(wasm.memory.buffer, scratch, inputLength);
      view.setUint32(0, 0x50525631); // PRV1
      view.setUint32(4, level, true);
      view.setUint32(8, width, true);
      view.setUint32(12, height, true);
      view.setFloat64(16, scale, true);
      view.setFloat64(24, layout.xOffset, true);
      view.setFloat64(32, layout.yOffset, true);
      view.setFloat64(40, drawYOffset, true);
      layout.list.forEach(({ letter, x, y }, index) => {
        if (Array.from(letter).length !== 1) throw new RangeError('Invalid preview character');
        const at = 48 + index * 20;
        view.setUint32(at, letter.codePointAt(0)!, true);
        view.setFloat64(at + 4, x, true);
        view.setFloat64(at + 12, y, true);
      });
      const output = scratch + inputLength;
      if (wasm.render_preview_packed(source, directoryLength, source + directoryLength, length - directoryLength,
        scratch, inputLength, output, outputLength) !== 0)
        throw new RangeError('Invalid preview placement or render limit exceeded');
      const pixels = new Uint8ClampedArray(wasm.memory.buffer, output, outputLength).slice();
      return { width, height, pixels };
    }
  };
}

export interface RuntimeKerningPair {
  first: number;
  target: number;
  amount: number;
}

type KerningTable = Map<number, Array<{ target: number; amount: number }>>;

async function validateKerningDirectory(bytes: Uint8Array, base: number) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 12 || bytes.length > 16000012 ||
      !Number.isInteger(base) || base < 1 || base > 65535)
    throw new RangeError('Invalid kerning directory');
  const wasm = await getWasm();
  const pointer = wasm.alloc(bytes.length);
  try {
    new Uint8Array(wasm.memory.buffer).set(bytes, pointer);
    if (wasm.validate_kerning_directory_packed(pointer, bytes.length, base) !== 0)
      throw new RangeError('Invalid kerning directory');
  } finally {
    wasm.dealloc(pointer, bytes.length);
  }
}

export async function encodeKerningDirectory(pairs: KerningTable, base: number) {
  let count = 0;
  for (const outgoing of pairs.values()) count += outgoing.length;
  if (count > 1_000_000) throw new RangeError('Too many runtime kerning pairs');
  const bytes = new Uint8Array(12 + count * 16);
  const view = new DataView(bytes.buffer);
  bytes.set([77, 75, 82, 78, 1, 0]);
  view.setUint16(6, base, true);
  view.setUint32(8, count, true);
  let pos = 12;
  for (const [first, outgoing] of pairs) {
    for (const { target, amount } of outgoing) {
      if (![first, target].every((value) => Number.isInteger(value) && value >= 0 && value <= 0x10ffff))
        throw new RangeError('Invalid kerning character');
      view.setUint32(pos, first, true);
      view.setUint32(pos + 4, target, true);
      view.setFloat64(pos + 8, amount, true);
      pos += 16;
    }
  }
  await validateKerningDirectory(bytes, base);
  return bytes;
}

export async function decodeKerningDirectory(bytes: Uint8Array, base: number): Promise<KerningTable> {
  await validateKerningDirectory(bytes, base);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const pairs: KerningTable = new Map();
  for (let pos = 12; pos < bytes.length; pos += 16) {
    const first = view.getUint32(pos, true);
    const outgoing = pairs.get(first) ?? [];
    outgoing.push({ target: view.getUint32(pos + 4, true), amount: view.getFloat64(pos + 8, true) });
    pairs.set(first, outgoing);
  }
  return pairs;
}

/** Shape complete right-hand columns for the requested left rows. Unsupported sources return null. */
export async function extractSourceKerning(
  font: ArrayBuffer,
  text: string,
  start: number,
  end: number,
  axes: Record<string, number> = {}
) {
  const letters = Array.from(text);
  const settings = Object.entries(axes);
  const count = letters.length;
  const capacity = (end - start) * count;
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end < start ||
    end > count ||
    count > 65536 ||
    capacity > 65536 ||
    settings.length > 256 ||
    font.byteLength > 128 * 1024 * 1024 ||
    settings.some(([tag, value]) => !/^[ -~]{4}$/.test(tag) || !Number.isFinite(value))
  )
    return null;
  const length = 20 + settings.length * 8 + count * 4 + font.byteLength;
  const outputLength = 8 + capacity * 12;
  const wasm = await getWasm();
  const input = wasm.alloc(length);
  const output = wasm.alloc(outputLength);
  try {
    const view = new DataView(wasm.memory.buffer);
    view.setUint32(input, 0x534b5231);
    [start, end, count, settings.length].forEach((n, i) => view.setUint32(input + 4 + i * 4, n, true));
    let cursor = input + 20;
    for (const [tag, value] of settings) {
      for (let i = 0; i < 4; i++) view.setUint8(cursor + i, tag.charCodeAt(i));
      view.setFloat32(cursor + 4, value, true);
      cursor += 8;
    }
    for (const letter of letters) {
      view.setUint32(cursor, letter.codePointAt(0)!, true);
      cursor += 4;
    }
    new Uint8Array(wasm.memory.buffer, cursor, font.byteLength).set(new Uint8Array(font));
    if (wasm.source_kerning_packed(input, length, output, outputLength)) return null;
    const result = new DataView(wasm.memory.buffer);
    const rows = result.getUint32(output, true);
    const unitsPerEm = result.getUint32(output + 4, true);
    if (rows > capacity || !unitsPerEm) throw new Error('Invalid source kerning result');
    return Array.from({ length: rows }, (_, i) => {
      const offset = output + 8 + i * 12;
      return {
        first: result.getUint32(offset, true),
        target: result.getUint32(offset + 4, true),
        amount: result.getInt32(offset + 8, true),
        unitsPerEm
      };
    });
  } finally {
    wasm.dealloc(output, outputLength);
    wasm.dealloc(input, length);
  }
}

/** Combines ordered manual overrides and source-font pair values in Rust. */
export async function combineRuntimeKerning(
  manual: readonly RuntimeKerningPair[],
  source: readonly (RuntimeKerningPair & { size?: number; unitsPerEm?: number })[]
): Promise<Map<number, Array<{ target: number; amount: number }>>> {
  const count = manual.length + source.length;
  if (count > 1_000_000) throw new RangeError('Too many runtime kerning pairs');
  const inputLength = 8 + (count + source.length) * 16;
  const outputLength = 4 + count * 16;
  const wasm = await getWasm();
  const inputPointer = wasm.alloc(inputLength);
  const outputPointer = wasm.alloc(outputLength);
  try {
    const view = new DataView(wasm.memory.buffer);
    view.setUint32(inputPointer, manual.length, true);
    view.setUint32(inputPointer + 4, source.length, true);
    [...manual, ...source].forEach(({ first, target, amount }, index) => {
      if (
        !Number.isInteger(first) ||
        first < 0 ||
        first > 0x10ffff ||
        !Number.isInteger(target) ||
        target < 0 ||
        target > 0x10ffff ||
        !Number.isFinite(amount)
      )
        throw new RangeError('Invalid runtime kerning pair');
      const row = index - manual.length;
      const offset = inputPointer + 8 + (index + Math.max(0, row)) * 16;
      if (row >= 0) {
        view.setFloat64(offset + 16, source[row].size ?? 1, true);
        view.setFloat64(offset + 24, source[row].unitsPerEm ?? 1, true);
      }
      view.setUint32(offset, first, true);
      view.setUint32(offset + 4, target, true);
      view.setFloat64(offset + 8, amount, true);
    });
    if (wasm.combine_runtime_kerning_packed(inputPointer, inputLength, outputPointer, outputLength) !== 0)
      throw new RangeError('Invalid runtime kerning data');
    const result = new DataView(wasm.memory.buffer);
    const resultCount = result.getUint32(outputPointer, true);
    if (resultCount > count) throw new Error('Invalid runtime kerning result count');
    const pairs = new Map<number, Array<{ target: number; amount: number }>>();
    for (let index = 0; index < resultCount; index++) {
      const offset = outputPointer + 4 + index * 16;
      const first = result.getUint32(offset, true);
      const outgoing = pairs.get(first) ?? [];
      outgoing.push({ target: result.getUint32(offset + 4, true), amount: result.getFloat64(offset + 8, true) });
      pairs.set(first, outgoing);
    }
    return pairs;
  } finally {
    wasm.dealloc(outputPointer, outputLength);
    wasm.dealloc(inputPointer, inputLength);
  }
}

/** Creates an opaque, versioned editor glyph from packed basic raster pixels. */
export async function createBasicGlyphBinary(glyphId: number, raster: PackedGlyphPixels): Promise<Uint8Array> {
  if (!Number.isInteger(glyphId) || glyphId < 0 || glyphId > 0x10ffff || (glyphId >= 0xd800 && glyphId <= 0xdfff))
    throw new RangeError('Glyph ID must be a Unicode scalar');
  unpackGlyphPixels(raster);
  const wasm = await getWasm();
  const inputPointer = wasm.alloc(raster.length);
  const resultPointer = wasm.alloc(8);
  let outputPointer = 0;
  let outputLength = 0;
  try {
    new Uint8Array(wasm.memory.buffer).set(raster, inputPointer);
    const status = wasm.create_basic_glyph_binary_packed(inputPointer, raster.length, glyphId, resultPointer, 8);
    if (status !== 0) throw new RangeError('Could not create basic glyph binary');
    const result = new DataView(wasm.memory.buffer);
    outputPointer = result.getUint32(resultPointer, true);
    outputLength = result.getUint32(resultPointer + 4, true);
    if (outputLength < 36 || outputPointer + outputLength > wasm.memory.buffer.byteLength)
      throw new Error('Invalid glyph binary result');
    return new Uint8Array(wasm.memory.buffer, outputPointer, outputLength).slice();
  } finally {
    if (outputPointer) wasm.dealloc(outputPointer, outputLength);
    wasm.dealloc(resultPointer, 8);
    wasm.dealloc(inputPointer, raster.length);
  }
}

interface TextCell {
  canvasX: number;
  canvasY: number;
  width: number;
  height: number;
  trimOffsetLeft: number;
  trimOffsetTop: number;
}

/** One upload per active Canvas region. Returned masks share one owned buffer. */
export async function extractTextGrid(
  region: Pick<ImageData, 'width' | 'height' | 'data'>,
  originX: number,
  originY: number,
  cells: readonly TextCell[],
  masks: boolean
) {
  const { width, height, data } = region;
  if (
    ![width, height, originX, originY].every((n) => Number.isSafeInteger(n) && n >= 0) ||
    !width ||
    !height ||
    width * height > 16777216 ||
    data.length !== width * height * 4 ||
    !cells.length ||
    cells.length > 128
  )
    throw new RangeError('Invalid text grid');
  const length = 20 + cells.length * 32 + data.length;
  const wasm = await getWasm();
  const input = wasm.alloc(length);
  const result = wasm.alloc(8);
  let output = 0;
  let size = 0;
  try {
    const view = new DataView(wasm.memory.buffer, input, length);
    view.setUint32(0, 0x54475231);
    [width, height, cells.length, Number(masks)].forEach((value, i) => view.setUint32(4 + i * 4, value, true));
    cells.forEach((cell, i) => {
      const at = 20 + i * 32;
      const fields = [cell.canvasX - originX, cell.canvasY - originY, cell.width, cell.height];
      fields.forEach((value, j) => {
        if (!Number.isInteger(value) || value < 0 || value > 0xffffffff) throw new RangeError('Invalid text cell');
        view.setUint32(at + j * 4, value, true);
      });
      view.setFloat64(at + 16, cell.trimOffsetLeft, true);
      view.setFloat64(at + 24, cell.trimOffsetTop, true);
    });
    new Uint8Array(wasm.memory.buffer, input + length - data.length, data.length).set(data);
    if (wasm.extract_text_grid_packed(input, length, result, 8) !== 0) throw new RangeError('Invalid text grid cells');
    const header = new DataView(wasm.memory.buffer, result, 8);
    output = header.getUint32(0, true);
    size = header.getUint32(4, true);
    const records = new DataView(wasm.memory.buffer, output, cells.length * 32);
    const offset = records.byteLength;
    const payload = new Uint8Array(wasm.memory.buffer, output + offset, size - offset).slice();
    let cursor = 0;
    const trimmed = cells.map((_, i) => {
      const at = i * 32;
      const width = records.getUint32(at + 8, true);
      const height = records.getUint32(at + 12, true);
      let basic: PackedGlyphPixels | undefined;
      if (masks && width && height) {
        const end = cursor + 4 + width * height * 4;
        basic = payload.subarray(cursor, end);
        cursor = end;
      }
      return {
        canvasX: records.getUint32(at, true) + originX,
        canvasY: records.getUint32(at + 4, true) + originY,
        width,
        height,
        trimOffsetLeft: records.getFloat64(at + 16, true),
        trimOffsetTop: records.getFloat64(at + 24, true),
        basic
      };
    });
    if (cursor !== payload.length) throw new Error('Invalid text mask lengths');
    return trimmed;
  } finally {
    if (output) wasm.dealloc(output, size);
    wasm.dealloc(result, 8);
    wasm.dealloc(input, length);
  }
}

/** Builds one opaque glyph from a versioned GBRQ full-state request. */
export async function buildGlyphBinary(request: Uint8Array): Promise<Uint8Array> {
  if (request.length < 20) throw new RangeError('Invalid glyph build request');
  const wasm = await getWasm();
  const inputPointer = wasm.alloc(request.length);
  const resultPointer = wasm.alloc(8);
  let outputPointer = 0;
  let outputLength = 0;
  try {
    new Uint8Array(wasm.memory.buffer).set(request, inputPointer);
    const status = wasm.build_glyph_binary_packed(inputPointer, request.length, resultPointer, 8);
    if (status !== 0) throw new RangeError('Could not build glyph binary');
    const result = new DataView(wasm.memory.buffer);
    outputPointer = result.getUint32(resultPointer, true);
    outputLength = result.getUint32(resultPointer + 4, true);
    if (outputLength < 36 || outputPointer + outputLength > wasm.memory.buffer.byteLength)
      throw new Error('Invalid glyph build result');
    return new Uint8Array(wasm.memory.buffer, outputPointer, outputLength).slice();
  } finally {
    if (outputPointer) wasm.dealloc(outputPointer, outputLength);
    wasm.dealloc(resultPointer, 8);
    wasm.dealloc(inputPointer, request.length);
  }
}

async function encodeEditorBuffer(
  request: Uint8Array,
  operation:
    'assemble_atlas_directory_packed' | 'pack_composite_page_packed' | 'join_preview_levels_packed' | 'build_editor_font_packed' | 'encode_atlas_png_packed'
): Promise<Uint8Array> {
  if (request.length < 8) throw new RangeError('Invalid editor buffer');
  const wasm = await getWasm();
  const inputPointer = wasm.alloc(request.length);
  const resultPointer = wasm.alloc(8);
  let outputPointer = 0;
  let outputLength = 0;
  try {
    new Uint8Array(wasm.memory.buffer).set(request, inputPointer);
    const status = wasm[operation](inputPointer, request.length, resultPointer, 8);
    if (status !== 0 && operation === 'pack_composite_page_packed')
      throw new RangeError('Invalid composite layers or page cannot fit in a 4096 × 4096 px atlas');
    if (status !== 0)
      throw new RangeError(
        operation === 'encode_atlas_png_packed' ? 'Could not encode atlas PNG' : 'Invalid editor font metadata'
      );
    const result = new DataView(wasm.memory.buffer);
    outputPointer = result.getUint32(resultPointer, true);
    outputLength = result.getUint32(resultPointer + 4, true);
    const minimum = operation === 'pack_composite_page_packed' ? 20 : operation === 'assemble_atlas_directory_packed' ? 28 : 36;
    if (outputLength < minimum || outputPointer + outputLength > wasm.memory.buffer.byteLength)
      throw new Error('Invalid editor buffer result');
    return new Uint8Array(wasm.memory.buffer, outputPointer, outputLength).slice();
  } finally {
    if (outputPointer) wasm.dealloc(outputPointer, outputLength);
    wasm.dealloc(resultPointer, 8);
    wasm.dealloc(inputPointer, request.length);
  }
}

export function assembleAtlasDirectory(input: Uint8Array) {
  return encodeEditorBuffer(input, 'assemble_atlas_directory_packed');
}

interface PackedCompositeQuad {
  effect: CompositeGlyphEffect;
  tint?: number;
  layer: CompositeGlyphLayerData;
}

/** Retained sources in, one page and ordered MATL-compatible quads out. */
export async function packCompositePage(
  entries: readonly { binary: Uint8Array; x: number; y: number }[],
  firstSprite = 0
) {
  const length = entries.reduce((sum, entry) => sum + 12 + entry.binary.length, 12);
  if (
    entries.length > 32768 ||
    length > 0xffffffff ||
    !Number.isInteger(firstSprite) ||
    firstSprite < 0 ||
    firstSprite > 65536
  )
    throw new RangeError('Invalid composite page request');
  const input = new Uint8Array(length);
  const request = new DataView(input.buffer);
  input.set([67, 80, 75, 49]);
  request.setUint32(4, entries.length, true);
  request.setUint32(8, firstSprite, true);
  let pos = 12;
  for (const { binary, x, y } of entries) {
    request.setFloat32(pos, x, true);
    request.setFloat32(pos + 4, y, true);
    request.setUint32(pos + 8, binary.length, true);
    input.set(binary, pos + 12);
    pos += 12 + binary.length;
  }
  const output = await encodeEditorBuffer(input, 'pack_composite_page_packed');
  const view = new DataView(output.buffer, output.byteOffset, output.byteLength);
  const word = (at: number) => view.getUint16(at, true);
  const count = view.getUint32(8, true);
  const end = 12 + entries.length * 2 + count * 28;
  if (
    view.getUint32(0) !== 0x43504131 ||
    view.getUint32(4, true) !== entries.length ||
    count > 32768 ||
    firstSprite + count > 65536 ||
    end + 8 > output.length
  )
    throw new Error('Invalid composite page header');
  const page = unpackGlyphPixels(output.subarray(end));
  if (page.width !== page.height || page.width > 4096) throw new Error('Invalid composite page size');
  pos = 12;
  let sprite = firstSprite;
  const glyphs = entries.map(() => {
    const layers: PackedCompositeQuad[] = [];
    const n = word(pos);
    pos += 2;
    if (!n || pos + n * 28 > end) throw new Error('Invalid packed layer count');
    for (let i = 0; i < n; i++, pos += 28) {
      const effect = word(pos + 4);
      const tinted = word(pos + 6);
      const tint = view.getUint32(pos + 8, true);
      const x = word(pos + 12);
      const y = word(pos + 14);
      const width = word(pos + 16);
      const height = word(pos + 18);
      const xOffset = view.getFloat32(pos + 20, true);
      const yOffset = view.getFloat32(pos + 24, true);
      if (
        view.getUint32(pos, true) !== sprite ||
        effect > 4 ||
        tinted > 1 ||
        (!tinted && tint !== 0) ||
        !width ||
        !height ||
        x < 2 ||
        y < 2 ||
        x + width + 2 > page.width ||
        y + height + 2 > page.height ||
        !Number.isFinite(xOffset) ||
        !Number.isFinite(yOffset)
      )
        throw new Error('Invalid packed layer placement');
      layers.push({
        effect,
        tint: tinted ? tint : undefined,
        layer: { sprite, x, y, width, height, xOffset, yOffset }
      });
      sprite++;
    }
    return layers;
  });
  if (pos !== end) throw new Error('Incomplete composite page');
  return { ...page, placementData: output.subarray(0, end), glyphs, nextSprite: sprite };
}

export function encodeAtlasPng(request: Uint8Array) {
  return encodeEditorBuffer(request, 'encode_atlas_png_packed');
}

export async function getImageGlyphBounds(
  image: { width: number; height: number },
  stroke: number,
  shadow: { blur: number; offsetX: number; offsetY: number } | null
) {
  if (![image.width, image.height].every((size) => Number.isInteger(size) && size > 0 && size <= 65535))
    throw new RangeError('Invalid image glyph dimensions');
  const wasm = await getWasm();
  const output = wasm.alloc(24);
  try {
    const status = wasm.image_glyph_bounds(
      image.width,
      image.height,
      stroke,
      shadow?.blur ?? 0,
      shadow?.offsetX ?? 0,
      shadow?.offsetY ?? 0,
      output,
      24
    );
    if (status !== 0) throw new RangeError('Invalid image glyph bounds');
    const view = new DataView(wasm.memory.buffer, output, 24);
    return {
      width: view.getUint32(0, true),
      height: view.getUint32(4, true),
      padding: view.getUint32(8, true),
      strokePadding: view.getUint32(12, true),
      shadowPadding: view.getUint32(16, true),
      canRetain: view.getUint32(20, true) === 1
    };
  } finally {
    wasm.dealloc(output, 24);
  }
}

export function joinPreviewLevels(letter: string, levels: readonly Uint8Array[]) {
  if (Array.from(letter).length !== 1 || !levels.length || levels.length > 64)
    throw new RangeError('Invalid glyph levels');
  const bytes = new Uint8Array(levels.reduce((total, level) => total + 4 + level.length, 8));
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x4a474c31);
  view.setUint32(4, letter.codePointAt(0)!, true);
  let cursor = 8;
  for (const level of levels) {
    view.setUint32(cursor, level.length, true);
    bytes.set(level, cursor + 4);
    cursor += 4 + level.length;
  }
  return encodeEditorBuffer(bytes, 'join_preview_levels_packed');
}

export function buildEditorFontBinary(settings: {
  composit: boolean;
  size: number;
  sizeRange: readonly number[];
  levels: readonly { size: number; lineHeight: number }[];
  groups: readonly { name: string; text: string; useOwnAtlas: boolean }[];
  letters: readonly string[];
}) {
  const encoder = new TextEncoder();
  const names = settings.groups.map((group) => encoder.encode(group.name));
  const groupIds = new Map<string, number>();
  settings.groups.forEach(({ text }, index) => {
    for (const letter of text) groupIds.set(letter, index);
  });
  const bytes = new Uint8Array(
    16 + settings.levels.length * 6 + names.reduce((n, name) => n + 4 + name.length, 0) + settings.letters.length * 6
  );
  const view = new DataView(bytes.buffer);
  let cursor = 4;
  const word = (value: number) => {
    if (!Number.isInteger(value) || value < 0 || value > 65535) throw new RangeError('Invalid editor font field');
    view.setUint16(cursor, value, true);
    cursor += 2;
  };
  bytes.set(encoder.encode('FBR1'));
  word(Number(settings.composit));
  word(settings.size);
  word(settings.sizeRange[0]);
  word(settings.sizeRange[1]);
  word(settings.levels.length);
  word(settings.groups.length);
  for (const level of settings.levels) {
    word(level.size);
    view.setFloat32(cursor, level.lineHeight, true);
    cursor += 4;
  }
  names.forEach((name, index) => {
    word(Number(settings.groups[index].useOwnAtlas));
    word(name.length);
    bytes.set(name, cursor);
    cursor += name.length;
  });
  for (const letter of settings.letters) {
    if (Array.from(letter).length !== 1) throw new RangeError('Invalid editor glyph ID');
    view.setUint32(cursor, letter.codePointAt(0)!, true);
    cursor += 4;
    word(groupIds.get(letter) ?? 0);
  }
  return encodeEditorBuffer(bytes, 'build_editor_font_packed');
}

/** Creates basic glyph binaries in one MCHG/WASM call and preserves the caller's order. */
export async function createBasicGlyphBinaries(
  glyphs: Array<{ glyphId: number; raster: PackedGlyphPixels }>
): Promise<Uint8Array[]> {
  if (glyphs.length > 0xffff) throw new RangeError('Too many basic glyphs in one batch');
  if (glyphs.length === 0) return [];
  const ordered = [...glyphs].sort((a, b) => a.glyphId - b.glyphId);
  for (const [index, glyph] of ordered.entries()) {
    if (
      !Number.isInteger(glyph.glyphId) ||
      glyph.glyphId < 0 ||
      glyph.glyphId > 0x10ffff ||
      (glyph.glyphId >= 0xd800 && glyph.glyphId <= 0xdfff) ||
      (index > 0 && glyph.glyphId === ordered[index - 1].glyphId)
    )
      throw new RangeError('Basic glyph IDs must be unique Unicode scalars');
    unpackGlyphPixels(glyph.raster);
  }
  const length = 16 + ordered.length * 12 + ordered.reduce((total, glyph) => total + glyph.raster.length, 0);
  if (length > 0xffffffff) throw new RangeError('Basic glyph batch is too large');
  const batch = new Uint8Array(length);
  const view = new DataView(batch.buffer);
  batch.set([77, 67, 72, 71]); // MCHG
  view.setUint16(4, 1, true);
  view.setUint16(6, ordered.length, true);
  view.setUint32(8, length, true);
  let offset = 16 + ordered.length * 12;
  ordered.forEach(({ glyphId, raster }, index) => {
    const entry = 16 + index * 12;
    view.setUint32(entry, glyphId, true);
    view.setUint16(entry + 4, 1, true); // REPLACE_BASIC_RASTER
    view.setUint32(entry + 8, raster.length, true);
    batch.set(raster, offset);
    offset += raster.length;
  });
  const changed = await applyGlyphChanges([], batch);
  if (changed.length !== glyphs.length || changed.some((glyph) => !glyph.binary))
    throw new Error('Incomplete basic glyph batch result');
  const binaries = new Map(changed.map(({ glyphId, binary }) => [glyphId, binary]));
  return glyphs.map(({ glyphId }) => {
    const binary = binaries.get(glyphId);
    if (!binary) throw new Error('Missing basic glyph batch result');
    return binary;
  });
}

export async function isValidAtlasDirectory(binary: Uint8Array): Promise<boolean> {
  if (binary.length < 20) return false;
  const wasm = await getWasm();
  const pointer = wasm.alloc(binary.length);
  try {
    new Uint8Array(wasm.memory.buffer).set(binary, pointer);
    return wasm.validate_atlas_directory_packed(pointer, binary.length) === 0;
  } finally {
    wasm.dealloc(pointer, binary.length);
  }
}

/** Checks the complete glyph binary in Rust without decoding its sections in JavaScript. */
export async function isValidGlyphBinary(
  binary: Uint8Array,
  letter?: string,
  levels = 0,
  source?: 'image' | 'text'
): Promise<boolean> {
  if (!Number.isInteger(levels) || levels < 0 || levels > 64) return false;
  if (letter !== undefined && Array.from(letter).length !== 1) return false;
  const wasm = await getWasm();
  const pointer = wasm.alloc(binary.length);
  try {
    new Uint8Array(wasm.memory.buffer).set(binary, pointer);
    return (
      wasm.validate_glyph_binary_packed(
        pointer,
        binary.length,
        letter?.codePointAt(0) ?? 0xffffffff,
        levels,
        source === 'text' ? 2 : source === 'image' ? 1 : 0
      ) === 0
    );
  } finally {
    wasm.dealloc(pointer, binary.length);
  }
}

type ScalableShadow = { blur: number; offsetX: number; offsetY: number; scaleWithFont?: boolean };

export async function scaleGlyphEffects(
  ratio: number,
  stroke: { width: number; scaleWithFont?: boolean },
  shadow: ScalableShadow,
  inner: ScalableShadow
) {
  const flags = (stroke.scaleWithFont ? 1 : 0) | (shadow.scaleWithFont ? 2 : 0) | (inner.scaleWithFont ? 4 : 0);
  const values = [stroke.width, shadow.blur, shadow.offsetX, shadow.offsetY, inner.blur, inner.offsetX, inner.offsetY];
  const wasm = await getWasm();
  const pointer = wasm.alloc(56);
  try {
    const data = new DataView(wasm.memory.buffer, pointer, 56);
    values.forEach((value, index) => data.setFloat64(index * 8, value, true));
    if (wasm.scale_effects_packed(pointer, 56, ratio, flags) !== 0)
      throw new RangeError('Invalid glyph effect dimensions');
    const readShadow = (at: number) => ({
      blur: data.getFloat64(at, true),
      offsetX: data.getFloat64(at + 8, true),
      offsetY: data.getFloat64(at + 16, true)
    });
    return { width: data.getFloat64(0, true), shadow: readShadow(8), innerShadow: readShadow(32) };
  } finally {
    wasm.dealloc(pointer, 56);
  }
}

/** Read the full retained rectangle without copying its pixels back to JS. */
export async function getTextGlyphBounds(binary: Uint8Array, left: number, top: number) {
  if (![left, top].every((v) => Number.isInteger(v) && v >= -2147483648 && v <= 2147483647))
    throw new RangeError('Invalid basic glyph trim');
  const wasm = await getWasm();
  const input = wasm.alloc(binary.length);
  const output = wasm.alloc(16);
  try {
    new Uint8Array(wasm.memory.buffer, input, binary.length).set(binary);
    if (wasm.text_glyph_bounds(input, binary.length, left, top, output, 16) !== 0)
      throw new RangeError('Invalid retained glyph bounds');
    const data = new DataView(wasm.memory.buffer, output, 16);
    return {
      trimOffsetLeft: data.getInt32(0, true),
      trimOffsetTop: data.getInt32(4, true),
      width: data.getUint32(8, true),
      height: data.getUint32(12, true)
    };
  } finally {
    wasm.dealloc(output, 16);
    wasm.dealloc(input, binary.length);
  }
}

/** Reads the baked pixels needed to draw one glyph while leaving its other sections opaque. */
export async function getBakedGlyphPreview(
  binary: Uint8Array,
  level = 0
): Promise<{ xOffset: number; yOffset: number; pixels: PackedGlyphPixels }> {
  if (!Number.isInteger(level) || level < 0 || level > 0xffff) throw new RangeError('Invalid glyph level');
  const wasm = await getWasm();
  const inputPointer = wasm.alloc(binary.length);
  const resultPointer = wasm.alloc(8);
  let outputPointer = 0;
  let outputLength = 0;
  try {
    new Uint8Array(wasm.memory.buffer).set(binary, inputPointer);
    if (wasm.extract_baked_glyph_packed(inputPointer, binary.length, level, resultPointer, 8) !== 0)
      throw new RangeError('Glyph has no baked preview at the requested level');
    const result = new DataView(wasm.memory.buffer);
    outputPointer = result.getUint32(resultPointer, true);
    outputLength = result.getUint32(resultPointer + 4, true);
    if (outputLength < 8 || outputPointer + outputLength > wasm.memory.buffer.byteLength)
      throw new Error('Invalid baked glyph result');
    const output = new Uint8Array(wasm.memory.buffer, outputPointer, outputLength).slice();
    const view = new DataView(output.buffer);
    const pixels = output.subarray(4);
    unpackGlyphPixels(pixels);
    return { xOffset: view.getInt16(0, true), yOffset: view.getInt16(2, true), pixels };
  } finally {
    if (outputPointer) wasm.dealloc(outputPointer, outputLength);
    wasm.dealloc(resultPointer, 8);
    wasm.dealloc(inputPointer, binary.length);
  }
}

/** Reads an untinted outline, shadow, pattern, or inner-shadow layer from an opaque MGLY. */
export async function getCompositeGlyphLayer(
  binary: Uint8Array,
  level: number,
  kind: 'outline' | 'shadow' | 'pattern' | 'innerShadow'
): Promise<PackedGlyphPixels> {
  if (!Number.isInteger(level) || level < 0 || level > 0xffff) throw new RangeError('Invalid glyph level');
  if (kind !== 'outline' && kind !== 'shadow' && kind !== 'pattern' && kind !== 'innerShadow')
    throw new RangeError('Invalid composite effect layer kind');
  const wasm = await getWasm();
  const inputPointer = wasm.alloc(binary.length);
  const resultPointer = wasm.alloc(8);
  let outputPointer = 0;
  let outputLength = 0;
  try {
    new Uint8Array(wasm.memory.buffer).set(binary, inputPointer);
    const sectionKind = kind === 'outline' ? 2 : kind === 'shadow' ? 4 : kind === 'pattern' ? 12 : 13;
    if (wasm.extract_composite_layer_packed(inputPointer, binary.length, level, sectionKind, resultPointer, 8) !== 0)
      throw new RangeError('Glyph has no requested composite effect layer');
    const result = new DataView(wasm.memory.buffer);
    outputPointer = result.getUint32(resultPointer, true);
    outputLength = result.getUint32(resultPointer + 4, true);
    if (outputLength < 4 || outputPointer + outputLength > wasm.memory.buffer.byteLength)
      throw new Error('Invalid composite effect layer result');
    const output = new Uint8Array(wasm.memory.buffer, outputPointer, outputLength).slice();
    unpackGlyphPixels(output);
    return output;
  } finally {
    if (outputPointer) wasm.dealloc(outputPointer, outputLength);
    wasm.dealloc(resultPointer, 8);
    wasm.dealloc(inputPointer, binary.length);
  }
}

async function getCompositeGlyphEffectDescriptor(
  binary: Uint8Array,
  level: number,
  kind: 'outline' | 'shadow' | 'imageOverlay' | 'pattern' | 'innerShadow'
): Promise<{
  xOffset: number;
  yOffset: number;
  tint: number;
  blend: 'source-over';
  intrinsicColor?: boolean;
  pixels: PackedGlyphPixels;
}> {
  if (!Number.isInteger(level) || level < 0 || level > 0xffff) throw new RangeError('Invalid glyph level');
  const wasm = await getWasm();
  const inputPointer = wasm.alloc(binary.length);
  const resultPointer = wasm.alloc(8);
  let outputPointer = 0;
  let outputLength = 0;
  try {
    new Uint8Array(wasm.memory.buffer).set(binary, inputPointer);
    if (
      wasm.extract_composite_effect_descriptor_packed(
        inputPointer,
        binary.length,
        level,
        kind === 'outline' ? 2 : kind === 'shadow' ? 4 : kind === 'imageOverlay' ? 7 : kind === 'pattern' ? 12 : 13,
        resultPointer,
        8
      ) !== 0
    )
      throw new RangeError('Glyph has no requested composite effect');
    const result = new DataView(wasm.memory.buffer);
    outputPointer = result.getUint32(resultPointer, true);
    outputLength = result.getUint32(resultPointer + 4, true);
    if (outputLength < 20 || outputPointer + outputLength > wasm.memory.buffer.byteLength)
      throw new Error('Invalid composite effect descriptor');
    const output = new Uint8Array(wasm.memory.buffer, outputPointer, outputLength).slice();
    const view = new DataView(output.buffer);
    const xOffset = view.getFloat32(0, true);
    const yOffset = view.getFloat32(4, true);
    const tint = view.getUint32(8, false);
    const mode = view.getUint32(12, true);
    if (
      !Number.isFinite(xOffset) ||
      !Number.isFinite(yOffset) ||
      (kind === 'outline' ? mode > 1 || (mode === 1 && tint !== 0) : mode !== (kind === 'pattern' || kind === 'imageOverlay' ? 1 : 0))
    )
      throw new Error('Invalid composite effect draw metadata');
    const pixels = output.subarray(16);
    unpackGlyphPixels(pixels);
    return { xOffset, yOffset, tint, blend: 'source-over', intrinsicColor: mode === 1, pixels };
  } finally {
    if (outputPointer) wasm.dealloc(outputPointer, outputLength);
    wasm.dealloc(resultPointer, 8);
    wasm.dealloc(inputPointer, binary.length);
  }
}

/** Reads an outline mask and its Rust-owned relative placement, tint, and blend mode. */
export function getCompositeGlyphOutlineDescriptor(binary: Uint8Array, level: number) {
  return getCompositeGlyphEffectDescriptor(binary, level, 'outline');
}

/** Reads intrinsically colored pattern pixels and placement from an opaque MGLY. */
export function getCompositeGlyphPatternDescriptor(binary: Uint8Array, level: number) {
  return getCompositeGlyphEffectDescriptor(binary, level, 'pattern');
}

/** Reads the colored image gradient overlay reconstructed from retained MGLY masks. */
export function getCompositeGlyphImageOverlayDescriptor(binary: Uint8Array, level: number) {
  return getCompositeGlyphEffectDescriptor(binary, level, 'imageOverlay');
}

/** Reads a shadow mask and its Rust-owned relative placement, tint, and blend mode. */
export function getCompositeGlyphShadowDescriptor(binary: Uint8Array, level: number) {
  return getCompositeGlyphEffectDescriptor(binary, level, 'shadow');
}

/** Reads a generated inner-shadow mask, tint, and placement from an opaque MGLY. */
export function getCompositeGlyphInnerShadowDescriptor(binary: Uint8Array, level: number) {
  return getCompositeGlyphEffectDescriptor(binary, level, 'innerShadow');
}

/** Rasterizes an encoded GPTH path into a packed white fill and outline mask. */
export async function rasterizeTextOutline(request: Uint8Array): Promise<PackedGlyphPixels> {
  const wasm = await getWasm();
  const inputPointer = wasm.alloc(request.length);
  const resultPointer = wasm.alloc(8);
  let outputPointer = 0;
  let outputLength = 0;
  try {
    new Uint8Array(wasm.memory.buffer).set(request, inputPointer);
    if (wasm.rasterize_text_outline_packed(inputPointer, request.length, resultPointer, 8) !== 0)
      throw new RangeError('Invalid text outline request');
    const result = new DataView(wasm.memory.buffer);
    outputPointer = result.getUint32(resultPointer, true);
    outputLength = result.getUint32(resultPointer + 4, true);
    if (outputLength < 4 || outputPointer + outputLength > wasm.memory.buffer.byteLength)
      throw new Error('Invalid text outline result');
    const output = new Uint8Array(wasm.memory.buffer, outputPointer, outputLength).slice();
    unpackGlyphPixels(output);
    return output;
  } finally {
    if (outputPointer) wasm.dealloc(outputPointer, outputLength);
    wasm.dealloc(resultPointer, 8);
    wasm.dealloc(inputPointer, request.length);
  }
}

/** Rasterizes a GPTH v2 path and returns its cropped mask and local path origin. */
export async function rasterizeTextOutlineAuto(
  request: Uint8Array
): Promise<{ pixels: PackedGlyphPixels; trimOffsetLeft: number; trimOffsetTop: number }> {
  const wasm = await getWasm();
  const inputPointer = wasm.alloc(request.length);
  const resultPointer = wasm.alloc(8);
  let outputPointer = 0;
  let outputLength = 0;
  try {
    new Uint8Array(wasm.memory.buffer).set(request, inputPointer);
    if (wasm.rasterize_text_outline_auto_packed(inputPointer, request.length, resultPointer, 8) !== 0)
      throw new RangeError('Invalid auto text outline request');
    const result = new DataView(wasm.memory.buffer);
    outputPointer = result.getUint32(resultPointer, true);
    outputLength = result.getUint32(resultPointer + 4, true);
    if (outputLength < 12 || outputPointer + outputLength > wasm.memory.buffer.byteLength)
      throw new Error('Invalid auto text outline result');
    const output = new Uint8Array(wasm.memory.buffer, outputPointer, outputLength).slice();
    const view = new DataView(output.buffer);
    const pixels = output.subarray(8);
    unpackGlyphPixels(pixels);
    return { pixels, trimOffsetLeft: view.getInt32(0, true), trimOffsetTop: view.getInt32(4, true) };
  } finally {
    if (outputPointer) wasm.dealloc(outputPointer, outputLength);
    wasm.dealloc(resultPointer, 8);
    wasm.dealloc(inputPointer, request.length);
  }
}

/** Reads one generated composite gradient stop mask from an opaque MGLY. */
export async function getCompositeGlyphGradientLayer(
  binary: Uint8Array,
  level: number,
  index: number
): Promise<PackedGlyphPixels> {
  if (
    !Number.isInteger(level) ||
    level < 0 ||
    level > 0xffff ||
    !Number.isInteger(index) ||
    index < 0 ||
    index > 0xffff
  )
    throw new RangeError('Invalid composite gradient layer index');
  const wasm = await getWasm();
  const inputPointer = wasm.alloc(binary.length);
  const resultPointer = wasm.alloc(8);
  let outputPointer = 0;
  let outputLength = 0;
  try {
    new Uint8Array(wasm.memory.buffer).set(binary, inputPointer);
    if (wasm.extract_composite_gradient_layer_packed(inputPointer, binary.length, level, index, resultPointer, 8) !== 0)
      throw new RangeError('Glyph has no requested composite gradient layer');
    const result = new DataView(wasm.memory.buffer);
    outputPointer = result.getUint32(resultPointer, true);
    outputLength = result.getUint32(resultPointer + 4, true);
    if (outputLength < 4 || outputPointer + outputLength > wasm.memory.buffer.byteLength)
      throw new Error('Invalid composite gradient layer result');
    const output = new Uint8Array(wasm.memory.buffer, outputPointer, outputLength).slice();
    unpackGlyphPixels(output);
    return output;
  } finally {
    if (outputPointer) wasm.dealloc(outputPointer, outputLength);
    wasm.dealloc(resultPointer, 8);
    wasm.dealloc(inputPointer, binary.length);
  }
}

export interface CompositeGlyphFillLayer {
  kind: 'gradient' | 'imageOverlay' | 'pattern';
  index: number;
  tint: number;
  xOffset: number;
  yOffset: number;
  blend: 'source-over';
  intrinsicColor: boolean;
  pixels: PackedGlyphPixels;
}

async function readCompositeGlyphFillLayers(
  binary: Uint8Array,
  level: number,
  tagged: boolean
): Promise<CompositeGlyphFillLayer[]> {
  if (!Number.isInteger(level) || level < 0 || level > 0xffff) throw new RangeError('Invalid glyph level');
  const wasm = await getWasm();
  const inputPointer = wasm.alloc(binary.length);
  const resultPointer = wasm.alloc(8);
  let outputPointer = 0;
  let outputLength = 0;
  try {
    new Uint8Array(wasm.memory.buffer).set(binary, inputPointer);
    const extract = tagged ? wasm.extract_composite_fill_layers_packed : wasm.extract_composite_gradient_layers_packed;
    if (extract(inputPointer, binary.length, level, resultPointer, 8) !== 0)
      throw new RangeError('Glyph has no requested composite fill');
    const result = new DataView(wasm.memory.buffer);
    outputPointer = result.getUint32(resultPointer, true);
    outputLength = result.getUint32(resultPointer + 4, true);
    if (outputLength < 4 || outputPointer + outputLength > wasm.memory.buffer.byteLength)
      throw new Error('Invalid composite gradient layers result');
    const output = new Uint8Array(wasm.memory.buffer, outputPointer, outputLength).slice();
    const view = new DataView(output.buffer);
    const count = view.getUint16(0, true);
    if (count < 1 || count > MAX_GRADIENT_STOPS || view.getUint16(2, true) !== 0) throw new Error('Invalid composite fill draw order');
    const layers: CompositeGlyphFillLayer[] = [];
    const seen = new Set<number>();
    let offset = 4;
    for (let position = 0; position < count; position++) {
      if (offset + 24 > output.length) throw new Error('Truncated composite fill draw order');
      const index = view.getUint16(offset, true);
      const sectionKind = view.getUint16(offset + 2, true);
      const tint = view.getUint32(offset + 4, false);
      const xOffset = view.getFloat32(offset + 8, true);
      const yOffset = view.getFloat32(offset + 12, true);
      const mode = view.getUint32(offset + 16, true);
      const length = view.getUint32(offset + 20, true);
      offset += 24;
      if (
        index >= count ||
        seen.has(index) ||
        (tagged ? sectionKind !== 5 && sectionKind !== 7 && sectionKind !== 12 : sectionKind !== 0) ||
        !Number.isFinite(xOffset) ||
        !Number.isFinite(yOffset) ||
        (mode !== 0 && mode !== 1) ||
        (mode === 1 && (count !== 1 || tint !== 0)) ||
        (tagged && ((sectionKind === 5 && mode !== 0) || (sectionKind !== 5 && mode !== 1))) ||
        length < 4 ||
        offset + length > output.length
      )
        throw new Error('Invalid composite fill draw record');
      seen.add(index);
      const pixels = output.subarray(offset, offset + length);
      unpackGlyphPixels(pixels);
      const kind = tagged
        ? sectionKind === 12
          ? 'pattern'
          : sectionKind === 7
            ? 'imageOverlay'
            : 'gradient'
        : mode === 1
          ? 'imageOverlay'
          : 'gradient';
      if (layers.length > 0 && kind !== layers[0].kind) throw new Error('Mixed composite fill kinds');
      layers.push({ kind, index, tint, xOffset, yOffset, blend: 'source-over', intrinsicColor: mode === 1, pixels });
      offset += length;
    }
    if (offset !== output.length) throw new Error('Trailing composite fill draw bytes');
    return layers;
  } finally {
    if (outputPointer) wasm.dealloc(outputPointer, outputLength);
    wasm.dealloc(resultPointer, 8);
    wasm.dealloc(inputPointer, binary.length);
  }
}

/** Reads ordered tinted masks or one colored image overlay from a retained MGLY gradient. */
export async function getCompositeGlyphGradientLayers(
  binary: Uint8Array,
  level: number
): Promise<Array<Omit<CompositeGlyphFillLayer, 'kind'>>> {
  return (await readCompositeGlyphFillLayers(binary, level, false)).map(
    ({ index, tint, xOffset, yOffset, blend, intrinsicColor, pixels }) => ({
      index,
      tint,
      xOffset,
      yOffset,
      blend,
      intrinsicColor,
      pixels
    })
  );
}

/** Reads a checked ordered fill list tagged as gradient, image overlay, or pattern. */
export function getCompositeGlyphFillLayers(binary: Uint8Array, level: number): Promise<CompositeGlyphFillLayer[]> {
  return readCompositeGlyphFillLayers(binary, level, true);
}

export interface CompositeGlyphDrawLayer {
  kind: 'outlineShadow' | 'shadow' | 'outline' | 'basic' | 'gradient' | 'imageOverlay' | 'pattern' | 'innerShadow';
  index: number;
  tint: number;
  xOffset: number;
  yOffset: number;
  intrinsicColor: boolean;
  pixels: PackedGlyphPixels;
}

/** Reads all retained layers in Rust bake order from one opaque glyph level. */
export async function getCompositeGlyphDrawLayers(
  binary: Uint8Array,
  level: number
): Promise<CompositeGlyphDrawLayer[]> {
  if (!Number.isInteger(level) || level < 0 || level > 0xffff) throw new RangeError('Invalid glyph level');
  const wasm = await getWasm();
  const inputPointer = wasm.alloc(binary.length);
  const resultPointer = wasm.alloc(8);
  let outputPointer = 0;
  let outputLength = 0;
  try {
    new Uint8Array(wasm.memory.buffer).set(binary, inputPointer);
    if (wasm.extract_composite_draw_layers_packed(inputPointer, binary.length, level, resultPointer, 8) !== 0)
      throw new RangeError('Glyph has no composite draw layers');
    const result = new DataView(wasm.memory.buffer);
    outputPointer = result.getUint32(resultPointer, true);
    outputLength = result.getUint32(resultPointer + 4, true);
    if (outputLength < 4 || outputPointer + outputLength > wasm.memory.buffer.byteLength)
      throw new Error('Invalid composite draw layer result');
    const output = new Uint8Array(wasm.memory.buffer, outputPointer, outputLength).slice();
    const view = new DataView(output.buffer);
    const count = view.getUint16(0, true);
    const maskMode = view.getUint16(2, true);
    if (count < 1 || count > MAX_GRADIENT_STOPS + 5 || maskMode > 1) throw new Error('Invalid composite draw layer count');
    const kinds = new Map<number, CompositeGlyphDrawLayer['kind']>([
      [9, 'outlineShadow'],
      [4, 'shadow'],
      [2, 'outline'],
      [1, 'basic'],
      [5, 'gradient'],
      [7, 'imageOverlay'],
      [12, 'pattern'],
      [13, 'innerShadow']
    ]);
    const ranks = new Map<number, number>([
      [9, 0],
      [4, 1],
      [2, 2],
      [1, 3],
      [5, 4],
      [7, 4],
      [12, 4],
      [13, 5]
    ]);
    const layers: CompositeGlyphDrawLayer[] = [];
    let offset = 4;
    let lastRank = -1;
    let basicCount = 0;
    const fillIndices = new Set<number>();
    const seenKinds = new Set<number>();
    let fillKind = 0;
    for (let position = 0; position < count; position++) {
      if (offset + 24 > output.length) throw new Error('Truncated composite draw layer');
      const index = view.getUint16(offset, true);
      const sectionKind = view.getUint16(offset + 2, true);
      const kind = kinds.get(sectionKind);
      const rank = ranks.get(sectionKind);
      const tint = view.getUint32(offset + 4, false);
      const xOffset = view.getFloat32(offset + 8, true);
      const yOffset = view.getFloat32(offset + 12, true);
      const mode = view.getUint32(offset + 16, true);
      const length = view.getUint32(offset + 20, true);
      offset += 24;
      if (
        !kind ||
        rank === undefined ||
        rank < lastRank ||
        !Number.isFinite(xOffset) ||
        !Number.isFinite(yOffset) ||
        (sectionKind === 2 ? mode > 1 : mode !== (sectionKind === 1 || sectionKind === 7 || sectionKind === 12 ? 1 : 0)) ||
        (sectionKind !== 5 && index !== 0) ||
        (sectionKind === 5 && fillIndices.has(index)) ||
        (sectionKind !== 5 && seenKinds.has(sectionKind)) ||
        (rank === 4 && fillKind !== 0 && fillKind !== sectionKind) ||
        (sectionKind === 1 && (basicCount > 0 || tint !== 0 || xOffset !== 0 || yOffset !== 0)) ||
        (mode === 1 && tint !== 0) ||
        length < 4 ||
        offset + length > output.length
      )
        throw new Error('Invalid composite draw layer record');
      lastRank = rank;
      if (sectionKind === 1) basicCount++;
      if (sectionKind === 5) fillIndices.add(index);
      else seenKinds.add(sectionKind);
      if (rank === 4) fillKind = sectionKind;
      const pixels = output.subarray(offset, offset + length);
      unpackGlyphPixels(pixels);
      layers.push({ kind, index, tint, xOffset, yOffset, intrinsicColor: mode === 1, pixels });
      offset += length;
    }
    if (basicCount !== 1 - maskMode || (maskMode === 1 && fillKind !== 5 && fillKind !== 12) || offset !== output.length)
      throw new Error('Invalid composite draw layer list');
    return layers;
  } finally {
    if (outputPointer) wasm.dealloc(outputPointer, outputLength);
    wasm.dealloc(resultPointer, 8);
    wasm.dealloc(inputPointer, binary.length);
  }
}

export interface GlyphPreviewDrawCommand {
  kind: 'basic' | 'outline' | 'shadow';
  x: number;
  y: number;
  color: Uint8Array;
  pixels: PackedGlyphPixels;
}

/** Returns ordered canvas draw commands without exposing glyph section offsets. */
export async function getGlyphPreviewDrawList(binary: Uint8Array): Promise<GlyphPreviewDrawCommand[]> {
  const wasm = await getWasm();
  const inputPointer = wasm.alloc(binary.length);
  const resultPointer = wasm.alloc(8);
  let outputPointer = 0;
  let outputLength = 0;
  try {
    new Uint8Array(wasm.memory.buffer).set(binary, inputPointer);
    if (wasm.extract_preview_draw_list_packed(inputPointer, binary.length, resultPointer, 8) !== 0)
      throw new RangeError('Invalid glyph preview draw list');
    const result = new DataView(wasm.memory.buffer);
    outputPointer = result.getUint32(resultPointer, true);
    outputLength = result.getUint32(resultPointer + 4, true);
    if (outputLength < 12 || outputPointer + outputLength > wasm.memory.buffer.byteLength)
      throw new Error('Invalid glyph preview draw list result');
    const output = new Uint8Array(wasm.memory.buffer, outputPointer, outputLength).slice();
    const view = new DataView(output.buffer);
    if (
      String.fromCharCode(...output.subarray(0, 4)) !== 'GLDR' ||
      view.getUint16(4, true) !== 1 ||
      view.getUint32(8, true) !== outputLength ||
      view.getUint16(6, true) < 1 ||
      view.getUint16(6, true) > 3
    )
      throw new Error('Invalid glyph preview draw list header');
    const commands: GlyphPreviewDrawCommand[] = [];
    let offset = 12;
    for (let index = 0; index < view.getUint16(6, true); index++) {
      if (offset + 20 > outputLength) throw new Error('Truncated glyph preview draw command');
      const kind = view.getUint16(offset, true);
      const length = view.getUint32(offset + 16, true);
      if (
        (kind !== 1 && kind !== 2 && kind !== 3) ||
        view.getUint16(offset + 2, true) !== 0 ||
        offset + 20 + length > outputLength
      )
        throw new Error('Invalid glyph preview draw command');
      const pixels = output.subarray(offset + 20, offset + 20 + length);
      unpackGlyphPixels(pixels);
      commands.push({
        kind: kind === 1 ? 'basic' : kind === 2 ? 'outline' : 'shadow',
        x: view.getFloat32(offset + 4, true),
        y: view.getFloat32(offset + 8, true),
        color: output.subarray(offset + 12, offset + 16),
        pixels
      });
      offset += 20 + length;
    }
    if (offset !== outputLength) throw new Error('Trailing glyph preview draw bytes');
    return commands;
  } finally {
    if (outputPointer) wasm.dealloc(outputPointer, outputLength);
    wasm.dealloc(resultPointer, 8);
    wasm.dealloc(inputPointer, binary.length);
  }
}

export type AppliedGlyphChange = { glyphId: number; binary: Uint8Array } | { glyphId: number; binary: null };

/** Applies an outline setting to one opaque glyph through the versioned change batch. */
export async function setGlyphOutline(
  binary: Uint8Array,
  glyphId: number,
  outline: { width: number; color: Uint8Array }
): Promise<Uint8Array> {
  if (
    !Number.isInteger(glyphId) ||
    glyphId < 0 ||
    glyphId > 0x10ffff ||
    (glyphId >= 0xd800 && glyphId <= 0xdfff) ||
    !Number.isFinite(outline.width) ||
    outline.width < 0 ||
    outline.width > 1024 ||
    outline.color.length !== 4
  )
    throw new RangeError('Invalid glyph outline');
  const batch = new Uint8Array(36);
  const view = new DataView(batch.buffer);
  batch.set([77, 67, 72, 71]); // MCHG
  view.setUint16(4, 1, true);
  view.setUint16(6, 1, true);
  view.setUint32(8, batch.length, true);
  view.setUint32(16, glyphId, true);
  view.setUint16(20, 4, true); // SET_OUTLINE
  view.setUint32(24, 8, true);
  view.setFloat32(28, outline.width, true);
  batch.set(outline.color, 32);
  const changed = await applyGlyphChanges([binary], batch);
  if (changed.length !== 1 || changed[0].glyphId !== glyphId || !changed[0].binary)
    throw new Error('Incomplete glyph outline result');
  return changed[0].binary;
}

/** Applies a shadow setting to one opaque glyph through the versioned change batch. */
export async function setGlyphShadow(
  binary: Uint8Array,
  glyphId: number,
  shadow: { blur: number; offsetX: number; offsetY: number; color: Uint8Array }
): Promise<Uint8Array> {
  if (
    !Number.isInteger(glyphId) ||
    glyphId < 0 ||
    glyphId > 0x10ffff ||
    (glyphId >= 0xd800 && glyphId <= 0xdfff) ||
    !Number.isFinite(shadow.blur) ||
    shadow.blur < 0 ||
    shadow.blur > 1024 ||
    !Number.isFinite(shadow.offsetX) ||
    Math.abs(shadow.offsetX) > 2048 ||
    !Number.isFinite(shadow.offsetY) ||
    Math.abs(shadow.offsetY) > 2048 ||
    shadow.color.length !== 4
  )
    throw new RangeError('Invalid glyph shadow');
  const batch = new Uint8Array(48);
  const view = new DataView(batch.buffer);
  batch.set([77, 67, 72, 71]); // MCHG
  view.setUint16(4, 1, true);
  view.setUint16(6, 1, true);
  view.setUint32(8, batch.length, true);
  view.setUint32(16, glyphId, true);
  view.setUint16(20, 5, true); // SET_SHADOW
  view.setUint32(24, 20, true);
  view.setFloat32(28, shadow.blur, true);
  view.setFloat32(32, shadow.offsetX, true);
  view.setFloat32(36, shadow.offsetY, true);
  batch.set(shadow.color, 40);
  view.setUint32(44, 1, true);
  const changed = await applyGlyphChanges([binary], batch);
  if (changed.length !== 1 || changed[0].glyphId !== glyphId || !changed[0].binary)
    throw new Error('Incomplete glyph shadow result');
  return changed[0].binary;
}

/** Stores an inner shadow in MGLY and rebuilds its baked preview in Rust. */
export async function setGlyphInnerShadow(
  binary: Uint8Array,
  glyphId: number,
  shadow: { blur: number; offsetX: number; offsetY: number; color: Uint8Array; composed?: boolean } | null
): Promise<Uint8Array> {
  if (
    !Number.isInteger(glyphId) ||
    glyphId < 0 ||
    glyphId > 0x10ffff ||
    (glyphId >= 0xd800 && glyphId <= 0xdfff) ||
    (shadow &&
      (!Number.isFinite(shadow.blur) ||
        shadow.blur < 0 ||
        shadow.blur > 1024 ||
        !Number.isFinite(shadow.offsetX) ||
        Math.abs(shadow.offsetX) > 2048 ||
        !Number.isFinite(shadow.offsetY) ||
        Math.abs(shadow.offsetY) > 2048 ||
        shadow.color.length !== 4))
  )
    throw new RangeError('Invalid glyph inner shadow');
  const batch = new Uint8Array(48);
  const view = new DataView(batch.buffer);
  batch.set([77, 67, 72, 71]); // MCHG
  view.setUint16(4, 1, true);
  view.setUint16(6, 1, true);
  view.setUint32(8, batch.length, true);
  view.setUint32(16, glyphId, true);
  view.setUint16(20, 12, true); // SET_INNER_SHADOW
  view.setUint32(24, 20, true);
  if (shadow) {
    view.setFloat32(28, shadow.blur, true);
    view.setFloat32(32, shadow.offsetX, true);
    view.setFloat32(36, shadow.offsetY, true);
    batch.set(shadow.color, 40);
    view.setUint32(44, shadow.composed ? 2 : 1, true);
  }
  const changed = await applyGlyphChanges([binary], batch);
  if (changed.length !== 1 || changed[0].glyphId !== glyphId || !changed[0].binary)
    throw new Error('Incomplete glyph inner shadow result');
  return changed[0].binary;
}

/** Stores decoded pattern pixels in MGLY and bakes them over the basic mask. */
export async function setGlyphPatternFill(
  binary: Uint8Array,
  glyphId: number,
  pattern: { scale: number; repetition: number; raster: Uint8Array; imageOverlay?: boolean } | null
): Promise<Uint8Array> {
  if (
    !Number.isInteger(glyphId) ||
    glyphId < 0 ||
    glyphId > 0x10ffff ||
    (glyphId >= 0xd800 && glyphId <= 0xdfff) ||
    (pattern &&
      (!Number.isFinite(pattern.scale) ||
        pattern.scale <= 0 ||
        pattern.scale > 4096 ||
        !Number.isInteger(pattern.repetition) ||
        pattern.repetition < 0 ||
        pattern.repetition > 3))
  )
    throw new RangeError('Invalid glyph pattern fill');
  const payloadLength = pattern ? 12 + pattern.raster.length : 4;
  const batch = new Uint8Array(28 + payloadLength);
  const view = new DataView(batch.buffer);
  batch.set([77, 67, 72, 71]); // MCHG
  view.setUint16(4, 1, true);
  view.setUint16(6, 1, true);
  view.setUint32(8, batch.length, true);
  view.setUint32(16, glyphId, true);
  view.setUint16(20, 13, true); // SET_PATTERN_FILL
  view.setUint32(24, payloadLength, true);
  if (pattern) {
    view.setUint32(28, 1, true);
    view.setFloat32(32, pattern.scale, true);
    view.setUint32(36, pattern.repetition | (pattern.imageOverlay ? 0x100 : 0), true);
    batch.set(pattern.raster, 40);
  }
  const changed = await applyGlyphChanges([binary], batch);
  if (changed.length !== 1 || changed[0].glyphId !== glyphId || !changed[0].binary)
    throw new Error('Incomplete glyph pattern result');
  return changed[0].binary;
}

/** Sets a solid image outline and a base-image shadow in one glyph change. */
export async function setImageGlyphOutlineShadow(
  binary: Uint8Array,
  glyphId: number,
  outline: { width: number; color: Uint8Array },
  shadow: { blur: number; offsetX: number; offsetY: number; color: Uint8Array }
): Promise<Uint8Array> {
  if (
    !Number.isInteger(glyphId) ||
    glyphId < 0 ||
    glyphId > 0x10ffff ||
    (glyphId >= 0xd800 && glyphId <= 0xdfff) ||
    !Number.isFinite(outline.width) ||
    outline.width <= 0 ||
    outline.width > 1024 ||
    outline.color.length !== 4 ||
    !Number.isFinite(shadow.blur) ||
    shadow.blur < 0 ||
    shadow.blur > 1024 ||
    !Number.isFinite(shadow.offsetX) ||
    Math.abs(shadow.offsetX) > 2048 ||
    !Number.isFinite(shadow.offsetY) ||
    Math.abs(shadow.offsetY) > 2048 ||
    shadow.color.length !== 4
  )
    throw new RangeError('Invalid combined image glyph effects');
  const batch = new Uint8Array(52);
  const view = new DataView(batch.buffer);
  batch.set([77, 67, 72, 71]); // MCHG
  view.setUint16(4, 1, true);
  view.setUint16(6, 1, true);
  view.setUint32(8, batch.length, true);
  view.setUint32(16, glyphId, true);
  view.setUint16(20, 7, true); // SET_IMAGE_OUTLINE_SHADOW
  view.setUint32(24, 24, true);
  view.setFloat32(28, outline.width, true);
  batch.set(outline.color, 32);
  view.setFloat32(36, shadow.blur, true);
  view.setFloat32(40, shadow.offsetX, true);
  view.setFloat32(44, shadow.offsetY, true);
  batch.set(shadow.color, 48);
  const changed = await applyGlyphChanges([binary], batch);
  if (changed.length !== 1 || changed[0].glyphId !== glyphId || !changed[0].binary)
    throw new Error('Incomplete combined image glyph result');
  return changed[0].binary;
}

/** Bakes a single image-gradient overlay while retaining its stop masks. */
export async function setImageGlyphGradient(
  binary: Uint8Array,
  glyphId: number,
  gradient: { kind: 0 | 1; angle: number; stops: Array<{ offset: number; color: Uint8Array }> }
): Promise<Uint8Array> {
  if (
    !Number.isInteger(glyphId) ||
    glyphId < 0 ||
    glyphId > 0x10ffff ||
    (glyphId >= 0xd800 && glyphId <= 0xdfff) ||
    !Number.isFinite(gradient.angle) ||
    ![0, 1].includes(gradient.kind) ||
    gradient.stops.length < 1 ||
    gradient.stops.length > MAX_GRADIENT_STOPS ||
    gradient.stops.some(
      (stop, index) =>
        !Number.isFinite(stop.offset) ||
        stop.offset < 0 ||
        stop.offset > 1 ||
        (index > 0 && stop.offset <= gradient.stops[index - 1].offset) ||
        stop.color.length !== 4
    )
  )
    throw new RangeError('Invalid image glyph gradient');
  const payloadLength = 16 + gradient.stops.length * 8;
  const batch = new Uint8Array(28 + payloadLength);
  const view = new DataView(batch.buffer);
  batch.set([77, 67, 72, 71]); // MCHG
  view.setUint16(4, 1, true);
  view.setUint16(6, 1, true);
  view.setUint32(8, batch.length, true);
  view.setUint32(16, glyphId, true);
  view.setUint16(20, 8, true); // SET_IMAGE_GRADIENT_FILL
  view.setUint32(24, payloadLength, true);
  view.setUint32(28, 1, true);
  view.setUint32(32, gradient.kind, true);
  view.setFloat32(36, gradient.angle, true);
  view.setUint16(40, gradient.stops.length, true);
  for (const [index, stop] of gradient.stops.entries()) {
    const offset = 44 + index * 8;
    view.setFloat32(offset, stop.offset, true);
    batch.set(stop.color, offset + 4);
  }
  const changed = await applyGlyphChanges([binary], batch);
  if (changed.length !== 1 || changed[0].glyphId !== glyphId || !changed[0].binary)
    throw new Error('Incomplete image glyph gradient result');
  return changed[0].binary;
}

/** Sets the image outline, base-only shadow, and gradient overlay in one change batch. */
export async function setImageGlyphOutlineShadowGradient(
  binary: Uint8Array,
  glyphId: number,
  outline: { width: number; color: Uint8Array },
  shadow: { blur: number; offsetX: number; offsetY: number; color: Uint8Array },
  gradient: { kind: 0 | 1; angle: number; stops: Array<{ offset: number; color: Uint8Array }> }
): Promise<Uint8Array> {
  if (
    !Number.isInteger(glyphId) ||
    glyphId < 0 ||
    glyphId > 0x10ffff ||
    (glyphId >= 0xd800 && glyphId <= 0xdfff) ||
    !Number.isFinite(outline.width) ||
    outline.width <= 0 ||
    outline.width > 1024 ||
    outline.color.length !== 4 ||
    !Number.isFinite(shadow.blur) ||
    shadow.blur < 0 ||
    shadow.blur > 1024 ||
    !Number.isFinite(shadow.offsetX) ||
    Math.abs(shadow.offsetX) > 2048 ||
    !Number.isFinite(shadow.offsetY) ||
    Math.abs(shadow.offsetY) > 2048 ||
    shadow.color.length !== 4 ||
    !Number.isFinite(gradient.angle) ||
    ![0, 1].includes(gradient.kind) ||
    gradient.stops.length < 1 ||
    gradient.stops.length > MAX_GRADIENT_STOPS ||
    gradient.stops.some(
      (stop, index) =>
        !Number.isFinite(stop.offset) ||
        stop.offset < 0 ||
        stop.offset > 1 ||
        (index > 0 && stop.offset <= gradient.stops[index - 1].offset) ||
        stop.color.length !== 4
    )
  )
    throw new RangeError('Invalid combined image glyph effects');
  const payloadLength = 40 + gradient.stops.length * 8;
  const batch = new Uint8Array(28 + payloadLength);
  const view = new DataView(batch.buffer);
  batch.set([77, 67, 72, 71]); // MCHG
  view.setUint16(4, 1, true);
  view.setUint16(6, 1, true);
  view.setUint32(8, batch.length, true);
  view.setUint32(16, glyphId, true);
  view.setUint16(20, 9, true); // SET_IMAGE_OUTLINE_SHADOW_GRADIENT
  view.setUint32(24, payloadLength, true);
  view.setFloat32(28, outline.width, true);
  batch.set(outline.color, 32);
  view.setFloat32(36, shadow.blur, true);
  view.setFloat32(40, shadow.offsetX, true);
  view.setFloat32(44, shadow.offsetY, true);
  batch.set(shadow.color, 48);
  view.setUint32(52, 1, true);
  view.setUint32(56, gradient.kind, true);
  view.setFloat32(60, gradient.angle, true);
  view.setUint16(64, gradient.stops.length, true);
  for (const [index, stop] of gradient.stops.entries()) {
    const offset = 68 + index * 8;
    view.setFloat32(offset, stop.offset, true);
    batch.set(stop.color, offset + 4);
  }
  const changed = await applyGlyphChanges([binary], batch);
  if (changed.length !== 1 || changed[0].glyphId !== glyphId || !changed[0].binary)
    throw new Error('Incomplete combined image glyph result');
  return changed[0].binary;
}

/** Bakes an image gradient with either a solid outline or a base-only shadow. */
export async function setImageGlyphGradientEffects(
  binary: Uint8Array,
  glyphId: number,
  effects: {
    outline?: { width: number; color: Uint8Array };
    shadow?: { blur: number; offsetX: number; offsetY: number; color: Uint8Array };
  },
  gradient: { kind: 0 | 1; angle: number; stops: Array<{ offset: number; color: Uint8Array }> }
): Promise<Uint8Array> {
  const { outline, shadow } = effects;
  if (
    Number(outline !== undefined) + Number(shadow !== undefined) !== 1 ||
    !Number.isInteger(glyphId) ||
    glyphId < 0 ||
    glyphId > 0x10ffff ||
    (glyphId >= 0xd800 && glyphId <= 0xdfff) ||
    (outline !== undefined &&
      (!Number.isFinite(outline.width) || outline.width <= 0 || outline.width > 1024 || outline.color.length !== 4)) ||
    (shadow !== undefined &&
      (!Number.isFinite(shadow.blur) ||
        shadow.blur < 0 ||
        shadow.blur > 1024 ||
        !Number.isFinite(shadow.offsetX) ||
        Math.abs(shadow.offsetX) > 2048 ||
        !Number.isFinite(shadow.offsetY) ||
        Math.abs(shadow.offsetY) > 2048 ||
        shadow.color.length !== 4)) ||
    !Number.isFinite(gradient.angle) ||
    ![0, 1].includes(gradient.kind) ||
    gradient.stops.length < 1 ||
    gradient.stops.length > MAX_GRADIENT_STOPS ||
    gradient.stops.some(
      (stop, index) =>
        !Number.isFinite(stop.offset) ||
        stop.offset < 0 ||
        stop.offset > 1 ||
        (index > 0 && stop.offset <= gradient.stops[index - 1].offset) ||
        stop.color.length !== 4
    )
  )
    throw new RangeError('Invalid image gradient effects');
  const payloadLength = 44 + gradient.stops.length * 8;
  const batch = new Uint8Array(28 + payloadLength);
  const view = new DataView(batch.buffer);
  batch.set([77, 67, 72, 71]); // MCHG
  view.setUint16(4, 1, true);
  view.setUint16(6, 1, true);
  view.setUint32(8, batch.length, true);
  view.setUint32(16, glyphId, true);
  view.setUint16(20, 10, true); // SET_IMAGE_GRADIENT_EFFECTS
  view.setUint32(24, payloadLength, true);
  view.setUint32(28, outline ? 1 : 2, true);
  if (outline) {
    view.setFloat32(32, outline.width, true);
    batch.set(outline.color, 36);
  }
  if (shadow) {
    view.setFloat32(40, shadow.blur, true);
    view.setFloat32(44, shadow.offsetX, true);
    view.setFloat32(48, shadow.offsetY, true);
    batch.set(shadow.color, 52);
  }
  view.setUint32(56, 1, true);
  view.setUint32(60, gradient.kind, true);
  view.setFloat32(64, gradient.angle, true);
  view.setUint16(68, gradient.stops.length, true);
  for (const [index, stop] of gradient.stops.entries()) {
    const offset = 72 + index * 8;
    view.setFloat32(offset, stop.offset, true);
    batch.set(stop.color, offset + 4);
  }
  const changed = await applyGlyphChanges([binary], batch);
  if (changed.length !== 1 || changed[0].glyphId !== glyphId || !changed[0].binary)
    throw new Error('Incomplete image gradient effects result');
  return changed[0].binary;
}

/** Replaces one nonzero image mip raster and bakes its independently scaled effects. */
export async function setMipImageGlyphEffects(
  binary: Uint8Array,
  glyphId: number,
  level: number,
  raster: PackedGlyphPixels,
  effects: {
    outline?: { width: number; color: Uint8Array };
    shadow?: { blur: number; offsetX: number; offsetY: number; color: Uint8Array };
    gradient?: { kind: 0 | 1; angle: number; stops: Array<{ offset: number; color: Uint8Array }> };
    composite?: boolean;
  }
): Promise<Uint8Array> {
  const { width, height } = unpackGlyphPixels(raster);
  const { outline, shadow, gradient, composite = false } = effects;
  if (
    !Number.isInteger(glyphId) ||
    glyphId < 0 ||
    glyphId > 0x10ffff ||
    (glyphId >= 0xd800 && glyphId <= 0xdfff) ||
    !Number.isInteger(level) ||
    level < 1 ||
    level > 0xffff ||
    width > 4096 ||
    height > 4096 ||
    (width === 0) !== (height === 0) ||
    (outline !== undefined &&
      (!Number.isFinite(outline.width) || outline.width <= 0 || outline.width > 1024 || outline.color.length !== 4)) ||
    (shadow !== undefined &&
      (!Number.isFinite(shadow.blur) ||
        shadow.blur < 0 ||
        shadow.blur > 1024 ||
        !Number.isFinite(shadow.offsetX) ||
        Math.abs(shadow.offsetX) > 2048 ||
        !Number.isFinite(shadow.offsetY) ||
        Math.abs(shadow.offsetY) > 2048 ||
        shadow.color.length !== 4)) ||
    (gradient !== undefined &&
      (!Number.isFinite(gradient.angle) ||
        ![0, 1].includes(gradient.kind) ||
        gradient.stops.length < 1 ||
        gradient.stops.length > MAX_GRADIENT_STOPS ||
        gradient.stops.some(
          (stop, index) =>
            !Number.isFinite(stop.offset) ||
            stop.offset < 0 ||
            stop.offset > 1 ||
            (index > 0 && stop.offset <= gradient.stops[index - 1].offset) ||
            stop.color.length !== 4
        )))
  )
    throw new RangeError('Invalid mip image glyph effects');
  const gradientLength = 16 + (gradient?.stops.length ?? 0) * 8;
  const payloadLength = 8 + raster.length + 24 + gradientLength;
  const batch = new Uint8Array(28 + payloadLength);
  const view = new DataView(batch.buffer);
  batch.set([77, 67, 72, 71]); // MCHG
  view.setUint16(4, 1, true);
  view.setUint16(6, 1, true);
  view.setUint32(8, batch.length, true);
  view.setUint32(16, glyphId, true);
  view.setUint16(20, 11, true); // SET_MIP_IMAGE_EFFECTS
  view.setUint32(24, payloadLength, true);
  view.setUint16(28, level, true);
  view.setUint16(
    30,
    Number(outline !== undefined) |
      (Number(shadow !== undefined) << 1) |
      (Number(gradient !== undefined) << 2) |
      (Number(composite) << 3),
    true
  );
  view.setUint32(32, raster.length, true);
  batch.set(raster, 36);
  const fields = 36 + raster.length;
  if (outline) {
    view.setFloat32(fields, outline.width, true);
    batch.set(outline.color, fields + 4);
  }
  if (shadow) {
    view.setFloat32(fields + 8, shadow.blur, true);
    view.setFloat32(fields + 12, shadow.offsetX, true);
    view.setFloat32(fields + 16, shadow.offsetY, true);
    batch.set(shadow.color, fields + 20);
  }
  if (gradient) {
    view.setUint32(fields + 24, 1, true);
    view.setUint32(fields + 28, gradient.kind, true);
    view.setFloat32(fields + 32, gradient.angle, true);
    view.setUint16(fields + 36, gradient.stops.length, true);
    for (const [index, stop] of gradient.stops.entries()) {
      const offset = fields + 40 + index * 8;
      view.setFloat32(offset, stop.offset, true);
      batch.set(stop.color, offset + 4);
    }
  }
  const changed = await applyGlyphChanges([binary], batch);
  if (changed.length !== 1 || changed[0].glyphId !== glyphId || !changed[0].binary)
    throw new Error('Incomplete mip image glyph result');
  return changed[0].binary;
}

/** Applies one MCHG batch to the supplied opaque glyphs. Returns only changed glyphs. */
export async function applyGlyphChanges(
  existingGlyphs: Uint8Array[],
  changeBatch: Uint8Array
): Promise<AppliedGlyphChange[]> {
  if (existingGlyphs.length > 0xffff) throw new RangeError('Too many existing glyphs in one batch');
  const inputLength =
    16 +
    existingGlyphs.length * 4 +
    existingGlyphs.reduce((size, glyph) => size + glyph.length, 0) +
    changeBatch.length;
  if (inputLength > 0xffffffff) throw new RangeError('Glyph change request is too large');
  const input = new Uint8Array(inputLength);
  const header = new DataView(input.buffer);
  input.set([77, 82, 69, 81]); // MREQ
  header.setUint16(4, 1, true);
  header.setUint16(6, existingGlyphs.length, true);
  header.setUint32(8, inputLength, true);
  header.setUint32(12, changeBatch.length, true);
  let offset = 16 + existingGlyphs.length * 4;
  for (const [index, glyph] of existingGlyphs.entries()) {
    header.setUint32(16 + index * 4, glyph.length, true);
    input.set(glyph, offset);
    offset += glyph.length;
  }
  input.set(changeBatch, offset);

  const wasm = await getWasm();
  const inputPointer = wasm.alloc(inputLength);
  const resultPointer = wasm.alloc(8);
  let outputPointer = 0;
  let outputLength = 0;
  try {
    new Uint8Array(wasm.memory.buffer).set(input, inputPointer);
    if (wasm.apply_glyph_changes_packed(inputPointer, inputLength, resultPointer, 8) !== 0)
      throw new RangeError('Invalid glyph change request');
    const result = new DataView(wasm.memory.buffer);
    outputPointer = result.getUint32(resultPointer, true);
    outputLength = result.getUint32(resultPointer + 4, true);
    if (outputLength < 16 || outputPointer + outputLength > wasm.memory.buffer.byteLength)
      throw new Error('Invalid glyph change result');
    return decodeAppliedGlyphChanges(new Uint8Array(wasm.memory.buffer, outputPointer, outputLength));
  } finally {
    if (outputPointer) wasm.dealloc(outputPointer, outputLength);
    wasm.dealloc(resultPointer, 8);
    wasm.dealloc(inputPointer, inputLength);
  }
}

function decodeAppliedGlyphChanges(bytes: Uint8Array): AppliedGlyphChange[] {
  if (bytes.length < 16 || bytes[0] !== 77 || bytes[1] !== 82 || bytes[2] !== 83 || bytes[3] !== 80)
    throw new Error('Invalid glyph change result magic');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint16(6, true);
  const directoryEnd = 16 + count * 12;
  if (
    view.getUint16(4, true) !== 1 ||
    view.getUint32(8, true) !== bytes.length ||
    view.getUint32(12, true) !== 0 ||
    directoryEnd > bytes.length
  )
    throw new Error('Invalid glyph change result header');
  let offset = directoryEnd;
  let previousId = -1;
  const changes: AppliedGlyphChange[] = [];
  for (let index = 0; index < count; index++) {
    const entry = 16 + index * 12;
    const glyphId = view.getUint32(entry, true);
    const status = view.getUint16(entry + 4, true);
    const length = view.getUint32(entry + 8, true);
    if (glyphId <= previousId || view.getUint16(entry + 6, true) !== 0 || offset + length > bytes.length)
      throw new Error('Invalid glyph change result entry');
    if (status === 1 && length > 0) changes.push({ glyphId, binary: bytes.slice(offset, offset + length) });
    else if (status === 2 && length === 0) changes.push({ glyphId, binary: null });
    else throw new Error('Invalid glyph change result status');
    previousId = glyphId;
    offset += length;
  }
  if (offset !== bytes.length) throw new Error('Trailing glyph change result bytes');
  return changes;
}

/** Stamps an upright glyph around a circular offset and returns its outer outline. */
export async function outlineGlyphPixels(source: PackedGlyphPixels, outlineWidth: number): Promise<PackedGlyphPixels> {
  return renderGlyphEffectPixels(source, outlineWidth, 'outline');
}

/** Returns a Gaussian blurred alpha mask with transparent padding. */
export async function blurGlyphPixels(source: PackedGlyphPixels, blur: number): Promise<PackedGlyphPixels> {
  return renderGlyphEffectPixels(source, blur, 'blur');
}

/** Returns a white alpha mask for composite atlas shadow layers. */
export async function blurCompositeMaskPixels(source: PackedGlyphPixels, blur: number): Promise<PackedGlyphPixels> {
  return renderGlyphEffectPixels(source, blur, 'blurComposite');
}

/** Returns an untinted white inner-shadow mask in the original raster bounds. */
export async function innerShadowGlyphPixels(
  packed: PackedGlyphPixels,
  blur: number,
  offsetX: number,
  offsetY: number
): Promise<PackedGlyphPixels> {
  const source = unpackGlyphPixels(packed);
  if (
    source.width < 1 ||
    source.height < 1 ||
    source.width > 4096 ||
    source.height > 4096 ||
    !Number.isFinite(blur) ||
    blur < 0 ||
    blur > 1024 ||
    !Number.isFinite(offsetX) ||
    Math.abs(offsetX) > 2048 ||
    !Number.isFinite(offsetY) ||
    Math.abs(offsetY) > 2048
  )
    throw new RangeError('Invalid inner shadow source or settings');
  const outputLength = source.pixels.length;
  const wasm = await getWasm();
  const inputPointer = wasm.alloc(source.pixels.length);
  const outputPointer = wasm.alloc(outputLength);
  try {
    new Uint8Array(wasm.memory.buffer, inputPointer, source.pixels.length).set(source.pixels);
    const status = wasm.inner_shadow_rgba_packed(
      inputPointer,
      source.pixels.length,
      source.width,
      source.height,
      Math.fround(blur),
      Math.fround(offsetX),
      Math.fround(offsetY),
      outputPointer,
      outputLength
    );
    if (status !== 0) throw new Error(`Inner shadow generation failed (${status})`);
    return packGlyphPixels({
      pixels: new Uint8Array(wasm.memory.buffer, outputPointer, outputLength),
      width: source.width,
      height: source.height
    });
  } finally {
    wasm.dealloc(outputPointer, outputLength);
    wasm.dealloc(inputPointer, source.pixels.length);
  }
}

/** Applies a colored inner shadow over an image glyph's basic RGBA pixels. */
export async function applyInnerShadowGlyphPixels(
  packed: PackedGlyphPixels,
  blur: number,
  offsetX: number,
  offsetY: number,
  color: number
): Promise<PackedGlyphPixels> {
  const source = unpackGlyphPixels(packed);
  if (
    source.width < 1 ||
    source.height < 1 ||
    source.width > 4096 ||
    source.height > 4096 ||
    !Number.isFinite(blur) ||
    blur < 0 ||
    blur > 1024 ||
    !Number.isFinite(offsetX) ||
    Math.abs(offsetX) > 2048 ||
    !Number.isFinite(offsetY) ||
    Math.abs(offsetY) > 2048 ||
    !Number.isInteger(color) ||
    color < 0 ||
    color > 0xffffffff
  )
    throw new RangeError('Invalid colored inner shadow');
  const length = source.pixels.length;
  const wasm = await getWasm();
  const inputPointer = wasm.alloc(length);
  const outputPointer = wasm.alloc(length);
  try {
    new Uint8Array(wasm.memory.buffer, inputPointer, length).set(source.pixels);
    const status = wasm.apply_inner_shadow_rgba_packed(
      inputPointer,
      length,
      source.width,
      source.height,
      Math.fround(blur),
      Math.fround(offsetX),
      Math.fround(offsetY),
      color,
      outputPointer,
      length
    );
    if (status !== 0) throw new Error(`Colored inner shadow generation failed (${status})`);
    return packGlyphPixels({
      pixels: new Uint8Array(wasm.memory.buffer, outputPointer, length),
      width: source.width,
      height: source.height
    });
  } finally {
    wasm.dealloc(outputPointer, length);
    wasm.dealloc(inputPointer, length);
  }
}

/** Samples a decoded pattern into an untinted glyph mask in Rust. */
export async function fillPatternGlyphPixels(
  maskPixels: PackedGlyphPixels,
  patternPixels: PackedGlyphPixels,
  scale: number,
  repetition: string
): Promise<PackedGlyphPixels> {
  const mask = unpackGlyphPixels(maskPixels);
  const pattern = unpackGlyphPixels(patternPixels);
  const modes: Record<string, number> = { repeat: 0, 'repeat-x': 1, 'repeat-y': 2, 'no-repeat': 3 };
  if (
    mask.width < 1 ||
    mask.height < 1 ||
    mask.width > 4096 ||
    mask.height > 4096 ||
    pattern.width < 1 ||
    pattern.height < 1 ||
    pattern.width > 4096 ||
    pattern.height > 4096 ||
    !Number.isFinite(scale) ||
    scale <= 0 ||
    scale > 4096 ||
    !Object.hasOwn(modes, repetition)
  )
    throw new RangeError('Invalid pattern glyph source or settings');
  const wasm = await getWasm();
  const maskPointer = wasm.alloc(mask.pixels.length);
  const patternPointer = wasm.alloc(pattern.pixels.length);
  const outputPointer = wasm.alloc(mask.pixels.length);
  try {
    new Uint8Array(wasm.memory.buffer, maskPointer, mask.pixels.length).set(mask.pixels);
    new Uint8Array(wasm.memory.buffer, patternPointer, pattern.pixels.length).set(pattern.pixels);
    const status = wasm.fill_pattern_rgba_packed(
      maskPointer,
      mask.pixels.length,
      mask.width,
      mask.height,
      patternPointer,
      pattern.pixels.length,
      pattern.width,
      pattern.height,
      Math.fround(scale),
      modes[repetition],
      outputPointer,
      mask.pixels.length
    );
    if (status !== 0) throw new Error(`Pattern glyph generation failed (${status})`);
    return packGlyphPixels({
      pixels: new Uint8Array(wasm.memory.buffer, outputPointer, mask.pixels.length),
      width: mask.width,
      height: mask.height
    });
  } finally {
    wasm.dealloc(outputPointer, mask.pixels.length);
    wasm.dealloc(patternPointer, pattern.pixels.length);
    wasm.dealloc(maskPointer, mask.pixels.length);
  }
}

/** Generates a white alpha mask for one composite gradient stop. */
export async function gradientGlyphPixels(
  source: PackedGlyphPixels,
  kind: number,
  angle: number,
  offsets: number[],
  index: number
): Promise<PackedGlyphPixels> {
  const decoded = unpackGlyphPixels(source);
  if (
    decoded.width < 1 ||
    decoded.height < 1 ||
    decoded.width > 4096 ||
    decoded.height > 4096 ||
    (kind !== 0 && kind !== 1) ||
    !Number.isFinite(angle) ||
    offsets.length < 1 ||
    offsets.length > MAX_GRADIENT_STOPS ||
    !Number.isInteger(index) ||
    index < 0 ||
    index >= offsets.length ||
    offsets.some(
      (offset, position) =>
        !Number.isFinite(offset) || offset < 0 || offset > 1 || (position > 0 && offset < offsets[position - 1])
    )
  )
    throw new RangeError('Invalid composite gradient');
  const stops = new Float32Array(offsets);
  const wasm = await getWasm();
  const inputLength = decoded.pixels.length;
  const offsetsLength = stops.byteLength;
  const inputPointer = wasm.alloc(inputLength);
  const offsetsPointer = wasm.alloc(offsetsLength);
  const outputPointer = wasm.alloc(inputLength);
  try {
    const memory = new Uint8Array(wasm.memory.buffer);
    memory.set(decoded.pixels, inputPointer);
    memory.set(new Uint8Array(stops.buffer), offsetsPointer);
    const status = wasm.gradient_rgba_packed(
      inputPointer,
      inputLength,
      decoded.width,
      decoded.height,
      kind,
      Math.fround(angle),
      offsetsPointer,
      stops.length,
      index,
      outputPointer,
      inputLength
    );
    if (status !== 0) throw new Error(`Composite gradient generation failed (${status})`);
    return packGlyphPixels({
      pixels: new Uint8Array(wasm.memory.buffer, outputPointer, inputLength),
      width: decoded.width,
      height: decoded.height
    });
  } finally {
    wasm.dealloc(outputPointer, inputLength);
    wasm.dealloc(offsetsPointer, offsetsLength);
    wasm.dealloc(inputPointer, inputLength);
  }
}

async function renderGlyphEffectPixels(
  packed: PackedGlyphPixels,
  amount: number,
  effect: 'outline' | 'blur' | 'blurComposite'
): Promise<PackedGlyphPixels> {
  const source = unpackGlyphPixels(packed);
  if (
    !Number.isInteger(source.width) ||
    !Number.isInteger(source.height) ||
    source.width < 1 ||
    source.height < 1 ||
    source.width > 4096 ||
    source.height > 4096 ||
    source.pixels.length !== source.width * source.height * 4 ||
    !Number.isFinite(amount) ||
    amount < 0 ||
    amount > 1024
  )
    throw new RangeError('Invalid glyph effect source or amount');
  const radius = Math.fround(amount);
  const padding = Math.ceil(effect === 'outline' ? radius : Math.fround(radius * 3));
  const width = source.width + padding * 2;
  const height = source.height + padding * 2;
  if (width > 4096 || height > 4096) throw new RangeError('Glyph effect is too large');
  const outputLength = width * height * 4;
  const wasm = await getWasm();
  const inputPointer = wasm.alloc(source.pixels.length);
  const outputPointer = wasm.alloc(outputLength);
  try {
    new Uint8Array(wasm.memory.buffer).set(source.pixels, inputPointer);
    const render =
      effect === 'outline'
        ? wasm.outline_rgba_packed
        : effect === 'blurComposite'
          ? wasm.blur_composite_mask_packed
          : wasm.blur_rgba_packed;
    const status = render(
      inputPointer,
      source.pixels.length,
      source.width,
      source.height,
      radius,
      outputPointer,
      outputLength
    );
    if (status !== 0) throw new Error(`Glyph effect generation failed (${status})`);
    return packGlyphPixels({ pixels: new Uint8Array(wasm.memory.buffer, outputPointer, outputLength), width, height });
  } finally {
    wasm.dealloc(outputPointer, outputLength);
    wasm.dealloc(inputPointer, source.pixels.length);
  }
}

/** Builds one baked atlas directly from opaque glyph binaries at a size level. */
export async function packBakedGlyphs(glyphs: Uint8Array[], level = 0): Promise<BakedGlyphAtlas | null> {
  if (!Number.isInteger(level) || level < 0 || level > 0xffff) throw new RangeError('Invalid glyph level');
  if (glyphs.length > 32768) throw new RangeError('Too many bitmap font glyphs');
  const inputLength = 4 + glyphs.length * 4 + glyphs.reduce((length, glyph) => length + glyph.length, 0);
  if (inputLength > 0xffffffff || glyphs.some((glyph) => glyph.length > 0xffffffff))
    throw new RangeError('Bitmap font glyph data is too large');
  const wasm = await getWasm();
  const inputPointer = wasm.alloc(inputLength);
  const resultPointer = wasm.alloc(12);
  let outputPointer = 0;
  let outputLength = 0;
  try {
    const bytes = new Uint8Array(wasm.memory.buffer);
    const view = new DataView(wasm.memory.buffer);
    view.setUint16(inputPointer, glyphs.length, true);
    view.setUint16(inputPointer + 2, level, true);
    let offset = 4 + glyphs.length * 4;
    glyphs.forEach((glyph, index) => {
      view.setUint32(inputPointer + 4 + index * 4, glyph.length, true);
      bytes.set(glyph, inputPointer + offset);
      offset += glyph.length;
    });
    const status = wasm.pack_baked_glyphs_packed(inputPointer, inputLength, resultPointer, 12);
    if (status === 1) return null;
    if (status !== 0) throw new RangeError('Invalid baked glyph atlas request');
    const result = new DataView(wasm.memory.buffer);
    outputPointer = result.getUint32(resultPointer, true);
    outputLength = result.getUint32(resultPointer + 4, true);
    const side = result.getUint32(resultPointer + 8, true);
    const placementsLength = glyphs.length * 16;
    if (
      side < 1 ||
      side > 4096 ||
      outputLength !== placementsLength + side * side * 4 ||
      outputPointer + outputLength > wasm.memory.buffer.byteLength
    )
      throw new Error('Invalid baked glyph atlas result');
    const placements: BakedGlyphAtlas['placements'] = [];
    for (let index = 0; index < glyphs.length; index++) {
      const entry = outputPointer + index * 16;
      placements.push({
        glyphId: result.getUint32(entry, true),
        x: result.getUint16(entry + 4, true),
        y: result.getUint16(entry + 6, true),
        xOffset: result.getInt16(entry + 8, true),
        yOffset: result.getInt16(entry + 10, true),
        width: result.getUint16(entry + 12, true),
        height: result.getUint16(entry + 14, true)
      });
    }
    const atlas = packGlyphPixels({
      pixels: new Uint8Array(wasm.memory.buffer, outputPointer + placementsLength, side * side * 4),
      width: side,
      height: side
    });
    return { atlas, placements };
  } finally {
    if (outputPointer) wasm.dealloc(outputPointer, outputLength);
    wasm.dealloc(resultPointer, 12);
    wasm.dealloc(inputPointer, inputLength);
  }
}

/** Packs selected size levels from opaque glyph binaries into one atlas. */
export async function packBakedGlyphLevels(
  entries: Array<{
    binary: Uint8Array;
    level: number;
    crop?: { x: number; y: number; width: number; height: number };
    /** Map a single-level preview to this character and the requested atlas level. */
    previewGlyphId?: number;
  }>
): Promise<BakedGlyphLevelAtlas | null> {
  if (
    entries.length > 32768 ||
    entries.some(
      ({ level, crop }) =>
        !Number.isInteger(level) ||
        level < 0 ||
        level > 0xffff ||
        (crop !== undefined &&
          (!Number.isInteger(crop.x) ||
            crop.x < -32768 ||
            crop.x > 32767 ||
            !Number.isInteger(crop.y) ||
            crop.y < -32768 ||
            crop.y > 32767 ||
            !Number.isInteger(crop.width) ||
            crop.width < 0 ||
            crop.width > 4096 ||
            !Number.isInteger(crop.height) ||
            crop.height < 0 ||
            crop.height > 4096 ||
            (crop.width === 0) !== (crop.height === 0)))
    )
  )
    throw new RangeError('Invalid baked glyph level entries');
  const cropped = entries.some((entry) => entry.crop !== undefined);
  if (cropped && entries.some((entry) => entry.crop === undefined))
    throw new RangeError('All baked glyph levels need crop bounds');
  const retained = entries.some((entry) => entry.previewGlyphId !== undefined);
  if (
    retained &&
    entries.some(
      ({ previewGlyphId: id, crop, level }) =>
        !crop ||
        id === undefined ||
        !Number.isInteger(id) ||
        id < 0 ||
        id > 0x10ffff ||
        (id >= 0xd800 && id <= 0xdfff) ||
        level >= 64
    )
  )
    throw new RangeError('Invalid retained glyph identity');
  const entrySize = retained ? 20 : cropped ? 16 : 8;
  const inputLength = 4 + entries.length * entrySize + entries.reduce((size, entry) => size + entry.binary.length, 0);
  if (inputLength > 0xffffffff || entries.some(({ binary }) => binary.length > 0xffffffff))
    throw new RangeError('Bitmap font glyph data is too large');
  const wasm = await getWasm();
  const inputPointer = wasm.alloc(inputLength);
  const resultPointer = wasm.alloc(12);
  let outputPointer = 0;
  let outputLength = 0;
  try {
    const bytes = new Uint8Array(wasm.memory.buffer);
    const view = new DataView(wasm.memory.buffer);
    view.setUint16(inputPointer, entries.length, true);
    view.setUint16(inputPointer + 2, retained ? 3 : Number(cropped), true);
    let cursor = 4 + entries.length * entrySize;
    entries.forEach(({ binary, level, crop, previewGlyphId }, index) => {
      const directory = inputPointer + 4 + index * entrySize;
      view.setUint16(directory, level, true);
      view.setUint16(directory + 2, 0, true);
      view.setUint32(directory + 4, binary.length, true);
      if (crop) {
        view.setInt16(directory + 8, crop.x, true);
        view.setInt16(directory + 10, crop.y, true);
        view.setUint16(directory + 12, crop.width, true);
        view.setUint16(directory + 14, crop.height, true);
      }
      if (previewGlyphId !== undefined) view.setUint32(directory + 16, previewGlyphId, true);
      bytes.set(binary, inputPointer + cursor);
      cursor += binary.length;
    });
    const status = wasm.pack_baked_glyph_levels_packed(inputPointer, inputLength, resultPointer, 12);
    if (status === 1) return null;
    if (status !== 0) throw new RangeError('Invalid baked glyph level atlas request');
    const result = new DataView(wasm.memory.buffer);
    outputPointer = result.getUint32(resultPointer, true);
    outputLength = result.getUint32(resultPointer + 4, true);
    const side = result.getUint32(resultPointer + 8, true);
    const placementsLength = entries.length * 20;
    if (
      side < 1 ||
      side > 4096 ||
      outputLength !== placementsLength + side * side * 4 ||
      outputPointer + outputLength > wasm.memory.buffer.byteLength
    )
      throw new Error('Invalid baked glyph level atlas result');
    const placements: BakedGlyphLevelAtlas['placements'] = [];
    for (let index = 0; index < entries.length; index++) {
      const entry = outputPointer + index * 20;
      if (result.getUint16(entry + 2, true) !== 0) throw new Error('Invalid baked glyph level placement');
      placements.push({
        level: result.getUint16(entry, true),
        glyphId: result.getUint32(entry + 4, true),
        x: result.getUint16(entry + 8, true),
        y: result.getUint16(entry + 10, true),
        xOffset: result.getInt16(entry + 12, true),
        yOffset: result.getInt16(entry + 14, true),
        width: result.getUint16(entry + 16, true),
        height: result.getUint16(entry + 18, true)
      });
    }
    const atlas = packGlyphPixels({
      pixels: new Uint8Array(wasm.memory.buffer, outputPointer + placementsLength, side * side * 4),
      width: side,
      height: side
    });
    const placementData = new Uint8Array(wasm.memory.buffer, outputPointer, placementsLength).slice();
    return { atlas, placements, placementData };
  } finally {
    if (outputPointer) wasm.dealloc(outputPointer, outputLength);
    wasm.dealloc(resultPointer, 12);
    wasm.dealloc(inputPointer, inputLength);
  }
}

/** The same size sequence the MBF1 writer expects, including rounding of odd bases. */
export async function getFontMipPlan(base: number, min: number, max: number) {
  const wasm = await getWasm();
  const packed = wasm.font_mip_sizes(base, min, max);
  if (!packed) throw new Error('Invalid bitmap font size range');
  const sizes: number[] = [];
  for (let bytes = packed; bytes > 0n; bytes >>= 8n) sizes.push(Number(bytes & 255n));
  return { sizes, selectIndex: (requested: number) => wasm.select_font_mip(packed, requested) };
}

export async function getFontMipSizes(base: number, min: number, max: number): Promise<number[]> {
  return (await getFontMipPlan(base, min, max)).sizes;
}

/** Writes complete MBF1 files in Rust from transient runtime glyph records. */
export async function writeRuntimeFontWithRust(
  font: RuntimeFont,
  // MBWR v2 accepts atlas placements and separate glyph and layer offsets.
  atlasPadding?: readonly number[]
): Promise<RuntimeFontBinaries> {
  if (atlasPadding && atlasPadding.length !== font.lineHeights.length)
    throw new Error('Expected atlas padding for every size');
  const bytes: number[] = [];
  const u8 = (value: number): void => {
    if (!Number.isInteger(value) || value < 0 || value > 255)
      throw new Error('Runtime font byte field is out of range');
    bytes.push(value);
  };
  const u16 = (value: number, field = 'field'): void => {
    if (!Number.isInteger(value) || value < 0 || value > 65535)
      throw new Error(`Runtime font ${field} is outside 0..65535: ${value}`);
    u8(value & 255);
    u8((value >>> 8) & 255);
  };
  const u32 = (value: number): void => {
    if (!Number.isInteger(value) || value < 0 || value > 0xffffffff)
      throw new Error('Runtime font u32 field is out of range');
    u16(value & 65535);
    u16(value >>> 16);
  };
  const f64 = (value: number): void => {
    const data = new DataView(new ArrayBuffer(8));
    data.setFloat64(0, value, true);
    for (let index = 0; index < 8; index++) u8(data.getUint8(index));
  };
  const name = new TextEncoder().encode(font.name);
  bytes.push(77, 66, 87, 82, atlasPadding ? 2 : 1);
  u8(name.length);
  bytes.push(...name);
  u8(font.composit ? 1 : 0);
  u8(font.baseSize);
  u8(font.minSize);
  u8(font.maxSize);
  f64(font.letterSpacing ?? 0);
  u8(font.lineHeights.length);
  font.lineHeights.forEach(u8);
  atlasPadding?.forEach(u8);
  u8(font.sideBinaryIds.length);
  font.sideBinaryIds.forEach(u32);
  u16(font.glyphs.length, 'glyph count');
  const kinds = { fill: 0, outline: 1, shadow: 2, innerShadow: 3, image: 4 } as const;
  for (const glyph of font.glyphs) {
    u32(glyph.codePoint);
    u8(glyph.binaryId);
    for (const [levelIndex, level] of glyph.levels.entries()) {
      f64(level.advance);
      f64(level.xOffset);
      f64(level.yOffset);
      u8(level.layers.length);
      for (const [layerIndex, layer] of level.layers.entries()) {
        const layerField = `glyph U+${glyph.codePoint.toString(16)} level ${levelIndex} layer ${layerIndex}`;
        u8(kinds[layer.kind]);
        u16(layer.x, `${layerField} x`);
        u16(layer.y, `${layerField} y`);
        u16(layer.width, `${layerField} width`);
        u16(layer.height, `${layerField} height`);
        f64(layer.xOffset);
        f64(layer.yOffset);
      }
    }
    u16(glyph.kerning.length, `glyph U+${glyph.codePoint.toString(16)} kerning count`);
    for (const pair of glyph.kerning) {
      u32(pair.target);
      f64(pair.amount);
    }
  }
  return writeRuntimeRequest(Uint8Array.from(bytes), font.sideBinaryIds);
}

export async function writeRuntimeSnapshot(
  name: string,
  composite: boolean,
  sizes: readonly number[],
  lines: readonly number[],
  sideCount: number,
  atlas: Uint8Array,
  metrics: Uint8Array,
  kerning: Uint8Array
) {
  const label = new TextEncoder().encode(name);
  if (
    label.length > 255 ||
    sizes.length !== 3 ||
    lines.length > 64 ||
    ![...sizes, sideCount].every((n) => Number.isInteger(n) && n >= 0 && n <= 255) ||
    sideCount > 64
  )
    throw new RangeError('Invalid runtime snapshot header');
  const blocks = [atlas, metrics, kerning];
  const input = new Uint8Array(20 + label.length + 8 * lines.length + blocks.reduce((n, b) => n + 4 + b.length, 0));
  const view = new DataView(input.buffer);
  input.set([77, 66, 87, 82, 3, label.length, ...label, Number(composite), ...sizes]);
  let at = 18 + label.length;
  input[at++] = lines.length;
  for (const height of lines) {
    view.setFloat64(at, height, true);
    at += 8;
  }
  input[at++] = sideCount;
  for (const data of blocks) {
    view.setUint32(at, data.length, true);
    input.set(data, at + 4);
    at += 4 + data.length;
  }
  return writeRuntimeRequest(
    input,
    Array.from({ length: sideCount }, (_, i) => i + 1)
  );
}

async function writeRuntimeRequest(input: Uint8Array, sideBinaryIds: readonly number[]): Promise<RuntimeFontBinaries> {
  const wasm = await getWasm();
  const inputPointer = wasm.alloc(input.length);
  const resultPointer = wasm.alloc(8);
  let outputPointer = 0;
  let outputLength = 0;
  try {
    new Uint8Array(wasm.memory.buffer, inputPointer, input.length).set(input);
    if (wasm.write_runtime_font_packed(inputPointer, input.length, resultPointer, 8) !== 0) {
      throw new Error('Rust runtime font writer rejected the font');
    }
    const result = new DataView(wasm.memory.buffer, resultPointer, 8);
    outputPointer = result.getUint32(0, true);
    outputLength = result.getUint32(4, true);
    const output = new Uint8Array(wasm.memory.buffer, outputPointer, outputLength);
    const lengths = new DataView(output.buffer, output.byteOffset, output.byteLength);
    const count = sideBinaryIds.length;
    let offset = (count + 1) * 4;
    if (outputLength < offset) throw new Error('Rust runtime font writer returned a short result');
    const mainLength = lengths.getUint32(0, true);
    const main = output.slice(offset, offset + mainLength);
    offset += mainLength;
    const sides = sideBinaryIds.map((id, index) => {
      const length = lengths.getUint32((index + 1) * 4, true);
      const data = output.slice(offset, offset + length);
      offset += length;
      return { id, data };
    });
    if (offset !== outputLength) throw new Error('Rust runtime font writer returned invalid lengths');
    return { main, sides };
  } finally {
    if (outputPointer) wasm.dealloc(outputPointer, outputLength);
    wasm.dealloc(resultPointer, 8);
    wasm.dealloc(inputPointer, input.length);
  }
}

export interface CompositeBakeLayer {
  pixels: Uint8Array;
  width: number;
  height: number;
  xOffset: number;
  yOffset: number;
  tint?: number;
  sampleShadow?: boolean;
}

export interface CompositeBakeGlyph {
  width: number;
  height: number;
  /** Layers in front-to-back drawing order. */
  layers: readonly CompositeBakeLayer[];
}

/** Bakes multiple ordered glyph layer stacks in one Rust/WASM call. */
export async function bakeCompositeGlyphs(glyphs: readonly CompositeBakeGlyph[]): Promise<Uint8Array[]> {
  if (glyphs.length > 65535) throw new RangeError('Too many composite glyphs');
  if (glyphs.length === 0) return [];
  const size = (value: number, label: string): number => {
    if (!Number.isInteger(value) || value < 0 || value > 65535) throw new RangeError(`Invalid ${label}`);
    return value;
  };
  let inputLength = 6;
  let outputLength = 0;
  for (const glyph of glyphs) {
    outputLength += size(glyph.width, 'glyph width') * size(glyph.height, 'glyph height') * 4;
    inputLength += 6;
    size(glyph.layers.length, 'layer count');
    for (const layer of glyph.layers) {
      if (layer.pixels.length !== size(layer.width, 'layer width') * size(layer.height, 'layer height') * 4)
        throw new RangeError('Invalid composite layer pixels');
      if (!Number.isFinite(layer.xOffset) || !Number.isFinite(layer.yOffset))
        throw new RangeError('Invalid composite layer offset');
      if (layer.tint !== undefined && (!Number.isInteger(layer.tint) || layer.tint < 0 || layer.tint > 0xffffffff))
        throw new RangeError('Invalid composite layer tint');
      inputLength += 29 + layer.pixels.length;
    }
  }
  if (inputLength > 0xffffffff || outputLength > 0xffffffff) throw new RangeError('Composite glyph batch is too large');
  if (outputLength === 0) return glyphs.map(() => new Uint8Array());
  const input = new Uint8Array(inputLength);
  const view = new DataView(input.buffer);
  input.set([67, 66, 75, 49]); // CBK1
  view.setUint16(4, glyphs.length, true);
  let offset = 6;
  for (const glyph of glyphs) {
    view.setUint16(offset, glyph.width, true);
    view.setUint16(offset + 2, glyph.height, true);
    view.setUint16(offset + 4, glyph.layers.length, true);
    offset += 6;
    for (const layer of glyph.layers) {
      view.setFloat64(offset, layer.xOffset, true);
      view.setFloat64(offset + 8, layer.yOffset, true);
      view.setUint16(offset + 16, layer.width, true);
      view.setUint16(offset + 18, layer.height, true);
      view.setUint8(offset + 20, layer.tint === undefined ? 0 : layer.sampleShadow ? 2 : 1);
      view.setUint32(offset + 21, layer.tint ?? 0, true);
      view.setUint32(offset + 25, layer.pixels.length, true);
      offset += 29;
      input.set(layer.pixels, offset);
      offset += layer.pixels.length;
    }
  }
  const wasm = await getWasm();
  const inputPointer = wasm.alloc(inputLength);
  const outputPointer = wasm.alloc(outputLength);
  try {
    new Uint8Array(wasm.memory.buffer, inputPointer, inputLength).set(input);
    if (wasm.bake_composite_glyphs_packed(inputPointer, inputLength, outputPointer, outputLength) !== 0)
      throw new Error('Rust composite glyph baker rejected the layers');
    const output = new Uint8Array(wasm.memory.buffer, outputPointer, outputLength);
    let position = 0;
    return glyphs.map(({ width, height }) => {
      const length = width * height * 4;
      const pixels = output.slice(position, position + length);
      position += length;
      return pixels;
    });
  } finally {
    wasm.dealloc(outputPointer, outputLength);
    wasm.dealloc(inputPointer, inputLength);
  }
}
