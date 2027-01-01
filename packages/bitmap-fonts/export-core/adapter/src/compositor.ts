import { MAX_GRADIENT_STOPS, packGlyphPixels, unpackGlyphPixels } from './packedGlyphPixels';
import type {
  BakedGlyphLevelAtlas,
  CompositeBakeGlyph,
  CompositeGlyphDrawLayer,
  ExportGlyphData,
  ExportProjectData,
  KerningTable,
  MipImageMetrics,
  PackedCompositeQuad,
  PackedGlyphPixels,
  PreviewFrameRequest,
  RasterOriginInput,
  RuntimeFont,
  RuntimeFontBinaries,
  RuntimeKerningPair,
  ScalableShadow,
  TextCell
} from './types';

export type {
  AppliedGlyphChange,
  AtlasSource,
  BakedGlyphAtlas,
  BakedGlyphLevelAtlas,
  CompositeBakeGlyph,
  CompositeBakeLayer,
  CompositeGlyphDrawLayer,
  CompositeGlyphFillLayer,
  GlyphPreviewDrawCommand,
  MipImageMetrics,
  PackedGlyphPixels,
  PreviewFrameRequest,
  RasterOriginInput,
  RuntimeKerningPair,
  TextOutlineRequest
} from './types';

export { packGlyphPixels, unpackGlyphPixels } from './packedGlyphPixels';
export { encodeTextOutlineAutoRequest, encodeTextOutlineRequest } from './textOutlineRequest';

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
export type ComposeFont = (
  operation:
    | 'basic'
    | 'drawLayers'
    | 'bakedPreview'
    | 'imageBounds'
    | 'textBounds'
    | 'sourcePairs'
    | 'bake'
    | 'changes'
    | 'encodeProject'
    | 'decodeProject'
    | 'editorFont'
    | 'validateGlyph'
    | 'validateMetrics'
    | 'validateKerning'
    | 'validateAtlas'
    | 'textBatch'
    | 'textGlyph'
    | 'imageGlyph'
    | 'grid'
    | 'previewSource'
    | 'previewUpdate'
    | 'layout'
    | 'preview'
    | 'glyph'
    | 'outline'
    | 'join'
    | 'directory'
    | 'composite'
    | 'baked'
    | 'runtime'
    | 'scale'
    | 'mips'
    | 'metrics'
    | 'kerning'
    | 'bakedOrigins'
    | 'compositeOrigins'
    | 'effects'
    | 'mipMetrics',
  requests: Uint8Array[]
) => Promise<Uint8Array[]>;

// Desktop sessions pass their own bridge. Standalone Node tools bind a local
// manticore-tools process once for the lifetime of the command.
let standalone: ComposeFont | undefined;
export function bindNativeCompositor(compose: ComposeFont) {
  // Standalone callers can submit an entire glyph family with Promise.all.
  // Keep one batch in flight per process. Rust parallelizes within the batch.
  let ready = Promise.resolve();
  standalone = (operation, requests) => {
    const result = ready.then(() => compose(operation, requests));
    ready = result.then(
      () => undefined,
      () => undefined
    );
    return result;
  };
}

export const nativeCompose: ComposeFont = (operation, requests) => {
  if (!standalone) throw new Error('A native font worker is required');
  return standalone(operation, requests);
};

async function single(operation: Parameters<ComposeFont>[0], input: Uint8Array) {
  const [output] = await nativeCompose(operation, [input]);
  return output;
}

function prefix(bytes: Uint8Array, ...fields: number[]) {
  const request = new Uint8Array(4 * fields.length + bytes.length);
  const header = new DataView(request.buffer);
  fields.forEach((field, i) => header.setUint32(4 * i, field, true));
  request.set(bytes, fields.length * 4);
  return request;
}

