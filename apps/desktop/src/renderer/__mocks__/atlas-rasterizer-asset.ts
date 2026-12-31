import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const bytes = readFileSync(resolve(__dirname, '../../../../../wasm/atlas-rasterizer-algo.wasm'));
export default 'data:application/wasm;base64,' + bytes.toString('base64');
