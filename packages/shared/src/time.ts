import type { Frames } from './types';

export const SUPPORTED_FPS = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60] as const;

export function secToFrames(sec: number, fps: number): Frames {
  return Math.round(sec * fps);
}

export function framesToSec(frames: Frames, fps: number): number {
  return frames / fps;
}

/** Arredonda segundos para precisão de microssegundos (evita 0.30000000004 em FFmpeg). */
export function fmtSec(sec: number): string {
  return (Math.round(sec * 1e6) / 1e6).toFixed(6).replace(/\.?0+$/, '') || '0';
}

/**
 * Converte uma entrada de tempo para frames.
 * Aceita: número (segundos), "12.5", "12.5s", "300f", "1:02.5", "00:01:02:15" (timecode HH:MM:SS:FF).
 */
export function parseTime(input: number | string, fps: number): Frames {
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) throw new Error(`Tempo inválido: ${input}`);
    return secToFrames(input, fps);
  }
  const s = input.trim().toLowerCase();
  if (/^-?\d+(\.\d+)?$/.test(s)) return secToFrames(parseFloat(s), fps);
  if (/^-?\d+(\.\d+)?s$/.test(s)) return secToFrames(parseFloat(s), fps);
  if (/^-?\d+f$/.test(s)) return parseInt(s, 10);
  if (/^-?\d+(\.\d+)?ms$/.test(s)) return secToFrames(parseFloat(s) / 1000, fps);
  const parts = s.split(':');
  if (parts.length === 4 && parts.every((p) => /^\d+$/.test(p))) {
    const [h, m, sec, f] = parts.map((p) => parseInt(p, 10));
    return Math.round((h * 3600 + m * 60 + sec) * fps) + f;
  }
  if ((parts.length === 2 || parts.length === 3) && parts.every((p) => /^\d+(\.\d+)?$/.test(p))) {
    const nums = parts.map(parseFloat);
    const sec = nums.length === 3 ? nums[0] * 3600 + nums[1] * 60 + nums[2] : nums[0] * 60 + nums[1];
    return secToFrames(sec, fps);
  }
  throw new Error(
    `Tempo inválido: "${input}". Use segundos (12.5), "12.5s", frames ("300f"), "mm:ss.s" ou timecode "hh:mm:ss:ff".`,
  );
}

/** Timecode HH:MM:SS:FF. */
export function formatTimecode(frames: Frames, fps: number): string {
  const rfps = Math.round(fps);
  const neg = frames < 0;
  let f = Math.abs(Math.round(frames));
  const ff = f % rfps;
  f = Math.floor(f / rfps);
  const ss = f % 60;
  f = Math.floor(f / 60);
  const mm = f % 60;
  const hh = Math.floor(f / 60);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${neg ? '-' : ''}${p(hh)}:${p(mm)}:${p(ss)}:${p(ff)}`;
}

/** "1:02.50" — legível para humanos. */
export function formatSeconds(sec: number): string {
  const neg = sec < 0;
  sec = Math.abs(sec);
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${neg ? '-' : ''}${m}:${s.toFixed(2).padStart(5, '0')}`;
}

/** Converte frames de uma taxa para outra (ao mudar o FPS do projeto). */
export function convertFrames(frames: Frames, fromFps: number, toFps: number): Frames {
  return Math.round((frames / fromFps) * toFps);
}
