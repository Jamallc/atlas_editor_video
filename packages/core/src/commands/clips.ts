import { z } from 'zod';
import { existsSync } from 'node:fs';
import { clipEnd, framesToSec, sourceFrameAt, type Clip, type MediaAsset, type Project, type Track } from '@atlas/shared';
import { ClipId, defineCommand, Time, toFrames, TrackId, type CommandContext } from './registry';
import { makeMediaClip, makeTrack, newId } from '../factory';
import { AtlasError, assertUnlocked, clipsOnTrack, getClip, getMedia, getMediaClip, getTrack, isRangeFree, mediaFrames, trackEnd, tracksOf } from '../query';
import { clearRange, closeGaps, placeClip, rippleRemoveRange, splitAt, trimEndTo, trimStartTo, type PlaceMode } from '../edit';
import { describeClip } from '../describe';
import { importMedia } from './project';

const Mode = z.enum(['overwrite', 'insert']).describe('overwrite = substitui o que estiver no lugar; insert = empurra os clipes seguintes da faixa');

export function assertCompatible(p: Project, track: Track, c: Clip) {
  if (c.kind !== 'media') {
    if (track.kind !== 'video') throw new AtlasError(`Clipes de ${c.kind === 'text' ? 'texto' : 'cor'} só podem ficar em faixas de vídeo.`, 'BAD_TRACK');
    return;
  }
  const m = getMedia(p, c.mediaId);
  if (track.kind === 'audio' && !m.hasAudio) throw new AtlasError(`A mídia ${m.name} não tem áudio para uma faixa de áudio.`, 'BAD_TRACK');
  if (track.kind === 'video' && m.kind === 'audio') throw new AtlasError(`A mídia ${m.name} é só áudio; use uma faixa de áudio.`, 'BAD_TRACK');
}

/** Escolhe a faixa: a informada, ou a primeira do tipo livre no intervalo, ou cria uma nova. */
export function pickTrack(p: Project, kind: 'video' | 'audio', start: number | undefined, duration: number, trackId?: string): Track {
  if (trackId) return getTrack(p, trackId);
  const candidates = tracksOf(p, kind).filter((t) => !t.locked);
  if (start === undefined) {
    if (candidates[0]) return candidates[0];
  } else {
    const free = candidates.find((t) => isRangeFree(p, t.id, start, start + duration));
    if (free) return free;
  }
  const t = makeTrack(p, kind);
  if (kind === 'video') {
    const lastVideo = p.tracks.map((x) => x.kind).lastIndexOf('video');
    p.tracks.splice(lastVideo + 1, 0, t);
  } else p.tracks.push(t);
  return t;
}

async function resolveMedia(p: Project, ref: string, ctx: CommandContext): Promise<MediaAsset> {
  try {
    return getMedia(p, ref);
  } catch (e) {
    if (existsSync(ref)) {
      await importMedia.run(p, { paths: [ref] }, ctx);
      return getMedia(p, ref);
    }
    throw e;
  }
}

