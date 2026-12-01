import { z } from 'zod';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { clipEnd, framesToSec, toHex, type Clip, type EffectType, type KeyframeProperty, type Project, type TextStyle } from '@atlas/shared';
import { ClipId, defineCommand, Time, toFrames, TrackId } from './registry';
import { makeColorClip, makeTextClip, newId } from '../factory';
import { AtlasError, assertUnlocked, getClip, getTrack, previousAdjacent, timelineDuration } from '../query';
import { placeClip } from '../edit';
import { describeClip } from '../describe';
import { addClip, pickTrack } from './clips';

const TextFields = {
  content: z.string().optional(),
  font: z.string().optional().describe('Arial, Segoe UI, Verdana, Impact, Georgia...'),
  fontFile: z.string().optional().describe('Caminho de .ttf/.otf personalizado'),
  size: z.number().min(4).max(1000).optional().describe('Tamanho em px na resolução do projeto'),
  textColor: z.string().optional().describe('Cor do texto (hex ou nome)'),
  bold: z.boolean().optional(),
  italic: z.boolean().optional(),
  align: z.enum(['left', 'center', 'right']).optional(),
  strokeColor: z.string().optional(),
  strokeWidth: z.number().min(0).max(50).optional(),
  boxColor: z.string().optional(),
  boxOpacity: z.number().min(0).max(1).optional().describe('0 = sem caixa de fundo'),
  boxPadding: z.number().min(0).max(200).optional(),
  shadow: z.boolean().optional(),
  animationIn: z.enum(['none', 'fade', 'slideUp', 'slideDown']).optional(),
  animationOut: z.enum(['none', 'fade', 'slideUp', 'slideDown']).optional(),
  animationDuration: Time.optional(),
};

function applyTextFields(p: Project, t: TextStyle, a: Record<string, any>) {
  if (a.content !== undefined) t.content = a.content;
  if (a.font !== undefined) t.font = a.font;
  if (a.fontFile !== undefined) t.fontFile = a.fontFile || undefined;
  if (a.size !== undefined) t.size = a.size;
  if (a.textColor !== undefined) t.color = toHex(a.textColor);
  if (a.bold !== undefined) t.bold = a.bold;
  if (a.italic !== undefined) t.italic = a.italic;
  if (a.align !== undefined) t.align = a.align;
  if (a.strokeColor !== undefined) t.strokeColor = toHex(a.strokeColor);
  if (a.strokeWidth !== undefined) t.strokeWidth = a.strokeWidth;
  if (a.boxColor !== undefined) t.boxColor = toHex(a.boxColor);
  if (a.boxOpacity !== undefined) t.boxOpacity = a.boxOpacity;
  if (a.boxPadding !== undefined) t.boxPadding = a.boxPadding;
  if (a.shadow !== undefined) t.shadow = a.shadow;
  if (a.animationIn !== undefined) t.animationIn = a.animationIn;
  if (a.animationOut !== undefined) t.animationOut = a.animationOut;
  if (a.animationDuration !== undefined) t.animationDuration = Math.max(1, toFrames(p, a.animationDuration));
}

/** Faixa de vídeo acima de todas as faixas com mídia, livre no intervalo (cria uma se preciso). */
function pickOverlayTrack(p: Project, s: number, e: number) {
  const videos = p.tracks.filter((t) => t.kind === 'video');
  let hiMedia = -1;
  videos.forEach((t, i) => {
    if (p.clips.some((c) => c.trackId === t.id && c.kind !== 'text')) hiMedia = i;
  });
  const cand = videos.slice(hiMedia + 1).find((t) => !t.locked && !p.clips.some((c) => c.trackId === t.id && c.start < e && clipEnd(c) > s));
  return cand ?? pickTrack(p, 'video', 0, Number.MAX_SAFE_INTEGER / 4);
}

