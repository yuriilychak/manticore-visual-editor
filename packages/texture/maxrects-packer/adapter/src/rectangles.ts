import { WASM_SOURCE } from './wasm_asset';
import WasmWrapper from './wasm-wrapper';

export type PackRectangle = { height: number; id: number; width: number };
export type PackedRectangle = PackRectangle & { rotated: boolean; x: number; y: number };

/** A rectangle that can be placed on a texture atlas page. */
export interface PackableRectangle {
  width: number;
  height: number;
  x: number;
  y: number;
}

export interface PackingResult<T extends PackableRectangle> {
  pageIndex: number;
  rectangles: T[];
  width: number;
  height: number;
}

export type PackingProgressCallback = (completed: number, total: number) => void;

const WASM = new WasmWrapper();
let initialization: Promise<void> | undefined;

const ready = async (): Promise<void> => {
  initialization ??= (async () => {
    const bytes = WASM_SOURCE instanceof URL ? await (await fetch(WASM_SOURCE)).arrayBuffer() : WASM_SOURCE;
    await WASM.initBuffer(bytes);
  })();
  await initialization;
};

/** A 12-bit dimension uses zero for 4096; coordinate zero remains zero. */
const dimension = (value: number, label: string): number => {
  if (!Number.isInteger(value) || value < 1 || value > 4096)
    throw new RangeError(`${label} must be an integer from 1 to 4096.`);
  return value === 4096 ? 0 : value;
};

const atlasSize = (value: number): number => {
  if (!Number.isInteger(value) || value < 1 || value > 4096)
    throw new RangeError('Atlas size must be an integer from 1 to 4096.');
  return value;
};

const serialize = (rectangles: readonly { width: number; height: number }[]): Uint8Array => {
  if (rectangles.length > 32768) throw new RangeError('An atlas can contain at most 32768 rectangles.');
  const bytes = new Uint8Array(rectangles.length * 3);
  rectangles.forEach((rectangle, index) => {
    const width = dimension(rectangle.width, `Rectangle ${index} width`);
    const height = dimension(rectangle.height, `Rectangle ${index} height`);
    const offset = index * 3;
    bytes[offset] = width & 0xff;
    bytes[offset + 1] = (width >>> 8) | ((height & 0x0f) << 4);
    bytes[offset + 2] = height >>> 4;
  });
  return bytes;
};

type Position = { index: number; x: number; y: number; rotated: boolean };
export type PackOutcome<T> = { rectangles: T[]; overflow: boolean };

const deserialize = (bytes: Uint8Array, count: number): PackOutcome<Position> => {
  if (bytes.length < 3 || (bytes[0] & ~1) !== 0) throw new Error('Invalid atlas packing result.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const placedCount = view.getUint16(1, true);
  if (placedCount > count || bytes.length !== 3 + placedCount * 5) throw new Error('Invalid atlas packing result.');
  const rectangles = Array.from({ length: placedCount }, (_, item) => {
    const offset = 3 + item * 5;
    const indexAndRotation = view.getUint16(offset, true);
    const index = indexAndRotation & 0x7fff;
    if (index >= count) throw new Error('Invalid atlas packing index.');
    return {
      index,
      x: bytes[offset + 2] | ((bytes[offset + 3] & 0x0f) << 8),
      y: (bytes[offset + 3] >>> 4) | (bytes[offset + 4] << 4),
      rotated: (indexAndRotation & 0x8000) !== 0
    };
  });
  return { rectangles, overflow: (bytes[0] & 1) !== 0 };
};

/** Pack a fixed square using Rust MaxRects, with optional rotation. */
export async function packRectanglesDetailed(
  rectangles: readonly PackRectangle[],
  size: number,
  allowRotation = true
): Promise<PackOutcome<PackedRectangle>> {
  const side = atlasSize(size);
  const input = serialize(rectangles);
  await ready();
  const outcome = deserialize(WASM.packFixed(input, side, allowRotation), rectangles.length);
  return {
    rectangles: outcome.rectangles.map(({ index, x, y, rotated }) => ({ ...rectangles[index], x, y, rotated })),
    overflow: outcome.overflow
  };
}

/** Find the smallest power-of-two square using Rust MaxRects. */
export async function packAutoDetailed<T extends PackableRectangle>(list: T[]): Promise<PackOutcome<T>> {
  const input = serialize(list);
  await ready();
  const outcome = deserialize(WASM.packAuto(input), list.length);
  return {
    rectangles: outcome.rectangles.map(({ index, x, y }) => ({ ...list[index], x, y })),
    overflow: outcome.overflow
  };
}

export async function packRectangles(
  rectangles: readonly PackRectangle[],
  size: number,
  allowRotation = true
): Promise<PackedRectangle[] | null> {
  const outcome = await packRectanglesDetailed(rectangles, size, allowRotation);
  return outcome.overflow ? null : outcome.rectangles;
}

export async function tryPackAuto<T extends PackableRectangle>(list: T[]): Promise<T[] | null> {
  const outcome = await packAutoDetailed(list);
  return outcome.overflow ? null : outcome.rectangles;
}

export async function packAuto<T extends PackableRectangle>(list: T[]): Promise<T[]> {
  const placements = await tryPackAuto(list);
  if (!placements) throw new RangeError('Rectangles do not fit in a 4096 px atlas.');
  return placements;
}