export const addClip = defineCommand({
  name: 'add_clip',
  title: 'Adicionar clipe',
  description:
    'Adiciona uma mídia (vídeo, imagem ou áudio) à timeline. Sem "start", o clipe é colocado no fim da faixa. Sem "trackId", usa a primeira faixa compatível livre (ou cria uma). Use sourceIn/sourceOut para escolher o trecho da mídia. Aceita o caminho de um arquivo ainda não importado (importa automaticamente).',
  shape: {
    mediaId: z.string().describe('Id da mídia, nome ou caminho do arquivo'),
    trackId: TrackId.optional(),
    start: Time.optional().describe('Posição na timeline'),
    sourceIn: Time.optional().describe('Ponto de entrada dentro da mídia (padrão 0)'),
    sourceOut: Time.optional().describe('Ponto de saída dentro da mídia'),
    duration: Time.optional().describe('Duração na timeline (alternativa a sourceOut). Imagens: padrão 5s'),
    speed: z.number().min(0.1).max(16).optional(),
    volume: z.number().min(0).max(4).optional().describe('Volume linear (1 = 100%, 0.15 = 15%)'),
    mode: Mode.optional(),
  },
  mutates: true,
  label: () => 'Adicionar clipe',
  run: async (p, a, ctx) => {
    const m = await resolveMedia(p, a.mediaId, ctx);
    if (m.missing) throw new AtlasError(`A mídia ${m.name} está ausente (${m.path}).`, 'MEDIA_MISSING', 'Use relink_media.');
    const fps = p.settings.fps;
    const speed = a.speed ?? 1;
    const total = mediaFrames(p, m);
    const sourceIn = a.sourceIn !== undefined ? toFrames(p, a.sourceIn) : 0;
    if (sourceIn < 0 || sourceIn >= total) throw new AtlasError(`sourceIn fora da mídia (duração ${m.durationSec.toFixed(2)}s).`, 'OUT_OF_MEDIA');
    let duration: number;
    if (a.sourceOut !== undefined) {
      const so = Math.min(toFrames(p, a.sourceOut), total);
      if (so <= sourceIn) throw new AtlasError('sourceOut precisa ser maior que sourceIn.');
      duration = Math.round((so - sourceIn) / speed);
    } else if (a.duration !== undefined) duration = toFrames(p, a.duration);
    else if (m.kind === 'image') duration = Math.round(5 * fps);
    else duration = Math.floor((total - sourceIn) / speed);
    if (m.kind !== 'image' && sourceIn + duration * speed > total + 1)
      duration = Math.floor((total - sourceIn) / speed);
    if (duration <= 0) throw new AtlasError('Duração resultante é zero.');
    const kind = m.kind === 'audio' ? 'audio' : 'video';
    let start = a.start !== undefined ? toFrames(p, a.start) : undefined;
    const track = pickTrack(p, kind, start, duration, a.trackId);
    assertUnlocked(track);
    if (start === undefined) start = trackEnd(p, track.id);
    const c = makeMediaClip(m, track.id, start, duration, sourceIn);
    c.speed = speed;
    if (a.volume !== undefined) c.volume = a.volume;
    assertCompatible(p, track, c);
    p.clips.push(c);
    placeClip(p, c, a.mode ?? 'overwrite');
    return describeClip(p, c);
  },
});

export const removeClip = defineCommand({
  name: 'remove_clip',
  title: 'Remover clipe',
  description: 'Remove um ou mais clipes. ripple=true fecha o espaço deixado (ripple delete), puxando os clipes seguintes da mesma faixa.',
  shape: { clipIds: z.array(ClipId).min(1), ripple: z.boolean().optional() },
  mutates: true,
  label: (a) => `${a.ripple ? 'Ripple delete' : 'Remover'} ${a.clipIds.length} clipe(s)`,
  run: (p, a) => {
    const clips = a.clipIds.map((id) => getClip(p, id)).sort((x, y) => y.start - x.start);
    for (const c of clips) {
      assertUnlocked(getTrack(p, c.trackId));
      p.clips = p.clips.filter((x) => x.id !== c.id);
      if (a.ripple) for (const o of clipsOnTrack(p, c.trackId)) if (o.start >= clipEnd(c)) o.start -= c.duration;
    }
    return { removed: clips.map((c) => c.id) };
  },
});

export const removeRange = defineCommand({
  name: 'remove_range',
  title: 'Remover trecho',
  description:
    'Remove um intervalo de tempo da timeline (ex.: "corte os primeiros 3 segundos" = start 0, end 3). Por padrão afeta todas as faixas desbloqueadas e fecha o espaço (ripple), mantendo a sincronia. Útil para remover silêncios.',
  shape: {
    start: Time,
    end: Time,
    trackIds: z.array(TrackId).optional().describe('Limitar a estas faixas (padrão: todas desbloqueadas)'),
    ripple: z.boolean().optional().describe('Fechar o espaço (padrão true)'),
  },
  mutates: true,
  label: (a) => `Remover trecho ${a.start}–${a.end}`,
  run: (p, a) => {
    const s = toFrames(p, a.start);
    const e = toFrames(p, a.end);
    if (e <= s) throw new AtlasError('end precisa ser maior que start.');
    const ripple = a.ripple ?? true;
    const tracks = a.trackIds ? a.trackIds.map((t) => getTrack(p, t)) : p.tracks.filter((t) => !t.locked);
    for (const t of tracks) {
      assertUnlocked(t);
      if (ripple) rippleRemoveRange(p, t.id, s, e);
      else clearRange(p, t.id, s, e);
    }
    if (ripple && !a.trackIds) {
      p.markers = p.markers.filter((m) => m.frame < s || m.frame >= e);
      for (const m of p.markers) if (m.frame >= e) m.frame -= e - s;
    }
    return { removedSeconds: framesToSec(e - s, p.settings.fps), tracks: tracks.map((t) => t.id) };
  },
});