/** Posições pré-definidas (deslocamento Y a partir do centro). */
function positionY(p: Project, pos: string, size: number): number {
  const H = p.settings.height;
  switch (pos) {
    case 'top':
      return -H / 2 + H * 0.1 + size / 2;
    case 'bottom':
      return H / 2 - H * 0.1 - size / 2;
    case 'lower-third':
      return H / 2 - H * 0.22;
    default:
      return 0;
  }
}

export const addText = defineCommand({
  name: 'add_text',
  title: 'Adicionar texto',
  description:
    'Adiciona um texto/título/legenda à timeline (faixa de vídeo). position: center | top | bottom | lower-third (ou x/y em px a partir do centro). Sem trackId, usa a faixa de vídeo mais alta livre no intervalo (ou cria uma).',
  shape: {
    ...TextFields,
    content: z.string(),
    start: Time,
    duration: Time.optional().describe('Padrão 3s'),
    trackId: TrackId.optional(),
    position: z.enum(['center', 'top', 'bottom', 'lower-third']).optional(),
    x: z.number().optional(),
    y: z.number().optional(),
  },
  mutates: true,
  label: (a) => `Texto "${a.content.slice(0, 30)}"`,
  run: (p, a) => {
    const start = toFrames(p, a.start);
    const dur = a.duration !== undefined ? toFrames(p, a.duration) : Math.round(3 * p.settings.fps);
    // Textos vão para a faixa mais alta livre (fica por cima dos vídeos).
    const track = a.trackId ? getTrack(p, a.trackId) : pickOverlayTrack(p, start, start + dur);
    assertUnlocked(track);
    const c = makeTextClip(p, track.id, start, dur, {});
    applyTextFields(p, c.text, a);
    c.name = a.content.slice(0, 40);
    if (a.x !== undefined) c.transform.x = a.x;
    c.transform.y = a.y ?? positionY(p, a.position ?? 'center', c.text.size);
    p.clips.push(c);
    placeClip(p, c, 'overwrite');
    return describeClip(p, c);
  },
});

export const addColorClip = defineCommand({
  name: 'add_color_clip',
  title: 'Adicionar cor sólida',
  description: 'Adiciona um clipe de cor sólida (fundo para títulos, tela preta, etc.) numa faixa de vídeo.',
  shape: { color: z.string(), start: Time, duration: Time, trackId: TrackId.optional() },
  mutates: true,
  label: () => 'Cor sólida',
  run: (p, a) => {
    const start = toFrames(p, a.start);
    const dur = toFrames(p, a.duration);
    const t = pickTrack(p, 'video', start, dur, a.trackId);
    assertUnlocked(t);
    const c = makeColorClip(t.id, start, dur, toHex(a.color));
    p.clips.push(c);
    placeClip(p, c, 'overwrite');
    return describeClip(p, c);
  },
});

export const addAudio = defineCommand({
  name: 'add_audio',
  title: 'Adicionar áudio/música',
  description:
    'Adiciona um áudio (ex.: música de fundo) numa faixa de áudio, com volume e fades. fitToTimeline=true corta a música no fim do vídeo; loop=true repete até cobrir a timeline. Ex.: música a 15% = volume 0.15.',
  shape: {
    mediaId: z.string().describe('Id, nome ou caminho do arquivo de áudio'),
    start: Time.optional().describe('Padrão 0'),
    trackId: TrackId.optional(),
    volume: z.number().min(0).max(4).optional(),
    fadeIn: Time.optional(),
    fadeOut: Time.optional(),
    sourceIn: Time.optional(),
    duration: Time.optional(),
    fitToTimeline: z.boolean().optional(),
    loop: z.boolean().optional(),
  },
  mutates: true,
  label: () => 'Adicionar áudio',
  run: async (p, a, ctx) => {
    const timelineEnd = timelineDuration(p);
    const start = a.start !== undefined ? toFrames(p, a.start) : 0;
    const created: Clip[] = [];
    let cursor = start;
    const target = a.fitToTimeline || a.loop ? timelineEnd : undefined;
    for (let i = 0; i < 200; i++) {
      const before = new Set(p.clips.map((c) => c.id));
      await addClip.run(
        p,
        { mediaId: a.mediaId, start: `${cursor}f`, trackId: a.trackId ?? created[0]?.trackId ?? pickAudioTrack(p, cursor), sourceIn: a.sourceIn, duration: a.duration, volume: a.volume, mode: 'overwrite' },
        ctx,
      );
      const c = p.clips.find((x) => !before.has(x.id))!;
      if (c.kind === 'media' && created.length === 0 && c.trackId) void 0;
      created.push(c);
      cursor = clipEnd(c);
      if (target !== undefined && cursor >= target) {
        if (cursor > target && target > c.start) c.duration = target - c.start;
        break;
      }
      if (!a.loop || target === undefined || target <= start) break;
    }
    const first = created[0];
    const last = created[created.length - 1];
    if (a.fadeIn !== undefined) first.transitionIn = { type: 'fade', duration: Math.min(first.duration, toFrames(p, a.fadeIn)) };
    if (a.fadeOut !== undefined) last.transitionOut = { type: 'fade', duration: Math.min(last.duration, toFrames(p, a.fadeOut)) };
    return { clips: created.map((c) => describeClip(p, c)) };
  },
});

