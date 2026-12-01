import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  root: path.resolve(import.meta.dirname),
  base: './',
  plugins: [react()],
  resolve: {
    alias: { '@atlas/shared': path.resolve(import.meta.dirname, '../../packages/shared/src/index.ts') },
  },
  build: {
    outDir: path.resolve(import.meta.dirname, '../../dist/renderer'),
    emptyOutDir: true,
    target: 'chrome130',
    chunkSizeWarningLimit: 2000,
  },
  server: { port: 5199, strictPort: true },
});
