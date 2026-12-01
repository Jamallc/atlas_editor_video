/** Ferramentas de análise de mídia usadas por Claude (e pela GUI). */
import { promises as fs, existsSync, statSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { runFFmpeg } from './ffmpeg';
import { probeMedia } from './probe';
import { num } from './expr';
import { resolveFontFile } from './fonts';
import { escapeFilterPath } from './ffmpeg';

export function cacheKey(file: string, extra = ''): string {
  const st = statSync(file);
  return createHash('sha1').update(`${path.resolve(file)}|${st.size}|${st.mtimeMs}|${extra}`).digest('hex').slice(0, 16);
}

/** Miniatura de um vídeo/imagem num instante (s). */
export async function thumbnail(file: string, output: string, o: { time?: number; width?: number } = {}) {
  const pr = await probeMedia(file);
  if (!pr.hasVideo) throw new Error('A mídia não tem vídeo/imagem.');
  const t = pr.kind === 'image' ? 0 : Math.min(o.time ?? Math.min(1, pr.durationSec / 3), Math.max(0, pr.durationSec - 0.05));
  const w = Math.round((o.width ?? 320) / 2) * 2;
  await fs.mkdir(path.dirname(path.resolve(output)), { recursive: true });
  await runFFmpeg(['-y', ...(pr.kind === 'image' ? [] : ['-ss', num(t)]), '-i', file, '-frames:v', '1', '-vf', `scale=${w}:-2`, '-update', '1', path.resolve(output)]);
  return { output: path.resolve(output), time: t };
}

/** Contact sheet: grade com N frames espaçados uniformemente e rótulos de tempo. */
export async function contactSheet(file: string, output: string, o: { columns?: number; rows?: number; width?: number; start?: number; end?: number } = {}) {
  const pr = await probeMedia(file);
  if (pr.kind !== 'video') throw new Error('Contact sheet requer um vídeo.');
  const cols = o.columns ?? 4;
  const rows = o.rows ?? 3;
  const n = cols * rows;
  const tw = Math.round((o.width ?? 1280) / cols / 2) * 2;
  const aspect = pr.width && pr.height ? pr.height / pr.width : 9 / 16;
  const th = Math.max(2, Math.round((tw * aspect) / 2) * 2);
  const s = Math.max(0, o.start ?? 0);
  const e = Math.min(pr.durationSec, o.end ?? pr.durationSec);
  const times = Array.from({ length: n }, (_, i) => s + ((e - s) * (i + 0.5)) / n);
  const args: string[] = ['-y'];
  for (const t of times) args.push('-ss', num(t), '-i', file);
  const fsz = Math.max(12, Math.round(th / 9));
  const font = escapeFilterPath(resolveFontFile({ font: 'Arial', bold: true, italic: false }));
  const parts = times.map(
    (t, i) =>
      `[${i}:v]trim=end_frame=1,setpts=PTS-STARTPTS,scale=${tw}:${th}:force_original_aspect_ratio=decrease,pad=${tw}:${th}:(ow-iw)/2:(oh-ih)/2,` +
      `drawtext=fontfile='${font}':text='#${i + 1}  ${t.toFixed(1)}s':x=6:y=6:fontsize=${fsz}:fontcolor=white:box=1:boxcolor=black@0.6:boxborderw=4[f${i}]`,
  );
  const graph = `${parts.join(';')};${times.map((_, i) => `[f${i}]`).join('')}xstack=inputs=${n}:grid=${cols}x${rows}[out]`;
  await fs.mkdir(path.dirname(path.resolve(output)), { recursive: true });
  await runFFmpeg([...args, '-filter_complex', graph, '-map', '[out]', '-frames:v', '1', '-update', '1', path.resolve(output)]);
  return { output: path.resolve(output), columns: cols, rows, frames: times.map((t, i) => ({ index: i + 1, time: Math.round(t * 100) / 100 })) };
}

/** Picos de waveform normalizados (0..1), com cache em disco. */
export async function waveformPeaks(file: string, o: { peaksPerSecond?: number; cacheDir?: string } = {}): Promise<{ peaksPerSecond: number; peaks: number[]; durationSec: number }> {
  const pps = o.peaksPerSecond ?? 50;
  const cacheFile = o.cacheDir ? path.join(o.cacheDir, `wave_${cacheKey(file, String(pps))}.json`) : '';
  if (cacheFile && existsSync(cacheFile)) return JSON.parse(readFileSync(cacheFile, 'utf8'));
  const rate = 8000;
  const { stdout } = await runFFmpeg(['-i', file, '-vn', '-ac', '1', '-ar', String(rate), '-f', 's16le', 'pipe:1'], { collectStdout: true });
  const samples = new Int16Array(stdout.buffer, stdout.byteOffset, Math.floor(stdout.byteLength / 2));
  const per = Math.max(1, Math.floor(rate / pps));
  const peaks: number[] = [];
  for (let i = 0; i < samples.length; i += per) {
    let m = 0;
    const end = Math.min(samples.length, i + per);
    for (let j = i; j < end; j++) {
      const v = Math.abs(samples[j]);
      if (v > m) m = v;
    }
    peaks.push(Math.round((m / 32768) * 1000) / 1000);
  }
  const res = { peaksPerSecond: pps, peaks, durationSec: samples.length / rate };
  if (cacheFile) {
    mkdirSync(path.dirname(cacheFile), { recursive: true });
    writeFileSync(cacheFile, JSON.stringify(res));
  }
  return res;
}

/** Extrai o áudio para wav/mp3/m4a e retorna informações + volume médio/pico. */
export async function extractAudio(file: string, output: string, o: { start?: number; end?: number } = {}) {
  const pr = await probeMedia(file);
  if (!pr.hasAudio) throw new Error('A mídia não tem áudio.');
  const out = path.resolve(output);
  const ext = path.extname(out).toLowerCase();
  const codec = ext === '.mp3' ? ['-c:a', 'libmp3lame', '-q:a', '2'] : ext === '.m4a' || ext === '.aac' ? ['-c:a', 'aac', '-b:a', '192k'] : ['-c:a', 'pcm_s16le'];
  const range = [...(o.start !== undefined ? ['-ss', num(o.start)] : []), ...(o.end !== undefined ? ['-to', num(o.end)] : [])];
  await fs.mkdir(path.dirname(out), { recursive: true });
  const { stderr } = await runFFmpeg(['-y', ...range, '-i', file, '-vn', ...codec, '-af', 'volumedetect', out]);
  const mean = /mean_volume:\s*(-?[\d.]+) dB/.exec(stderr);
  const max = /max_volume:\s*(-?[\d.]+) dB/.exec(stderr);
  return {
    output: out,
    codec: pr.audioCodec,
    channels: pr.audioChannels,
    sampleRate: pr.audioSampleRate,
    durationSec: pr.durationSec,
    meanVolumeDb: mean ? parseFloat(mean[1]) : undefined,
    maxVolumeDb: max ? parseFloat(max[1]) : undefined,
  };
}

/** Detecta trechos de silêncio (segundos da mídia). */
export async function detectSilence(file: string, o: { noiseDb?: number; minDuration?: number } = {}) {
  const noise = o.noiseDb ?? -35;
  const d = o.minDuration ?? 0.4;
  const { stderr } = await runFFmpeg(['-i', file, '-vn', '-af', `silencedetect=noise=${noise}dB:d=${d}`, '-f', 'null', '-']);
  const out: { start: number; end: number; duration: number }[] = [];
  let cur: number | null = null;
  for (const line of stderr.split('\n')) {
    const s = /silence_start:\s*(-?[\d.]+)/.exec(line);
    if (s) cur = Math.max(0, parseFloat(s[1]));
    const e = /silence_end:\s*([\d.]+)\s*\|\s*silence_duration:\s*([\d.]+)/.exec(line);
    if (e && cur !== null) {
      out.push({ start: round3(cur), end: round3(parseFloat(e[1])), duration: round3(parseFloat(e[2])) });
      cur = null;
    }
  }
  if (cur !== null) {
    const pr = await probeMedia(file);
    out.push({ start: round3(cur), end: round3(pr.durationSec), duration: round3(pr.durationSec - cur) });
  }
  return out;
}

/** Detecta cortes de cena (segundos) por diferença entre frames. */
export async function detectScenes(file: string, o: { threshold?: number } = {}) {
  const th = o.threshold ?? 0.3;
  const { stderr } = await runFFmpeg(['-i', file, '-an', '-vf', `scale=320:-2,select='gt(scene,${th})',showinfo`, '-f', 'null', '-']);
  const times: number[] = [];
  for (const line of stderr.split('\n')) {
    const m = /pts_time:([\d.]+)/.exec(line);
    if (m && line.includes('Parsed_showinfo')) times.push(round3(parseFloat(m[1])));
  }
  return times;
}

/** Gera um proxy H.264 leve para o preview quando o codec original não é suportado pelo Chromium. */
export async function makeProxy(file: string, output: string) {
  const out = path.resolve(output);
  await fs.mkdir(path.dirname(out), { recursive: true });
  await runFFmpeg(['-y', '-i', file, '-vf', "scale='min(1280,iw)':-2", '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-g', '15', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', out]);
  return out;
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;
