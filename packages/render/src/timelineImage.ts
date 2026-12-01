/**
 * Imagem PNG da timeline (faixas, clipes, marcadores, playhead) para inspeção visual por Claude.
 * Desenha os retângulos em um buffer RGBA e usa o FFmpeg para rótulos e codificação PNG.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { clipEnd, type Project } from '@atlas/shared';
import { runFFmpeg, escapeFilterPath } from './ffmpeg';
import { resolveFontFile } from './fonts';

type RGB = [number, number, number];
const COLORS: Record<string, RGB> = {
  bg: [24, 26, 31],
  header: [36, 39, 46],
  lane: [30, 33, 39],
  laneAlt: [33, 36, 43],
  video: [59, 110, 196],
  image: [120, 92, 196],
  audio: [46, 150, 110],
  text: [204, 134, 48],
  color: [140, 140, 150],
  marker: [255, 214, 10],
  ruler: [70, 74, 84],
  playhead: [235, 64, 52],
};

export async function timelineImage(p: Project, output: string, o: { width?: number; playheadFrame?: number; workDir: string }) {
  const W = Math.round((o.width ?? 1600) / 2) * 2;
  const headerW = 140;
  const rulerH = 28;
  const laneH = 46;
  const video = p.tracks.filter((t) => t.kind === 'video').reverse();
  const audio = p.tracks.filter((t) => t.kind === 'audio');
  const tracks = [...video, ...audio];
  const H = Math.round((rulerH + laneH * tracks.length + 10) / 2) * 2;
  const fps = p.settings.fps;
  const total = Math.max(fps * 5, p.clips.reduce((m, c) => Math.max(m, clipEnd(c)), 0));
  const pxPerFrame = (W - headerW - 10) / total;
  const buf = Buffer.alloc(W * H * 4);
  const rect = (x: number, y: number, w: number, h: number, c: RGB, a = 255) => {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(W, Math.ceil(x + w));
    const y1 = Math.min(H, Math.ceil(y + h));
    for (let yy = y0; yy < y1; yy++)
      for (let xx = x0; xx < x1; xx++) {
        const i = (yy * W + xx) * 4;
        buf[i] = c[0];
        buf[i + 1] = c[1];
        buf[i + 2] = c[2];
        buf[i + 3] = a;
      }
  };
  rect(0, 0, W, H, COLORS.bg);
  const labels: { x: number; y: number; text: string; size: number }[] = [];
  // Régua.
  rect(0, 0, W, rulerH, COLORS.header);
  const secs = total / fps;
  const step = [1, 2, 5, 10, 15, 30, 60, 120, 300].find((s) => (secs / s) * 1 <= 20) ?? 600;
  for (let s = 0; s <= secs; s += step) {
    const x = headerW + s * fps * pxPerFrame;
    rect(x, rulerH - 8, 1, 8, COLORS.ruler);
    labels.push({ x: x + 3, y: 6, text: `${s}s`, size: 12 });
  }
  tracks.forEach((t, i) => {
    const y = rulerH + i * laneH;
    rect(0, y, W, laneH - 2, i % 2 ? COLORS.laneAlt : COLORS.lane);
    rect(0, y, headerW - 4, laneH - 2, COLORS.header);
    labels.push({ x: 8, y: y + 8, text: `${t.id.toUpperCase()} ${t.name}`.slice(0, 18), size: 13 });
    const flags = [t.locked && 'bloq', t.hidden && 'oculta', t.muted && 'mudo'].filter(Boolean).join(' ');
    if (flags) labels.push({ x: 8, y: y + 26, text: flags, size: 11 });
    for (const c of p.clips.filter((x) => x.trackId === t.id)) {
      const m = c.kind === 'media' ? p.media.find((x) => x.id === c.mediaId) : undefined;
      const col = c.kind === 'text' ? COLORS.text : c.kind === 'color' ? COLORS.color : t.kind === 'audio' || m?.kind === 'audio' ? COLORS.audio : m?.kind === 'image' ? COLORS.image : COLORS.video;
      const x = headerW + c.start * pxPerFrame;
      const w = Math.max(2, c.duration * pxPerFrame - 1);
      rect(x, y + 3, w, laneH - 8, col, c.enabled ? 255 : 120);
      rect(x, y + 3, 1, laneH - 8, [255, 255, 255], 120);
      const name = c.kind === 'text' ? `T: ${c.text.content}` : c.name;
      if (w > 30) labels.push({ x: x + 4, y: y + 7, text: name.slice(0, Math.max(3, Math.floor(w / 7))), size: 12 });
      if (w > 60) labels.push({ x: x + 4, y: y + 24, text: `${(c.start / fps).toFixed(2)}s ${c.id}`.slice(0, Math.floor(w / 6)), size: 10 });
    }
  });
  for (const m of p.markers) rect(headerW + m.frame * pxPerFrame - 1, 0, 2, H, COLORS.marker, 200);
  if (o.playheadFrame !== undefined) rect(headerW + o.playheadFrame * pxPerFrame - 1, 0, 2, H, COLORS.playhead);

  await fs.mkdir(o.workDir, { recursive: true });
  const font = escapeFilterPath(resolveFontFile({ font: 'Segoe UI', bold: false, italic: false }));
  const draws: string[] = [];
  for (let i = 0; i < labels.length; i++) {
    const l = labels[i];
    const f = `lbl${i}.txt`;
    await fs.writeFile(path.join(o.workDir, f), l.text.replace(/\r?\n/g, ' '), 'utf8');
    draws.push(`drawtext=fontfile='${font}':textfile=${f}:x=${Math.round(l.x)}:y=${Math.round(l.y)}:fontsize=${l.size}:fontcolor=white`);
  }
  await fs.writeFile(path.join(o.workDir, 'graph.txt'), `[0:v]${draws.length ? draws.join(',') : 'null'}[out]`, 'utf8');
  await fs.writeFile(path.join(o.workDir, 'frame.rgba'), buf);
  const out = path.resolve(output);
  await fs.mkdir(path.dirname(out), { recursive: true });
  await runFFmpeg(['-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-i', 'frame.rgba', '-/filter_complex', 'graph.txt', '-map', '[out]', '-frames:v', '1', '-update', '1', out], { cwd: o.workDir });
  await fs.rm(o.workDir, { recursive: true, force: true }).catch(() => {});
  return { output: out, width: W, height: H };
}