function pickAudioTrack(p: Project, at: number): string {
  // Prefere uma faixa de áudio sem clipes de vídeo-com-áudio (deixa A1 para áudio separado).
  const audio = p.tracks.filter((t) => t.kind === 'audio' && !t.locked);
  const free = audio.find((t) => !p.clips.some((c) => c.trackId === t.id && clipEnd(c) > at));
  if (free) return free.id;
  return pickTrack(p, 'audio', at, Number.MAX_SAFE_INTEGER / 4).id;
}

export const updateClipProperties = defineCommand({
  name: 'update_clip_properties',
  title: 'Propriedades do clipe',
  description:
    'Altera propriedades de um ou mais clipes: transformação (x, y em px a partir do centro; scale 1 = encaixado; rotation em graus; opacity 0..1), áudio (volume linear, gainDb), cor (brightness -1..1, contrast, saturation, temperature em K, exposure em stops), texto (content, size, textColor, font, ...), fill (cor sólida), name, enabled, audioMuted.',
  shape: {
    clipId: ClipId.optional(),
    clipIds: z.array(ClipId).optional(),
    name: z.string().optional(),
    enabled: z.boolean().optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    scale: z.number().min(0.01).max(20).optional(),
    rotation: z.number().optional(),
    opacity: z.number().min(0).max(1).optional(),
    volume: z.number().min(0).max(4).optional(),
    gainDb: z.number().min(-60).max(24).optional(),
    audioMuted: z.boolean().optional(),
    brightness: z.number().min(-1).max(1).optional(),
    contrast: z.number().min(0).max(3).optional(),
    saturation: z.number().min(0).max(3).optional(),
    temperature: z.number().min(1000).max(40000).optional(),
    exposure: z.number().min(-3).max(3).optional(),
    fill: z.string().optional(),
    ...TextFields,
  },
  mutates: true,
  label: () => 'Propriedades do clipe',
  run: (p, a) => {
    const ids = a.clipIds ?? (a.clipId ? [a.clipId] : []);
    if (!ids.length) throw new AtlasError('Informe clipId ou clipIds.');
    const out = [];
    for (const id of ids) {
      const c = getClip(p, id);
      assertUnlocked(getTrack(p, c.trackId));
      if (a.name !== undefined) c.name = a.name;
      if (a.enabled !== undefined) c.enabled = a.enabled;
      for (const k of ['x', 'y', 'scale', 'rotation', 'opacity'] as const) if (a[k] !== undefined) c.transform[k] = a[k]!;
      if (a.volume !== undefined) c.volume = a.volume;
      if (a.gainDb !== undefined) c.gainDb = a.gainDb;
      for (const k of ['brightness', 'contrast', 'saturation', 'temperature', 'exposure'] as const) if (a[k] !== undefined) c.color[k] = a[k]!;
      if (a.audioMuted !== undefined) {
        if (c.kind !== 'media') throw new AtlasError('audioMuted só vale para clipes de mídia.');
        c.audioMuted = a.audioMuted;
      }
      if (a.fill !== undefined) {
        if (c.kind !== 'color') throw new AtlasError('fill só vale para clipes de cor.');
        c.fill = toHex(a.fill);
      }
      const textKeys = Object.keys(TextFields).filter((k) => (a as any)[k] !== undefined);
      if (textKeys.length) {
        if (c.kind !== 'text') throw new AtlasError(`Campos de texto (${textKeys.join(', ')}) só valem para clipes de texto.`);
        applyTextFields(p, c.text, a);
        if (a.content !== undefined && a.name === undefined) c.name = a.content.slice(0, 40);
      }
      out.push(describeClip(p, c));
    }
    return out.length === 1 ? out[0] : out;
  },
});

