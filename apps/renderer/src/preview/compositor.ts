/**
 * Compositor do monitor: desenha a timeline num <canvas> usando elementos <video>/<audio>/<img>
 * reais, com a MESMA matemática de transformação, opacidade e keyframes usada na exportação
 * (@atlas/shared). A reprodução é real (decodificação do Chromium), sincronizada ao playhead.
 */
import {
  clipEnd,
  dissolveTail,
  gainAt,
  placement,
  propertyAt,
  sourceFrameAt,
  textAnimation,
  visualOpacityAt,
  type Clip,
  type MediaAsset,
  type MediaClip,
  type Project,
  type TextClip,
} from '@atlas/shared';
import { api } from '../api';

type MediaEl = HTMLVideoElement | HTMLAudioElement;

interface Entry {
  el: MediaEl;
  mediaId: string;
  lastUsed: number;
  kind: 'video' | 'audio';
}

const MAX_ELEMENTS = 14;

export class Compositor {
  private ctx: CanvasRenderingContext2D;
  private entries = new Map<string, Entry>();
  private images = new Map<string, HTMLImageElement>();
  private proxies = new Map<string, string>();
  private proxyFailed = new Set<string>();
  project: Project | null = null;
  masterVolume = 0.9;
  onNeedsRedraw: () => void = () => {};
  onMediaError: (m: MediaAsset, msg: string) => void = () => {};

  private lastFrames = new Map<string, { canvas: HTMLCanvasElement; w: number; h: number }>();

  private remember(id: string, v: HTMLVideoElement) {
    let lf = this.lastFrames.get(id);
    const w = Math.min(640, v.videoWidth);
    const h = Math.max(1, Math.round((v.videoHeight * w) / v.videoWidth));
    if (!lf) {
      lf = { canvas: document.createElement('canvas'), w: v.videoWidth, h: v.videoHeight };
      this.lastFrames.set(id, lf);
      if (this.lastFrames.size > 24) this.lastFrames.delete(this.lastFrames.keys().next().value!);
    }
    if (lf.canvas.width !== w) {
      lf.canvas.width = w;
      lf.canvas.height = h;
    }
    lf.w = v.videoWidth;
    lf.h = v.videoHeight;
    lf.canvas.getContext('2d')!.drawImage(v, 0, 0, w, h);
  }

  constructor(public canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d', { alpha: false })!;
  }

  private mediaOf(id: string): MediaAsset | undefined {
    return this.project?.media.find((m) => m.id === id);
  }

  private srcFor(m: MediaAsset) {
    return api.mediaUrl(this.proxies.get(m.id) ?? m.path);
  }

  private element(key: string, m: MediaAsset, kind: 'video' | 'audio'): MediaEl {
    let e = this.entries.get(key);
    if (e && (e.mediaId !== m.id || e.kind !== kind)) {
      this.dispose(key);
      e = undefined;
    }
    if (!e) {
      const el = document.createElement(kind);
      el.preload = 'auto';
      (el as HTMLVideoElement).playsInline = true;
      el.src = this.srcFor(m);
      el.addEventListener('seeked', () => this.onNeedsRedraw());
      el.addEventListener('loadeddata', () => this.onNeedsRedraw());
      el.addEventListener('error', () => this.handleError(m));
      e = { el, mediaId: m.id, lastUsed: performance.now(), kind };
      this.entries.set(key, e);
      this.evict();
    }
    e.lastUsed = performance.now();
    return e.el;
  }

  /** Codec não suportado pelo Chromium → gera proxy H.264 (FFmpeg) e recarrega. */
  private async handleError(m: MediaAsset) {
    if (this.proxies.has(m.id) || this.proxyFailed.has(m.id) || m.kind === 'image') return;
    this.onMediaError(m, 'Gerando proxy de preview…');
    try {
      const p = await api.proxy(m.id);
      this.proxies.set(m.id, p);
      for (const [k, e] of this.entries) if (e.mediaId === m.id) this.dispose(k);
      this.onNeedsRedraw();
    } catch (e: any) {
      this.proxyFailed.add(m.id);
      this.onMediaError(m, `Não foi possível reproduzir ${m.name}: ${e.message}`);
    }
  }

  private dispose(key: string) {
    const e = this.entries.get(key);
    if (!e) return;
    e.el.pause();
    e.el.removeAttribute('src');
    e.el.load();
    this.entries.delete(key);
  }

  private evict() {
    if (this.entries.size <= MAX_ELEMENTS) return;
    const sorted = [...this.entries.entries()].sort((a, b) => a[1].lastUsed - b[1].lastUsed);
    for (const [k] of sorted.slice(0, this.entries.size - MAX_ELEMENTS)) this.dispose(k);
  }

