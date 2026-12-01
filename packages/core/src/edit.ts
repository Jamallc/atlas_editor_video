/**
 * Operações de baixo nível sobre um rascunho de projeto (mutáveis).
 * São usadas pelos comandos de alto nível em ./commands.
 */
import { clipEnd, interpolateKeyframes, type Clip, type Keyframe, type KeyframeProperty, type Project } from '@atlas/shared';
import { newId } from './factory';
import { AtlasError, clipsOnTrack, getMedia, mediaFrames } from './query';

const KF_PROPS: KeyframeProperty[] = ['x', 'y', 'scale', 'rotation', 'opacity', 'volume'];

function cloneClip<T extends Clip>(c: T): T {
  return structuredClone(c);
}

/** Desloca keyframes por -delta e recorta à janela [0, duration], preservando continuidade. */
function shiftKeyframes(c: Clip, delta: number, newDuration: number) {
  for (const prop of KF_PROPS) {
    const kfs = c.keyframes[prop];
    if (!kfs || kfs.length === 0) continue;
    const vStart = interpolateKeyframes(kfs, delta);
    const vEnd = interpolateKeyframes(kfs, delta + newDuration);
    const inner: Keyframe[] = kfs
      .filter((k) => k.frame > delta && k.frame < delta + newDuration)
      .map((k) => ({ ...k, frame: k.frame - delta }));
    const first = kfs.slice().sort((a, b) => a.frame - b.frame).find((k) => k.frame <= delta);
    const out: Keyframe[] = [{ frame: 0, value: vStart, easing: first?.easing ?? 'linear' }, ...inner];
    if (newDuration > 0 && kfs.some((k) => k.frame >= delta + newDuration))
      out.push({ frame: newDuration, value: vEnd, easing: 'linear' });
    c.keyframes[prop] = out;
  }
}

function clampTransitions(c: Clip) {
  if (c.transitionIn && c.transitionIn.duration > c.duration) c.transitionIn.duration = c.duration;
  if (c.transitionOut && c.transitionOut.duration > c.duration) c.transitionOut.duration = c.duration;
}

/** Move o início do clipe para newStart (aparando o começo), mantendo o fim. */
export function trimStartTo(p: Project, c: Clip, newStart: number) {
  const end = clipEnd(c);
  if (newStart >= end) throw new AtlasError('Aparar removeria o clipe inteiro.');
  const delta = newStart - c.start;
  if (c.kind === 'media' && c.freezeFrame === null) {
    const newIn = c.sourceIn + delta * c.speed;
    if (newIn < -1e-6)
      throw new AtlasError(`Não há mídia antes do ponto de entrada para estender o clipe ${c.id} (faltam ${Math.ceil(-newIn)} frames).`, 'OUT_OF_MEDIA');
    c.sourceIn = Math.max(0, Math.round(newIn));
  }
  if (delta > 0) shiftKeyframes(c, delta, end - newStart);
  else if (delta < 0)
    for (const prop of KF_PROPS) c.keyframes[prop]?.forEach((k) => (k.frame -= delta));
  c.start = newStart;
  c.duration = end - newStart;
  clampTransitions(c);
}

/** Move o fim do clipe para newEnd. */
export function trimEndTo(p: Project, c: Clip, newEnd: number) {
  if (newEnd <= c.start) throw new AtlasError('Aparar removeria o clipe inteiro.');
  const newDur = newEnd - c.start;
  if (c.kind === 'media' && c.freezeFrame === null) {
    const m = getMedia(p, c.mediaId);
    const avail = mediaFrames(p, m);
    if (c.sourceIn + newDur * c.speed > avail + 1)
      throw new AtlasError(
        `O clipe ${c.id} não pode passar do fim da mídia (${m.durationSec.toFixed(2)}s).`,
        'OUT_OF_MEDIA',
        `Duração máxima neste ponto de entrada: ${((avail - c.sourceIn) / c.speed / p.settings.fps).toFixed(2)}s`,
      );
  }
  if (newDur < c.duration) shiftKeyframes(c, 0, newDur);
  c.duration = newDur;
  clampTransitions(c);
}