export const setClipVolume = defineCommand({
  name: 'set_clip_volume',
  title: 'Volume do clipe',
  description: 'Define o volume de clipes. Use volume linear (1 = 100%, 0.15 = 15%) ou percent (15). gainDb soma ganho em dB. fadeIn/fadeOut em segundos.',
  shape: {
    clipIds: z.array(ClipId).min(1),
    volume: z.number().min(0).max(4).optional(),
    percent: z.number().min(0).max(400).optional(),
    gainDb: z.number().min(-60).max(24).optional(),
    fadeIn: Time.optional(),
    fadeOut: Time.optional(),
  },
  mutates: true,
  label: () => 'Volume',
  run: (p, a) =>
    a.clipIds.map((id) => {
      const c = getClip(p, id);
      assertUnlocked(getTrack(p, c.trackId));
      if (a.volume !== undefined) c.volume = a.volume;
      if (a.percent !== undefined) c.volume = a.percent / 100;
      if (a.gainDb !== undefined) c.gainDb = a.gainDb;
      if (a.fadeIn !== undefined) {
        const d = toFrames(p, a.fadeIn);
        c.transitionIn = d > 0 ? { type: 'fade', duration: Math.min(d, c.duration) } : null;
      }
      if (a.fadeOut !== undefined) {
        const d = toFrames(p, a.fadeOut);
        c.transitionOut = d > 0 ? { type: 'fade', duration: Math.min(d, c.duration) } : null;
      }
      return describeClip(p, c);
    }),
});

const KfProp = z.enum(['x', 'y', 'scale', 'rotation', 'opacity', 'volume']);

export const setKeyframes = defineCommand({
  name: 'set_keyframes',
  title: 'Keyframes',
  description:
    'Define keyframes de uma propriedade animável (x, y, scale, rotation, opacity, volume). "time" é relativo ao início do clipe. easing: linear | easeIn | easeOut | easeInOut | hold. Lista vazia remove a animação.',
  shape: {
    clipId: ClipId,
    property: KfProp,
    keyframes: z.array(z.object({ time: Time, value: z.number(), easing: z.enum(['linear', 'easeIn', 'easeOut', 'easeInOut', 'hold']).optional() })),
  },
  mutates: true,
  label: (a) => `Keyframes de ${a.property}`,
  run: (p, a) => {
    const c = getClip(p, a.clipId);
    assertUnlocked(getTrack(p, c.trackId));
    const kfs = a.keyframes
      .map((k) => ({ frame: Math.max(0, Math.min(c.duration, toFrames(p, k.time))), value: k.value, easing: k.easing ?? 'linear' }))
      .sort((x, y) => x.frame - y.frame);
    if (kfs.length) c.keyframes[a.property as KeyframeProperty] = kfs;
    else delete c.keyframes[a.property as KeyframeProperty];
    return describeClip(p, c);
  },
});