  private image(path: string): HTMLImageElement {
    let img = this.images.get(path);
    if (!img) {
      img = new Image();
      img.src = api.mediaUrl(path);
      img.onload = () => this.onNeedsRedraw();
      this.images.set(path, img);
    }
    return img;
  }

  stopAll() {
    for (const e of this.entries.values()) e.el.pause();
  }

  destroy() {
    for (const k of [...this.entries.keys()]) this.dispose(k);
  }

  /** Sincroniza os elementos de mídia com o playhead. */
  sync(frame: number, playing: boolean) {
    const p = this.project;
    if (!p) return;
    const fps = p.settings.fps;
    const active = new Set<string>();
    const tracks = new Map(p.tracks.map((t) => [t.id, t]));
    const lookahead = playing ? Math.round(fps * 1.5) : 0;

    for (const c of p.clips) {
      if (c.kind !== 'media' || !c.enabled) continue;
      const m = this.mediaOf(c.mediaId);
      const tr = tracks.get(c.trackId);
      if (!m || !tr || m.missing || m.kind === 'image') continue;
      const tail = dissolveTail(p.clips, c);
      const end = clipEnd(c) + tail;
      const isVideoTrack = tr.kind === 'video';
      const kind: 'video' | 'audio' = isVideoTrack && m.kind === 'video' ? 'video' : 'audio';
      if (kind === 'video' && tr.hidden && (!m.hasAudio || c.audioMuted || tr.muted)) continue;
      const lf = frame - c.start;
      const inRange = frame >= c.start && frame < end;
      const upcoming = !inRange && c.start > frame && c.start - frame <= lookahead;
      if (!inRange && !upcoming) continue;
      const el = this.element(c.id, m, kind);
      active.add(c.id);
      const mediaDur = m.durationSec;
      const target = Math.min(Math.max(0, sourceFrameAt(c, Math.max(0, lf)) / fps), Math.max(0, mediaDur - 0.03));
      if (upcoming) {
        if (!el.paused) el.pause();
        if (Math.abs(el.currentTime - target) > 0.05) el.currentTime = target;
        continue;
      }
      const audible = m.hasAudio && !c.audioMuted && !tr.muted && c.freezeFrame === null;
      el.muted = !audible;
      if (audible) el.volume = Math.max(0, Math.min(1, gainAt(c, lf, tr.volume, tail) * this.masterVolume));
      const frozen = c.freezeFrame !== null;
      if (playing && !frozen) {
        const rate = Math.max(0.0625, Math.min(16, c.speed));
        if (el.playbackRate !== rate) el.playbackRate = rate;
        if (el.paused) {
          el.currentTime = target;
          el.play().catch(() => {});
        } else if (Math.abs(el.currentTime - target) > 0.25) el.currentTime = target;
      } else {
        if (!el.paused) el.pause();
        if (Math.abs(el.currentTime - target) > 0.5 / fps) el.currentTime = target;
      }
    }
    for (const [k, e] of this.entries) if (!active.has(k) && !e.el.paused) e.el.pause();
  }

  private cssFilter(c: Clip, scaleK: number): string {
    const f: string[] = [];
    const k = c.color;
    const bright = (1 + k.brightness) * Math.pow(2, k.exposure);
    if (bright !== 1) f.push(`brightness(${bright})`);
    if (k.contrast !== 1) f.push(`contrast(${k.contrast})`);
    if (k.saturation !== 1) f.push(`saturate(${k.saturation})`);
    if (k.temperature !== 6500) {
      // Aproximação visual da temperatura de cor (a exportação usa o filtro colortemperature).
      const warm = (6500 - k.temperature) / 6500;
      if (warm > 0) f.push(`sepia(${Math.min(0.6, warm * 0.8)})`);
      else f.push(`hue-rotate(${Math.max(-25, warm * 30)}deg)`);
    }
    for (const fx of c.effects) {
      if (!fx.enabled) continue;
      if (fx.type === 'blur') f.push(`blur(${(fx.params.radius ?? 8) * scaleK}px)`);
      if (fx.type === 'grayscale') f.push('grayscale(1)');
      if (fx.type === 'sepia') f.push('sepia(1)');
      if (fx.type === 'invert') f.push('invert(1)');
      if (fx.type === 'sharpen') f.push(`contrast(${1 + 0.08 * (fx.params.amount ?? 1)})`);
    }
    return f.length ? f.join(' ') : 'none';
  }

