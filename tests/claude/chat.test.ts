import { describe, it, expect } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ProbeResult } from '@atlas/shared';
import { ProjectStore, describeEditorContext, executeCommand } from '@atlas/core';
import { newStreamState, parseStreamLine, type ChatEvent } from '../../apps/desktop/src/claude/stream';
import { ClaudeChat, composeMessage } from '../../apps/desktop/src/claude/chat';
import { newestEmbedded } from '../../apps/desktop/src/claude/locate';

const fakeProbe = async (p: string): Promise<ProbeResult> => ({
  path: p, kind: 'video', sizeBytes: 1000, durationSec: 10, formatName: 'fake', hasVideo: true, hasAudio: true, width: 1280, height: 720, fps: 30, tags: {},
});

async function demoProject() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'atlas-chat-'));
  const a = path.join(dir, 'a.mp4');
  const b = path.join(dir, 'b.mp4');
  writeFileSync(a, 'x');
  writeFileSync(b, 'x');
  const store = await ProjectStore.create(path.join(dir, 'chat.atlasproj'), 'Chat', { fps: 30 });
  const run = async (n: string, args: any) => (await executeCommand(store, n, args, { author: 'user', probe: fakeProbe })).result as any;
  const imp = await run('import_media', { paths: [a, b] });
  await run('add_clip', { mediaId: imp.imported[0].id });
  await run('add_clip', { mediaId: imp.imported[1].id, sourceIn: 2, sourceOut: 6 });
  await run('add_text', { content: 'Olá', start: 1, duration: 2 });
  await run('add_marker', { time: 3, name: 'Gancho' });
  const p = store.project;
  const byMedia = (i: number) => p.clips.find((c) => c.kind === 'media' && c.mediaId === imp.imported[i].id)!.id;
  return { dir, store, ids: { c1: byMedia(0), c2: byMedia(1), t: p.clips.find((c) => c.kind === 'text')!.id } };
}

describe('contexto do editor (seleção / In-Out)', () => {
  it('descreve intervalo marcado, clipes no intervalo e instrução de escopo', async () => {
    const { store } = await demoProject();
    const txt = describeEditorContext(store.project, { inPoint: 330, outPoint: 390, playhead: 345 })!;
    expect(txt).toContain('Intervalo marcado (In/Out): 11s → 13s (frames 330–390');
    expect(txt).toContain('b.mp4');
    expect(txt).not.toContain('a.mp4');
    expect(txt).toContain('aplique o pedido somente');
    expect(txt).toContain('Playhead em 11.5s');
  });

  it('descreve clipes selecionados com trecho de origem, texto e marcador', async () => {
    const { store, ids } = await demoProject();
    const mk = store.project.markers[0];
    const txt = describeEditorContext(store.project, { clipIds: [ids.c2, ids.t], markerId: mk.id })!;
    expect(txt).toContain('Clipes selecionados (2)');
    expect(txt).toContain('trecho da origem 2s–6s');
    expect(txt).toContain('texto "Olá"');
    expect(txt).toContain('Marcador selecionado');
    expect(txt).toContain('"Gancho"');
  });

  it('sem seleção: só playhead, sem instrução de escopo; vazio → null', async () => {
    const { store } = await demoProject();
    expect(describeEditorContext(store.project, {})).toBeNull();
    const t = describeEditorContext(store.project, { playhead: 0, clipIds: ['inexistente'] })!;
    expect(t).toContain('Playhead');
    expect(t).not.toContain('somente');
  });

  it('In sem Out vai até o fim da timeline; intervalo invertido é normalizado', async () => {
    const { store } = await demoProject();
    expect(describeEditorContext(store.project, { inPoint: 300 })).toContain('frames 300–420');
    expect(describeEditorContext(store.project, { inPoint: 90, outPoint: 30 })).toContain('frames 30–90');
  });

  it('compõe a mensagem com o bloco de contexto', () => {
    expect(composeMessage('oi', null)).toBe('oi');
    expect(composeMessage('oi', 'X')).toBe('<contexto_do_editor>\nX\n</contexto_do_editor>\n\noi');
  });
});

