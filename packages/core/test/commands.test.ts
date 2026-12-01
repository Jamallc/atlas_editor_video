import { describe, it, expect, beforeEach } from 'vitest';
import { mkdtempSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ProbeResult } from '@atlas/shared';
import { ProjectStore, executeCommand } from '@atlas/core';
import { clipEnd } from '@atlas/shared';

/** Probe falso (rápido, sem FFmpeg) para testar o motor de edição isoladamente. */
const fakeProbe = async (p: string): Promise<ProbeResult> => {
  const name = path.basename(p);
  const isAudio = name.endsWith('.m4a');
  const isImg = name.endsWith('.png');
  return {
    path: p,
    kind: isAudio ? 'audio' : isImg ? 'image' : 'video',
    sizeBytes: 1000,
    durationSec: isImg ? 0 : name.includes('long') ? 60 : 10,
    formatName: 'fake',
    hasVideo: !isAudio,
    hasAudio: !isImg,
    width: isAudio ? undefined : 1280,
    height: isAudio ? undefined : 720,
    fps: 30,
    tags: {},
  };
};

let dir: string;
let store: ProjectStore;
const files: Record<string, string> = {};

async function run(name: string, args: any = {}, author: any = 'claude') {
  return (await executeCommand(store, name, args, { author, probe: fakeProbe })).result as any;
}

beforeEach(async () => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'atlas-core-'));
  for (const f of ['a.mp4', 'b.mp4', 'c.mp4', 'long.mp4', 'music.m4a', 'logo.png']) {
    files[f] = path.join(dir, f);
    writeFileSync(files[f], 'x');
  }
  store = await ProjectStore.create(path.join(dir, 'teste.atlasproj'), 'Teste', { fps: 30 });
});

async function importAll() {
  const r = await run('import_media', { paths: Object.values(files) });
  const id = (n: string) => r.imported.find((m: any) => m.name === n).id as string;
  return { a: id('a.mp4'), b: id('b.mp4'), c: id('c.mp4'), long: id('long.mp4'), music: id('music.m4a'), logo: id('logo.png') };
}

describe('projeto e persistência', () => {
  it('cria, salva e reabre o projeto com revisão', async () => {
    expect(existsSync(store.path)).toBe(true);
    const m = await importAll();
    await run('add_clip', { mediaId: m.a });
    const reopened = await ProjectStore.open(store.path);
    expect(reopened.project.clips).toHaveLength(1);
    expect(reopened.project.revision).toBeGreaterThan(1);
    expect(reopened.project.lastAuthor).toBe('claude');
  });

  it('não duplica mídia importada e detecta mídia ausente', async () => {
    await importAll();
    const r = await run('import_media', { paths: [files['a.mp4']] });
    expect(r.imported[0].alreadyImported).toBe(true);
    const { unlinkSync } = await import('node:fs');
    unlinkSync(files['b.mp4']);
    const s2 = await ProjectStore.open(store.path);
    expect(s2.project.media.find((x) => x.name === 'b.mp4')!.missing).toBe(true);
  });

  it('undo/redo persistentes entre instâncias', async () => {
    const m = await importAll();
    await run('add_clip', { mediaId: m.a });
    await run('add_clip', { mediaId: m.b });
    expect(store.project.clips).toHaveLength(2);
    const other = await ProjectStore.open(store.path); // outro processo (ex.: GUI)
    const u = await other.undo('user');
    expect(u.undone).toBe('Adicionar clipe');
    expect(other.project.clips).toHaveLength(1);
    await store.redo('claude');
    expect(store.project.clips).toHaveLength(2);
  });

  it('backup e recuperação de arquivo corrompido', async () => {
    const m = await importAll();
    await run('add_clip', { mediaId: m.a });
    await store.backup('teste');
    writeFileSync(store.path, '{corrompido');
    const s2 = await ProjectStore.open(store.path);
    expect(s2.project.format).toBe('atlasproj');
    expect(s2.project.media.length).toBeGreaterThan(0);
  });

  it('erros de validação não gravam nada', async () => {
    const rev = store.project.revision;
    await expect(run('split_clip', { clipId: 'clip_nao_existe', at: 1 })).rejects.toThrow(/não encontrado/);
    await expect(run('add_clip', { mediaId: 123 })).rejects.toThrow(/Parâmetros inválidos/);
    expect((await store.refresh()).revision).toBe(rev);
  });
});

