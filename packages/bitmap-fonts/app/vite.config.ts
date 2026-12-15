import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  plugins: [react({ jsxImportSource: '@emotion/react' })],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      src: fileURLToPath(new URL('./src', import.meta.url))
    }
  },
  build: {
    outDir: '../../../apps/desktop/src/renderer/public/bitmap-font-editor',
    emptyOutDir: true,
    target: 'es2020'
  },
  worker: { format: 'es' }
});