export async function scaleImageRaster(
  source: PackedGlyphPixels,
  factor: number,
  compose: ComposeFont = nativeCompose
): Promise<PackedGlyphPixels> {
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
  const request = new Uint8Array(8 + source.length);
  new DataView(request.buffer).setFloat64(0, factor, true);
  request.set(source, 8);
  const [output] = await compose('scale', [request]);
  unpackGlyphPixels(output);
  return output;
}

async function scaleMipBlock<K, T>(
  base: number,
  size: number,
  lineHeight: number,
  images: ReadonlyMap<K, MipImageMetrics>,
  values: number[],
  decode: (height: number, dimensions: Map<K, MipImageMetrics>, read: () => number) => T,
  compose: ComposeFont = nativeCompose
) {
  const length = 8 + images.size * 48 + values.length * 8;
  if (images.size > 65535 || length > 0xffffffff) throw new RangeError('Too many mip metrics');
  let view: DataView = new DataView(new ArrayBuffer(length));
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
  if (![base, size].every((n) => Number.isInteger(n) && n > 0 && n <= 255))
    throw new RangeError('Invalid mip dimensions');
  const bytes = new Uint8Array(4 + length);
  bytes.set([base, size, images.size & 255, images.size >>> 8]);
  bytes.set(new Uint8Array(view.buffer), 4);
  const [output] = await compose('mipMetrics', [bytes]);
  view = new DataView(output.buffer, output.byteOffset + 4, length);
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
}

/** A base refresh has a 1:1 mip ratio and only image records. */
export function measureBaseImages(images: ReadonlyMap<number, MipImageMetrics>, compose: ComposeFont = nativeCompose) {
  return scaleMipBlock(1, 1, 1, images, [], (_, dimensions) => dimensions, compose);
}

/** One batch per size. Font parser results can override scaled defaults. */
export async function scaleMipMetrics(
  base: ExportProjectData,
  size: number,
  images: ReadonlyMap<string, MipImageMetrics>,
  compose: ComposeFont = nativeCompose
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
  return scaleMipBlock(
    baseSize,
    size,
    height,
    images,
    values,
    (lineHeight, dimensions, read) => {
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
    },
    compose
  );
}

/** Return basic raster draw origins for composite pages or source crop origins for baked pages. */
export async function calculateRasterOrigins(
  records: readonly RasterOriginInput[],
  baked: boolean,
  compose: ComposeFont = nativeCompose
) {
  if (!records.length) return [];
  if (records.length > 65535) throw new RangeError('Too many glyph origins');
  const length = 48 * records.length;
  let view: DataView = new DataView(new ArrayBuffer(length));
  records.forEach((record, index) => {
    const offset = index * 48;
    const values =
      record.kind === 'image'
        ? [record.width, record.height, record.displayWidth, record.displayHeight, record.padding]
        : [record.trimLeft, record.trimTop, record.fillLeft, record.fillTop, 0];
    values.forEach((value, field) => view.setFloat64(offset + field * 8, value, true));
    view.setBigUint64(offset + 40, record.kind === 'image' ? 1n : 0n, true);
  });
  const [output] = await compose(baked ? 'bakedOrigins' : 'compositeOrigins', [new Uint8Array(view.buffer)]);
  view = new DataView(output.buffer, output.byteOffset, length);
  return records.map((_, index) => ({
    x: view.getFloat64(index * 48, true),
    y: view.getFloat64(index * 48 + 8, true)
  }));
}

