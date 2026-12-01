#!/usr/bin/env node
/** Build: CLI, servidor MCP e processo principal/preload do Electron via esbuild; renderer via Vite. */
import { build } from 'esbuild';
import { execSync } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const r = (p) => path.join(root, p);
const only = process.argv.slice(2);
const want = (k) => !only.length || only.includes(k);

const alias = {
  '@atlas/shared': r('packages/shared/src/index.ts'),
  '@atlas/core': r('packages/core/src/index.ts'),
  '@atlas/render': r('packages/render/src/index.ts'),
  '@atlas/tools': r('packages/tools/src/index.ts'),
};
const common = { bundle: true, platform: 'node', target: 'node20', format: 'cjs', alias, sourcemap: true, logLevel: 'warning', legalComments: 'none' };

mkdirSync(r('dist'), { recursive: true });
if (want('cli')) {
  await build({ ...common, entryPoints: [r('packages/cli/src/index.ts')], outfile: r('dist/cli.cjs') });
  console.log('✓ dist/cli.cjs');
}
if (want('mcp')) {
  await build({ ...common, entryPoints: [r('packages/mcp-server/src/index.ts')], outfile: r('dist/mcp.cjs') });
  console.log('✓ dist/mcp.cjs');
}
if (want('desktop')) {
  await build({ ...common, entryPoints: [r('apps/desktop/src/main.ts')], outfile: r('dist/desktop/main.cjs'), external: ['electron'] });
  await build({ ...common, entryPoints: [r('apps/desktop/src/preload.ts')], outfile: r('dist/desktop/preload.cjs'), external: ['electron'] });
  console.log('✓ dist/desktop');
}
if (want('renderer')) {
  execSync('npx vite build --config apps/renderer/vite.config.ts --logLevel warn', { cwd: root, stdio: 'inherit' });
  console.log('✓ dist/renderer');
}
// Atalhos para Windows: atlas-video.cmd e atlas-mcp.cmd na raiz.
writeFileSync(r('atlas-video.cmd'), '@echo off\r\nnode "%~dp0dist\\cli.cjs" %*\r\n');
writeFileSync(r('atlas-mcp.cmd'), '@echo off\r\nnode "%~dp0dist\\mcp.cjs" %*\r\n');
