import { expect, jest, test } from '@jest/globals';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { createTextureAtlasClusterizer } from 'texture-atlas-clusterizer';
import { createTextureCompressor } from 'texture-compressor';

import { AtlasPreviewBuilder } from '../AtlasPreview/AtlasPreviewBuilder';

jest.mock(
  'atlas-packer',
  () => ({
    packAtlasImagesWithPolygons: async () => ({
      width: 8,
      height: 8,
      items: [{ id: 7, x: 2, y: 2, localX: 0, localY: 0, rotated: false }]
    })
  }),
  { virtual: true }
);
jest.mock('texture-atlas-clusterizer', () => ({ createTextureAtlasClusterizer: jest.fn() }), { virtual: true });
jest.mock('texture-compressor', () => ({ createTextureCompressor: jest.fn() }), { virtual: true });

test.each([true, false])('sprite output saves five variants together only on success (fail=%s)', async (fail) => {
  const source = createCanvas(4, 4);
  source.getContext('2d').fillRect(0, 0, 4, 4);
  Object.defineProperty(globalThis, 'OffscreenCanvas', { value: createCanvas, configurable: true });
  Object.defineProperty(globalThis, 'createImageBitmap', {
    value: async () => Object.assign(source, { close: jest.fn() }),
    configurable: true
  });
  Object.defineProperty(URL, 'createObjectURL', { value: jest.fn(() => 'blob:preview'), configurable: true });
  const saveTextureAtlas = jest.fn();
  Object.defineProperty(window, 'manticore', {
    configurable: true,
    value: {
      loadImageMetadata: async () => ({
        format: 'png',
        croppedWidth: 4,
        croppedHeight: 4,
        polygonSettings: {
          crop: { x: 0, y: 0, width: 4, height: 4 },
          offset: 0,
          colorMargin: true
        }
      }),
      loadImageSource: async () => new ArrayBuffer(0),
      saveTextureAtlas
    }
  });
  const terminate = jest.fn();
  const applyColorMargins = jest.fn<(pixels: Uint8ClampedArray, width: number, sprites: unknown) => Promise<void>>(
    async (pixels) => {
      pixels.set([22, 31, 81, 0]);
    }
  );
  jest.mocked(createTextureAtlasClusterizer).mockResolvedValue({ applyColorMargins, terminate } as never);
  const compress = jest.fn(async (format: string, { pixels, debug }: { pixels: Uint8Array; debug: boolean }) => {
    expect(debug).toBe(true);
    expect(Array.from(pixels.slice(0, 4))).toEqual([22, 31, 81, 0]);
    if (fail && format === 'etc2') throw new Error('compression failed');
    return { width: 8, height: 8, data: new Uint8Array([format === 'etc2' ? 2 : 1]), debugRgba: pixels };
  });
  jest.mocked(createTextureCompressor).mockResolvedValue({ compress } as never);
  const builder = new AtlasPreviewBuilder({
    atlasIndex: 0,
    atlasId: 42,
    projectPath: '/project',
    imageIds: [7],
    updateProgress: jest.fn()
  });
  if (fail) {
    await expect(builder.build()).rejects.toThrow('compression failed');
    expect(saveTextureAtlas).not.toHaveBeenCalled();
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  } else {
    const { png, quad } = await builder.build();
    expect(saveTextureAtlas).toHaveBeenCalledWith(
      '/project',
      42,
      {
        png: png.data,
        dxt5: new Uint8Array([1]).buffer,
        etc2: new Uint8Array([2]).buffer,
        dxt5Preview: png.data,
        etc2Preview: png.data
      },
      quad
    );
    const image = await loadImage(Buffer.from(png.data));
    expect([image.width, image.height]).toEqual([8, 8]);
    expect(png.url).toBe('blob:preview');
  }
  expect(applyColorMargins).toHaveBeenCalledWith(expect.any(Uint8ClampedArray), 8, [
    { x: 2, y: 2, width: 4, height: 4, scaleFix: true }
  ]);
  expect(terminate).toHaveBeenCalledTimes(1);
  expect(compress).toHaveBeenCalledTimes(2);
});