  /** Desenha o frame atual. `scale` = pixels de tela por pixel do projeto. */
  draw(frame: number) {
    const p = this.project;
    const ctx = this.ctx;
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, cw, ch);
    if (!p) return;
    const { width: W, height: H, fps } = p.settings;
    const k = cw / W;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.fillStyle = p.settings.background;
    ctx.fillRect(0, 0, W, H);
    const videoTracks = p.tracks.filter((t) => t.kind === 'video' && !t.hidden);
    for (const t of videoTracks) {
      const clips = p.clips.filter((c) => c.trackId === t.id && c.enabled).sort((a, b) => a.start - b.start);
      for (const c of clips) {
        const tail = c.kind === 'media' ? dissolveTail(p.clips, c) : 0;
        if (frame < c.start || frame >= clipEnd(c) + tail) continue;
        const lf = frame - c.start;
        const alpha = visualOpacityAt(c, lf, tail);
        if (alpha <= 0.001) continue;
        const l = Math.min(lf, c.duration - 1);
        const tr = {
          x: propertyAt(c, 'x', l),
          y: propertyAt(c, 'y', l),
          scale: propertyAt(c, 'scale', l),
          rotation: propertyAt(c, 'rotation', l),
        };
        ctx.save();
        ctx.globalAlpha = alpha;
        if (c.kind === 'text') {
          this.drawText(c, lf, W, H, tr);
          ctx.restore();
          continue;
        }
        ctx.filter = this.cssFilter(c, k);
        let src: CanvasImageSource | null = null;
        let mw = W;
        let mh = H;
        if (c.kind === 'color') {
          const pl = placement(W, H, W, H, tr);
          ctx.translate(pl.cx, pl.cy);
          ctx.rotate((pl.rotation * Math.PI) / 180);
          ctx.fillStyle = c.fill;
          ctx.fillRect(-pl.w / 2, -pl.h / 2, pl.w, pl.h);
          ctx.restore();
          continue;
        }
        const m = this.mediaOf((c as MediaClip).mediaId);
        if (!m || m.missing || m.kind === 'audio') {
          ctx.restore();
          continue;
        }
        if (m.kind === 'image') {
          const img = this.image(m.path);
          if (img.complete && img.naturalWidth) {
            src = img;
            mw = img.naturalWidth;
            mh = img.naturalHeight;
          }
        } else {
          const e = this.entries.get(c.id);
          const v = e?.el as HTMLVideoElement | undefined;
          if (v && v.readyState >= 2 && v.videoWidth && !v.seeking) {
            src = v;
            mw = v.videoWidth;
            mh = v.videoHeight;
            this.remember(c.id, v);
          } else {
            // Durante um seek o vídeo fica sem frame: usa o último frame desenhado (evita piscar preto).
            const last = this.lastFrames.get(c.id);
            if (last) {
              src = last.canvas;
              mw = last.w;
              mh = last.h;
            }
          }
        }
        if (src) {
          const pl = placement(mw, mh, W, H, tr);
          ctx.translate(pl.cx, pl.cy);
          ctx.rotate((pl.rotation * Math.PI) / 180);
          ctx.drawImage(src, -pl.w / 2, -pl.h / 2, pl.w, pl.h);
        }
        ctx.restore();
      }
    }
    void fps;
  }

  private drawText(c: TextClip, lf: number, W: number, H: number, tr: { x: number; y: number; scale: number }) {
    const ctx = this.ctx;
    const s = c.text;
    const size = Math.max(4, s.size * c.transform.scale);
    ctx.font = `${s.italic ? 'italic ' : ''}${s.bold ? 'bold ' : ''}${size}px "${s.font}", Arial, sans-serif`;
    ctx.textBaseline = 'middle';
    const lines = s.content.split('\n');
    const lineH = size * 1.2;
    const widths = lines.map((l) => ctx.measureText(l).width);
    const blockW = Math.max(1, ...widths);
    const blockH = lineH * lines.length;
    const anim = textAnimation(c, Math.min(lf, c.duration - 1));
    const cx = W / 2 + tr.x;
    const cy = H / 2 + tr.y + anim.dy * blockH;
    const left = cx - blockW / 2;
    const top = cy - blockH / 2;
    if (s.boxOpacity > 0) {
      ctx.save();
      ctx.globalAlpha *= s.boxOpacity;
      ctx.fillStyle = s.boxColor;
      ctx.fillRect(left - s.boxPadding, top - s.boxPadding, blockW + s.boxPadding * 2, blockH + s.boxPadding * 2);
      ctx.restore();
    }
    if (s.shadow) {
      ctx.shadowColor = 'rgba(0,0,0,0.6)';
      ctx.shadowOffsetX = ctx.shadowOffsetY = Math.max(1, size / 25);
    }
    lines.forEach((line, i) => {
      const w = widths[i];
      const x = s.align === 'left' ? left : s.align === 'right' ? left + blockW - w : cx - w / 2;
      const y = top + lineH * (i + 0.5);
      if (s.strokeWidth > 0) {
        ctx.lineWidth = s.strokeWidth * 2;
        ctx.strokeStyle = s.strokeColor;
        ctx.lineJoin = 'round';
        ctx.strokeText(line, x, y);
      }
      ctx.fillStyle = s.color;
      ctx.fillText(line, x, y);
    });
  }
}