/** Calculates all runtime glyph advances and offsets in one Rust call. */
export async function calculateRuntimeGlyphMetrics(
  records: ReadonlyArray<{ level: ExportProjectData; glyph: ExportGlyphData }>,
  compose: ComposeFont = nativeCompose
): Promise<Array<{ advance: number; xOffset: number; yOffset: number }>> {
  if (records.length > 0xffff) throw new RangeError('Too many runtime glyph metric records');
  if (records.length === 0) return [];
  const inputLength = records.length * 104;
  const outputLength = records.length * 24;
  const view = new DataView(new ArrayBuffer(inputLength));
  records.forEach(({ level, glyph }, index) => {
    const offset = index * 104;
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
  const [output] = await compose('metrics', [new Uint8Array(view.buffer)]);
  const result = new DataView(output.buffer, output.byteOffset, outputLength);
  return records.map((_, index) => {
    const offset = index * 24;
    return {
      advance: result.getFloat64(offset, true),
      xOffset: result.getFloat64(offset + 8, true),
      yOffset: result.getFloat64(offset + 16, true)
    };
  });
}

async function validateMetricDirectory(bytes: Uint8Array, compose: ComposeFont = nativeCompose) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 16) throw new RangeError('Invalid metric directory');
  await compose('validateMetrics', [bytes]).catch((cause) => {
    throw new RangeError('Invalid metric directory', { cause });
  });
}

export async function encodeMetricDirectory(
  levels: readonly ExportProjectData[],
  compose: ComposeFont = nativeCompose
) {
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
  await validateMetricDirectory(bytes, compose);
  return bytes;
}

