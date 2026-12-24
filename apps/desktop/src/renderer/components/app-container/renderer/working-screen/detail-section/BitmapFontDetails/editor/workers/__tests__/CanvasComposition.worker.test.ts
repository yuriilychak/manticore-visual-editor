import { expect, jest, test } from '@jest/globals';
import { packAndComposePixels } from '@snowb/export-core/compositor-wasm';

jest.mock('@snowb/export-core/compositor-wasm', () => ({ packAndComposePixels: jest.fn() }));

test('packs and composes sources in one Rust call', async () => {
  const source = new Uint8Array([1, 0, 1, 0, 255, 0, 0, 255]);
  const atlas = new Uint8Array(4 + 8 * 8 * 4);
  atlas.set([8, 0, 8, 0]);
  const positions = [{ index: 0, x: 0, y: 0 }];
  jest.mocked(packAndComposePixels).mockResolvedValue({ atlas, positions });
  const posted: Array<{
    message: { id: number; atlas: Uint8Array; placements: ArrayBuffer };
    transfer: Transferable[];
  }> = [];
  Object.defineProperty(self, 'postMessage', {
    configurable: true,
    value: (
      message: { id: number; atlas: Uint8Array; placements: ArrayBuffer },
      options: { transfer: Transferable[] }
    ) => posted.push({ message, transfer: options.transfer })
  });
  await import('../CanvasComposition.worker');
  const handler = (self as unknown as { onmessage: (event: MessageEvent) => void }).onmessage;
  handler({ data: { id: 7, sources: [source] } } as MessageEvent);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(packAndComposePixels).toHaveBeenCalledWith([source], 2);
  const { placements } = posted[0].message;
  expect(posted[0].message).toEqual({ id: 7, atlas, placements });
  expect(new Uint8Array(placements)).toEqual(new Uint8Array([1, 0, 0, 0, 0, 0, 0, 0, 0, 0]));
  expect(posted[0].transfer).toEqual([atlas.buffer, placements]);
});