describe('edição na timeline', () => {
  it('adiciona clipes em sequência na faixa', async () => {
    const m = await importAll();
    const c1 = await run('add_clip', { mediaId: m.a });
    const c2 = await run('add_clip', { mediaId: m.b, sourceIn: 2, sourceOut: 6 });
    expect(c1.start).toBe(0);
    expect(c1.duration).toBe(10);
    expect(c2.start).toBe(10);
    expect(c2.duration).toBe(4);
    expect(c2.sourceIn).toBe(2);
    expect(c1.trackId).toBe('v1');
  });

  it('áudio vai para faixa de áudio; imagem padrão 5s', async () => {
    const m = await importAll();
    const a = await run('add_clip', { mediaId: m.music });
    const i = await run('add_clip', { mediaId: m.logo, start: 0 });
    expect(a.trackId.startsWith('a')).toBe(true);
    expect(i.duration).toBe(5);
  });

  it('divide no ponto exato e preserva pontos de entrada', async () => {
    const m = await importAll();
    const c = await run('add_clip', { mediaId: m.a, sourceIn: 1 });
    const r = await run('split_clip', { clipId: c.id, at: 4 });
    const tl = await run('get_timeline');
    const clips = tl.tracks.find((t: any) => t.id === 'v1').clips;
    expect(clips).toHaveLength(2);
    expect(clips[0]).toMatchObject({ start: 0, end: 4, sourceIn: 1, sourceOut: 5 });
    expect(clips[1]).toMatchObject({ id: r.splits[0].right, start: 4, end: 9, sourceIn: 5, sourceOut: 10 });
  });

  it('split sem clipId corta todas as faixas (razor)', async () => {
    const m = await importAll();
    await run('add_clip', { mediaId: m.a });
    await run('add_clip', { mediaId: m.music });
    const r = await run('split_clip', { at: 3 });
    expect(r.splits).toHaveLength(2);
  });

  it('trim: aparar começo/fim, ripple e limites da mídia', async () => {
    const m = await importAll();
    const c1 = await run('add_clip', { mediaId: m.a });
    const c2 = await run('add_clip', { mediaId: m.b });
    const t = await run('trim_clip', { clipId: c1.id, trimStart: 2, ripple: true });
    expect(t).toMatchObject({ start: 0, duration: 8, sourceIn: 2 });
    const tl = await run('get_timeline');
    expect(tl.tracks.find((x: any) => x.id === 'v1').clips[1].start).toBe(8);
    await expect(run('trim_clip', { clipId: c2.id, trimEnd: -5 })).rejects.toThrow(/fim da mídia/);
  });

  it('remove_range corta os primeiros 3 segundos de todas as faixas', async () => {
    const m = await importAll();
    await run('add_clip', { mediaId: m.a });
    await run('add_clip', { mediaId: m.b });
    await run('add_audio', { mediaId: m.music, fitToTimeline: true });
    await run('add_marker', { time: 5, name: 'M' });
    await run('remove_range', { start: 0, end: 3 });
    const p = store.project;
    const v = p.clips.filter((c) => c.trackId === 'v1').sort((a, b) => a.start - b.start);
    expect(v[0].start).toBe(0);
    expect(v[0].duration).toBe(7 * 30);
    expect((v[0] as any).sourceIn).toBe(90);
    expect(v[1].start).toBe(7 * 30);
    expect(p.markers[0].frame).toBe(60);
    const music = p.clips.find((c) => c.trackId.startsWith('a'))!;
    expect(clipEnd(music)).toBe(7 * 30); // música (10s) perdeu os 3s iniciais
  });

  it('move com insert + closeGap reordena cenas', async () => {
    const m = await importAll();
    const a = await run('add_clip', { mediaId: m.a });
    const b = await run('add_clip', { mediaId: m.b });
    const c = await run('add_clip', { mediaId: m.c });
    // "Mova a primeira cena para depois da segunda"
    await run('move_clip', { clipId: a.id, after: b.id, mode: 'insert', closeGap: true });
    const order = store.project.clips.filter((x) => x.trackId === 'v1').sort((x, y) => x.start - y.start).map((x) => x.id);
    expect(order).toEqual([b.id, a.id, c.id]);
    const starts = store.project.clips.filter((x) => x.trackId === 'v1').sort((x, y) => x.start - y.start).map((x) => x.start);
    expect(starts).toEqual([0, 300, 600]);
  });

  it('move em modo overwrite apara o clipe atingido', async () => {
    const m = await importAll();
    const a = await run('add_clip', { mediaId: m.a });
    const b = await run('add_clip', { mediaId: m.b, start: 20 });
    await run('move_clip', { clipId: b.id, start: 5 });
    const ca = store.project.clips.find((x) => x.id === a.id)!;
    expect(ca.duration).toBe(150);
  });

  it('remove com ripple fecha o espaço', async () => {
    const m = await importAll();
    const a = await run('add_clip', { mediaId: m.a });
    const b = await run('add_clip', { mediaId: m.b });
    await run('remove_clip', { clipIds: [a.id], ripple: true });
    expect(store.project.clips.find((x) => x.id === b.id)!.start).toBe(0);
  });

  it('velocidade altera a duração e desloca os seguintes', async () => {
    const m = await importAll();
    const a = await run('add_clip', { mediaId: m.a });
    const b = await run('add_clip', { mediaId: m.b });
    const r = await run('set_clip_speed', { clipId: a.id, speed: 2 });
    expect(r.duration).toBe(5);
    expect(store.project.clips.find((x) => x.id === b.id)!.start).toBe(150);
  });

  it('congelar frame insere clipe congelado', async () => {
    const m = await importAll();
    const a = await run('add_clip', { mediaId: m.a });
    const fz = await run('freeze_frame', { clipId: a.id, at: 4, duration: 2 });
    expect(fz).toMatchObject({ start: 4, duration: 2, freezeFrameAt: 4 });
    const v1 = store.project.clips.filter((x) => x.trackId === 'v1').sort((x, y) => x.start - y.start);
    expect(v1.map((c) => [c.start, c.duration])).toEqual([
      [0, 120],
      [120, 60],
      [180, 180],
    ]);
  });

  it('duplicar, colar e separar áudio', async () => {
    const m = await importAll();
    const a = await run('add_clip', { mediaId: m.a, duration: 2 });
    const d = await run('duplicate_clip', { clipId: a.id });
    expect(d.start).toBe(2);
    const raw = (await run('get_clip', { clipId: a.id })).raw;
    await run('insert_clips', { clips: [raw], at: 10 });
    expect(store.project.clips).toHaveLength(3);
    const au = await run('detach_audio', { clipId: a.id });
    expect(au.trackId.startsWith('a')).toBe(true);
    expect((store.project.clips.find((x) => x.id === a.id) as any).audioMuted).toBe(true);
  });

  it('texto vai para faixa acima do vídeo; propriedades e keyframes', async () => {
    const m = await importAll();
    await run('add_clip', { mediaId: m.a });
    const t = await run('add_text', { content: 'Olá mundo', start: 1, duration: 3, position: 'bottom', size: 80 });
    expect(t.trackId).toBe('v2');
    const u = await run('update_clip_properties', { clipId: t.id, size: 120, textColor: 'amarelo' });
    expect(u.text.size).toBe(120);
    expect(u.text.color).toBe('#ffd60a');
    const z = await run('apply_zoom', { clipId: store.project.clips[0].id, from: 1, to: 1.3 });
    expect(z.keyframes.scale).toHaveLength(2);
    await expect(run('update_clip_properties', { clipId: store.project.clips[0].id, size: 10 })).rejects.toThrow(/texto/);
  });

  it('música com volume 15%, fades e ajuste à timeline (loop)', async () => {
    const m = await importAll();
    await run('add_clip', { mediaId: m.long }); // 60s de vídeo
    const r = await run('add_audio', { mediaId: m.music, volume: 0.15, fadeIn: 1, fadeOut: 2, loop: true });
    expect(r.clips.length).toBe(6); // música de 10s repetida até 60s
    expect(r.clips[0].volume).toBe(0.15);
    expect(r.clips[0].transitionIn).toEqual({ type: 'fade', duration: 1 });
    expect(r.clips.at(-1).end).toBe(60);
  });

  it('transições: cross dissolve exige clipe adjacente', async () => {
    const m = await importAll();
    const a = await run('add_clip', { mediaId: m.a });
    const b = await run('add_clip', { mediaId: m.b });
    const c = await run('add_clip', { mediaId: m.c, start: 30 });
    await run('add_transition', { clipId: b.id, type: 'crossDissolve', duration: 1 });
    await expect(run('add_transition', { clipId: c.id, type: 'crossDissolve' })).rejects.toThrow(/encostado/);
    await run('add_transition', { clipId: a.id, type: 'fade', edge: 'in', duration: 0.5 });
    expect(store.project.clips.find((x) => x.id === a.id)!.transitionIn).toEqual({ type: 'fade', duration: 15 });
  });

  it('faixas: bloqueio impede edição; efeitos; marcadores; mudar fps converte', async () => {
    const m = await importAll();
    const a = await run('add_clip', { mediaId: m.a });
    await run('update_track', { trackId: 'v1', locked: true, name: 'Principal' });
    await expect(run('split_clip', { clipId: a.id, at: 2 })).rejects.toThrow(/bloqueada/);
    await run('update_track', { trackId: 'Principal', locked: false });
    const fx = await run('add_effect', { clipId: a.id, type: 'blur', params: { radius: 3 } });
    expect(fx.params.radius).toBe(3);
    await run('add_marker', { time: 2, name: 'Cena' });
    await run('set_project_settings', { fps: 60 });
    expect(store.project.clips[0].duration).toBe(600);
    expect(store.project.markers[0].frame).toBe(120);
  });

  it('exporta legendas SRT', async () => {
    await run('add_text', { content: 'Primeira', start: 1, duration: 2 });
    await run('add_text', { content: 'Segunda', start: 3.5, duration: 1 });
    const out = path.join(dir, 'leg.srt');
    const r = await run('export_subtitles', { output: out });
    expect(r.entries).toBe(2);
    const srt = readFileSync(out, 'utf8');
    expect(srt).toContain('00:00:01,000 --> 00:00:03,000');
    expect(srt).toContain('Segunda');
  });

  it('alteração manual (usuário) fica visível para Claude', async () => {
    const m = await importAll();
    const a = await run('add_clip', { mediaId: m.a });
    const gui = await ProjectStore.open(store.path);
    await executeCommand(gui, 'move_clip', { clipId: a.id, start: 2 }, { author: 'user' });
    const tl = await run('get_timeline');
    expect(tl.lastAuthor).toBe('user');
    expect(tl.tracks.find((t: any) => t.id === 'v1').clips[0].start).toBe(2);
  });

  it('escritas concorrentes não se perdem (lock + rebase)', async () => {
    const m = await importAll();
    const other = await ProjectStore.open(store.path);
    await Promise.all([
      ...Array.from({ length: 5 }, () => executeCommand(store, 'add_clip', { mediaId: m.a, trackId: 'v1' }, { author: 'claude' })),
      ...Array.from({ length: 5 }, () => executeCommand(other, 'add_clip', { mediaId: m.b, trackId: 'v2' }, { author: 'user' })),
    ]);
    const p = await store.refresh();
    expect(p.clips).toHaveLength(10);
  });
});