export async function decodeMetricDirectory(
  bytes: Uint8Array,
  levels: readonly ExportProjectData[],
  compose: ComposeFont = nativeCompose
) {
  await validateMetricDirectory(bytes, compose);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint16(6, true) !== levels.length) throw new RangeError('Mismatched metric levels');
  let cursor = 12;
  return levels.map((level) => {
    if (view.getUint16(cursor, true) !== level.outputFont?.size || view.getUint32(8, true) !== level.glyphList.length)
      throw new RangeError('Mismatched metric level');
    cursor += 4;
    const runtimeMetrics = new Map<string, { advance: number; xOffset: number; yOffset: number }>();
    for (const { letter } of level.glyphList) {
      if (String.fromCodePoint(view.getUint32(cursor, true)) !== letter)
        throw new RangeError('Mismatched metric glyph');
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
  emptyHeight: number,
  compose: ComposeFont = nativeCompose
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
    const metrics = await calculateRuntimeGlyphMetrics(
      glyphs.map((glyph) => ({ level, glyph })),
      compose
    );
    byLetterMetrics = new Map(glyphs.map((glyph, index) => [glyph.letter, metrics[index]]));
  }
  const inputLength = 40 + 56 * entries.length;
  const outputLength = 32 + 32 * entries.length;
  const view = new DataView(new ArrayBuffer(inputLength));
  const kerning = level.runtimeKerning;
  view.setUint32(0, kerning ? 0x504c5932 : 0x504c5931);
  if (kerning) {
    const size = level.outputFont?.size ?? level.style.font.size;
    if (![kerning.baseSize, size].every((v) => Number.isInteger(v) && v > 0 && v <= 65535))
      throw new RangeError('Invalid kerning scale');
    view.setUint16(36, kerning.baseSize, true);
    view.setUint16(38, size, true);
  }
  view.setUint32(4, lines.length, true);
  view.setFloat64(8, scale, true);
  view.setFloat64(16, lineHeight, true);
  view.setFloat64(24, emptyHeight, true);
  view.setUint32(32, entries.length, true);
  entries.forEach(({ row, glyph, next }, index) => {
    const pos = 40 + index * 56;
    view.setUint32(pos, row, true);
    const metric = byLetterMetrics.get(glyph.letter);
    if (!metric) throw new Error('Missing preview glyph metrics');
    const { advance, xOffset, yOffset } = metric;
    const spacing = kerning
      ? (kerning.pairs.get(glyph.letter.codePointAt(0)!)?.get(next.codePointAt(0)!) ?? 0)
      : (glyph.kerning?.[next] ?? 0);
    [advance, xOffset, yOffset, glyph.width, glyph.height, spacing].forEach((n, i) =>
      view.setFloat64(pos + 8 + i * 8, n, true)
    );
  });

  const [bytes] = await compose('layout', [new Uint8Array(view.buffer)]);
  const result = new DataView(bytes.buffer, bytes.byteOffset, outputLength);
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
}

function previewDimensions({ level, layout }: PreviewFrameRequest) {
  const width = Math.max(1, Math.round(layout.width));
  const height = Math.max(1, Math.round(layout.height));
  if (
    !Number.isInteger(level) ||
    level < 0 ||
    level >= 64 ||
    ![layout.width, layout.height].every((v) => Number.isFinite(v) && v >= 0 && v <= 32767) ||
    width * height > 16777216 ||
    layout.list.length > 1000000
  )
    throw new RangeError('Invalid preview frame dimensions');
  const inputLength = 48 + layout.list.length * 20;
  const outputLength = width * height * 4;
  return { width, height, inputLength, outputLength };
}

function writePreviewFrame(
  view: DataView,
  width: number,
  height: number,
  { level, scale, drawYOffset, layout }: PreviewFrameRequest
) {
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
}

export async function renderNativePreview(compose: ComposeFont, request: PreviewFrameRequest) {
  const { width, height, inputLength, outputLength } = previewDimensions(request);
  const input = new Uint8Array(inputLength);
  writePreviewFrame(new DataView(input.buffer), width, height, request);
  const [frame] = await compose('preview', [input]);
  if (!(frame.buffer instanceof ArrayBuffer) || frame.length !== outputLength)
    throw new RangeError('Invalid native preview length');
  return { width, height, pixels: new Uint8ClampedArray(frame.buffer, frame.byteOffset, frame.length) };
}

export async function createPreviewRenderer(directory: Uint8Array, pages: readonly Uint8Array[]) {
  await nativeCompose('previewSource', [directory, ...pages]);
  let closed = false;
  return {
    dispose() {
      closed = true;
    },
    render(request: PreviewFrameRequest) {
      if (closed) throw new Error('Preview renderer is closed');
      return renderNativePreview(nativeCompose, request);
    }
  };
}
async function validateKerningDirectory(bytes: Uint8Array, base: number, compose: ComposeFont = nativeCompose) {
  if (
    !(bytes instanceof Uint8Array) ||
    bytes.length < 12 ||
    bytes.length > 16000012 ||
    !Number.isInteger(base) ||
    base < 1 ||
    base > 65535
  )
    throw new RangeError('Invalid kerning directory');
  const request = new Uint8Array(2 + bytes.length);
  new DataView(request.buffer).setUint16(0, base, true);
  request.set(bytes, 2);
  await compose('validateKerning', [request]).catch((cause) => {
    throw new RangeError('Invalid kerning directory', { cause });
  });
}

export async function encodeKerningDirectory(pairs: KerningTable, base: number, compose: ComposeFont = nativeCompose) {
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
  await validateKerningDirectory(bytes, base, compose);
  return bytes;
}

export async function decodeKerningDirectory(
  bytes: Uint8Array,
  base: number,
  compose: ComposeFont = nativeCompose
): Promise<KerningTable> {
  await validateKerningDirectory(bytes, base, compose);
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
  const view = new DataView(new ArrayBuffer(length));
  view.setUint32(0, 0x534b5231);
  [start, end, count, settings.length].forEach((n, i) => view.setUint32(4 + i * 4, n, true));
  let cursor = 20;
  for (const [tag, value] of settings) {
    for (let i = 0; i < 4; i++) view.setUint8(cursor + i, tag.charCodeAt(i));
    view.setFloat32(cursor + 4, value, true);
    cursor += 8;
  }
  for (const letter of letters) {
    view.setUint32(cursor, letter.codePointAt(0)!, true);
    cursor += 4;
  }
  new Uint8Array(view.buffer, cursor).set(new Uint8Array(font));
  const bytes = await single('sourcePairs', prefix(new Uint8Array(view.buffer), outputLength));
  if (!bytes.length) return null;
  const result = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const rows = result.getUint32(0, true);
  const unitsPerEm = result.getUint32(4, true);
  if (rows > capacity || !unitsPerEm) throw new Error('Invalid source kerning result');
  return Array.from({ length: rows }, (_, i) => {
    const offset = 8 + i * 12;
    return {
      first: result.getUint32(offset, true),
      target: result.getUint32(offset + 4, true),
      amount: result.getInt32(offset + 8, true),
      unitsPerEm
    };
  });
}

/** Combines ordered manual overrides and source-font pair values in Rust. */
export async function combineRuntimeKerning(
  manual: readonly RuntimeKerningPair[],
  source: readonly (RuntimeKerningPair & { size?: number; unitsPerEm?: number })[],
  compose: ComposeFont = nativeCompose
): Promise<Map<number, Array<{ target: number; amount: number }>>> {
  const count = manual.length + source.length;
  if (count > 1_000_000) throw new RangeError('Too many runtime kerning pairs');
  const inputLength = 8 + (count + source.length) * 16;
  const outputLength = 4 + count * 16;
  const view = new DataView(new ArrayBuffer(inputLength));
  view.setUint32(0, manual.length, true);
  view.setUint32(4, source.length, true);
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
    const offset = 8 + (index + Math.max(0, row)) * 16;
    if (row >= 0) {
      view.setFloat64(offset + 16, source[row].size ?? 1, true);
      view.setFloat64(offset + 24, source[row].unitsPerEm ?? 1, true);
    }
    view.setUint32(offset, first, true);
    view.setUint32(offset + 4, target, true);
    view.setFloat64(offset + 8, amount, true);
  });
  const [output] = await compose('kerning', [new Uint8Array(view.buffer)]);
  const result = new DataView(output.buffer, output.byteOffset, outputLength);
  const resultCount = result.getUint32(0, true);
  if (resultCount > count) throw new Error('Invalid runtime kerning result count');
  const pairs = new Map<number, Array<{ target: number; amount: number }>>();
  for (let index = 0; index < resultCount; index++) {
    const offset = 4 + index * 16;
    const first = result.getUint32(offset, true);
    const outgoing = pairs.get(first) ?? [];
    outgoing.push({ target: result.getUint32(offset + 4, true), amount: result.getFloat64(offset + 8, true) });
    pairs.set(first, outgoing);
  }
  return pairs;
}

