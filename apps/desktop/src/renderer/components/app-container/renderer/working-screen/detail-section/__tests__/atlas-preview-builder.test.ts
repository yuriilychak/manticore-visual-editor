import { expect, jest, test } from '@jest/globals';
import type { DecodeSpriteCrop } from '@manticore/project/types';

import { AtlasPreviewBuilder } from '../atlas-preview/atlas-preview-builder';
import { readSpriteCrop } from '../atlas-preview/decode-sprite';

function makeFrame(width: number, height: number, pixels: Uint8Array, format = 'RGBA') {
  return {
    format,
    codedWidth: width,
    codedHeight: height,
    displayWidth: width,
    displayHeight: height,
    colorSpace: { primaries: 'bt709', transfer: 'iec61966-2-1' },
    close: jest.fn(),
    copyTo: async (target: Uint8Array, { rect }: { rect: { x: number; y: number; width: number; height: number } }) => {
      for (let row = 0; row < rect.height; row++) {
        const start = ((row + rect.y) * width + rect.x) * 4;
        target.set(pixels.subarray(start, start + rect.width * 4), row * rect.width * 4);
      }
    }
  } as unknown as VideoFrame;
}

test.each([true, false])(
  'native output supplies only the requested browser crop and awaits storage (fail=%s)',
  async (fail) => {
    const frame = makeFrame(4, 4, new Uint8Array(64).fill(255));
    const close = jest.fn();
    Object.defineProperty(globalThis, 'ImageDecoder', {
      value: class {
        close = close;
        decode = async () => ({ image: frame });
      },
      configurable: true
    });
    Object.defineProperty(URL, 'createObjectURL', { value: jest.fn(() => 'blob:preview'), configurable: true });
    const renderSprites = jest.fn(async (...args: unknown[]) => {
      const decode = args[6] as DecodeSpriteCrop;
      const bytes = await decode({ id: 7, x: 1, y: 1, width: 2, height: 2 });
      expect(bytes).toEqual(Uint8Array.of(0, ...new Uint8Array(16).fill(255)));
      if (fail) throw new Error('storage failed');
      return true;
    });
    Object.defineProperty(window, 'manticore', {
      configurable: true,
      value: {
        packAtlas: async () => ({
          width: 32,
          height: 32,
          items: [{ id: 7, x: 2, y: 2, localX: 0, localY: 0, rotated: false }]
        }),
        loadImageMetadata: async () => ({
          format: 'png',
          atlasInputVersion: '1/2',
          croppedWidth: 4,
          croppedHeight: 4,
          polygonSettings: {
            crop: { x: 0, y: 0, width: 4, height: 4 },
            offset: 0,
            colorMargin: true
          }
        }),
        loadImageSource: async () => new ArrayBuffer(0),
        renderSprites
      }
    });
    const builder = new AtlasPreviewBuilder({
      atlasIndex: 0,
      atlasId: 42,
      projectPath: '/project',
      imageIds: [7],
      updateProgress: jest.fn()
    });
    if (fail) await expect(builder.build()).rejects.toThrow('storage failed');
    else await builder.build();
    expect(close).toHaveBeenCalledTimes(1);
    expect(frame.close).toHaveBeenCalledTimes(1);
    expect(renderSprites).toHaveBeenCalledWith(
      '/project',
      42,
      expect.objectContaining({ width: 32, height: 32 }),
      { 7: '1/2' },
      expect.any(Function),
      expect.any(String),
      expect.any(Function),
      undefined
    );
  }
);

test('raw browser crops retain faint RGB and label the native unpack format', async () => {
  const frame = makeFrame(2, 1, Uint8Array.of(0, 0, 0, 0, 38, 56, 4, 2), 'BGRA');
  const rect = { id: 1, x: 1, y: 0, width: 1, height: 1 };
  expect(await readSpriteCrop(frame, rect, false)).toEqual(Uint8Array.of(1, 38, 56, 4, 2));
  expect(await readSpriteCrop(frame, rect, true)).toEqual(Uint8Array.of(5, 38, 56, 4, 2));
});

test('cancelling during metadata loading stops the batch before packing', async () => {
  const controller = new AbortController();
  const cancelAtlas = jest.fn(async () => {});
  const renderSprites = jest.fn();
  const loadImageMetadata = jest.fn(async () => {
    controller.abort();
    return {};
  });
  const previous = Object.getOwnPropertyDescriptor(window, 'manticore');
  Object.defineProperty(window, 'manticore', {
    configurable: true,
    value: { cancelAtlas, loadImageMetadata, loadImageSource: jest.fn(), renderSprites }
  });
  try {
    const builder = new AtlasPreviewBuilder({
      atlasIndex: 0,
      atlasId: 42,
      imageIds: [1, 2, 3, 4, 5, 6],
      projectPath: '/project',
      updateProgress: jest.fn(),
      signal: controller.signal
    });
    await expect(builder.build()).rejects.toMatchObject({ name: 'AbortError' });
    expect(loadImageMetadata).toHaveBeenCalledTimes(1);
    expect(cancelAtlas).toHaveBeenCalledTimes(1);
    expect(renderSprites).not.toHaveBeenCalled();
  } finally {
    if (previous) Object.defineProperty(window, 'manticore', previous);
    else Reflect.deleteProperty(window, 'manticore');
  }
});
