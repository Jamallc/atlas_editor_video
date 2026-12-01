import { clipEnd, formatTimecode, type Project } from '@atlas/shared';

export function timelineEnd(p: Project | null): number {
  if (!p) return 0;
  return p.clips.reduce((m, c) => Math.max(m, clipEnd(c)), 0);
}

export function tc(frames: number, fps: number) {
  return formatTimecode(frames, fps);
}

export function fmtDuration(sec?: number) {
  if (sec === undefined || !Number.isFinite(sec)) return '—';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const h = Math.floor(m / 60);
  return h ? `${h}:${String(m % 60).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

export function fmtBytes(n: number) {
  if (n > 1e9) return `${(n / 1e9).toFixed(2)} GB`;
  if (n > 1e6) return `${(n / 1e6).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(n / 1e3))} KB`;
}

export const f = (frames: number) => `${Math.round(frames)}f`;

export function isTyping(e: KeyboardEvent | React.KeyboardEvent) {
  const el = e.target as HTMLElement;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
}

export function cls(...xs: (string | false | null | undefined)[]) {
  return xs.filter(Boolean).join(' ');
}