/** Creates an opaque, versioned editor glyph from packed basic raster pixels. */
export async function createBasicGlyphBinary(glyphId: number, raster: PackedGlyphPixels): Promise<Uint8Array> {
  if (!Number.isInteger(glyphId) || glyphId < 0 || glyphId > 0x10ffff || (glyphId >= 0xd800 && glyphId <= 0xdfff))
    throw new RangeError('Glyph ID must be a Unicode scalar');
  unpackGlyphPixels(raster);

  return single('basic', prefix(raster, glyphId));
}
export async function extractTextGrid(
  region: Pick<ImageData, 'width' | 'height' | 'data'>,
  originX: number,
  originY: number,
  cells: readonly TextCell[],
  masks: boolean,
  compose: ComposeFont = nativeCompose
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
  const input = new Uint8Array(length);
  const view = new DataView(input.buffer);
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
  input.set(data, length - data.length);
  const [output] = await compose('grid', [input]);
  const records = new DataView(output.buffer, output.byteOffset, cells.length * 32);
  const payload = output.subarray(records.byteLength);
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
}

/** Builds one opaque glyph from a versioned GBRQ full-state request. */
export async function buildGlyphBinary(request: Uint8Array): Promise<Uint8Array> {
  if (request.length < 20) throw new RangeError('Invalid glyph build request');
  return single('glyph', request);
}
export function assembleAtlasDirectory(input: Uint8Array) {
  return single('directory', input);
}
/** Retained sources in, one page and ordered MATL-compatible quads out. */
export async function packCompositePage(
  entries: readonly { binary: Uint8Array; x: number; y: number }[],
  firstSprite = 0,
  compose: ComposeFont = nativeCompose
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
  const [output] = await compose('composite', [input]);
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

export async function getImageGlyphBounds(
  image: { width: number; height: number },
  stroke: number,
  shadow: { blur: number; offsetX: number; offsetY: number } | null
) {
  if (![image.width, image.height].every((size) => Number.isInteger(size) && size > 0 && size <= 65535))
    throw new RangeError('Invalid image glyph dimensions');

  const request = new Uint8Array(24);
  const header = new DataView(request.buffer);
  header.setUint32(0, image.width, true);
  header.setUint32(4, image.height, true);
  [stroke, shadow?.blur ?? 0, shadow?.offsetX ?? 0, shadow?.offsetY ?? 0].forEach((value, i) =>
    header.setFloat32(8 + i * 4, value, true)
  );
  const bytes = await single('imageBounds', request);
  const view = new DataView(bytes.buffer, bytes.byteOffset, 24);
  return {
    width: view.getUint32(0, true),
    height: view.getUint32(4, true),
    padding: view.getUint32(8, true),
    strokePadding: view.getUint32(12, true),
    shadowPadding: view.getUint32(16, true),
    canRetain: view.getUint32(20, true) === 1
  };
}

export function encodePreviewLevels(letter: string, levels: readonly Uint8Array[]) {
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
  return bytes;
}

export function joinPreviewLevels(letter: string, levels: readonly Uint8Array[]) {
  return single('join', encodePreviewLevels(letter, levels));
}

export function buildEditorFontBinary(
  settings: {
    composit: boolean;
    size: number;
    sizeRange: readonly number[];
    levels: readonly { size: number; lineHeight: number }[];
    groups: readonly { name: string; text: string; useOwnAtlas: boolean }[];
    letters: readonly string[];
  },
  compose: ComposeFont = nativeCompose
) {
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
  return compose('editorFont', [bytes]).then(([directory]) => directory);
}

export async function isValidAtlasDirectory(
  binary: Uint8Array,
  compose: ComposeFont = nativeCompose
): Promise<boolean> {
  if (binary.length < 20) return false;
  return (await compose('validateAtlas', [binary]))[0][0] === 1;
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

  const request = new Uint8Array(6 + binary.length);
  new DataView(request.buffer).setUint32(0, letter?.codePointAt(0) ?? 0xffffffff, true);
  request[4] = levels;
  request[5] = source === 'image' ? 1 : source === 'text' ? 2 : 0;
  request.set(binary, 6);
  return (await single('validateGlyph', request))[0] === 1;
}
export async function scaleGlyphEffects(
  ratio: number,
  stroke: { width: number; scaleWithFont?: boolean },
  shadow: ScalableShadow,
  inner: ScalableShadow,
  compose: ComposeFont = nativeCompose
) {
  if (!Number.isFinite(ratio) || ratio <= 0) throw new RangeError('Invalid glyph effect dimensions');
  const flags = (stroke.scaleWithFont ? 1 : 0) | (shadow.scaleWithFont ? 2 : 0) | (inner.scaleWithFont ? 4 : 0);
  const values = [stroke.width, shadow.blur, shadow.offsetX, shadow.offsetY, inner.blur, inner.offsetX, inner.offsetY];
  let data: DataView = new DataView(new ArrayBuffer(68), 12, 56);
  values.forEach((value, index) => data.setFloat64(index * 8, value, true));
  const header = new DataView(data.buffer);
  header.setFloat64(0, ratio, true);
  header.setUint32(8, flags, true);
  const [output] = await compose('effects', [new Uint8Array(data.buffer)]);
  data = new DataView(output.buffer, output.byteOffset + 12, 56);
  const readShadow = (at: number) => ({
    blur: data.getFloat64(at, true),
    offsetX: data.getFloat64(at + 8, true),
    offsetY: data.getFloat64(at + 16, true)
  });
  return { width: data.getFloat64(0, true), shadow: readShadow(8), innerShadow: readShadow(32) };
}

/** Read the full retained rectangle without copying its pixels back to JS. */
export async function getTextGlyphBounds(binary: Uint8Array, left: number, top: number) {
  if (![left, top].every((v) => Number.isInteger(v) && v >= -2147483648 && v <= 2147483647))
    throw new RangeError('Invalid basic glyph trim');

  const bytes = await single('textBounds', prefix(binary, left, top));
  const data = new DataView(bytes.buffer, bytes.byteOffset, 16);
  return {
    trimOffsetLeft: data.getInt32(0, true),
    trimOffsetTop: data.getInt32(4, true),
    width: data.getUint32(8, true),
    height: data.getUint32(12, true)
  };
}

/** Reads the baked pixels needed to draw one glyph while leaving its other sections opaque. */
export async function getBakedGlyphPreview(
  binary: Uint8Array,
  level = 0
): Promise<{ xOffset: number; yOffset: number; pixels: PackedGlyphPixels }> {
  if (!Number.isInteger(level) || level < 0 || level > 0xffff) throw new RangeError('Invalid glyph level');

  const output = await single('bakedPreview', prefix(binary, level));
  const view = new DataView(output.buffer, output.byteOffset);
  const pixels = output.subarray(4);
  unpackGlyphPixels(pixels);
  return { xOffset: view.getInt16(0, true), yOffset: view.getInt16(2, true), pixels };
}
export async function rasterizeTextOutlineAuto(
  request: Uint8Array
): Promise<{ pixels: PackedGlyphPixels; trimOffsetLeft: number; trimOffsetTop: number }> {
  const output = await single('outline', request);
  const view = new DataView(output.buffer);
  const pixels = output.subarray(8);
  unpackGlyphPixels(pixels);
  return { pixels, trimOffsetLeft: view.getInt32(0, true), trimOffsetTop: view.getInt32(4, true) };
}
export async function getCompositeGlyphDrawLayers(
  binary: Uint8Array,
  level: number
): Promise<CompositeGlyphDrawLayer[]> {
  if (!Number.isInteger(level) || level < 0 || level > 0xffff) throw new RangeError('Invalid glyph level');
  const output = await single('drawLayers', prefix(binary, level));
  const view = new DataView(output.buffer);
  const count = view.getUint16(0, true);
  const maskMode = view.getUint16(2, true);
  if (count < 1 || count > 2 * MAX_GRADIENT_STOPS + 4 || maskMode > 1)
    throw new Error('Invalid composite draw layer count');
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
  const outlineIndices = new Set<number>();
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
    const indices = sectionKind === 5 ? fillIndices : sectionKind === 2 && mode === 0 ? outlineIndices : undefined;
    offset += 24;
    if (
      !kind ||
      rank === undefined ||
      rank < lastRank ||
      !Number.isFinite(xOffset) ||
      !Number.isFinite(yOffset) ||
      (sectionKind === 2
        ? mode > 1
        : mode !== (sectionKind === 1 || sectionKind === 7 || sectionKind === 12 ? 1 : 0)) ||
      (indices ? index >= MAX_GRADIENT_STOPS || indices.has(index) : index !== 0) ||
      seenKinds.has(sectionKind) ||
      (sectionKind === 2 && mode === 1 && outlineIndices.size > 0) ||
      (rank === 4 && fillKind !== 0 && fillKind !== sectionKind) ||
      (sectionKind === 1 && (basicCount > 0 || tint !== 0 || xOffset !== 0 || yOffset !== 0)) ||
      (mode === 1 && tint !== 0) ||
      length < 4 ||
      offset + length > output.length
    )
      throw new Error('Invalid composite draw layer record');
    lastRank = rank;
    if (sectionKind === 1) basicCount++;
    if (indices) indices.add(index);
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
}
export async function packBakedGlyphLevels(
  entries: Array<{
    binary: Uint8Array;
    level: number;
    crop?: { x: number; y: number; width: number; height: number };
    /** Map a single-level preview to this character and the requested atlas level. */
    previewGlyphId?: number;
  }>,
  compose: ComposeFont = nativeCompose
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
  const bytes = new Uint8Array(inputLength);
  const view = new DataView(bytes.buffer);
  view.setUint16(0, entries.length, true);
  view.setUint16(2, retained ? 3 : Number(cropped), true);
  let cursor = 4 + entries.length * entrySize;
  entries.forEach(({ binary, level, crop, previewGlyphId }, index) => {
    const directory = 4 + index * entrySize;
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
    bytes.set(binary, cursor);
    cursor += binary.length;
  });
  const [output] = await compose('baked', [bytes]);
  if (!output.length) return null;
  const result = new DataView(output.buffer, output.byteOffset, output.byteLength);
  const length = output.length - 4;
  return readBakedLevels(result, length, result.getUint32(length, true), entries.length);
}

function readBakedLevels(result: DataView, outputLength: number, side: number, count: number) {
  const placementsLength = count * 20;
  if (
    side < 1 ||
    side > 4096 ||
    outputLength !== placementsLength + side * side * 4 ||
    outputLength > result.byteLength
  )
    throw new Error('Invalid baked glyph level atlas result');
  const placements: BakedGlyphLevelAtlas['placements'] = [];
  for (let index = 0; index < count; index++) {
    const entry = index * 20;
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
    pixels: new Uint8Array(result.buffer, result.byteOffset + placementsLength, side * side * 4),
    width: side,
    height: side
  });
  const placementData = new Uint8Array(result.buffer, result.byteOffset, placementsLength).slice();
  return { atlas, placements, placementData };
}

