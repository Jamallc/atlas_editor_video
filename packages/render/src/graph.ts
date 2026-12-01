/**
 * Tradução da timeline para um grafo FFmpeg (filter_complex).
 *
 * Vídeo: fundo sólido → para cada faixa de vídeo visível (de baixo para cima), cada clipe vira um
 * input próprio (-ss/-t exatos) com a cadeia: velocidade → fps → cor → efeitos → alfa (opacidade,
 * fades) → rotação → escala → deslocamento no tempo → overlay posicionado. Textos usam drawtext
 * no ponto correto da pilha de camadas.
 * Áudio: cada clipe com áudio → atempo → volume (keyframes, ganho, fades) → atraso → amix.
 */
import {
  clipEnd,
  dbToLinear,
  fitFactor,
  hasKeyframes,
  parseHexColor,
  propertyAt,
  videoTransitionFactor,
  clamp01,
  type Clip,
  type ColorClip,
  type MediaAsset,
  type MediaClip,
  type Project,
  type TextClip,
} from '@atlas/shared';
import { escapeFilterPath } from './ffmpeg';
import { keyframeExpr, num, rampDown, rampUp } from './expr';
import { resolveFontFile } from './fonts';

export interface GraphOptions {
  /** Intervalo da timeline em frames (padrão: projeto inteiro). */
  rangeStart?: number;
  rangeEnd?: number;
  /** Tamanho/fps de saída (padrão: do projeto). */
  outWidth?: number;
  outHeight?: number;
  outFps?: number;
  includeAudio?: boolean;
}

export interface BuiltGraph {
  inputArgs: string[];
  filter: string;
  /** Arquivos auxiliares (relativos ao diretório de trabalho do FFmpeg). */
  files: { name: string; content: string }[];
  durationSec: number;
  hasAudio: boolean;
}

