import { expect, jest, test } from '@jest/globals';
import { createCanvas } from '@napi-rs/canvas';

import { AtlasPreviewBuilder } from '../atlas-preview/atlas-preview-builder';

jest.mock(
  'atlas-packer',
  () => ({
    packAtlasImagesWithPolygons: async () => ({
      width: 32,
      height: 32,
      items: [{ id: 7, x: 2, y: 2, localX: 0, localY: 0, rotated: false }]
    })
  }),
  { virtual: true }
);
test.each([true, false])('sprite output submits one raw page with quad and awaits storage (fail=%s)', async (fail) => {
  const source = createCanvas(4, 4);
  source.getContext('2d').fillRect(0, 0, 4, 4);
  Object.defineProperty(globalThis, 'OffscreenCanvas', { value: createCanvas, configurable: true });
  Object.defineProperty(globalThis, 'createImageBitmap', {
    value: async () => Object.assign(source, { close: jest.fn() }),
    configurable: true
  });
  Object.defineProperty(URL, 'createObjectURL', { value: jest.fn(() => 'blob:preview'), configurable: true });
  const saveTextureAtlas = jest.fn<(...args: unknown[]) => Promise<void>>(async () => {
    if (fail) throw new Error('compression failed');
  });
  Object.defineProperty(window, 'manticore', {
    configurable: true,
    value: {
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
      saveTextureAtlas
    }
  });
  const builder = new AtlasPreviewBuilder({
    atlasIndex: 0,
    atlasId: 42,
    projectPath: '/project',
    imageIds: [7],
    updateProgress: jest.fn()
  });
  if (fail) await expect(builder.build()).rejects.toThrow('compression failed');
  else await builder.build();
  expect(saveTextureAtlas).toHaveBeenCalledWith(
    '/project',
    42,
    {
      assetId: 42,
      name: 'atlas',
      width: 32,
      height: 32,
      marginsApplied: false,
      includeCompressedPreviews: true,
      pixels: expect.any(Uint8Array),
      sprites: [{ x: 2, y: 2, width: 4, height: 4, scaleFix: true }]
    },
    expect.objectContaining({ width: 32, height: 32 }),
    expect.any(Function),
    { 7: '1/2' }
  );
});
