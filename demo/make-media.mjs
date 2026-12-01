#!/usr/bin/env node
/**
 * Gera mídias de teste com FFmpeg (lavfi), sem depender de arquivos externos.
 *   node demo/make-media.mjs [pasta-de-saida]
 * Cria: 3 vídeos com áudio (cores/tons distintos), 1 vídeo com silêncio no meio,
 * 1 música, 1 imagem.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const out = path.resolve(process.argv[2] ?? path.join(path.dirname(fileURLToPath(import.meta.url)), 'media'));
mkdirSync(out, { recursive: true });
const ff = process.env.ATLAS_FFMPEG || 'ffmpeg';

function run(args) {
  const r = spawnSync(ff, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('ffmpeg falhou: ' + args.join(' '));
}

const clips = [
  { name: 'cena1_vermelha.mp4', color: '0xC0392B', freq: 330, dur: 8 },
  { name: 'cena2_verde.mp4', color: '0x27AE60', freq: 440, dur: 6 },
  { name: 'cena3_azul.mp4', color: '0x2E86DE', freq: 550, dur: 10 },
];
for (const c of clips) {
  const f = path.join(out, c.name);
  if (existsSync(f)) continue;
  run([
    '-f', 'lavfi', '-i', `testsrc2=s=1280x720:r=30:d=${c.dur}`,
    '-f', 'lavfi', '-i', `color=c=${c.color}:s=1280x720:r=30:d=${c.dur}`,
    '-f', 'lavfi', '-i', `sine=frequency=${c.freq}:sample_rate=48000:duration=${c.dur}`,
    '-filter_complex', '[0:v][1:v]blend=all_mode=overlay:all_opacity=0.65,format=yuv420p[v];[2:a]volume=0.4,aformat=channel_layouts=stereo[a]',
    '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-c:a', 'aac', '-shortest', f,
  ]);
}

const speech = path.join(out, 'fala_com_silencio.mp4');
if (!existsSync(speech))
  run([
    '-f', 'lavfi', '-i', 'testsrc=s=1280x720:r=30:d=9',
    '-f', 'lavfi', '-i', "aevalsrc='if(between(t,3,5.5),0,0.4*sin(2*PI*260*t))':s=48000:d=9",
    '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-ac', '2', speech,
  ]);

const music = path.join(out, 'musica.m4a');
if (!existsSync(music))
  run([
    '-f', 'lavfi', '-i', "aevalsrc='0.25*sin(2*PI*(220+110*floor(mod(t,4)))*t)*(0.6+0.4*sin(2*PI*2*t))|0.25*sin(2*PI*(220+110*floor(mod(t,4)))*t)*(0.6+0.4*sin(2*PI*2*t+1))':s=48000:d=40",
    '-c:a', 'aac', '-b:a', '160k', music,
  ]);

const img = path.join(out, 'logo.png');
if (!existsSync(img))
  run(['-f', 'lavfi', '-i', 'mandelbrot=s=800x800:end_pts=1', '-frames:v', '1', '-update', '1', img]);

console.log('Mídias de teste em', out);
