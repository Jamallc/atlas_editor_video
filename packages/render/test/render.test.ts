import { describe, it, expect, beforeAll } from 'vitest';
import { existsSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { ProjectStore, executeCommand } from '@atlas/core';
import {
  probeMedia,
  ExportManager,
  resolveExportSettings,
  renderFrame,
  thumbnail,
  contactSheet,
  detectSilence,
  waveformPeaks,
  timelineImage,
  runFFmpeg,
  detectScenes,
  extractAudio,
} from '@atlas/render';

const MEDIA = path.resolve(import.meta.dirname, '../../../demo/media');
const f = (n: string) => path.join(MEDIA, n);
let dir: string;

beforeAll(() => {
  if (!existsSync(f('musica.m4a'))) execFileSync(process.execPath, [path.resolve(MEDIA, '../make-media.mjs')], { stdio: 'inherit' });
  dir = mkdtempSync(path.join(os.tmpdir(), 'atlas-render-'));
});

/** Cor média de uma imagem (r,g,b). */
async function avgColor(img: string) {
  const { stdout } = await runFFmpeg(['-i', img, '-vf', 'scale=1:1:flags=area', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'], { collectStdout: true });
  return [stdout[0], stdout[1], stdout[2]];
}

describe('análise de mídia', () => {
  it('inspeciona vídeo, áudio e imagem com FFprobe', async () => {
    const v = await probeMedia(f('cena1_vermelha.mp4'));
    expect(v).toMatchObject({ kind: 'video', width: 1280, height: 720, fps: 30, videoCodec: 'h264', audioCodec: 'aac', hasAudio: true });
    expect(v.durationSec).toBeCloseTo(8, 0);
    const a = await probeMedia(f('musica.m4a'));
    expect(a.kind).toBe('audio');
    const i = await probeMedia(f('logo.png'));
    expect(i.kind).toBe('image');
  });

  it('miniatura, contact sheet, waveform, silêncio, cenas, extração de áudio', async () => {
    const t = await thumbnail(f('cena2_verde.mp4'), path.join(dir, 'th.jpg'), { width: 160 });
    expect(existsSync(t.output)).toBe(true);
    const cs = await contactSheet(f('cena3_azul.mp4'), path.join(dir, 'cs.jpg'), { columns: 3, rows: 2, width: 900 });
    expect(cs.frames).toHaveLength(6);
    expect((await probeMedia(cs.output)).width).toBe(900);
    const w = await waveformPeaks(f('fala_com_silencio.mp4'), { peaksPerSecond: 10, cacheDir: dir });
    expect(w.peaks.length).toBeGreaterThan(80);
    const sil = await detectSilence(f('fala_com_silencio.mp4'));
    expect(sil).toHaveLength(1);
    expect(sil[0].start).toBeCloseTo(3, 0);
    expect(sil[0].end).toBeCloseTo(5.5, 0);
    const sc = await detectScenes(f('cena1_vermelha.mp4'), { threshold: 0.9 });
    expect(Array.isArray(sc)).toBe(true);
    const ea = await extractAudio(f('cena1_vermelha.mp4'), path.join(dir, 'a.wav'));
    expect(ea.maxVolumeDb).toBeLessThan(0);
  });
});

describe('exportação', () => {
  it('projeto com 3 vídeos, texto, música, transições e zoom gera MP4 fiel', async () => {
    const store = await ProjectStore.create(path.join(dir, 'export.atlasproj'), 'Export', { width: 1280, height: 720, fps: 30 });
    const run = async (n: string, a: any) => (await executeCommand(store, n, a, { author: 'claude', probe: probeMedia })).result as any;
    const imp = await run('import_media', { paths: [MEDIA] });
    const id = (n: string) => imp.imported.find((m: any) => m.name === n).id;
    const c1 = await run('add_clip', { mediaId: id('cena1_vermelha.mp4'), sourceIn: 1, sourceOut: 4 }); // 0–3
    const c2 = await run('add_clip', { mediaId: id('cena2_verde.mp4'), sourceIn: 0, sourceOut: 3 }); // 3–6
    const c3 = await run('add_clip', { mediaId: id('cena3_azul.mp4'), sourceIn: 2, sourceOut: 5 }); // 6–9
    await run('add_transition', { clipId: c2.id, type: 'crossDissolve', duration: 0.5 });
    await run('add_transition', { clipId: c1.id, type: 'fade', edge: 'in', duration: 0.5 });
    await run('apply_zoom', { clipId: c3.id, from: 1, to: 1.4 });
    await run('update_clip_properties', { clipId: c3.id, saturation: 1.3, rotation: 5 });
    await run('add_text', { content: 'Título de Abertura — ação!', start: 0.5, duration: 2, position: 'center', size: 64, boxOpacity: 0.4 });
    await run('add_audio', { mediaId: id('musica.m4a'), volume: 0.3, fadeOut: 1, fitToTimeline: true });
    await run('add_effect', { clipId: c2.id, type: 'vignette' });

    // Frame em 1.5s deve ser predominantemente vermelho (cena 1).
    const fr = await renderFrame(store.project, store.path, 45, path.join(dir, 'f1.png'), 320);
    const [r, g, b] = await avgColor(fr.output);
    expect(r).toBeGreaterThan(g);
    expect(r).toBeGreaterThan(b);
    // Frame em 7.5s: azul (cena 3).
    const fr3 = await renderFrame(store.project, store.path, 225, path.join(dir, 'f3.png'), 320);
    const [r3, , b3] = await avgColor(fr3.output);
    expect(b3).toBeGreaterThan(r3);

    const mgr = new ExportManager();
    const settings = resolveExportSettings(store.project, { output: path.join(dir, 'saida.mp4'), presetId: 'draft' });
    settings.preset = 'ultrafast';
    const progress: number[] = [];
    mgr.onUpdate((j) => progress.push(j.progress));
    const { done } = mgr.start(store.path, store.project, settings);
    const job = await done;
    expect(job.error).toBeUndefined();
    expect(job.state).toBe('done');
    const out = await probeMedia(job.output);
    expect(out.hasVideo && out.hasAudio).toBe(true);
    expect(out.videoCodec).toBe('h264');
    expect(out.audioCodec).toBe('aac');
    expect(out.width).toBe(640);
    expect(out.durationSec).toBeGreaterThan(8.9);
    expect(out.durationSec).toBeLessThan(9.15);
    expect(ExportManager.history(store.path)[0].state).toBe('done');
    expect(Math.max(...progress)).toBe(1);

    const img = await timelineImage(store.project, path.join(dir, 'tl.png'), { workDir: path.join(dir, 'tlw'), playheadFrame: 60 });
    expect(existsSync(img.output)).toBe(true);
  });

  it('cancelamento de exportação', async () => {
    const store = await ProjectStore.create(path.join(dir, 'cancel.atlasproj'), 'C', { width: 1920, height: 1080 });
    await executeCommand(store, 'add_clip', { mediaId: f('cena3_azul.mp4') }, { author: 'claude', probe: probeMedia });
    const mgr = new ExportManager();
    const s = resolveExportSettings(store.project, { output: path.join(dir, 'cancel.mp4'), presetId: '4k60' });
    s.preset = 'slow';
    const { job, done } = mgr.start(store.path, store.project, s);
    setTimeout(() => mgr.cancel(job.id), 800);
    const res = await done;
    expect(res.state).toBe('cancelled');
    expect(existsSync(path.join(dir, 'cancel.mp4'))).toBe(false);
  });
});
