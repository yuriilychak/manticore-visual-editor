import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const WASM_SOURCE = Uint8Array.from(
  readFileSync(resolve(__dirname, '../../../../../wasm/maxrects-packer-algo.wasm'))
).buffer;
