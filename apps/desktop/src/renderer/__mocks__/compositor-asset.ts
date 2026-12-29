import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export async function loadCompositorBytes(): Promise<ArrayBuffer> {
  const path = resolve(
    __dirname,
    '../../../../../wasm/bitmap-font-compositor.wasm'
  );
  return Uint8Array.from(await readFile(path)).buffer;
}