/** Divide um clipe em `at` (frame da timeline). Retorna [esquerda, direita]. */
export function splitAt(p: Project, c: Clip, at: number): [Clip, Clip] {
  if (at <= c.start || at >= clipEnd(c))
    throw new AtlasError(`O ponto de divisão (${at}f) precisa estar dentro do clipe ${c.id} (${c.start}f–${clipEnd(c)}f).`);
  const right = cloneClip(c);
  right.id = newId('clip');
  right.effects = right.effects.map((e) => ({ ...e, id: newId('fx') }));
  const offset = at - c.start;
  if (right.kind === 'media' && right.freezeFrame === null) right.sourceIn = Math.round(right.sourceIn + offset * right.speed);
  right.start = at;
  right.duration = clipEnd(c) - at;
  shiftKeyframes(right, offset, right.duration);
  right.transitionIn = null;
  shiftKeyframes(c, 0, offset);
  c.duration = offset;
  c.transitionOut = null;
  clampTransitions(c);
  clampTransitions(right);
  p.clips.push(right);
  return [c, right];
}

export function removeClipById(p: Project, id: string) {
  p.clips = p.clips.filter((c) => c.id !== id);
}

/** Libera o intervalo [a,b) em uma faixa (modo sobrescrever). */
export function clearRange(p: Project, trackId: string, a: number, b: number, ignore: string[] = []) {
  for (const c of clipsOnTrack(p, trackId)) {
    if (ignore.includes(c.id)) continue;
    const s = c.start;
    const e = clipEnd(c);
    if (e <= a || s >= b) continue;
    if (s >= a && e <= b) removeClipById(p, c.id);
    else if (s < a && e > b) {
      const [, right] = splitAt(p, c, a);
      trimStartTo(p, right, b);
    } else if (s < a) trimEndTo(p, c, a);
    else trimStartTo(p, c, b);
  }
}

/** Abre um espaço de `len` frames em `at` (modo inserir), empurrando os clipes seguintes. */
export function insertGap(p: Project, trackId: string, at: number, len: number, ignore: string[] = []) {
  for (const c of clipsOnTrack(p, trackId)) {
    if (ignore.includes(c.id)) continue;
    if (c.start < at && clipEnd(c) > at) {
      const [, right] = splitAt(p, c, at);
      right.start += len;
    } else if (c.start >= at) c.start += len;
  }
}

/** Remove o intervalo [a,b) de uma faixa e puxa o restante para a esquerda. */
export function rippleRemoveRange(p: Project, trackId: string, a: number, b: number) {
  clearRange(p, trackId, a, b);
  for (const c of clipsOnTrack(p, trackId)) if (c.start >= b) c.start -= b - a;
}

export function closeGaps(p: Project, trackId: string, from = 0) {
  let cursor = from;
  for (const c of clipsOnTrack(p, trackId)) {
    if (c.start < from) {
      cursor = Math.max(cursor, clipEnd(c));
      continue;
    }
    c.start = cursor;
    cursor = clipEnd(c);
  }
}

export type PlaceMode = 'overwrite' | 'insert';

/** Posiciona um clipe já presente em p.clips no lugar, resolvendo sobreposições. */
export function placeClip(p: Project, c: Clip, mode: PlaceMode) {
  if (c.start < 0) throw new AtlasError('A posição na timeline não pode ser negativa.');
  if (c.duration <= 0) throw new AtlasError('A duração do clipe precisa ser maior que zero.');
  if (mode === 'insert') insertGap(p, c.trackId, c.start, c.duration, [c.id]);
  else clearRange(p, c.trackId, c.start, clipEnd(c), [c.id]);
}