const hex = (c: string) => {
  const { r, g, b } = parseHexColor(c);
  return '0x' + [r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('');
};
const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

function atempoChain(speed: number): string[] {
  const out: string[] = [];
  let s = speed;
  while (s > 2.0 + 1e-9) {
    out.push('atempo=2.0');
    s /= 2;
  }
  while (s < 0.5 - 1e-9) {
    out.push('atempo=0.5');
    s /= 0.5;
  }
  if (Math.abs(s - 1) > 1e-6) out.push(`atempo=${num(s)}`);
  return out;
}

function effectFilters(c: Clip): string[] {
  const out: string[] = [];
  for (const fx of c.effects) {
    if (!fx.enabled) continue;
    const p = fx.params;
    switch (fx.type) {
      case 'blur':
        out.push(`gblur=sigma=${num(Math.max(0.1, p.radius ?? 8))}`);
        break;
      case 'sharpen':
        out.push(`unsharp=5:5:${num(Math.min(5, p.amount ?? 1))}`);
        break;
      case 'grayscale':
        out.push('hue=s=0');
        break;
      case 'sepia':
        out.push('colorchannelmixer=.393:.769:.189:0:.349:.686:.168:0:.272:.534:.131');
        break;
      case 'vignette':
        out.push(`vignette=angle=${num(0.2 + clamp01(p.strength ?? 0.5) * 1.1)}`);
        break;
      case 'invert':
        out.push('negate');
        break;
      case 'denoise':
        out.push(`hqdn3d=${num(p.strength ?? 4)}`);
        break;
    }
  }
  return out;
}

function colorFilters(c: Clip): string[] {
  const out: string[] = [];
  const k = c.color;
  if (k.brightness !== 0 || k.contrast !== 1 || k.saturation !== 1)
    out.push(`eq=brightness=${num(k.brightness)}:contrast=${num(k.contrast)}:saturation=${num(k.saturation)}`);
  if (k.exposure !== 0) out.push(`exposure=exposure=${num(k.exposure)}`);
  if (k.temperature !== 6500) out.push(`colortemperature=temperature=${num(k.temperature)}`);
  return out;
}

/** Frames em que o clipe é estendido por baixo de um crossDissolve do próximo clipe. */
export function tailFrames(p: Project, c: Clip): number {
  const next = p.clips.find((o) => o.trackId === c.trackId && o.id !== c.id && o.start === clipEnd(c) && o.transitionIn?.type === 'crossDissolve');
  return next ? next.transitionIn!.duration : 0;
}

/** Opacidade de um clipe visual num frame local (considerando a extensão de cross dissolve). */
function visualOpacity(c: Clip, lf: number, tail: number): number {
  const l = Math.min(lf, c.duration - 1);
  let o = clamp01(propertyAt(c, 'opacity', l));
  const tin = c.transitionIn;
  if (tin && tin.duration > 0) o *= clamp01(lf / tin.duration);
  if (!tail) {
    const tout = c.transitionOut;
    if (tout && tout.duration > 0) o *= clamp01((c.duration - lf) / tout.duration);
  }
  return clamp01(o);
}

export function buildGraph(p: Project, opts: GraphOptions = {}): BuiltGraph {
  const { width: W, height: H, fps } = p.settings;
  const totalEnd = p.clips.reduce((m, c) => Math.max(m, clipEnd(c)), 0);
  const R0 = Math.max(0, opts.rangeStart ?? 0);
  const R1 = opts.rangeEnd ?? totalEnd;
  if (R1 <= R0) throw new Error('A timeline está vazia (nada para renderizar).');
  const D = (R1 - R0) / fps;
  const includeAudio = opts.includeAudio ?? true;
  const media = new Map<string, MediaAsset>(p.media.map((m) => [m.id, m]));

  const inputArgs: string[] = [];
  const files: { name: string; content: string }[] = [];
  const chains: string[] = [];
  const audioLabels: string[] = [];
  let inputIdx = 0;
  let label = 0;

  chains.push(`color=c=${hex(p.settings.background)}:s=${W}x${H}:r=${fps}:d=${num(D)},format=yuv420p[base0]`);
  let comp = 'base0';

  const videoTracks = p.tracks.filter((t) => t.kind === 'video');
  const trackOf = new Map(p.tracks.map((t) => [t.id, t]));

  /** Registra a cadeia de áudio de um clipe (input já existente). */
  const addAudio = (c: MediaClip, inIdx: number, vs: number, n: number, tail: number) => {
    const tr = trackOf.get(c.trackId)!;
    const lf0 = vs - c.start; // frame local inicial
    const T = `(t+${num(lf0 / fps)})`;
    const L = c.duration / fps;
    let gain = `${num(dbToLinear(c.gainDb) * tr.volume)}`;
    gain += `*(${hasKeyframes(c, 'volume') ? keyframeExpr(c.keyframes.volume!, fps, T) : num(c.volume)})`;
    if (c.transitionIn && c.transitionIn.duration > 0) gain += `*${rampUp(T, 0, c.transitionIn.duration / fps)}`;
    if (tail > 0) gain += `*${rampDown(T, L + tail / fps, tail / fps)}`;
    else if (c.transitionOut && c.transitionOut.duration > 0) gain += `*${rampDown(T, L, c.transitionOut.duration / fps)}`;
    const lbl = `a${label++}`;
    const filters = [
      'asetpts=PTS-STARTPTS',
      ...atempoChain(c.speed),
      `aresample=${p.settings.sampleRate}`,
      'aformat=sample_fmts=fltp:channel_layouts=stereo',
      `apad=whole_dur=${num(n / fps)}`,
      `atrim=end=${num(n / fps)}`,
      `volume=volume='${gain}':eval=frame`,
      `adelay=delays=${Math.round(((vs - R0) / fps) * 1000)}:all=1`,
    ];
    chains.push(`[${inIdx}:a]${filters.join(',')}[${lbl}]`);
    audioLabels.push(`[${lbl}]`);
  };

  /** Cria o input de mídia de um clipe para o trecho visível [vs, ve). */
  const mediaInput = (c: MediaClip, m: MediaAsset, vs: number, n: number): number => {
    const idx = inputIdx++;
    if (m.kind === 'image') {
      inputArgs.push('-loop', '1', '-framerate', String(fps), '-t', num(n / fps + 1 / fps), '-i', m.path);
    } else if (c.freezeFrame !== null) {
      inputArgs.push('-ss', num(c.freezeFrame / fps), '-t', num(3 / fps), '-i', m.path);
    } else {
      const lf0 = vs - c.start;
      const srcStart = (c.sourceIn + lf0 * c.speed) / fps;
      const need = (n * c.speed) / fps;
      inputArgs.push('-ss', num(srcStart), '-t', num(need + 2 / fps), '-i', m.path);
    }
    return idx;
  };

  for (const track of videoTracks) {
    if (track.hidden) continue;
    const clips = p.clips.filter((c) => c.trackId === track.id && c.enabled).sort((a, b) => a.start - b.start);
    for (const c of clips) {
      const tail = c.kind === 'media' ? tailFrames(p, c) : 0;
      const vs = Math.max(c.start, R0);
      const ve = Math.min(clipEnd(c) + tail, R1);
      if (ve <= vs) continue;
      const n = ve - vs;
      const lf0 = vs - c.start;
      const offOut = (vs - R0) / fps;
      const enable = `between(t,${num(offOut)},${num(offOut + n / fps - 0.5 / fps)})`;

      if (c.kind === 'text') {
        const next = `c${label++}`;
        chains.push(`[${comp}]${drawText(p, c as TextClip, vs, n, R0, files)}[${next}]`);
        comp = next;
        continue;
      }

      let mw = W;
      let mh = H;
      const pre: string[] = [];
      let src: string;
      let mediaClip: MediaClip | null = null;
      if (c.kind === 'media') {
        const m = media.get(c.mediaId);
        if (!m || m.missing) continue;
        if (m.kind === 'audio') continue;
        mediaClip = c;
        mw = m.width ?? W;
        mh = m.height ?? H;
        const idx = mediaInput(c, m, vs, n);
        src = `[${idx}:v]`;
        if (m.kind === 'image') pre.push('setpts=PTS-STARTPTS', `fps=${fps}`);
        else if (c.freezeFrame !== null) pre.push('trim=end_frame=1', 'setpts=PTS-STARTPTS', `fps=${fps}`, `tpad=stop_mode=clone:stop=${n + 2}`);
        else {
          pre.push(c.speed !== 1 ? `setpts=(PTS-STARTPTS)/${num(c.speed)}` : 'setpts=PTS-STARTPTS', `fps=${fps}`, `tpad=stop_mode=clone:stop=${n + 2}`);
        }
        pre.push(`trim=end_frame=${n}`, 'setpts=PTS-STARTPTS');
        if (includeAudio && m.hasAudio && !c.audioMuted && !track.muted && c.volume > 0 && m.kind === 'video' && c.freezeFrame === null)
          addAudio(c, idx, vs, n, tail);
      } else {
        const cc = c as ColorClip;
        const idx = inputIdx++;
        inputArgs.push('-f', 'lavfi', '-t', num(n / fps + 1 / fps), '-i', `color=c=${hex(cc.fill)}:s=${W}x${H}:r=${fps}`);
        src = `[${idx}:v]`;
        pre.push(`trim=end_frame=${n}`, 'setpts=PTS-STARTPTS');
      }

      const chain = [...pre, ...colorFilters(c), ...effectFilters(c), 'format=rgba'];

      // Opacidade/fades: colorchannelmixer (alfa) controlado por sendcmd quando varia no tempo.
      const ops: number[] = [];
      for (let i = 0; i < n; i++) ops.push(visualOpacity(c, lf0 + i, tail));
      const ccm = `ccm${label++}`;
      const varying = ops.some((o) => Math.abs(o - ops[0]) > 0.002);
      if (varying) {
        const lines: string[] = [];
        let last = -1;
        ops.forEach((o, i) => {
          if (Math.abs(o - last) > 0.002 || i === 0) {
            lines.push(`${num(i / fps)} colorchannelmixer@${ccm} aa ${num(o)};`);
            last = o;
          }
        });
        const f = `cmd_${ccm}.txt`;
        files.push({ name: f, content: lines.join('\n') + '\n' });
        chain.push(`sendcmd=f=${f}`);
        chain.push(`colorchannelmixer@${ccm}=aa=${num(ops[0])}`);
      } else if (ops[0] < 0.999) chain.push(`colorchannelmixer=aa=${num(ops[0])}`);
      if (ops.every((o) => o <= 0.001)) continue;

      const T = `(t+${num(lf0 / fps)})`; // tempo local do clipe dentro da cadeia
      const rotAnimated = hasKeyframes(c, 'rotation');
      const rotated = rotAnimated || c.transform.rotation % 360 !== 0;
      let baseW = mw;
      let baseH = mh;
      if (rotated) {
        const ang = rotAnimated ? keyframeExpr(c.keyframes.rotation!, fps, T) : num(c.transform.rotation);
        chain.push(`rotate=a='(${ang})*PI/180':ow='hypot(iw,ih)':oh='ow':c=none`);
        baseW = baseH = Math.hypot(mw, mh);
      }
      const fit = fitFactor(mw, mh, W, H);
      if (hasKeyframes(c, 'scale')) {
        const k = `(${num(fit)}*(${keyframeExpr(c.keyframes.scale!, fps, T)}))`;
        chain.push(`scale=w='max(2,trunc(iw*${k}/2)*2)':h='max(2,trunc(ih*${k}/2)*2)':eval=frame`);
      } else {
        const k = fit * c.transform.scale;
        chain.push(`scale=${even(baseW * k)}:${even(baseH * k)}`);
      }
      chain.push(`setpts=PTS-STARTPTS+${num(offOut)}/TB`);
      const lbl = `v${label++}`;
      chains.push(`${src}${chain.join(',')}[${lbl}]`);

      // Posição: overlay avalia x/y por frame; t aqui é o tempo da saída.
      const Tm = `(t-${num((c.start - R0) / fps)})`;
      const xe = hasKeyframes(c, 'x') ? keyframeExpr(c.keyframes.x!, fps, Tm) : num(c.transform.x);
      const ye = hasKeyframes(c, 'y') ? keyframeExpr(c.keyframes.y!, fps, Tm) : num(c.transform.y);
      const next = `c${label++}`;
      chains.push(
        `[${comp}][${lbl}]overlay=x='W/2+(${xe})-overlay_w/2':y='H/2+(${ye})-overlay_h/2':eof_action=pass:enable='${enable}'[${next}]`,
      );
      comp = next;
      void mediaClip;
    }
  }

  // Faixas de áudio.
  if (includeAudio) {
    for (const track of p.tracks.filter((t) => t.kind === 'audio')) {
      if (track.muted) continue;
      for (const c of p.clips.filter((x) => x.trackId === track.id && x.enabled).sort((a, b) => a.start - b.start)) {
        if (c.kind !== 'media' || c.audioMuted || c.volume <= 0) continue;
        const m = media.get(c.mediaId);
        if (!m || m.missing || !m.hasAudio) continue;
        const tail = tailFrames(p, c);
        const vs = Math.max(c.start, R0);
        const ve = Math.min(clipEnd(c) + tail, R1);
        if (ve <= vs) continue;
        const n = ve - vs;
        const idx = inputIdx++;
        const srcStart = (c.sourceIn + (vs - c.start) * c.speed) / fps;
        inputArgs.push('-ss', num(srcStart), '-t', num((n * c.speed) / fps + 0.1), '-i', m.path);
        addAudio(c, idx, vs, n, tail);
      }
    }
  }

  // Saída de vídeo.
  const outW = opts.outWidth ?? W;
  const outH = opts.outHeight ?? H;
  const post: string[] = [];
  if (outW !== W || outH !== H)
    post.push(`scale=${outW}:${outH}:force_original_aspect_ratio=decrease`, `pad=${outW}:${outH}:(ow-iw)/2:(oh-ih)/2:color=black`);
  if (opts.outFps && opts.outFps !== fps) post.push(`fps=${opts.outFps}`);
  post.push('format=yuv420p');
  chains.push(`[${comp}]${post.join(',')}[vout]`);

  if (includeAudio) {
    chains.push(`aevalsrc=0|0:c=stereo:s=${p.settings.sampleRate}:d=${num(D)}[asil]`);
    if (audioLabels.length)
      chains.push(`[asil]${audioLabels.join('')}amix=inputs=${audioLabels.length + 1}:normalize=0:duration=first:dropout_transition=0[aout]`);
    else chains.push(`[asil]anull[aout]`);
  }

  return { inputArgs, filter: chains.join(';\n'), files, durationSec: D, hasAudio: includeAudio };
}

function drawText(p: Project, c: TextClip, vs: number, n: number, R0: number, files: { name: string; content: string }[]): string {
  const fps = p.settings.fps;
  const s = c.text;
  const name = `text_${c.id}.txt`;
  files.push({ name, content: s.content });
  const st = (c.start - R0) / fps; // início do clipe no tempo de saída
  const T = `(t-${num(st)})`;
  const L = c.duration / fps;
  const ad = s.animationDuration / fps;
  const op = hasKeyframes(c, 'opacity') ? keyframeExpr(c.keyframes.opacity!, fps, T) : num(c.transform.opacity);
  let alpha = `(${op})`;
  if (c.transitionIn && c.transitionIn.duration > 0) alpha += `*${rampUp(T, 0, c.transitionIn.duration / fps)}`;
  if (c.transitionOut && c.transitionOut.duration > 0) alpha += `*${rampDown(T, L, c.transitionOut.duration / fps)}`;
  if (s.animationIn !== 'none') alpha += `*${rampUp(T, 0, ad)}`;
  if (s.animationOut !== 'none') alpha += `*${rampDown(T, L, ad)}`;
  let dy = '0';
  const pin = rampUp(T, 0, ad);
  const pout = rampDown(T, L, ad);
  if (s.animationIn === 'slideUp') dy += `+0.6*text_h*pow(1-${pin},2)`;
  if (s.animationIn === 'slideDown') dy += `-0.6*text_h*pow(1-${pin},2)`;
  if (s.animationOut === 'slideUp') dy += `-0.6*text_h*pow(1-${pout},2)`;
  if (s.animationOut === 'slideDown') dy += `+0.6*text_h*pow(1-${pout},2)`;
  const xe = hasKeyframes(c, 'x') ? keyframeExpr(c.keyframes.x!, fps, T) : num(c.transform.x);
  const ye = hasKeyframes(c, 'y') ? keyframeExpr(c.keyframes.y!, fps, T) : num(c.transform.y);
  const size = Math.max(4, Math.round(s.size * c.transform.scale));
  const font = escapeFilterPath(resolveFontFile(s));
  const offOut = (vs - R0) / fps;
  const parts = [
    `drawtext=fontfile='${font}'`,
    `textfile=${name}`,
    `fontsize=${size}`,
    `fontcolor=${hex(s.color)}`,
    `alpha='clip(${alpha},0,1)'`,
    `x='(w-text_w)/2+(${xe})'`,
    `y='(h-text_h)/2+(${ye})+(${dy})'`,
    `text_align=${s.align === 'left' ? 'L' : s.align === 'right' ? 'R' : 'C'}`,
    `enable='between(t,${num(offOut)},${num(offOut + n / fps - 0.5 / fps)})'`,
  ];
  if (s.strokeWidth > 0) parts.push(`borderw=${Math.round(s.strokeWidth)}`, `bordercolor=${hex(s.strokeColor)}`);
  if (s.boxOpacity > 0) parts.push('box=1', `boxcolor=${hex(s.boxColor)}@${num(s.boxOpacity)}`, `boxborderw=${Math.round(s.boxPadding)}`);
  if (s.shadow) parts.push(`shadowx=${Math.max(1, Math.round(size / 25))}`, `shadowy=${Math.max(1, Math.round(size / 25))}`, 'shadowcolor=0x000000@0.6');
  return parts.join(':');
}

/** Utilitário exposto para testes: opacidade usada no export. */
export const _visualOpacity = visualOpacity;
export { videoTransitionFactor };
