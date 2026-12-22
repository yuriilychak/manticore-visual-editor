export interface AtlasSource {
  pixels: Uint8Array;
  width: number;
  height: number;
}

export interface PackedAtlas {
  size: number;
  pixels: Uint8Array;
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

/** Packs the sources and composes one atlas in a single Rust call. */
export async function packAndComposePixels(sources: AtlasSource[]): Promise<PackedAtlas | null> {
  if (sources.length > 32768) throw new RangeError('Too many bitmap font atlas sources');
  const pixelLength = sources.reduce((total, source) => {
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
    sources.forEach((source, index) => {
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
    const pixels = new Uint8Array(wasm.memory.buffer, outputPointer + positionsLength, size * size * 4).slice();
    return { size, pixels, positions };
  } finally {
    if (outputPointer) wasm.dealloc(outputPointer, outputLength);
    if (inputPointer) wasm.dealloc(inputPointer, inputLength);
    wasm.dealloc(resultPointer, 12);
  }
}
