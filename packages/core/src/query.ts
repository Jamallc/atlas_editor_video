import { clipEnd, type Clip, type MediaAsset, type MediaClip, type Project, type Track, type TrackKind } from '@atlas/shared';

export class AtlasError extends Error {
  constructor(
    message: string,
    public code: string = 'INVALID_ARGUMENT',
    public hint?: string,
  ) {
    super(message);
    this.name = 'AtlasError';
  }
}

export function getTrack(p: Project, id: string): Track {
  const t = p.tracks.find((x) => x.id === id || x.name.toLowerCase() === id.toLowerCase());
  if (!t)
    throw new AtlasError(`Faixa não encontrada: ${id}`, 'NOT_FOUND', `Faixas existentes: ${p.tracks.map((x) => x.id).join(', ')}`);
  return t;
}

export function getClip(p: Project, id: string): Clip {
  const c = p.clips.find((x) => x.id === id);
  if (!c) throw new AtlasError(`Clipe não encontrado: ${id}`, 'NOT_FOUND', 'Use get_timeline para ver os ids dos clipes.');
  return c;
}

export function getMediaClip(p: Project, id: string): MediaClip {
  const c = getClip(p, id);
  if (c.kind !== 'media') throw new AtlasError(`O clipe ${id} não é de mídia (é ${c.kind}).`);
  return c;
}

export function getMedia(p: Project, idOrPath: string): MediaAsset {
  const norm = (s: string) => s.replace(/\\/g, '/').toLowerCase();
  const m = p.media.find((x) => x.id === idOrPath || norm(x.path) === norm(idOrPath) || x.name === idOrPath);
  if (!m) throw new AtlasError(`Mídia não encontrada: ${idOrPath}`, 'NOT_FOUND', 'Use list_media ou import_media.');
  return m;
}

export function tracksOf(p: Project, kind: TrackKind): Track[] {
  return p.tracks.filter((t) => t.kind === kind);
}

export function clipsOnTrack(p: Project, trackId: string): Clip[] {
  return p.clips.filter((c) => c.trackId === trackId).sort((a, b) => a.start - b.start);
}

export function trackEnd(p: Project, trackId: string): number {
  return clipsOnTrack(p, trackId).reduce((m, c) => Math.max(m, clipEnd(c)), 0);
}

export function timelineDuration(p: Project): number {
  return p.clips.reduce((m, c) => Math.max(m, clipEnd(c)), 0);
}

export function assertUnlocked(t: Track) {
  if (t.locked) throw new AtlasError(`A faixa ${t.id} (${t.name}) está bloqueada.`, 'TRACK_LOCKED', 'Desbloqueie com update_track locked=false.');
}

export function isRangeFree(p: Project, trackId: string, start: number, end: number, ignore: string[] = []): boolean {
  return !p.clips.some((c) => c.trackId === trackId && !ignore.includes(c.id) && c.start < end && clipEnd(c) > start);
}

export function mediaFrames(p: Project, m: MediaAsset): number {
  if (m.kind === 'image') return Number.POSITIVE_INFINITY;
  return Math.floor(m.durationSec * p.settings.fps + 1e-6);
}

/** Clipe anterior adjacente (mesma faixa, termina exatamente onde este começa). */
export function previousAdjacent(p: Project, clip: Clip): Clip | undefined {
  return p.clips.find((c) => c.trackId === clip.trackId && c.id !== clip.id && clipEnd(c) === clip.start);
}

export function nextAdjacent(p: Project, clip: Clip): Clip | undefined {
  return p.clips.find((c) => c.trackId === clip.trackId && c.id !== clip.id && c.start === clipEnd(clip));
}