export const splitClip = defineCommand({
  name: 'split_clip',
  title: 'Dividir clipe',
  description: 'Divide um clipe em um instante da timeline (razor). Sem clipId, divide todos os clipes que cruzam o instante nas faixas desbloqueadas.',
  shape: { clipId: ClipId.optional(), at: Time.describe('Instante da timeline (não relativo ao clipe)') },
  mutates: true,
  label: (a) => `Dividir em ${a.at}`,
  run: (p, a) => {
    const at = toFrames(p, a.at);
    const targets = a.clipId
      ? [getClip(p, a.clipId)]
      : p.clips.filter((c) => c.start < at && clipEnd(c) > at && !getTrack(p, c.trackId).locked);
    if (!targets.length) throw new AtlasError('Nenhum clipe cruza esse instante.');
    const out = [];
    for (const c of targets) {
      assertUnlocked(getTrack(p, c.trackId));
      const [l, r] = splitAt(p, c, at);
      out.push({ left: l.id, right: r.id });
    }
    return { splits: out };
  },
});

export const trimClip = defineCommand({
  name: 'trim_clip',
  title: 'Aparar clipe',
  description:
    'Ajusta os pontos de entrada/saída de um clipe. trimStart/trimEnd removem segundos do começo/fim (negativo estende). newStart/newEnd definem a nova borda na timeline. sourceIn redefine o ponto de entrada na mídia sem mover o clipe (slip). ripple=true mantém o clipe encostado e desloca os seguintes.',
  shape: {
    clipId: ClipId,
    trimStart: Time.optional(),
    trimEnd: Time.optional(),
    newStart: Time.optional(),
    newEnd: Time.optional(),
    sourceIn: Time.optional().describe('Novo ponto de entrada na mídia (slip edit)'),
    ripple: z.boolean().optional(),
  },
  mutates: true,
  label: () => 'Aparar clipe',
  run: (p, a) => {
    const c = getClip(p, a.clipId);
    assertUnlocked(getTrack(p, c.trackId));
    const origStart = c.start;
    const origEnd = clipEnd(c);
    if (a.sourceIn !== undefined) {
      if (c.kind !== 'media') throw new AtlasError('sourceIn só vale para clipes de mídia.');
      const m = getMedia(p, c.mediaId);
      const si = toFrames(p, a.sourceIn);
      if (si < 0 || si + c.duration * c.speed > mediaFrames(p, m) + 1)
        throw new AtlasError('O novo ponto de entrada faria o clipe passar do fim da mídia.', 'OUT_OF_MEDIA');
      c.sourceIn = si;
    }
    let ns: number | undefined;
    if (a.newStart !== undefined) ns = toFrames(p, a.newStart);
    if (a.trimStart !== undefined) ns = c.start + toFrames(p, a.trimStart);
    if (ns !== undefined && ns !== c.start) trimStartTo(p, c, ns);
    let ne: number | undefined;
    if (a.newEnd !== undefined) ne = toFrames(p, a.newEnd);
    if (a.trimEnd !== undefined) ne = clipEnd(c) - toFrames(p, a.trimEnd);
    if (ne !== undefined && ne !== clipEnd(c)) trimEndTo(p, c, ne);
    if (a.ripple) {
      const startDelta = c.start - origStart;
      const endDelta = clipEnd(c) - origEnd;
      // Mantém o clipe na posição original e desloca os seguintes pela variação total.
      c.start = origStart;
      const total = endDelta - startDelta;
      for (const o of clipsOnTrack(p, c.trackId)) if (o.id !== c.id && o.start >= origEnd) o.start += total;
    }
    return describeClip(p, c);
  },
});