/** The same size sequence the MBF1 writer expects, including rounding of odd bases. */
export async function getFontMipPlan(base: number, min: number, max: number, compose: ComposeFont = nativeCompose) {
  const request = new Uint8Array(24);
  const view = new DataView(request.buffer);
  [base, min, max].forEach((value, i) => view.setFloat64(i * 8, value, true));
  const [packed] = await compose('mips', [request]);
  const sizes = Array.from(packed);
  // Selection is synchronous during zoom. Use the same geometric boundaries as select_font_mip.
  const selectIndex = (requested: number) => {
    const squared = Math.max(1, requested) ** 2;
    let i = 0;
    while (i + 1 < sizes.length && squared > sizes[i] * sizes[i + 1]) i++;
    return i;
  };
  return { sizes, selectIndex };
}

export async function getFontMipSizes(
  base: number,
  min: number,
  max: number,
  compose: ComposeFont = nativeCompose
): Promise<number[]> {
  return (await getFontMipPlan(base, min, max, compose)).sizes;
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
  kerning: Uint8Array,
  compose: ComposeFont = nativeCompose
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
    Array.from({ length: sideCount }, (_, i) => i + 1),
    compose
  );
}

async function writeRuntimeRequest(
  input: Uint8Array,
  sideBinaryIds: readonly number[],
  compose: ComposeFont = nativeCompose
): Promise<RuntimeFontBinaries> {
  return readRuntimeFiles((await compose('runtime', [input]))[0], sideBinaryIds);
}
function readRuntimeFiles(output: Uint8Array, sideBinaryIds: readonly number[]) {
  const outputLength = output.length;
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
}

/** Bakes multiple ordered glyph layer stacks in one native Rust call. */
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
  const output = await single('bake', prefix(input, outputLength));
  let position = 0;
  return glyphs.map(({ width, height }) => {
    const length = width * height * 4;
    const pixels = output.slice(position, position + length);
    position += length;
    return pixels;
  });
}
