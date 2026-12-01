/**
 * Cenário obrigatório do MVP (seção 12 do pedido), via protocolo MCP real (cliente do SDK oficial):
 *  1. Claude cria um projeto  2. importa três vídeos  3. coloca na timeline  4. corta trechos
 *  5. adiciona texto  6. adiciona música  7. exporta MP4  8. usuário abre o mesmo projeto na interface
 *  9. faz uma alteração manual  10. Claude consulta a timeline e identifica a alteração.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { existsSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { ProjectStore, executeCommand } from '@atlas/core';
import { probeMedia } from '@atlas/render';
import { createServer } from '../../packages/mcp-server/src/server';

const MEDIA = path.resolve(import.meta.dirname, '../../demo/media');
let dir: string;
let client: Client;

async function tool(name: string, args: Record<string, unknown> = {}) {
  const r: any = await client.callTool({ name, arguments: args });
  const text = r.content.find((c: any) => c.type === 'text')?.text;
  if (r.isError) throw new Error(`${name}: ${text}`);
  return { data: JSON.parse(text), images: r.content.filter((c: any) => c.type === 'image') };
}

beforeAll(async () => {
  if (!existsSync(path.join(MEDIA, 'musica.m4a'))) execFileSync(process.execPath, [path.resolve(MEDIA, '../make-media.mjs')], { stdio: 'inherit' });
  dir = mkdtempSync(path.join(os.tmpdir(), 'atlas-e2e-'));
  process.env.ATLAS_STATE_DIR = path.join(dir, 'state');
  const { server } = createServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  client = new Client({ name: 'teste', version: '1.0.0' });
  await client.connect(b);
});

describe('Cenário Claude ↔ usuário via MCP', () => {
  it('expõe as ferramentas pedidas com schemas', async () => {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    for (const n of [
      'inspect_media', 'list_media', 'generate_thumbnail', 'generate_contact_sheet', 'extract_audio',
      'create_project', 'open_project', 'get_project', 'get_timeline', 'save_project',
      'add_clip', 'remove_clip', 'split_clip', 'trim_clip', 'move_clip', 'duplicate_clip', 'add_track',
      'update_clip_properties', 'add_text', 'add_audio', 'add_transition', 'add_effect', 'set_clip_volume', 'add_marker',
      'render_preview', 'get_preview_frame', 'export_video', 'get_export_status', 'get_project_screenshot',
      'undo', 'redo', 'remove_range', 'detect_silence', 'set_keyframes',
    ])
      expect(names, n).toContain(n);
    const add = tools.find((t) => t.name === 'add_clip')!;
    expect(add.inputSchema.properties).toHaveProperty('mediaId');
  });

  it('executa o fluxo completo de 10 passos', async () => {
    // 1. Criar projeto
    const proj = (await tool('create_project', { name: 'Cenário E2E', path: path.join(dir, 'cenario.atlasproj'), preset: '1080p30' })).data;
    expect(proj.settings).toMatchObject({ width: 1920, height: 1080, fps: 30 });

    // Análise antes de editar
    const info = (await tool('inspect_media', { path: path.join(MEDIA, 'cena1_vermelha.mp4') })).data;
    expect(info.durationSec).toBeCloseTo(8, 0);
    const cs = await tool('generate_contact_sheet', { path: path.join(MEDIA, 'cena3_azul.mp4'), columns: 3, rows: 2, width: 600 });
    expect(cs.images).toHaveLength(1);

    // 2. Importar três vídeos + música
    const imp = (await tool('import_media', { paths: ['cena1_vermelha.mp4', 'cena2_verde.mp4', 'cena3_azul.mp4', 'musica.m4a'].map((f) => path.join(MEDIA, f)) })).data.result;
    const id = (n: string) => imp.imported.find((m: any) => m.name === n).id;

    // 3. Colocar na timeline
    const c1 = (await tool('add_clip', { mediaId: id('cena1_vermelha.mp4') })).data.result;
    const c2 = (await tool('add_clip', { mediaId: id('cena2_verde.mp4') })).data.result;
    const c3 = (await tool('add_clip', { mediaId: id('cena3_azul.mp4') })).data.result;
    expect([c1.start, c2.start, c3.start]).toEqual([0, 8, 14]);

    // 4. Cortar trechos: primeiros 2s, e o fim da cena 3
    await tool('remove_range', { start: 0, end: 2 });
    await tool('trim_clip', { clipId: c3.id, trimEnd: 4 });
    await tool('split_clip', { clipId: c2.id, at: 8 });
    let tl = (await tool('get_timeline')).data;
    const v1 = tl.tracks.find((t: any) => t.id === 'v1').clips;
    expect(v1).toHaveLength(4);
    expect(tl.duration).toBe(18);

    // 5. Texto  6. Música (15%, fade out)
    await tool('add_text', { content: 'Meu Vídeo', start: 0, duration: 3, position: 'center', size: 110, animationIn: 'slideUp' });
    await tool('add_audio', { mediaId: id('musica.m4a'), volume: 0.15, fadeOut: 2, fitToTimeline: true });
    await tool('add_transition', { clipId: v1[1].id, type: 'crossDissolve', duration: 0.5 });
    await tool('save_project', { label: 'antes-export' });

    const frame = await tool('get_preview_frame', { time: 1, width: 480 });
    expect(frame.images).toHaveLength(1);
    const shot = await tool('get_project_screenshot', {});
    expect(shot.images).toHaveLength(1);

    // 7. Exportar MP4 (em segundo plano) e acompanhar
    const start = (await tool('export_video', { output: path.join(dir, 'final.mp4'), preset: 'draft', speedPreset: 'ultrafast' })).data;
    expect(start.jobId).toBeTruthy();
    let st: any;
    for (let i = 0; i < 300; i++) {
      st = (await tool('get_export_status', { jobId: start.jobId })).data;
      if (st.state !== 'running') break;
      await new Promise((r) => setTimeout(r, 200));
    }
    expect(st.error).toBeUndefined();
    expect(st.state).toBe('done');
    const out = await probeMedia(path.join(dir, 'final.mp4'));
    expect(out.hasVideo && out.hasAudio).toBe(true);
    expect(out.durationSec).toBeGreaterThan(17.9);
    expect(out.durationSec).toBeLessThan(18.15);

    // 8–9. Usuário abre o mesmo projeto na interface e faz uma alteração manual.
    // (A GUI usa exatamente este caminho: ProjectStore + executeCommand com autor "user".)
    const gui = await ProjectStore.open(path.join(dir, 'cenario.atlasproj'));
    const target = gui.project.clips.find((c) => c.kind === 'text')!;
    await executeCommand(gui, 'update_clip_properties', { clipId: target.id, content: 'Título ajustado pelo usuário', size: 140 }, { author: 'user' });

    // 10. Claude consulta a timeline e identifica a alteração.
    tl = (await tool('get_timeline')).data;
    expect(tl.lastAuthor).toBe('user');
    expect(tl.lastAction).toBe('Propriedades do clipe');
    const text = tl.tracks.flatMap((t: any) => t.clips).find((c: any) => c.kind === 'text');
    expect(text.text.content).toBe('Título ajustado pelo usuário');
    expect(text.text.size).toBe(140);
    const hist = (await tool('get_history')).data;
    expect(hist.undo[0]).toMatchObject({ author: 'user' });

    // Claude desfaz e refaz a alteração do usuário (histórico compartilhado).
    await tool('undo');
    expect((await gui.refresh()).clips.find((c) => c.id === target.id)!.kind === 'text' && (gui.project.clips.find((c) => c.id === target.id) as any).text.content).toBe('Meu Vídeo');
    await tool('redo');
  });

  it('erros são estruturados e úteis', async () => {
    const r: any = await client.callTool({ name: 'split_clip', arguments: { clipId: 'clip_inexistente', at: 1 } });
    expect(r.isError).toBe(true);
    const err = JSON.parse(r.content[0].text);
    expect(err.code).toBe('NOT_FOUND');
    expect(err.hint).toContain('get_timeline');
  });
});
