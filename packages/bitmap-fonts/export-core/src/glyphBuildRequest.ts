import { buildGlyphBinary } from './compositorWasm';
import { MAX_GRADIENT_STOPS, unpackGlyphPixels, type PackedGlyphPixels } from './packedGlyphPixels';

type Color = Uint8Array;
type Shadow = { blur: number; offsetX: number; offsetY: number; color: Color };
type Pattern = { scale: number; repetition: 0 | 1 | 2 | 3; raster: PackedGlyphPixels; imageOverlay?: boolean };
type Gradient = {
  kind: 0 | 1;
  angle: number;
  imageOverlay?: boolean;
  stops: Array<{ offset: number; color: Color }>;
};

export interface GlyphBuildSettings {
  glyphId: number;
  basic: PackedGlyphPixels;
  outline?: {
    width: number;
    color: Color;
    gradient?: Omit<Gradient, 'imageOverlay'>;
    pattern?: Omit<Pattern, 'imageOverlay'>;
  };
  shadow?: Shadow & { baseOnly?: boolean };
  gradient?: Gradient;
  innerShadow?: Shadow & { composed?: boolean };
  pattern?: Pattern;
}

function validColor(color: Color): boolean {
  return color.length === 4;
}

function shadowPayload(shadow: Shadow, withScope: boolean): Uint8Array {
  if (
    !Number.isFinite(shadow.blur) ||
    shadow.blur < 0 ||
    shadow.blur > 1024 ||
    !Number.isFinite(shadow.offsetX) ||
    Math.abs(shadow.offsetX) > 2048 ||
    !Number.isFinite(shadow.offsetY) ||
    Math.abs(shadow.offsetY) > 2048 ||
    !validColor(shadow.color)
  )
    throw new RangeError('Invalid glyph build shadow');
  const bytes = new Uint8Array(withScope ? 20 : 16);
  const view = new DataView(bytes.buffer);
  view.setFloat32(0, shadow.blur, true);
  view.setFloat32(4, shadow.offsetX, true);
  view.setFloat32(8, shadow.offsetY, true);
  bytes.set(shadow.color, 12);
  if (withScope) view.setUint32(16, 1, true);
  return bytes;
}

function gradientPayload(gradient: Gradient): Uint8Array {
  if (
    (gradient.kind !== 0 && gradient.kind !== 1) ||
    !Number.isFinite(gradient.angle) ||
    gradient.stops.length < 1 ||
    gradient.stops.length > MAX_GRADIENT_STOPS ||
    gradient.stops.some(
      (stop, index) =>
        !Number.isFinite(stop.offset) ||
        stop.offset < 0 ||
        stop.offset > 1 ||
        (index > 0 && stop.offset < gradient.stops[index - 1].offset) ||
        !validColor(stop.color)
    )
  )
    throw new RangeError('Invalid glyph build gradient');
  const payload = new Uint8Array(16 + gradient.stops.length * 8);
  const view = new DataView(payload.buffer);
  view.setUint32(0, 1, true);
  view.setUint32(4, gradient.kind, true);
  view.setFloat32(8, gradient.angle, true);
  view.setUint16(12, gradient.stops.length, true);
  gradient.stops.forEach((stop, index) => {
    view.setFloat32(16 + index * 8, stop.offset, true);
    payload.set(stop.color, 20 + index * 8);
  });
  return payload;
}

function patternPayload(pattern: Pattern): Uint8Array {
  unpackGlyphPixels(pattern.raster);
  if (
    !Number.isFinite(pattern.scale) ||
    pattern.scale <= 0 ||
    pattern.scale > 4096 ||
    !Number.isInteger(pattern.repetition) ||
    pattern.repetition < 0 ||
    pattern.repetition > 3
  )
    throw new RangeError('Invalid glyph build pattern');
  const payload = new Uint8Array(8 + pattern.raster.length);
  const view = new DataView(payload.buffer);
  view.setFloat32(0, pattern.scale, true);
  view.setUint32(4, pattern.repetition | (pattern.imageOverlay ? 0x100 : 0), true);
  payload.set(pattern.raster, 8);
  return payload;
}

