import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export async function loadCompositorBytes(): Promise<ArrayBuffer> {
  const path = resolve(
    __dirname,
    '../../../../../packages/bitmap-fonts/export-core/core/target/wasm32-unknown-unknown/release/bitmap_font_compositor.wasm'
  );
  return Uint8Array.from(await readFile(path)).buffer;
}