export const applyZoom = defineCommand({
  name: 'apply_zoom',
  title: 'Zoom gradual',
  description: 'Atalho para um zoom gradual (Ken Burns) ao longo do clipe: anima scale de "from" para "to". Opcionalmente desloca o centro (panX/panY em px).',
  shape: {
    clipId: ClipId,
    from: z.number().min(0.05).max(10).optional().describe('Padrão: escala atual'),
    to: z.number().min(0.05).max(10).optional().describe('Padrão: 1.2× a escala inicial'),
    panX: z.number().optional(),
    panY: z.number().optional(),
    easing: z.enum(['linear', 'easeIn', 'easeOut', 'easeInOut']).optional(),
  },
  mutates: true,
  label: () => 'Zoom gradual',
  run: (p, a) => {
    const c = getClip(p, a.clipId);
    assertUnlocked(getTrack(p, c.trackId));
    const from = a.from ?? c.transform.scale;
    const to = a.to ?? from * 1.2;
    const easing = a.easing ?? 'easeInOut';
    c.keyframes.scale = [
      { frame: 0, value: from, easing },
      { frame: c.duration, value: to, easing: 'linear' },
    ];
    if (a.panX !== undefined)
      c.keyframes.x = [
        { frame: 0, value: c.transform.x, easing },
        { frame: c.duration, value: c.transform.x + a.panX, easing: 'linear' },
      ];
    if (a.panY !== undefined)
      c.keyframes.y = [
        { frame: 0, value: c.transform.y, easing },
        { frame: c.duration, value: c.transform.y + a.panY, easing: 'linear' },
      ];
    return describeClip(p, c);
  },
});

export const addTransition = defineCommand({
  name: 'add_transition',
  title: 'Adicionar transição',
  description:
    'Adiciona uma transição a um clipe. type=fade: fade in (edge=in) ou fade out (edge=out) — de/para preto no vídeo e de/para silêncio no áudio. type=crossDissolve (edge=in): dissolve cruzado com o clipe anterior encostado na mesma faixa (vídeo e áudio).',
  shape: {
    clipId: ClipId,
    type: z.enum(['fade', 'crossDissolve']),
    edge: z.enum(['in', 'out']).optional().describe('Padrão: in'),
    duration: Time.optional().describe('Padrão 0.5s'),
  },
  mutates: true,
  label: (a) => `Transição ${a.type}`,
  run: (p, a) => {
    const c = getClip(p, a.clipId);
    assertUnlocked(getTrack(p, c.trackId));
    const edge = a.edge ?? 'in';
    const d = Math.min(c.duration, a.duration !== undefined ? toFrames(p, a.duration) : Math.round(p.settings.fps / 2));
    if (d <= 0) throw new AtlasError('Duração da transição precisa ser > 0.');
    if (a.type === 'crossDissolve') {
      if (edge !== 'in') throw new AtlasError('crossDissolve é aplicado na entrada (edge=in) do segundo clipe.');
      const prev = previousAdjacent(p, c);
      if (!prev)
        throw new AtlasError(
          'crossDissolve precisa de um clipe anterior encostado (sem espaço) na mesma faixa.',
          'NO_ADJACENT',
          'Use close_gaps ou move_clip para encostar os clipes, ou use type=fade.',
        );
    }
    if (edge === 'in') c.transitionIn = { type: a.type, duration: d };
    else c.transitionOut = { type: 'fade', duration: d };
    return describeClip(p, c);
  },
});

export const removeTransition = defineCommand({
  name: 'remove_transition',
  title: 'Remover transição',
  description: 'Remove a transição de entrada e/ou saída de um clipe.',
  shape: { clipId: ClipId, edge: z.enum(['in', 'out', 'both']).optional() },
  mutates: true,
  label: () => 'Remover transição',
  run: (p, a) => {
    const c = getClip(p, a.clipId);
    const e = a.edge ?? 'both';
    if (e !== 'out') c.transitionIn = null;
    if (e !== 'in') c.transitionOut = null;
    return describeClip(p, c);
  },
});

export const EFFECT_DEFAULTS: Record<EffectType, Record<string, number>> = {
  blur: { radius: 8 },
  sharpen: { amount: 1 },
  grayscale: {},
  sepia: {},
  vignette: { strength: 0.5 },
  invert: {},
  denoise: { strength: 4 },
};

