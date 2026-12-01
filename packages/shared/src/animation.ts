import type { Clip, Easing, Keyframe, KeyframeProperty, MediaClip, TextClip, Frames } from './types';

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
export const clamp01 = (v: number) => clamp(v, 0, 1);

export function ease(p: number, easing: Easing): number {
  switch (easing) {
    case 'easeIn':
      return p * p;
    case 'easeOut':
      return 1 - (1 - p) * (1 - p);
    case 'easeInOut':
      return p < 0.5 ? 2 * p * p : 1 - 2 * (1 - p) * (1 - p);
    case 'hold':
      return 0;
    default:
      return p;
  }
}

export function sortKeyframes(kfs: Keyframe[]): Keyframe[] {
  return [...kfs].sort((a, b) => a.frame - b.frame);
}

/** Interpola uma lista de keyframes em um frame relativo ao clipe. */
export function interpolateKeyframes(kfs: Keyframe[], frame: number): number {
  const k = sortKeyframes(kfs);
  if (k.length === 0) throw new Error('Lista de keyframes vazia');
  if (frame <= k[0].frame) return k[0].value;
  const last = k[k.length - 1];
  if (frame >= last.frame) return last.value;
  for (let i = 0; i < k.length - 1; i++) {
    const a = k[i];
    const b = k[i + 1];
    if (frame >= a.frame && frame < b.frame) {
      const span = b.frame - a.frame;
      const p = span <= 0 ? 1 : (frame - a.frame) / span;
      return a.value + (b.value - a.value) * ease(p, a.easing);
    }
  }
  return last.value;
}

export function baseValue(clip: Clip, prop: KeyframeProperty): number {
  if (prop === 'volume') return clip.volume;
  return clip.transform[prop];
}

/** Valor de uma propriedade animável em um frame relativo ao clipe. */
export function propertyAt(clip: Clip, prop: KeyframeProperty, localFrame: number): number {
  const kfs = clip.keyframes[prop];
  if (kfs && kfs.length > 0) return interpolateKeyframes(kfs, localFrame);
  return baseValue(clip, prop);
}

export function hasKeyframes(clip: Clip, prop: KeyframeProperty): boolean {
  return !!clip.keyframes[prop] && clip.keyframes[prop]!.length > 0;
}

/**
 * Fator de transição (0..1) aplicado à opacidade (vídeo) em um frame local.
 * - transitionIn (fade ou crossDissolve): rampa 0→1 no início.
 * - transitionOut (fade): rampa 1→0 no fim.
 */
export function videoTransitionFactor(clip: Clip, localFrame: number): number {
  let f = 1;
  const tin = clip.transitionIn;
  if (tin && tin.duration > 0) f *= clamp01(localFrame / tin.duration);
  const tout = clip.transitionOut;
  if (tout && tout.duration > 0) f *= clamp01((clip.duration - localFrame) / tout.duration);
  return f;
}

/**
 * Fator de transição do áudio. `tail` = frames em que o clipe é estendido
 * por baixo de um cross dissolve do próximo clipe (o áudio faz crossfade nesse trecho).
 */
export function audioTransitionFactor(clip: Clip, localFrame: number, tail: Frames = 0): number {
  let f = videoTransitionFactor(clip, localFrame);
  if (tail > 0 && localFrame > clip.duration) f *= clamp01((clip.duration + tail - localFrame) / tail);
  return f;
}

export function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

/** Opacidade final de um clipe visual em um frame local. */
export function opacityAt(clip: Clip, localFrame: number): number {
  let o = clamp01(propertyAt(clip, 'opacity', localFrame)) * videoTransitionFactor(clip, localFrame);
  if (clip.kind === 'text') o *= textAnimation(clip, localFrame).alpha;
  return clamp01(o);
}

/** Ganho linear final de áudio em um frame local (volume × ganho × transições). */
export function gainAt(clip: Clip, localFrame: number, trackVolume = 1, tail: Frames = 0): number {
  return (
    Math.max(0, propertyAt(clip, 'volume', localFrame)) *
    dbToLinear(clip.gainDb) *
    trackVolume *
    audioTransitionFactor(clip, localFrame, tail)
  );
}

/** Estado de animação de entrada/saída de textos. dy = deslocamento vertical em px (fração da altura do texto). */
export function textAnimation(clip: TextClip, localFrame: number): { alpha: number; dy: number } {
  const t = clip.text;
  const d = Math.max(1, t.animationDuration);
  let alpha = 1;
  let dy = 0;
  if (t.animationIn !== 'none') {
    const p = clamp01(localFrame / d);
    const e = ease(p, 'easeOut');
    alpha *= p;
    if (t.animationIn === 'slideUp') dy += (1 - e) * 0.6;
    if (t.animationIn === 'slideDown') dy -= (1 - e) * 0.6;
  }
  if (t.animationOut !== 'none') {
    const p = clamp01((clip.duration - localFrame) / d);
    const e = ease(p, 'easeOut');
    alpha *= p;
    if (t.animationOut === 'slideUp') dy -= (1 - e) * 0.6;
    if (t.animationOut === 'slideDown') dy += (1 - e) * 0.6;
  }
  return { alpha, dy };
}

/** Tempo (em frames do projeto) dentro da mídia para um frame local do clipe. */
export function sourceFrameAt(clip: MediaClip, localFrame: number): number {
  if (clip.freezeFrame !== null && clip.freezeFrame !== undefined) return clip.freezeFrame;
  return clip.sourceIn + localFrame * clip.speed;
}

/** Ponto de saída na mídia (exclusivo), em frames do projeto. */
export function sourceOut(clip: MediaClip): number {
  if (clip.freezeFrame !== null && clip.freezeFrame !== undefined) return clip.freezeFrame + 1;
  return clip.sourceIn + clip.duration * clip.speed;
}

export function clipEnd(clip: Clip): Frames {
  return clip.start + clip.duration;
}

/**
 * Frames em que um clipe é estendido por baixo de um cross dissolve do próximo clipe encostado.
 * Usado igualmente pelo preview e pela exportação.
 */
export function dissolveTail(clips: Clip[], c: Clip): Frames {
  const end = c.start + c.duration;
  const next = clips.find((o) => o.trackId === c.trackId && o.id !== c.id && o.start === end && o.transitionIn?.type === 'crossDissolve');
  return next ? next.transitionIn!.duration : 0;
}

/** Opacidade de um clipe visual num frame local (inclui a extensão do cross dissolve). */
export function visualOpacityAt(c: Clip, lf: number, tail: Frames): number {
  const l = Math.min(lf, c.duration - 1);
  let o = clamp01(propertyAt(c, 'opacity', l));
  const tin = c.transitionIn;
  if (tin && tin.duration > 0) o *= clamp01(lf / tin.duration);
  if (!tail) {
    const tout = c.transitionOut;
    if (tout && tout.duration > 0) o *= clamp01((c.duration - lf) / tout.duration);
  }
  if (c.kind === 'text') o *= textAnimation(c, l).alpha;
  return clamp01(o);
}
