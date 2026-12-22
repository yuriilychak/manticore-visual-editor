import { expect, jest, test } from '@jest/globals';
import { packAndComposePixels } from '@snowb/export-core/compositor-wasm';

jest.mock('@snowb/export-core/compositor-wasm', () => ({ packAndComposePixels: jest.fn() }));

test('packs and composes sources in one Rust call', async () => {
  const source = { width: 1, height: 1, pixels: new Uint8Array([255, 0, 0, 255]) };
  const pixels = new Uint8Array(8 * 8 * 4);
  const positions = [{ index: 0, x: 0, y: 0 }];
  jest.mocked(packAndComposePixels).mockResolvedValue({ size: 8, positions, pixels });
  const posted: Array<{ message: { id: number; pixels: Uint8Array }; transfer: Transferable[] }> = [];
  Object.defineProperty(self, 'postMessage', {
    configurable: true,
    value: (message: { id: number; pixels: Uint8Array }, options: { transfer: Transferable[] }) =>
      posted.push({ message, transfer: options.transfer })
  });
  await import('../CanvasComposition.worker');
  const handler = (self as unknown as { onmessage: (event: MessageEvent) => void }).onmessage;
  handler({ data: { id: 7, sources: [source] } } as MessageEvent);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(packAndComposePixels).toHaveBeenCalledWith([source]);
  expect(posted[0].message).toEqual({ id: 7, size: 8, positions, pixels });
  expect(posted[0].transfer).toEqual([pixels.buffer]);
});