export const moveClip = defineCommand({
  name: 'move_clip',
  title: 'Mover clipe',
  description:
    'Move um ou mais clipes no tempo e/ou para outra faixa. Use start (posição absoluta), offset (deslocamento), after/before (encostar depois/antes de outro clipe). mode=insert empurra os clipes do destino; closeGap=true fecha o buraco deixado na origem. Ex.: "mova essa cena para depois da segunda" = {clipId, after: idDaSegunda, mode: "insert", closeGap: true}.',
  shape: {
    clipId: ClipId.optional(),
    clipIds: z.array(ClipId).optional(),
    start: Time.optional(),
    offset: Time.optional(),
    after: ClipId.optional(),
    before: ClipId.optional(),
    trackId: TrackId.optional(),
    mode: Mode.optional(),
    closeGap: z.boolean().optional(),
  },
  mutates: true,
  label: () => 'Mover clipe',
  run: (p, a) => {
    const ids = a.clipIds ?? (a.clipId ? [a.clipId] : []);
    if (!ids.length) throw new AtlasError('Informe clipId ou clipIds.');
    const clips = ids.map((id) => getClip(p, id)).sort((x, y) => x.start - y.start);
    for (const c of clips) assertUnlocked(getTrack(p, c.trackId));
    const first = clips[0];
    const groupStart = first.start;
    const mode: PlaceMode = a.mode ?? 'overwrite';
    // 1) Retira os clipes da timeline.
    p.clips = p.clips.filter((c) => !ids.includes(c.id));
    if (a.closeGap) {
      for (const c of [...clips].reverse())
        for (const o of clipsOnTrack(p, c.trackId)) if (o.start >= clipEnd(c)) o.start -= c.duration;
    }
    // 2) Calcula o destino (após fechar buracos, para after/before ficarem corretos).
    let target: number;
    if (a.after) target = clipEnd(getClip(p, a.after));
    else if (a.before) {
      const b = getClip(p, a.before);
      target = b.start;
    } else if (a.start !== undefined) target = toFrames(p, a.start);
    else if (a.offset !== undefined) target = groupStart + toFrames(p, a.offset);
    else target = groupStart;
    if (target < 0) throw new AtlasError('Destino antes do início da timeline.');
    const destTrack = a.trackId ? getTrack(p, a.trackId) : a.after ? getTrack(p, getClip(p, a.after).trackId) : a.before ? getTrack(p, getClip(p, a.before).trackId) : undefined;
    if (destTrack) assertUnlocked(destTrack);
    // 3) Recoloca mantendo o espaçamento relativo.
    const effMode: PlaceMode = a.before ? 'insert' : mode;
    for (const c of clips) {
      c.start = target + (c.start - groupStart);
      if (destTrack) {
        assertCompatible(p, destTrack, c);
        c.trackId = destTrack.id;
      }
      p.clips.push(c);
    }
    if (effMode === 'insert') {
      const groupLen = Math.max(...clips.map(clipEnd)) - target;
      const tracks = [...new Set(clips.map((c) => c.trackId))];
      for (const t of tracks) {
        for (const o of clipsOnTrack(p, t)) {
          if (ids.includes(o.id)) continue;
          if (o.start < target && clipEnd(o) > target) {
            const [, r] = splitAt(p, o, target);
            r.start += groupLen;
          } else if (o.start >= target) o.start += groupLen;
        }
      }
    } else for (const c of clips) clearRange(p, c.trackId, c.start, clipEnd(c), ids);
    return { moved: clips.map((c) => describeClip(p, c)) };
  },
});