/** Serializes UI settings without deriving masks, bounds, or pixels. */
export function encodeGlyphBuildRequest(settings: GlyphBuildSettings): Uint8Array {
  const { glyphId, basic, outline, shadow, gradient, innerShadow, pattern } = settings;
  if (!Number.isInteger(glyphId) || glyphId < 0 || glyphId > 0x10ffff || (glyphId >= 0xd800 && glyphId <= 0xdfff))
    throw new RangeError('Glyph ID must be a Unicode scalar');
  unpackGlyphPixels(basic);
  const records: Array<{ kind: number; payload: Uint8Array }> = [{ kind: 1, payload: basic }];
  if (outline) {
    if (!Number.isFinite(outline.width) || outline.width <= 0 || outline.width > 1024 || !validColor(outline.color))
      throw new RangeError('Invalid glyph build outline');
    if (outline.gradient && outline.pattern) throw new RangeError('Conflicting outline settings');
    const paint = outline.gradient
      ? gradientPayload(outline.gradient)
      : outline.pattern
        ? patternPayload(outline.pattern)
        : null;
    const payload = new Uint8Array(paint ? 9 + paint.length : 8);
    if (paint) {
      payload[8] = outline.gradient ? 1 : 2;
      payload.set(paint, 9);
    }
    new DataView(payload.buffer).setFloat32(0, outline.width, true);
    payload.set(outline.color, 4);
    records.push({ kind: 2, payload });
  }
  if (shadow) {
    const payload = shadowPayload(shadow, true);
    if (!shadow.baseOnly) new DataView(payload.buffer).setUint32(16, 0, true);
    records.push({ kind: 3, payload });
  }
  if (gradient && pattern) throw new RangeError('Conflicting glyph fill settings');
  if (gradient) records.push({ kind: gradient.imageOverlay ? 7 : 4, payload: gradientPayload(gradient) });
  if (innerShadow) records.push({ kind: 5, payload: shadowPayload(innerShadow, Boolean(innerShadow.composed)) });
  if (pattern) records.push({ kind: 6, payload: patternPayload(pattern) });
  records.sort((a, b) => a.kind - b.kind);
  const length = 20 + records.length * 8 + records.reduce((sum, record) => sum + record.payload.length, 0);
  if (length > 0xffffffff) throw new RangeError('Glyph build request is too large');
  const bytes = new Uint8Array(length);
  const view = new DataView(bytes.buffer);
  bytes.set([71, 66, 82, 81]); // GBRQ
  view.setUint16(4, 1, true);
  view.setUint32(8, glyphId, true);
  view.setUint32(12, length, true);
  view.setUint16(16, records.length, true);
  let offset = 20 + records.length * 8;
  records.forEach((record, index) => {
    const entry = 20 + index * 8;
    view.setUint16(entry, record.kind, true);
    view.setUint32(entry + 4, record.payload.length, true);
    bytes.set(record.payload, offset);
    offset += record.payload.length;
  });
  return bytes;
}

export function createGlyphFromSettings(settings: GlyphBuildSettings): Promise<Uint8Array> {
  return buildGlyphBinary(encodeGlyphBuildRequest(settings));
}

export type GlyphLevelBuildSettings = Omit<GlyphBuildSettings, 'glyphId'> & {
  textStroke?: {
    repairInterior?: boolean;
    fillTrimLeft: number;
    fillTrimTop: number;
    trimOffsetLeft: number;
    trimOffsetTop: number;
    pixels: PackedGlyphPixels;
  };
};

/** Combines full-state level requests into one version 2 glyph build request. */
export function encodeMultiLevelGlyphBuildRequest(glyphId: number, levels: GlyphLevelBuildSettings[]): Uint8Array {
  if (levels.some((level) => level.textStroke)) throw new RangeError('Cropped strokes require text mask mode');
  return encodeLevels(glyphId, levels);
}

