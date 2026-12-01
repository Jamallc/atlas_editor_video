/**
 * Contexto do editor enviado junto com um pedido ao Claude pelo painel de chat:
 * clipes selecionados, intervalo marcado (In/Out), playhead e marcador selecionado,
 * descritos em texto com segundos e frames — os mesmos tempos aceitos pelas ferramentas.
 */
import { clipEnd, formatTimecode, type Clip, type Project } from '@atlas/shared';

export interface EditorContext {
  /** Clipes selecionados na timeline. */
  clipIds?: string[];
  /** Ponto de entrada marcado (frames) — tecla I. */
  inPoint?: number | null;
  /** Ponto de saída marcado (frames, exclusivo) — tecla O. */
  outPoint?: number | null;
  /** Posição do playhead (frames). */
  playhead?: number;
  /** Marcador selecionado. */
  markerId?: string | null;
}

const MAX_CLIPS = 40;

function secs(frames: number, fps: number): string {
  return `${(Math.round((frames / fps) * 1000) / 1000).toString()}s`;
}

function span(a: number, b: number, fps: number): string {
  return `${secs(a, fps)} → ${secs(b, fps)} (frames ${a}–${b}, ${formatTimecode(a, fps)} → ${formatTimecode(b, fps)}, duração ${secs(b - a, fps)})`;
}

function clipLine(p: Project, c: Clip): string {
  const fps = p.settings.fps;
  const track = p.tracks.find((t) => t.id === c.trackId);
  let what: string;
  if (c.kind === 'media') {
    const m = p.media.find((x) => x.id === c.mediaId);
    const srcOut = c.sourceIn + Math.round(c.duration * c.speed);
    what = `mídia "${m?.name ?? c.mediaId}" (${m?.kind ?? '?'}), trecho da origem ${secs(c.sourceIn, fps)}–${secs(srcOut, fps)}${c.speed !== 1 ? `, velocidade ${c.speed}x` : ''}`;
  } else if (c.kind === 'text') {
    what = `texto "${c.text.content.replace(/\s+/g, ' ').slice(0, 80)}"`;
  } else {
    what = `cor sólida ${c.fill}`;
  }
  return `- ${c.id} — faixa ${track?.name ?? c.trackId}, ${what}; na timeline ${span(c.start, clipEnd(c), fps)}`;
}

/**
 * Descreve o contexto em português para anexar ao pedido. Retorna `null` quando não há
 * nada marcado/selecionado (o pedido então vale para o projeto inteiro).
 */
export function describeEditorContext(p: Project, ctx: EditorContext): string | null {
  const fps = p.settings.fps;
  const lines: string[] = [];
  let scoped = false;

  const hasIn = typeof ctx.inPoint === 'number';
  const hasOut = typeof ctx.outPoint === 'number';
  if (hasIn || hasOut) {
    const end = Math.max(0, ...p.clips.map(clipEnd));
    let a = hasIn ? ctx.inPoint! : 0;
    let b = hasOut ? ctx.outPoint! : end;
    if (b < a) [a, b] = [b, a];
    if (b > a) {
      scoped = true;
      lines.push(`Intervalo marcado (In/Out): ${span(a, b, fps)}.`);
      const inside = p.clips.filter((c) => c.start < b && clipEnd(c) > a);
      if (inside.length) {
        lines.push(`Clipes que tocam o intervalo (${inside.length}):`);
        for (const c of inside.slice(0, MAX_CLIPS)) lines.push(clipLine(p, c));
        if (inside.length > MAX_CLIPS) lines.push(`- … e mais ${inside.length - MAX_CLIPS}`);
      } else lines.push('Nenhum clipe dentro do intervalo.');
    }
  }

  const selected = (ctx.clipIds ?? []).map((id) => p.clips.find((c) => c.id === id)).filter((c): c is Clip => !!c);
  if (selected.length) {
    scoped = true;
    lines.push(`Clipes selecionados (${selected.length}):`);
    for (const c of selected.slice(0, MAX_CLIPS)) lines.push(clipLine(p, c));
    if (selected.length > MAX_CLIPS) lines.push(`- … e mais ${selected.length - MAX_CLIPS}`);
  }

  const marker = ctx.markerId ? p.markers.find((m) => m.id === ctx.markerId) : undefined;
  if (marker) {
    scoped = true;
    lines.push(`Marcador selecionado: ${marker.id} "${marker.name}" em ${secs(marker.frame, fps)} (frame ${marker.frame}).`);
  }

  if (typeof ctx.playhead === 'number') lines.push(`Playhead em ${secs(ctx.playhead, fps)} (frame ${ctx.playhead}, ${formatTimecode(ctx.playhead, fps)}).`);

  if (!lines.length) return null;
  if (scoped)
    lines.push(
      'O usuário marcou/selecionou isto na timeline: aplique o pedido somente a esse intervalo/esses clipes, ' +
        'a menos que ele peça explicitamente outra coisa. Não altere o restante da timeline.',
    );
  return lines.join('\n');
}