export const duplicateClip = defineCommand({
  name: 'duplicate_clip',
  title: 'Duplicar clipe',
  description: 'Duplica um clipe. Padrão: logo após o original na mesma faixa (modo insert).',
  shape: { clipId: ClipId, start: Time.optional(), trackId: TrackId.optional(), mode: Mode.optional() },
  mutates: true,
  label: () => 'Duplicar clipe',
  run: (p, a) => {
    const c = getClip(p, a.clipId);
    const d = structuredClone(c);
    d.id = newId('clip');
    d.effects = d.effects.map((e) => ({ ...e, id: newId('fx') }));
    d.start = a.start !== undefined ? toFrames(p, a.start) : clipEnd(c);
    if (a.trackId) d.trackId = getTrack(p, a.trackId).id;
    const t = getTrack(p, d.trackId);
    assertUnlocked(t);
    assertCompatible(p, t, d);
    p.clips.push(d);
    placeClip(p, d, a.mode ?? (a.start === undefined ? 'insert' : 'overwrite'));
    return describeClip(p, d);
  },
});

export const arrangeClips = defineCommand({
  name: 'arrange_clips',
  title: 'Reorganizar sequência',
  description: 'Coloca os clipes informados em sequência, na ordem dada, a partir de "start" (padrão: início do primeiro), numa faixa, sem buracos (gap opcional entre eles).',
  shape: { clipIds: z.array(ClipId).min(1), trackId: TrackId.optional(), start: Time.optional(), gap: Time.optional() },
  mutates: true,
  label: () => 'Reorganizar clipes',
  run: (p, a) => {
    const clips = a.clipIds.map((id) => getClip(p, id));
    const track = a.trackId ? getTrack(p, a.trackId) : getTrack(p, clips[0].trackId);
    assertUnlocked(track);
    let cursor = a.start !== undefined ? toFrames(p, a.start) : Math.min(...clips.map((c) => c.start));
    const gap = a.gap !== undefined ? toFrames(p, a.gap) : 0;
    p.clips = p.clips.filter((c) => !a.clipIds.includes(c.id));
    for (const c of clips) {
      assertCompatible(p, track, c);
      c.trackId = track.id;
      c.start = cursor;
      cursor += c.duration + gap;
      p.clips.push(c);
      clearRange(p, track.id, c.start, clipEnd(c), a.clipIds);
    }
    return { arranged: clips.map((c) => describeClip(p, c)) };
  },
});

export const closeGapsCmd = defineCommand({
  name: 'close_gaps',
  title: 'Fechar espaços',
  description: 'Remove buracos entre clipes, encostando-os em sequência. Padrão: todas as faixas desbloqueadas.',
  shape: { trackId: TrackId.optional() },
  mutates: true,
  label: () => 'Fechar espaços',
  run: (p, a) => {
    const tracks = a.trackId ? [getTrack(p, a.trackId)] : p.tracks.filter((t) => !t.locked);
    for (const t of tracks) {
      assertUnlocked(t);
      closeGaps(p, t.id);
    }
    return { tracks: tracks.map((t) => t.id) };
  },
});

export const setClipSpeed = defineCommand({
  name: 'set_clip_speed',
  title: 'Velocidade do clipe',
  description: 'Altera a velocidade (ex.: 1.5 = 150%, 0.5 = câmera lenta). O trecho da mídia é mantido e a duração na timeline muda. ripple=true (padrão) desloca os clipes seguintes.',
  shape: { clipId: ClipId, speed: z.number().min(0.1).max(16), ripple: z.boolean().optional() },
  mutates: true,
  label: (a) => `Velocidade ${a.speed}x`,
  run: (p, a) => {
    const c = getMediaClip(p, a.clipId);
    assertUnlocked(getTrack(p, c.trackId));
    const srcLen = c.duration * c.speed;
    const oldEnd = clipEnd(c);
    const newDur = Math.max(1, Math.round(srcLen / a.speed));
    const delta = newDur - c.duration;
    const scaleK = newDur / c.duration;
    for (const k of Object.values(c.keyframes)) k?.forEach((x) => (x.frame = Math.round(x.frame * scaleK)));
    c.speed = a.speed;
    c.duration = newDur;
    if (a.ripple ?? true) {
      for (const o of clipsOnTrack(p, c.trackId)) if (o.id !== c.id && o.start >= oldEnd) o.start += delta;
    } else if (delta > 0) clearRange(p, c.trackId, oldEnd, clipEnd(c), [c.id]);
    return describeClip(p, c);
  },
});