function encodeLevels(glyphId: number, levels: GlyphLevelBuildSettings[]): Uint8Array {
  if (levels.length < 1 || levels.length > 64) throw new RangeError('Invalid glyph build level count');
  const encodedLevels = levels.map((level) => encodeGlyphBuildRequest({ ...level, glyphId }));
  const records: Array<{ level: number; kind: number; payload: Uint8Array }> = [];
  encodedLevels.forEach((encoded, level) => {
    const view = new DataView(encoded.buffer, encoded.byteOffset, encoded.byteLength);
    const count = view.getUint16(16, true);
    let offset = 20 + count * 8;
    for (let index = 0; index < count; index++) {
      const entry = 20 + index * 8;
      const length = view.getUint32(entry + 4, true);
      records.push({ level, kind: view.getUint16(entry, true), payload: encoded.subarray(offset, offset + length) });
      offset += length;
    }
    const stroke = levels[level].textStroke;
    if (stroke) {
      if (!levels[level].outline) throw new RangeError('Cropped stroke needs outline settings');
      unpackGlyphPixels(stroke.pixels);
      const payload = new Uint8Array(8 + stroke.pixels.length);
      const trims = [stroke.fillTrimLeft, stroke.fillTrimTop, stroke.trimOffsetLeft, stroke.trimOffsetTop];
      const header = new DataView(payload.buffer);
      trims.forEach((trim, index) => {
        if (!Number.isInteger(trim) || trim < -32768 || trim > 32767) throw new RangeError('Invalid stroke trim');
        header.setInt16(index * 2, trim, true);
      });
      payload.set(stroke.pixels, 8);
      records.push({ level, kind: stroke.repairInterior ? 9 : 8, payload });
    }
  });
  if (records.length > 448) throw new RangeError('Too many glyph build records');
  const length = 20 + records.length * 8 + records.reduce((sum, record) => sum + record.payload.length, 0);
  if (length > 0xffffffff) throw new RangeError('Glyph build request is too large');
  const bytes = new Uint8Array(length);
  const view = new DataView(bytes.buffer);
  bytes.set([71, 66, 82, 81]); // GBRQ
  view.setUint16(4, 2, true);
  view.setUint32(8, glyphId, true);
  view.setUint32(12, length, true);
  view.setUint16(16, records.length, true);
  let offset = 20 + records.length * 8;
  records.forEach((record, index) => {
    const entry = 20 + index * 8;
    view.setUint16(entry, record.kind, true);
    view.setUint16(entry + 2, record.level, true);
    view.setUint32(entry + 4, record.payload.length, true);
    bytes.set(record.payload, offset);
    offset += record.payload.length;
  });
  return bytes;
}

export function createMultiLevelGlyphFromSettings(
  glyphId: number,
  levels: GlyphLevelBuildSettings[]
): Promise<Uint8Array> {
  return buildGlyphBinary(encodeMultiLevelGlyphBuildRequest(glyphId, levels));
}

type CompositeSourceKind = 'text' | 'image' | 'textMask';

/** textMask uses basic coverage only. Legacy text requests keep the visible basic layer. */
export function encodeCompositeGlyphBuildRequest(
  glyphId: number,
  levels: GlyphLevelBuildSettings[],
  sourceKind: CompositeSourceKind
): Uint8Array {
  if (sourceKind !== 'text' && sourceKind !== 'image' && sourceKind !== 'textMask')
    throw new RangeError('Invalid composite glyph source kind');
  if (levels.some((level) => level.gradient?.imageOverlay))
    throw new RangeError('Image gradient overlay is not supported in composite requests');
  if (sourceKind !== 'textMask' && levels.some((level) => level.textStroke))
    throw new RangeError('Cropped strokes require text mask mode');
  const bytes = encodeLevels(glyphId, levels);
  const view = new DataView(bytes.buffer);
  view.setUint16(4, 3, true);
  view.setUint16(6, 1, true);
  view.setUint16(18, sourceKind === 'textMask' ? 2 : sourceKind === 'image' ? 1 : 0, true);
  return bytes;
}

export function createCompositeGlyphFromSettings(
  glyphId: number,
  levels: GlyphLevelBuildSettings[],
  sourceKind: CompositeSourceKind
): Promise<Uint8Array> {
  return buildGlyphBinary(encodeCompositeGlyphBuildRequest(glyphId, levels, sourceKind));
}
