#!/usr/bin/env node
/**
 * Cria o projeto de demonstração (demo/Demo.atlasproj) usando a CLI — o mesmo caminho que Claude usa.
 *   node demo/build-demo.mjs
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const cli = path.join(root, 'dist', 'cli.cjs');
const proj = path.join(here, 'Demo.atlasproj');
const media = path.join(here, 'media');
if (!existsSync(path.join(media, 'musica.m4a'))) execFileSync(process.execPath, [path.join(here, 'make-media.mjs')], { stdio: 'inherit' });

const run = (...args) => {
  const out = execFileSync(process.execPath, [cli, '--project', proj, '--json', '--author', 'claude', ...args], { encoding: 'utf8' });
  try { return JSON.parse(out); } catch { return out; }
};
execFileSync(process.execPath, [cli, '--json', 'project', 'create', 'Demonstração Atlas', '--path', proj, '--preset', '1080p30', '--overwrite'], { encoding: 'utf8' });
const imp = run('media', 'import', media).result.imported;
const id = (n) => imp.find((m) => m.name === n).id;
const c1 = run('clip', 'add', id('cena1_vermelha.mp4'), '--in', '1', '--out', '5').result;
const c2 = run('clip', 'add', id('cena2_verde.mp4'), '--in', '0.5', '--out', '4.5').result;
const c3 = run('clip', 'add', id('cena3_azul.mp4'), '--in', '2', '--out', '8').result;
run('transition', '--id', c2.id, '--type', 'crossDissolve', '--duration', '0.6');
run('transition', '--id', c1.id, '--type', 'fade', '--edge', 'in', '--duration', '0.5');
run('transition', '--id', c3.id, '--type', 'fade', '--edge', 'out', '--duration', '0.8');
run('clip', 'zoom', '--id', c3.id, '--from', '1', '--to', '1.25');
run('text', 'Atlas Video Editor', '--start', '0.3', '--duration', '3', '--size', '110', '--position', 'center');
run('text', 'Editado pelo Claude via MCP/CLI', '--start', '4.5', '--duration', '3', '--position', 'lower-third', '--size', '56', '--box', '0.45');
run('audio', id('musica.m4a'), '--volume', '0.25', '--fade-in', '0.5', '--fade-out', '1.5', '--fit');
run('marker', 'add', '--at', '4', '--name', 'Cena 2', '--description', 'Entrada do verde');
run('marker', 'add', '--at', '8', '--name', 'Cena 3');
console.log('Projeto de demonstração:', proj);
