#!/usr/bin/env node
/**
 * Teste real do painel do Claude (Electron + Claude Code do usuário + MCP atlas-video).
 * Usa o login existente do Claude Code e consome um pouco de uso da conta (modelo Haiku).
 *   npm run build && node demo/build-demo.mjs && node tests/gui/chat-smoke.mjs
 */
import { _electron as electron } from 'playwright-core';
import { mkdirSync, mkdtempSync, copyFileSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const out = path.join(root, 'demo', 'output');
mkdirSync(out, { recursive: true });
const tmp = mkdtempSync(path.join(os.tmpdir(), 'atlas-chat-gui-'));
const proj = path.join(tmp, 'ChatTest.atlasproj');
copyFileSync(path.join(root, 'demo', 'Demo.atlasproj'), proj);
const readProj = () => JSON.parse(readFileSync(proj, 'utf8'));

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
const waitIdle = async (timeout = 180000) => {
  await win.waitForSelector('.chat-actions .btn:has-text("Parar")', { timeout: 15000 }).catch(() => {});
  await win.waitForSelector('.chat-actions .btn:has-text("Enviar")', { timeout });
};
try {
  await win.waitForSelector('.timeline .clip', { timeout: 20000 });
  await win.evaluate(() => localStorage.setItem('atlas.chatModel', 'haiku'));

  // Abrir o painel.
  await win.keyboard.press('Control+l');
  await win.waitForSelector('[data-testid=chat-panel]', { timeout: 5000 });
  const st = await win.evaluate(() => window.atlas.claudeStatus());
  check('Claude Code localizado', st.available, `${st.source}: ${st.executable}`);
  const nodeExposed = await win.evaluate(() => typeof window.require !== 'undefined' || typeof window.process !== 'undefined');
  check('Renderer continua sem Node (contextIsolation)', !nodeExposed);

  // Marcar intervalo com Shift + arrastar na régua (≈ 5s → 7.5s, longe dos marcadores).
  const ruler = await win.locator('.tl-ruler').boundingBox();
  const pxPerSec = await win.evaluate(() => 60);
  await win.keyboard.down('Shift');
  await win.mouse.move(ruler.x + 5 * pxPerSec, ruler.y + 10);
  await win.mouse.down();
  await win.mouse.move(ruler.x + 6 * pxPerSec, ruler.y + 10, { steps: 4 });
  await win.mouse.move(ruler.x + 7.5 * pxPerSec, ruler.y + 10, { steps: 4 });
  await win.mouse.up();
  await win.keyboard.up('Shift');
  const band = win.locator('.range-band.ruler');
  const inF = Number(await band.getAttribute('data-in'));
  const outF = Number(await band.getAttribute('data-out'));
  check('Shift + arrastar na régua marca o intervalo', outF > inF && Math.abs(inF - 150) <= 3 && Math.abs(outF - 225) <= 3, `frames ${inF}–${outF}`);
  check('Chip do intervalo aparece no compositor', (await win.locator('.chat-scope-bar .chip').count()) >= 1);

  // Pedido com escopo.
  const markersBefore = readProj().markers.length;
  await win.locator('.chat-compose textarea').fill('Adicione um marcador chamado "meio" exatamente no meio do intervalo marcado. Não mude mais nada.');
  await win.locator('.chat-compose textarea').press('Enter');
  await win.waitForSelector('.chat-msg.user .chip', { timeout: 5000 });
  check('Mensagem enviada com o chip de escopo', true);
  await win.screenshot({ path: path.join(out, 'chat-1-trabalhando.png') });
  await waitIdle();
  const p1 = readProj();
  const mk = p1.markers.find((m) => /meio/i.test(m.name));
  const mid = (inF + outF) / 2;
  check('Claude criou o marcador no meio do intervalo', !!mk && Math.abs(mk.frame - mid) <= 3, mk ? `frame ${mk.frame} (esperado ≈ ${mid})` : `marcadores ${markersBefore} → ${p1.markers.length}`);
  check('Alteração registrada com autor "claude"', p1.lastAuthor === 'claude', p1.lastAction);
  await win.waitForTimeout(1200);
  const flags = await win.locator('.marker-flag').count();
  check('Interface mostra o marcador novo sem recarregar', flags === p1.markers.length, `${flags} marcadores na régua`);
  const tools = await win.locator('.chat-tools li').count();
  check('Painel lista as ferramentas usadas', tools >= 1, `${tools} chamadas`);
  const answer = (await win.locator('.chat-msg.assistant .chat-text').last().textContent()) ?? '';
  check('Resposta do Claude transmitida no painel', answer.trim().length > 0, answer.trim().slice(0, 90));
  await win.screenshot({ path: path.join(out, 'chat-2-resposta.png') });

  // Seleção de clipe como contexto (segundo turno, mesma conversa).
  const firstText = win.locator('.timeline .clip.text').first();
  await firstText.click();
  await win.keyboard.press('Control+Shift+x');
  check('Ctrl+Shift+X limpa o intervalo', (await win.locator('.range-band').count()) === 0);
  await win.locator('.chat-compose textarea').fill('Mude o texto do clipe selecionado para "Feito no chat". Só isso.');
  await win.locator('.chat-compose textarea').press('Enter');
  await waitIdle();
  const p2 = readProj();
  const changed = p2.clips.filter((c) => c.kind === 'text' && c.text.content === 'Feito no chat');
  check('Claude editou só o clipe selecionado', changed.length === 1, `${changed.length} clipe(s) com o texto novo`);
  await win.screenshot({ path: path.join(out, 'chat-3-selecao.png') });

  // Ctrl+Z desfaz a edição do Claude.
  await win.locator('.timeline').click({ position: { x: 5, y: 5 } }).catch(() => {});
  await win.keyboard.press('Escape');
  await win.keyboard.press('Control+z');
  await win.waitForTimeout(800);
  const p3 = readProj();
  check('Ctrl+Z desfaz a edição feita pelo chat', !p3.clips.some((c) => c.kind === 'text' && c.text.content === 'Feito no chat'));
} catch (e) {
  console.error(e);
  await win.screenshot({ path: path.join(out, 'chat-erro.png') }).catch(() => {});
  results.push({ name: 'execução', ok: false });
} finally {
  await app.close();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} verificações passaram. Capturas em ${out}`);
process.exit(failed.length ? 1 : 0);
