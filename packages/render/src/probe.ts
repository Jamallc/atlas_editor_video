import { statSync } from 'node:fs';
import path from 'node:path';
import type { MediaKind, ProbeResult } from '@atlas/shared';
import { runFFprobe } from './ffmpeg';

const IMAGE_CODECS = new Set(['png', 'mjpeg', 'jpeg2000', 'bmp', 'webp', 'tiff', 'targa', 'ppm', 'pgm', 'qoi']);
const IMAGE_FORMATS = /image2|_pipe$|^png|^webp|^bmp|^tiff/;

function parseRate(r?: string): number | undefined {
  if (!r || r === '0/0') return undefined;
  const [n, d] = r.split('/').map(Number);
  if (!d) return n || undefined;
  const v = n / d;
  return v > 0 && v < 1000 ? Math.round(v * 1000) / 1000 : undefined;
}

export async function probeMedia(file: string): Promise<ProbeResult> {
  const abs = path.resolve(file);
  const { stdout } = await runFFprobe(['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', abs]);
  const j = JSON.parse(stdout.toString('utf8'));
  const streams: any[] = j.streams ?? [];
  const fmt = j.format ?? {};
  const v = streams.find((s) => s.codec_type === 'video' && !(s.disposition?.attached_pic === 1));
  const a = streams.find((s) => s.codec_type === 'audio');
  if (!v && !a) throw new Error(`Sem trilhas de vídeo ou áudio: ${abs}`);
  let kind: MediaKind = v ? 'video' : 'audio';
  const nbFrames = v ? parseInt(v.nb_frames ?? '0', 10) : 0;
  if (v && !a && (IMAGE_CODECS.has(v.codec_name) && (nbFrames <= 1 || IMAGE_FORMATS.test(fmt.format_name ?? '')))) kind = 'image';
  if (v && v.codec_name === 'gif' && nbFrames <= 1) kind = 'image';
  let duration = parseFloat(fmt.duration ?? v?.duration ?? a?.duration ?? '0') || 0;
  if (kind === 'image') duration = 0;
  let width = v?.width as number | undefined;
  let height = v?.height as number | undefined;
  let rotation = 0;
  if (v) {
    const sd = (v.side_data_list ?? []).find((s: any) => s.rotation !== undefined);
    rotation = sd ? Number(sd.rotation) : Number(v.tags?.rotate ?? 0);
    // FFmpeg aplica a rotação automaticamente ao decodificar: reportamos as dimensões de exibição.
    if (Math.abs(rotation) % 180 === 90 && width && height) [width, height] = [height, width];
  }
  const tags: Record<string, string> = { ...(fmt.tags ?? {}) };
  return {
    path: abs,
    kind,
    sizeBytes: statSync(abs).size,
    durationSec: duration,
    formatName: fmt.format_long_name ?? fmt.format_name ?? '',
    bitRate: fmt.bit_rate ? parseInt(fmt.bit_rate, 10) : undefined,
    hasVideo: !!v,
    hasAudio: !!a,
    width,
    height,
    fps: v && kind === 'video' ? parseRate(v.avg_frame_rate) ?? parseRate(v.r_frame_rate) : undefined,
    videoCodec: v?.codec_name,
    pixelFormat: v?.pix_fmt,
    rotation: rotation || undefined,
    audioCodec: a?.codec_name,
    audioChannels: a?.channels,
    audioSampleRate: a?.sample_rate ? parseInt(a.sample_rate, 10) : undefined,
    tags,
  };
}
