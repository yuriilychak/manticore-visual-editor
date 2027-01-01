import commonjs from '@rollup/plugin-commonjs';
import { nodeResolve } from '@rollup/plugin-node-resolve';
import typescript from '@rollup/plugin-typescript';
import { readFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'rollup';

const EXTERNAL = [
  'electron',
  '@napi-rs/canvas',
  'fontkit',
  ...builtinModules,
  ...builtinModules.map((name) => `node:${name}`)
];
const WORKSPACE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export default defineConfig({
  input: {
    main: 'src/main.ts',
    preload: 'src/preload.ts'
  },
  external: EXTERNAL,
  output: {
    dir: 'dist',
    format: 'cjs',
    entryFileNames: '[name].cjs',
    sourcemap: true
  },
  plugins: [
    {
      name: 'atlas-worker',
      buildStart() {
        const worker = path.join(WORKSPACE_ROOT, 'packages/texture/atlas-output-pipeline/dist/worker.mjs');
        this.addWatchFile(worker);
        this.emitFile({ type: 'asset', fileName: 'atlas-worker.mjs', source: readFileSync(worker) });
      }
    },
    nodeResolve({ preferBuiltins: true }),
    commonjs(),
    typescript({
      // Resolve patterns from the workspace root: project sources are outside
      // the desktop package and can also be reached through its workspace link.
      filterRoot: WORKSPACE_ROOT,
      include: [
        'apps/desktop/src/main.ts',
        'apps/desktop/src/native-tools.ts',
        'apps/desktop/src/preload.ts',
        'packages/project/src/**/*.ts',
        'packages/texture/atlas-output-pipeline/src/index.ts',
        'packages/texture/atlas-output-pipeline/src/node.ts'
      ],
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'Bundler',
      baseUrl: WORKSPACE_ROOT,
      paths: {
        '@manticore/project': ['packages/project/src/index.ts'],
        '@manticore/project/*': ['packages/project/src/*']
      },
      allowSyntheticDefaultImports: true,
      esModuleInterop: true,
      tsconfig: false
    })
  ]
});
