import { defineConfig } from 'vitest/config';
import path from 'node:path';

const r = (p: string) => path.resolve(import.meta.dirname, p);

export default defineConfig({
  resolve: {
    alias: {
      '@atlas/shared': r('packages/shared/src/index.ts'),
      '@atlas/core': r('packages/core/src/index.ts'),
      '@atlas/render': r('packages/render/src/index.ts'),
      '@atlas/tools': r('packages/tools/src/index.ts'),
    },
  },
  test: {
    include: ['packages/*/test/**/*.test.ts', 'tests/**/*.test.ts'],
    testTimeout: 120_000,
    hookTimeout: 120_000,
    pool: 'forks',
  },
});
