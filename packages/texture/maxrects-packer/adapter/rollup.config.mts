import typescript from '@rollup/plugin-typescript';
import terser from '@rollup/plugin-terser';
import dts from 'rollup-plugin-dts';
import { defineConfig } from 'rollup';

const relocateWasmUrl = () => ({
  name: 'relocate-wasm-url',
  renderChunk(code: string) {
    return code.replaceAll('../../../../../wasm/maxrects-packer-algo.wasm', '../wasm/maxrects-packer-algo.wasm');
  }
});

export default defineConfig([
  // Main library (minified)
  {
    input: 'src/index.ts',
    output: {
      file: '../../../../lib/maxrects-packer.js',
      format: 'esm',
      sourcemap: true
    },
    plugins: [
      typescript({ compilerOptions: { declaration: false, declarationDir: undefined } }),
      relocateWasmUrl(),
      terser()
    ]
  },
  // Bundled type declarations
  {
    input: 'src/index.ts',
    output: {
      file: '../../../../lib/maxrects-packer.d.ts',
      format: 'esm'
    },
    plugins: [dts()]
  }
]);
