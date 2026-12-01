import { clipEnd, type Project } from '@atlas/shared';
import { AtlasError } from './query';

/** Verificações de integridade executadas antes de qualquer gravação. */
export function validateProject(p: Project) {
  if (!p || p.format !== 'atlasproj') throw new AtlasError('Arquivo não é um projeto Atlas (.atlasproj).', 'INVALID_PROJECT');
  if (!Array.isArray(p.tracks) || !Array.isArray(p.clips) || !Array.isArray(p.media))
    throw new AtlasError('Projeto corrompido: estrutura inválida.', 'INVALID_PROJECT');
  const trackIds = new Set(p.tracks.map((t) => t.id));
  const mediaIds = new Set(p.media.map((m) => m.id));
  const clipIds = new Set<string>();
  for (const c of p.clips) {
    if (clipIds.has(c.id)) throw new AtlasError(`Id de clipe duplicado: ${c.id}`, 'INVALID_PROJECT');
    clipIds.add(c.id);
    if (!trackIds.has(c.trackId)) throw new AtlasError(`Clipe ${c.id} aponta para faixa inexistente ${c.trackId}`, 'INVALID_PROJECT');
    if (!Number.isInteger(c.start) || !Number.isInteger(c.duration))
      throw new AtlasError(`Clipe ${c.id}: start/duration devem ser frames inteiros`, 'INVALID_PROJECT');
    if (c.start < 0 || c.duration <= 0) throw new AtlasError(`Clipe ${c.id}: posição/duração inválidas`, 'INVALID_PROJECT');
    if (c.kind === 'media' && !mediaIds.has(c.mediaId))
      throw new AtlasError(`Clipe ${c.id} aponta para mídia inexistente ${c.mediaId}`, 'INVALID_PROJECT');
  }
  // Sem sobreposição na mesma faixa.
  for (const t of p.tracks) {
    const cs = p.clips.filter((c) => c.trackId === t.id).sort((a, b) => a.start - b.start);
    for (let i = 1; i < cs.length; i++)
      if (cs[i].start < clipEnd(cs[i - 1]))
        throw new AtlasError(`Clipes sobrepostos na faixa ${t.id}: ${cs[i - 1].id} e ${cs[i].id}`, 'OVERLAP');
  }
}
