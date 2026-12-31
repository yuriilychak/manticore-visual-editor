import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  root: 'src/renderer',
  plugins: [react()],
  resolve: {
    alias: {
      '@manticore/project/types': fileURLToPath(new URL('../../packages/project/src/types.ts', import.meta.url)),
      '@manticore/project/constants': fileURLToPath(new URL('../../packages/project/src/constants.ts', import.meta.url)),
      '@manticore/project/image-polygon-settings': fileURLToPath(new URL('../../packages/project/src/image-polygon-settings.ts', import.meta.url)),
      '@manticore/project': fileURLToPath(new URL('../../packages/project/src/index.ts', import.meta.url)),
      '@bitmap-font': fileURLToPath(new URL('./src/renderer/components/app-container/renderer/working-screen/detail-section/bitmap-font-details/edit-bitmap-font-dialog/edit-content', import.meta.url)),
      'atlas-output-pipeline': fileURLToPath(new URL('../../packages/texture/atlas-output-pipeline/src/index.ts', import.meta.url)),
      'atlas-packer': fileURLToPath(new URL('../../packages/texture/atlas-packer/src/index.ts', import.meta.url)),
      'polygon-pack': fileURLToPath(new URL('../../packages/texture/polygon-pack/adapter/src/index.ts', import.meta.url)),
      'texture-atlas-clusterizer': fileURLToPath(new URL('../../packages/texture/texture-atlas-clusterizer/adapter/src/index.ts', import.meta.url)),
      'image-polygonizer/alpha-bounds': fileURLToPath(new URL('../../packages/texture/image-polygonizer/adapter/src/alpha-bounds.ts', import.meta.url)),
      'image-polygonizer': fileURLToPath(new URL('../../packages/texture/image-polygonizer/adapter/src/index.ts', import.meta.url)),
      'ray-casting': fileURLToPath(new URL('../../packages/texture/ray-casting/adapter/src/index.ts', import.meta.url)),
      'delaunay-triangulation': fileURLToPath(new URL('../../packages/texture/delaunay-triangulation/adapter/src/index.ts', import.meta.url)),
      'maxrects-packer/rectangles': fileURLToPath(new URL('../../packages/texture/maxrects-packer/adapter/src/rectangles.ts', import.meta.url)),
      'maxrects-packer': fileURLToPath(new URL('../../packages/texture/maxrects-packer/adapter/src/index.ts', import.meta.url))
    }
  },
  base: './',
  build: {
    // Dev workers need a live URL. Packaged Electron workers need embedded bytes.
    assetsInlineLimit: (file) => file.endsWith('/atlas-rasterizer-algo.wasm') ? true : undefined,
    outDir: '../../dist/renderer',
    emptyOutDir: true
  }
});