describe('stream-json → eventos do painel', () => {
  it('usa deltas de texto sem duplicar a mensagem completa; extrai ferramentas e resultado', () => {
    const st = newStreamState();
    const lines = [
      { type: 'system', subtype: 'init', session_id: 's1', model: 'm', tools: ['mcp__atlas-video__a', 'Bash'], mcp_servers: [{ name: 'atlas-video', status: 'connected' }] },
      { type: 'assistant', message: { id: 'm0', content: [{ type: 'tool_use', id: 't1', name: 'mcp__atlas-video__split_clip', input: { at: 3 } }] } },
      { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', is_error: true, content: [{ type: 'text', text: '{"error":"Clipe não encontrado","hint":"use get_timeline"}' }] }] } },
      { type: 'stream_event', event: { type: 'message_start', message: { id: 'm1' } } },
      { type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Olá' } } },
      { type: 'assistant', message: { id: 'm1', content: [{ type: 'text', text: 'Olá' }] } },
      { type: 'assistant', message: { id: 'm2', content: [{ type: 'text', text: 'sem deltas' }] } },
      { type: 'result', subtype: 'success', is_error: false, session_id: 's1', total_cost_usd: 0.02, duration_ms: 10 },
    ];
    const ev: ChatEvent[] = lines.flatMap((l) => parseStreamLine(JSON.stringify(l), st));
    expect(ev[0]).toEqual({ type: 'init', sessionId: 's1', model: 'm', tools: 1, mcpOk: true });
    expect(ev[1]).toEqual({ type: 'tool', id: 't1', name: 'split_clip', input: { at: 3 } });
    expect(ev[2]).toEqual({ type: 'tool_result', id: 't1', ok: false, summary: 'Clipe não encontrado — use get_timeline' });
    expect(ev.filter((e) => e.type === 'text').map((e: any) => e.text)).toEqual(['Olá', 'sem deltas']);
    expect(ev.at(-1)).toMatchObject({ type: 'done', ok: true, costUsd: 0.02 });
    expect(parseStreamLine('não é json', st)).toEqual([]);
  });

  it('erro de login/execução vira done com mensagem', () => {
    const ev = parseStreamLine(JSON.stringify({ type: 'result', subtype: 'success', is_error: true, result: 'Not logged in · Please run /login' }), newStreamState());
    expect(ev[0]).toMatchObject({ type: 'done', ok: false, error: 'Not logged in · Please run /login' });
  });
});

describe('ClaudeChat (processo Claude Code simulado)', () => {
  const fake = path.resolve(import.meta.dirname, 'fake-claude.cjs');

  it('envia pedidos, transmite texto/ferramentas e retoma a conversa após interromper', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'atlas-chatproc-'));
    const argsFile = path.join(dir, 'args.jsonl');
    process.env.FAKE_CLAUDE_ARGS = argsFile;
    const proj = path.join(dir, 'p.atlasproj');
    const events: ChatEvent[] = [];
    const chat = new ClaudeChat({
      mcpScript: 'D:/x/dist/mcp.cjs',
      executable: { command: process.execPath, prefixArgs: [fake], viaNode: true, source: 'teste' },
      emit: (e) => events.push(e),
    });
    const waitFor = async (pred: (e: ChatEvent) => boolean, from: number) => {
      const t0 = Date.now();
      while (!events.slice(from).some(pred)) {
        if (Date.now() - t0 > 15000) throw new Error('timeout: ' + JSON.stringify(events.slice(from)));
        await new Promise((r) => setTimeout(r, 30));
      }
    };

    chat.send({ text: 'corte o silêncio', projectPath: proj, context: 'Intervalo marcado' });
    await waitFor((e) => e.type === 'done', 0);
    expect(events.some((e) => e.type === 'tool' && e.name === 'get_timeline')).toBe(true);
    expect(events.filter((e) => e.type === 'text').map((e: any) => e.text).join('')).toContain('corte o silêncio');
    expect(chat.status()).toMatchObject({ busy: false, running: true, sessionId: 'sess-1' });

    // Segundo pedido reaproveita o mesmo processo.
    let from = events.length;
    chat.send({ text: 'agora adicione um título', projectPath: proj });
    await waitFor((e) => e.type === 'done', from);

    // Interromper e continuar: novo processo com --resume.
    from = events.length;
    chat.send({ text: 'demore', projectPath: proj });
    expect(() => chat.send({ text: 'outro', projectPath: proj })).toThrow(/ainda está trabalhando/);
    expect(chat.cancel()).toBe(true);
    await waitFor((e) => e.type === 'done' && !e.ok, from);
    from = events.length;
    chat.send({ text: 'continue', projectPath: proj });
    await waitFor((e) => e.type === 'done' && e.ok, from);
    chat.dispose();

    const runs = readFileSync(argsFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as string[]);
    expect(runs).toHaveLength(2);
    const a = runs[0];
    expect(a).toEqual(expect.arrayContaining(['-p', '--strict-mcp-config', '--permission-mode', 'dontAsk', '--allowedTools', 'mcp__atlas-video']));
    expect(a[a.indexOf('--tools') + 1]).toBe('');
    const mcp = JSON.parse(a[a.indexOf('--mcp-config') + 1]);
    expect(mcp.mcpServers['atlas-video'].args).toEqual(['D:/x/dist/mcp.cjs', '--project', proj]);
    expect(a).not.toContain('--resume');
    expect(runs[1][runs[1].indexOf('--resume') + 1]).toBe('sess-1');
  });
});

describe('localização do Claude Code embutido no Claude Desktop', () => {
  it('escolhe a maior versão', () => {
    const base = mkdtempSync(path.join(os.tmpdir(), 'atlas-loc-'));
    const exe = process.platform === 'win32' ? 'claude.exe' : 'claude';
    for (const v of ['2.1.9', '2.1.330', '2.0.99']) {
      mkdirSync(path.join(base, 'claude-code', v, 'abc'), { recursive: true });
      writeFileSync(path.join(base, 'claude-code', v, 'abc', exe), '');
    }
    expect(newestEmbedded(base)).toBe(path.join(base, 'claude-code', '2.1.330', 'abc', exe));
  });
});