export const addEffect = defineCommand({
  name: 'add_effect',
  title: 'Aplicar efeito',
  description: 'Aplica um efeito visual a um clipe: blur {radius}, sharpen {amount}, grayscale, sepia, vignette {strength 0..1}, invert, denoise {strength}.',
  shape: {
    clipId: ClipId,
    type: z.enum(['blur', 'sharpen', 'grayscale', 'sepia', 'vignette', 'invert', 'denoise']),
    params: z.record(z.string(), z.number()).optional(),
  },
  mutates: true,
  label: (a) => `Efeito ${a.type}`,
  run: (p, a) => {
    const c = getClip(p, a.clipId);
    assertUnlocked(getTrack(p, c.trackId));
    const fx = { id: newId('fx'), type: a.type as EffectType, enabled: true, params: { ...EFFECT_DEFAULTS[a.type as EffectType], ...(a.params ?? {}) } };
    c.effects.push(fx);
    return fx;
  },
});

export const updateEffect = defineCommand({
  name: 'update_effect',
  title: 'Alterar efeito',
  description: 'Altera parâmetros ou ativa/desativa um efeito.',
  shape: { clipId: ClipId, effectId: z.string(), enabled: z.boolean().optional(), params: z.record(z.string(), z.number()).optional() },
  mutates: true,
  label: () => 'Alterar efeito',
  run: (p, a) => {
    const c = getClip(p, a.clipId);
    const fx = c.effects.find((e) => e.id === a.effectId);
    if (!fx) throw new AtlasError(`Efeito não encontrado: ${a.effectId}`, 'NOT_FOUND');
    if (a.enabled !== undefined) fx.enabled = a.enabled;
    if (a.params) Object.assign(fx.params, a.params);
    return fx;
  },
});

export const removeEffect = defineCommand({
  name: 'remove_effect',
  title: 'Remover efeito',
  description: 'Remove um efeito de um clipe.',
  shape: { clipId: ClipId, effectId: z.string() },
  mutates: true,
  label: () => 'Remover efeito',
  run: (p, a) => {
    const c = getClip(p, a.clipId);
    c.effects = c.effects.filter((e) => e.id !== a.effectId);
    return { removed: a.effectId };
  },
});

function srtTime(sec: number) {
  const ms = Math.round(sec * 1000);
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const r = ms % 1000;
  const p2 = (n: number, l = 2) => String(n).padStart(l, '0');
  return `${p2(h)}:${p2(m)}:${p2(s)},${p2(r, 3)}`;
}

export function buildSrt(p: Project, trackId?: string): string {
  const fps = p.settings.fps;
  const texts = p.clips
    .filter((c) => c.kind === 'text' && c.enabled && (!trackId || c.trackId === trackId))
    .sort((a, b) => a.start - b.start);
  return texts
    .map((c, i) => `${i + 1}\n${srtTime(framesToSec(c.start, fps))} --> ${srtTime(framesToSec(clipEnd(c), fps))}\n${(c as any).text.content}\n`)
    .join('\n');
}

export const exportSubtitles = defineCommand({
  name: 'export_subtitles',
  title: 'Exportar legendas',
  description: 'Exporta os clipes de texto como arquivo de legendas .srt (opcionalmente só de uma faixa).',
  shape: { output: z.string(), trackId: TrackId.optional() },
  mutates: false,
  run: (p, a) => {
    const out = path.resolve(a.output);
    const srt = buildSrt(p, a.trackId);
    writeFileSync(out, srt, 'utf8');
    return { output: out, entries: srt ? srt.split('\n\n').filter(Boolean).length : 0 };
  },
});

export const styleCommands = [
  addText,
  addColorClip,
  addAudio,
  updateClipProperties,
  setClipVolume,
  setKeyframes,
  applyZoom,
  addTransition,
  removeTransition,
  addEffect,
  updateEffect,
  removeEffect,
  exportSubtitles,
];
