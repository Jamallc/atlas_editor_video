import { useEffect, useRef, useState } from 'react';
import type { MediaAsset, MediaClip } from '@atlas/shared';
import { api, type Filmstrip, type Waveform } from '../api';

const strips = new Map<string, Promise<{ meta: Filmstrip; img: HTMLImageElement } | null>>();
const waves = new Map<string, Promise<Waveform | null>>();

function loadStrip(m: MediaAsset) {
  if (!strips.has(m.id))
    strips.set(
      m.id,
      api
        .filmstrip(m.id)
        .then(
          (meta) =>
            meta &&
            new Promise<{ meta: Filmstrip; img: HTMLImageElement }>((res, rej) => {
              const img = new Image();
              img.onload = () => res({ meta, img });
              img.onerror = rej;
              img.src = api.mediaUrl(meta.path);
            }),
        )
        .catch(() => null),
    );
  return strips.get(m.id)!;
}

function loadWave(m: MediaAsset) {
  if (!waves.has(m.id)) waves.set(m.id, api.waveform(m.id).catch(() => null));
  return waves.get(m.id)!;
}

/** Miniaturas (filmstrip) e/ou waveform desenhadas dentro de um clipe da timeline. */
export function ClipCanvas({
  clip,
  media,
  width,
  height,
  pxPerSec,
  fps,
  mode,
}: {
  clip: MediaClip;
  media: MediaAsset;
  width: number;
  height: number;
  pxPerSec: number;
  fps: number;
  mode: 'video' | 'audio' | 'both';
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [strip, setStrip] = useState<{ meta: Filmstrip; img: HTMLImageElement } | null>(null);
  const [wave, setWave] = useState<Waveform | null>(null);

  useEffect(() => {
    let alive = true;
    if (media.missing) return;
    if (mode !== 'audio' && media.kind === 'video') loadStrip(media).then((s) => alive && setStrip(s));
    if (mode !== 'video' && media.hasAudio) loadWave(media).then((w) => alive && setWave(w));
    return () => {
      alive = false;
    };
  }, [media.id, media.missing, mode]);

  const cw = Math.max(1, Math.min(Math.round(width), 12000));
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(cw * dpr);
    cv.height = Math.round(height * dpr);
    const ctx = cv.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, height);
    const srcAt = (x: number) => {
      if (clip.freezeFrame !== null) return clip.freezeFrame / fps;
      return (clip.sourceIn + (x / pxPerSec) * fps * clip.speed) / fps;
    };
    const waveH = mode === 'both' ? Math.round(height * 0.32) : height;
    const stripH = mode === 'both' ? height - waveH : height;
    if (strip && mode !== 'audio') {
      const { meta, img } = strip;
      const tileW = Math.max(8, Math.round((meta.frameWidth / meta.frameHeight) * stripH));
      for (let x = 0; x < cw; x += tileW) {
        const t = srcAt(x + tileW / 2);
        const idx = Math.max(0, Math.min(meta.count - 1, Math.floor(t / meta.interval)));
        ctx.drawImage(img, idx * meta.frameWidth, 0, meta.frameWidth, meta.frameHeight, x, 0, tileW, stripH);
      }
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.fillRect(0, 0, cw, stripH);
    }
    if (media.kind === 'image' && mode !== 'audio') {
      // imagens: nada extra (cor do clipe)
    }
    if (wave && mode !== 'video') {
      const y0 = mode === 'both' ? stripH : 0;
      const mid = y0 + waveH / 2;
      ctx.fillStyle = mode === 'both' ? 'rgba(160,240,210,0.85)' : 'rgba(170,255,220,0.9)';
      const maxPeak = wave.peaks.reduce((m, v) => (v > m ? v : m), 0.05);
      const gain = (1 / maxPeak) * Math.min(1, 0.35 + 0.65 * Math.min(1, clip.volume * 2));
      for (let x = 0; x < cw; x++) {
        const t0 = srcAt(x);
        const t1 = srcAt(x + 1);
        let i0 = Math.floor(t0 * wave.peaksPerSecond);
        const i1 = Math.max(i0 + 1, Math.ceil(t1 * wave.peaksPerSecond));
        let m = 0;
        for (; i0 < i1 && i0 < wave.peaks.length; i0++) m = Math.max(m, wave.peaks[i0] ?? 0);
        const h = Math.max(0.5, Math.min(1, m * gain) * (waveH / 2 - 1));
        ctx.fillRect(x, mid - h, 1, h * 2);
      }
    }
  }, [strip, wave, cw, height, pxPerSec, clip.sourceIn, clip.speed, clip.freezeFrame, clip.volume, fps, mode, media.kind]);

  return <canvas ref={ref} className="clip-canvas" style={{ width: cw, height }} />;
}
