#!/usr/bin/env node
/**
 * Teste de fumaça da interface (Electron real, via Playwright):
 * abre o projeto de demonstração, reproduz, divide um clipe, arrasta um clipe,
 * recebe uma alteração externa do "Claude" (CLI), desfaz e exporta pela interface.
 *   npm run build && node demo/build-demo.mjs && node tests/gui/gui-smoke.mjs
 */
import { _electron as electron } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, existsSync, copyFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const out = path.join(root, 'demo', 'output');
mkdirSync(out, { recursive: true });
const tmp = mkdtempSync(path.join(os.tmpdir(), 'atlas-gui-'));
const proj = path.join(tmp, 'GuiTest.atlasproj');
copyFileSync(path.join(root, 'demo', 'Demo.atlasproj'), proj);
const cli = (...a) => JSON.parse(execFileSync(process.execPath, [path.join(root, 'dist', 'cli.cjs'), '--project', proj, '--json', '--author', 'claude', ...a], { encoding: 'utf8' }));

const results = [];
const check = (name, ok, extra = '') => {
  results.push({ name, ok });
  console.log(`${ok ? '✓' : '✗'} ${name}${extra ? ` — ${extra}` : ''}`);
};

const app = await electron.launch({
  executablePath: path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe'),
  args: [path.join(root, 'dist', 'desktop', 'main.cjs'), proj],
  env: { ...process.env, ATLAS_STATE_DIR: path.join(tmp, 'state') },
});
const win = await app.firstWindow();
await win.setViewportSize({ width: 1600, height: 950 }).catch(() => {});
try {
  await win.waitForSelector('.timeline .clip', { timeout: 20000 });
  await win.waitForTimeout(2500);
  const clipCount = () => win.locator('.timeline .clip').count();
  check('Projeto abre com os clipes na timeline', (await clipCount()) === 6, `${await clipCount()} clipes`);
  check('Painel de mídias lista as mídias', (await win.locator('.media-item').count()) === 6);
  // Seguranças do Electron.
  const nodeExposed = await win.evaluate(() => typeof (window).require !== 'undefined' || typeof (window).process !== 'undefined');
  check('Renderer sem acesso a Node (contextIsolation)', !nodeExposed);
  await win.screenshot({ path: path.join(out, 'gui-1-aberto.png') });

  // Reprodução real.
  const tc0 = await win.locator('.transport .timecode').first().textContent();
  await win.keyboard.press('Space');
  await win.waitForTimeout(1800);
  await win.keyboard.press('Space');
  const tc1 = await win.locator('.transport .timecode').first().textContent();
  check('Reprodução avança o playhead', tc0 !== tc1, `${tc0} → ${tc1}`);
  await win.screenshot({ path: path.join(out, 'gui-2-reproducao.png') });

  // Divisão com S (todas as faixas no playhead).
  const before = await clipCount();
  await win.keyboard.press('s');
  await win.waitForTimeout(800);
  check('Atalho S divide no playhead', (await clipCount()) > before, `${before} → ${await clipCount()}`);

  // Alteração do usuário: arrastar o último clipe de vídeo 1s para a direita.
  const tlBefore = cli('timeline', 'show');
  const v1 = tlBefore.tracks.find((t) => t.id === 'v1').clips;
  const last = v1[v1.length - 1];
  const el = win.locator(`.clip[data-id="${last.id}"]`);
  const box = await el.boundingBox();
  await win.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await win.mouse.down();
  await win.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2, { steps: 6 });
  await win.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2, { steps: 4 });
  await win.mouse.up();
  await win.waitForTimeout(1000);
  const tlAfter = cli('timeline', 'show');
  const moved = tlAfter.tracks.find((t) => t.id === 'v1').clips.find((c) => c.id === last.id);
  check('Arrastar clipe na GUI altera o projeto (Claude enxerga)', tlAfter.lastAuthor === 'user' && moved.start > last.start, `${last.start}s → ${moved?.start}s, autor ${tlAfter.lastAuthor}`);

  // Alteração externa (Claude via CLI) aparece na interface.
  const texts = tlAfter.tracks.flatMap((t) => t.clips).filter((c) => c.kind === 'text');
  cli('clip', 'set', texts[0].id, 'content=Alterado pelo Claude', 'size=130');
  await win.waitForFunction(() => [...document.querySelectorAll('.clip.text .clip-label span')].some((s) => s.textContent === 'Alterado pelo Claude'), null, { timeout: 5000 });
  check('Edição do Claude aparece na timeline automaticamente', true);
  const rev = await win.locator('.rev').textContent();
  check('Indicador mostra o autor da última alteração', /Claude/.test(rev ?? ''), rev ?? '');
  await win.locator('.tl-row.video .clip.text').first().click();
  await win.waitForTimeout(500);
  await win.screenshot({ path: path.join(out, 'gui-3-edicao-claude.png') });
  check('Painel de propriedades mostra o texto', (await win.locator('.props textarea').inputValue()) === 'Alterado pelo Claude');

  // Desfazer pela interface.
  await win.locator('.tl-lane').first().click({ position: { x: 5, y: 5 } }).catch(() => {});
  await win.keyboard.press('Control+z');
  await win.waitForTimeout(800);
  const afterUndo = cli('timeline', 'show');
  const t0 = afterUndo.tracks.flatMap((t) => t.clips).find((c) => c.id === texts[0].id);
  check('Ctrl+Z desfaz (inclusive alterações do Claude)', t0.text.content !== 'Alterado pelo Claude', t0.text.content);

  // Exportação pela interface.
  await win.keyboard.press('Control+e');
  await win.waitForSelector('.modal .export-form');
  const fields = win.locator('.export-form input[type=number]');
  await fields.nth(0).fill('640');
  await fields.nth(1).fill('360');
  const outFile = path.join(out, 'gui-export.mp4');
  if (existsSync(outFile)) rmSync(outFile);
  await win.locator('.export-form input.flex1').fill(outFile);
  await win.screenshot({ path: path.join(out, 'gui-4-exportar.png') });
  await win.locator('.export-form .btn.accent').click();
  await win.waitForSelector('.export-status.done', { timeout: 120000 });
  await win.screenshot({ path: path.join(out, 'gui-5-exportado.png') });
  check('Exportação pela interface gera o MP4', existsSync(outFile));
  await win.keyboard.press('Escape');
} catch (e) {
  console.error(e);
  await win.screenshot({ path: path.join(out, 'gui-erro.png') }).catch(() => {});
  results.push({ name: 'execução', ok: false });
} finally {
  await app.close();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} verificações passaram. Capturas em ${out}`);
process.exit(failed.length ? 1 : 0);