export const freezeFrame = defineCommand({
  name: 'freeze_frame',
  title: 'Congelar frame',
  description: 'Congela o frame de um clipe de vídeo no instante "at" (timeline) por "duration" segundos, inserindo o congelamento e empurrando o restante.',
  shape: { clipId: ClipId, at: Time, duration: Time },
  mutates: true,
  label: () => 'Congelar frame',
  run: (p, a) => {
    const c = getMediaClip(p, a.clipId);
    assertUnlocked(getTrack(p, c.trackId));
    const m = getMedia(p, c.mediaId);
    if (m.kind === 'audio') throw new AtlasError('Não é possível congelar frame de áudio.');
    const at = toFrames(p, a.at);
    const dur = toFrames(p, a.duration);
    if (at < c.start || at >= clipEnd(c)) throw new AtlasError('O instante precisa estar dentro do clipe.');
    const srcFrame = Math.round(sourceFrameAt(c, at - c.start));
    if (at > c.start) splitAt(p, c, at);
    for (const o of clipsOnTrack(p, c.trackId)) if (o.start >= at) o.start += dur;
    const fz = makeMediaClip(m, c.trackId, at, dur, srcFrame);
    fz.name = `${m.name} (congelado)`;
    fz.freezeFrame = srcFrame;
    fz.transform = { ...c.transform };
    fz.color = { ...c.color };
    fz.effects = c.effects.map((e) => ({ ...e, id: newId('fx') }));
    fz.audioMuted = true;
    p.clips.push(fz);
    return describeClip(p, fz);
  },
});

export const insertClips = defineCommand({
  name: 'insert_clips',
  title: 'Colar clipes',
  description: 'Insere cópias de clipes (JSON bruto, ex.: copiados de get_clip.raw) a partir do instante "at", preservando o espaçamento relativo. Usado pelo colar (Ctrl+V).',
  shape: { clips: z.array(z.any()).min(1), at: Time, trackId: TrackId.optional(), mode: Mode.optional() },
  mutates: true,
  label: (a) => `Colar ${a.clips.length} clipe(s)`,
  run: (p, a) => {
    const at = toFrames(p, a.at);
    const src = a.clips as Clip[];
    const minStart = Math.min(...src.map((c) => c.start));
    const out = [];
    for (const raw of src) {
      const c = structuredClone(raw) as Clip;
      c.id = newId('clip');
      c.start = at + (raw.start - minStart);
      const t = a.trackId ? getTrack(p, a.trackId) : p.tracks.find((x) => x.id === raw.trackId) ?? pickTrack(p, c.kind === 'media' && getMedia(p, (c as any).mediaId).kind === 'audio' ? 'audio' : 'video', c.start, c.duration);
      assertUnlocked(t);
      c.trackId = t.id;
      assertCompatible(p, t, c);
      p.clips.push(c);
      placeClip(p, c, a.mode ?? 'overwrite');
      out.push(c.id);
    }
    return { inserted: out };
  },
});

export const detachAudio = defineCommand({
  name: 'detach_audio',
  title: 'Separar áudio',
  description: 'Cria um clipe de áudio independente (faixa de áudio) a partir do áudio de um clipe de vídeo e silencia o áudio embutido do vídeo.',
  shape: { clipId: ClipId, trackId: TrackId.optional() },
  mutates: true,
  label: () => 'Separar áudio',
  run: (p, a) => {
    const c = getMediaClip(p, a.clipId);
    const m = getMedia(p, c.mediaId);
    if (!m.hasAudio || m.kind !== 'video') throw new AtlasError('O clipe não é um vídeo com áudio.');
    const t = pickTrack(p, 'audio', c.start, c.duration, a.trackId);
    const ac = structuredClone(c);
    ac.id = newId('clip');
    ac.trackId = t.id;
    ac.audioMuted = false;
    ac.effects = [];
    p.clips.push(ac);
    placeClip(p, ac, 'overwrite');
    c.audioMuted = true;
    return describeClip(p, ac);
  },
});

export const clipCommands = [
  addClip,
  removeClip,
  removeRange,
  splitClip,
  trimClip,
  moveClip,
  duplicateClip,
  arrangeClips,
  closeGapsCmd,
  setClipSpeed,
  freezeFrame,
  insertClips,
  detachAudio,
];
