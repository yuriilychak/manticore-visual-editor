import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

import { NativeTools } from '../../../../../project/src/native-tools';
import { type ComposeFont, bindNativeCompositor, nativeCompose, packBakedGlyphLevels } from '../../src/compositor';
import { MAX_GRADIENT_STOPS, packGlyphPixels, unpackGlyphPixels } from '../../src/packedGlyphPixels';
import type {
  AppliedGlyphChange,
  CompositeGlyphFillLayer,
  GlyphPreviewDrawCommand,
  PackedGlyphPixels
} from '../../src/types';

export * from '../../src/compositor';

const RELEASE = new URL('../../../../../../native/target/release/', import.meta.url);
const TOOLS = new NativeTools(fileURLToPath(new URL('manticore-tools', RELEASE)));
const invoke: ComposeFont = async (operation, inputs) => {
  try {
    return await TOOLS.composeFont(operation, inputs);
  } catch (cause) {
    if (!(cause instanceof Error)) throw cause;
    throw new RangeError(cause.message, { cause });
  }
};
// tsx loads desktop test helpers through CommonJS and standalone scripts through ESM.
bindNativeCompositor(invoke);
createRequire(import.meta.url)('@snowb/export-core/compositor').bindNativeCompositor(invoke);
export function stopCompositor() {
  TOOLS.stop();
}

// Component probes only. Keep these low-level operations out of desktop IPC.
function probe(operation: string, input: Uint8Array, ...args: number[]) {
  const result = spawnSync(
    fileURLToPath(new URL('examples/glyph_fixture', RELEASE)),
    [operation, ...args.map(String)],
    { input, maxBuffer: 128 * 1024 * 1024 }
  );
  if (result.error) throw result.error;
  if (result.status !== 0) throw new RangeError(result.stderr.toString().trim());
  return Uint8Array.from(result.stdout);
}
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

export async function getCompositeGlyphLayer(
  binary: Uint8Array,
  level: number,
  kind: 'outline' | 'shadow' | 'pattern' | 'innerShadow'
): Promise<PackedGlyphPixels> {
  if (!Number.isInteger(level) || level < 0 || level > 0xffff) throw new RangeError('Invalid glyph level');
  if (kind !== 'outline' && kind !== 'shadow' && kind !== 'pattern' && kind !== 'innerShadow')
    throw new RangeError('Invalid composite effect layer kind');
  const sectionKind = kind === 'outline' ? 2 : kind === 'shadow' ? 4 : kind === 'pattern' ? 12 : 13;
  return probe('layer', binary, level, sectionKind);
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
  const output = probe(
    'descriptor',
    binary,
    level,
    kind === 'outline' ? 2 : kind === 'shadow' ? 4 : kind === 'imageOverlay' ? 7 : kind === 'pattern' ? 12 : 13
  );
  const view = new DataView(output.buffer);
  const xOffset = view.getFloat32(0, true);
  const yOffset = view.getFloat32(4, true);
  const tint = view.getUint32(8, false);
  const mode = view.getUint32(12, true);
  if (
    !Number.isFinite(xOffset) ||
    !Number.isFinite(yOffset) ||
    (kind === 'outline'
      ? mode > 1 || (mode === 1 && tint !== 0)
      : mode !== (kind === 'pattern' || kind === 'imageOverlay' ? 1 : 0))
  )
    throw new Error('Invalid composite effect draw metadata');
  const pixels = output.subarray(16);
  unpackGlyphPixels(pixels);
  return { xOffset, yOffset, tint, blend: 'source-over', intrinsicColor: mode === 1, pixels };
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
  return probe('raster', request);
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
  return probe('gradientLayer', binary, level, index);
}
async function readCompositeGlyphFillLayers(
  binary: Uint8Array,
  level: number,
  tagged: boolean
): Promise<CompositeGlyphFillLayer[]> {
  if (!Number.isInteger(level) || level < 0 || level > 0xffff) throw new RangeError('Invalid glyph level');
  const output = probe(tagged ? 'fills' : 'gradients', binary, level);
  const view = new DataView(output.buffer);
  const count = view.getUint16(0, true);
  if (count < 1 || count > MAX_GRADIENT_STOPS || view.getUint16(2, true) !== 0)
    throw new Error('Invalid composite fill draw order');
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
export async function getGlyphPreviewDrawList(binary: Uint8Array): Promise<GlyphPreviewDrawCommand[]> {
  const output = probe('drawList', binary);
  const outputLength = output.length;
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
}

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

  return decodeAppliedGlyphChanges((await nativeCompose('changes', [input]))[0]);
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
  return packGlyphPixels({
    ...source,
    pixels: probe('inner', source.pixels, source.width, source.height, blur, offsetX, offsetY)
  });
}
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
  return packGlyphPixels({
    ...source,
    pixels: probe('color', source.pixels, source.width, source.height, blur, offsetX, offsetY, color)
  });
}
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
  return packGlyphPixels({
    ...mask,
    pixels: probe(
      'pattern',
      Buffer.concat([mask.pixels, pattern.pixels]),
      mask.width,
      mask.height,
      pattern.width,
      pattern.height,
      scale,
      modes[repetition]
    )
  });
}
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
  return packGlyphPixels({
    ...decoded,
    pixels: probe('gradient', decoded.pixels, decoded.width, decoded.height, kind, angle, index, ...offsets)
  });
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
  return packGlyphPixels({ width, height, pixels: probe(effect, source.pixels, source.width, source.height, amount) });
}
export async function packBakedGlyphs(glyphs: Uint8Array[], level = 0) {
  const packed = await packBakedGlyphLevels(glyphs.map((binary) => ({ binary, level })));
  if (!packed) return null;
  return { atlas: packed.atlas, placements: packed.placements.map(({ level: _, ...placement }) => placement) };
}
