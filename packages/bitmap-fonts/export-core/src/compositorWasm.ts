import { packGlyphPixels, unpackGlyphPixels, type PackedGlyphPixels } from './packedGlyphPixels';

export { packGlyphPixels, unpackGlyphPixels } from './packedGlyphPixels';
export type { PackedGlyphPixels } from './packedGlyphPixels';

export interface AtlasSource {
  pixels: Uint8Array;
  width: number;
  height: number;
}

export interface PackedAtlas {
  atlas: PackedGlyphPixels;
  positions: Array<{ index: number; x: number; y: number }>;
}

interface CompositorExports extends WebAssembly.Exports {
  memory: WebAssembly.Memory;
  alloc: (length: number) => number;
  dealloc: (pointer: number, length: number) => void;
  pack_compose_packed: (
    inputPointer: number,
    inputLength: number,
    resultPointer: number,
    resultLength: number
  ) => number;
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

const WASM_URL = new URL('../core/target/wasm32-unknown-unknown/release/bitmap_font_compositor.wasm', import.meta.url);
let wasmPromise: Promise<CompositorExports> | null = null;

async function getWasm(): Promise<CompositorExports> {
  wasmPromise ??= fetch(WASM_URL)
    .then(async (response) => {
      if (!response.ok) throw new Error(`Could not load bitmap font compositor: ${response.status}`);
      const module = await WebAssembly.instantiate(await response.arrayBuffer(), {});
      return module.instance.exports as CompositorExports;
    })
    .catch((error: unknown) => {
      wasmPromise = null;
      throw error;
    });
  return wasmPromise;
}

/** Stamps an upright glyph around a circular offset and returns its outer outline. */
export async function outlineGlyphPixels(source: PackedGlyphPixels, outlineWidth: number): Promise<PackedGlyphPixels> {
  return renderGlyphEffectPixels(source, outlineWidth, 'outline');
}

/** Returns a Gaussian blurred alpha mask with transparent padding. */
export async function blurGlyphPixels(source: PackedGlyphPixels, blur: number): Promise<PackedGlyphPixels> {
  return renderGlyphEffectPixels(source, blur, 'blur');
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
    offsets.length > 256 ||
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
  effect: 'outline' | 'blur'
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
  const padding = Math.ceil(effect === 'blur' ? Math.fround(radius * 3) : radius);
  const width = source.width + padding * 2;
  const height = source.height + padding * 2;
  if (width > 4096 || height > 4096) throw new RangeError('Glyph effect is too large');
  const outputLength = width * height * 4;
  const wasm = await getWasm();
  const inputPointer = wasm.alloc(source.pixels.length);
  const outputPointer = wasm.alloc(outputLength);
  try {
    new Uint8Array(wasm.memory.buffer).set(source.pixels, inputPointer);
    const render = effect === 'blur' ? wasm.blur_rgba_packed : wasm.outline_rgba_packed;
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

/** Packs the sources and composes one atlas in a single Rust call. */
export async function packAndComposePixels(sources: PackedGlyphPixels[]): Promise<PackedAtlas | null> {
  if (sources.length > 32768) throw new RangeError('Too many bitmap font atlas sources');
  const decoded = sources.map(unpackGlyphPixels);
  const pixelLength = decoded.reduce((total, source) => {
    if (
      !Number.isInteger(source.width) ||
      !Number.isInteger(source.height) ||
      source.width < 0 ||
      source.height < 0 ||
      source.width > 0xffff ||
      source.height > 0xffff ||
      source.pixels.length !== source.width * source.height * 4
    )
      throw new RangeError('Invalid bitmap font atlas source');
    return total + source.pixels.length;
  }, 0);
  const headerLength = 2 + sources.length * 8;
  const inputLength = headerLength + pixelLength;
  if (inputLength > 0xffffffff) throw new RangeError('Bitmap font atlas source data is too large');
  const wasm = await getWasm();
  const resultPointer = wasm.alloc(12);
  let inputPointer = 0;
  let outputPointer = 0;
  let outputLength = 0;
  try {
    inputPointer = wasm.alloc(inputLength);
    const bytes = new Uint8Array(wasm.memory.buffer);
    const view = new DataView(wasm.memory.buffer);
    view.setUint16(inputPointer, sources.length, true);
    let pixelOffset = 0;
    decoded.forEach((source, index) => {
      const offset = inputPointer + 2 + index * 8;
      view.setUint16(offset, source.width, true);
      view.setUint16(offset + 2, source.height, true);
      view.setUint32(offset + 4, pixelOffset, true);
      bytes.set(source.pixels, inputPointer + headerLength + pixelOffset);
      pixelOffset += source.pixels.length;
    });
    const status = wasm.pack_compose_packed(inputPointer, inputLength, resultPointer, 12);
    if (status === 1) return null;
    if (status !== 0) throw new Error(`Bitmap font atlas packing failed (${status})`);
    const result = new DataView(wasm.memory.buffer);
    outputPointer = result.getUint32(resultPointer, true);
    outputLength = result.getUint32(resultPointer + 4, true);
    const size = result.getUint32(resultPointer + 8, true);
    const positionsLength = sources.length * 6;
    if (size < 1 || size > 4096 || outputLength !== positionsLength + size * size * 4)
      throw new Error('Invalid bitmap font atlas result');
    const positions: PackedAtlas['positions'] = [];
    for (let index = 0; index < sources.length; index++) {
      const offset = outputPointer + index * 6;
      positions.push({
        index: result.getUint16(offset, true),
        x: result.getUint16(offset + 2, true),
        y: result.getUint16(offset + 4, true)
      });
    }
    const atlas = packGlyphPixels({
      pixels: new Uint8Array(wasm.memory.buffer, outputPointer + positionsLength, size * size * 4),
      width: size,
      height: size
    });
    return { atlas, positions };
  } finally {
    if (outputPointer) wasm.dealloc(outputPointer, outputLength);
    if (inputPointer) wasm.dealloc(inputPointer, inputLength);
    wasm.dealloc(resultPointer, 12);
  }
}
