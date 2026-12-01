/** Geração de expressões FFmpeg a partir de keyframes e envelopes. */
import { sortKeyframes, type Easing, type Keyframe } from '@atlas/shared';

/** Número sem notação exponencial. */
export function num(n: number): string {
  if (!Number.isFinite(n)) return '0';
  const s = (Math.round(n * 1e6) / 1e6).toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
  return s === '-0' ? '0' : s;
}

function easeExpr(p: string, e: Easing): string {
  switch (e) {
    case 'easeIn':
      return `(${p})*(${p})`;
    case 'easeOut':
      return `(1-(1-${p})*(1-${p}))`;
    case 'easeInOut':
      return `if(lt(${p},0.5),2*(${p})*(${p}),1-2*(1-${p})*(1-${p}))`;
    case 'hold':
      return '0';
    default:
      return `(${p})`;
  }
}

/**
 * Expressão piecewise de keyframes em função de T (segundos relativos ao início do clipe).
 * @param T expressão que representa o tempo local, ex.: "(t+1.5)"
 */
export function keyframeExpr(kfs: Keyframe[], fps: number, T: string): string {
  const k = sortKeyframes(kfs);
  if (k.length === 1) return num(k[0].value);
  let expr = num(k[k.length - 1].value);
  for (let i = k.length - 2; i >= 0; i--) {
    const a = k[i];
    const b = k[i + 1];
    const ta = a.frame / fps;
    const tb = b.frame / fps;
    const span = Math.max(1e-6, tb - ta);
    const p = `((${T}-${num(ta)})/${num(span)})`;
    const seg = `(${num(a.value)}+(${num(b.value - a.value)})*${easeExpr(p, a.easing)})`;
    expr = `if(lt(${T},${num(tb)}),${seg},${expr})`;
  }
  return `if(lt(${T},${num(k[0].frame / fps)}),${num(k[0].value)},${expr})`;
}

/** Rampa clip((T-a)/d, 0, 1). */
export function rampUp(T: string, start: number, dur: number): string {
  return `clip((${T}-${num(start)})/${num(Math.max(1e-6, dur))},0,1)`;
}

/** Rampa clip((end-T)/d, 0, 1). */
export function rampDown(T: string, end: number, dur: number): string {
  return `clip((${num(end)}-${T})/${num(Math.max(1e-6, dur))},0,1)`;
}
