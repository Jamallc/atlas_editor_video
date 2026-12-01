import { z } from 'zod';
import { existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { convertFrames, toHex, type MediaAsset, type Project } from '@atlas/shared';
import { defineCommand, Time, toFrames, TrackId } from './registry';
import { makeTrack, newId } from '../factory';
import { AtlasError, getMedia, getTrack, clipsOnTrack } from '../query';
import { describeMedia, describeProject, describeTimeline, describeClip } from '../describe';

export const MEDIA_EXTENSIONS = {
  video: ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v', '.mts', '.m2ts', '.wmv', '.flv', '.3gp', '.mpg', '.mpeg', '.ts'],
  audio: ['.mp3', '.wav', '.aac', '.m4a', '.flac', '.ogg', '.opus', '.wma', '.aiff', '.aif'],
  image: ['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.gif', '.tif', '.tiff'],
};
const ALL_EXT = new Set([...MEDIA_EXTENSIONS.video, ...MEDIA_EXTENSIONS.audio, ...MEDIA_EXTENSIONS.image]);

export function expandMediaPaths(paths: string[], recursive = false): string[] {
  const out: string[] = [];
  const walk = (dir: string, depth: number) => {
    for (const f of readdirSync(dir).sort()) {
      const full = path.join(dir, f);
      const st = statSync(full);
      if (st.isDirectory()) {
        if (recursive && depth < 5) walk(full, depth + 1);
      } else if (ALL_EXT.has(path.extname(f).toLowerCase())) out.push(full);
    }
  };
  for (const raw of paths) {
    const p = path.resolve(raw);
    if (!existsSync(p)) throw new AtlasError(`Arquivo não encontrado: ${p}`, 'NOT_FOUND');
    if (statSync(p).isDirectory()) walk(p, 0);
    else out.push(p);
  }
  return out;
}

export const getProject = defineCommand({
  name: 'get_project',
  title: 'Ver projeto',
  description: 'Retorna nome, configurações (resolução, fps), duração, revisão atual, último autor e mídias ausentes.',
  shape: {},
  mutates: false,
  run: (p, _a, ctx) => describeProject(p, ctx.projectPath),
});

export const getTimeline = defineCommand({
  name: 'get_timeline',
  title: 'Ver timeline',
  description:
    'Retorna todas as faixas, clipes (com ids, posições em segundos, pontos de entrada/saída, propriedades, efeitos, transições, keyframes) e marcadores. Sempre consulte antes de editar: o usuário pode ter alterado o projeto manualmente.',
  shape: {},
  mutates: false,
  run: (p) => describeTimeline(p),
});

export const getClipCmd = defineCommand({
  name: 'get_clip',
  title: 'Ver clipe',
  description: 'Retorna todas as propriedades de um clipe.',
  shape: { clipId: z.string() },
  mutates: false,
  run: (p, a) => {
    const c = p.clips.find((x) => x.id === a.clipId);
    if (!c) throw new AtlasError(`Clipe não encontrado: ${a.clipId}`, 'NOT_FOUND');
    return { ...describeClip(p, c), raw: c };
  },
});

export const listMedia = defineCommand({
  name: 'list_media',
  title: 'Listar mídias',
  description: 'Lista as mídias importadas no projeto (id, tipo, duração, resolução, fps, áudio, pasta, ausente).',
  shape: {
    kind: z.enum(['video', 'audio', 'image']).optional().describe('Filtrar por tipo'),
    search: z.string().optional().describe('Filtrar por nome'),
    folder: z.string().optional(),
  },
  mutates: false,
  run: (p, a) =>
    p.media
      .filter((m) => (!a.kind || m.kind === a.kind) && (!a.search || m.name.toLowerCase().includes(a.search.toLowerCase())) && (a.folder === undefined || m.folder === a.folder))
      .map(describeMedia),
});

export const setProjectSettings = defineCommand({
  name: 'set_project_settings',
  title: 'Configurar projeto',
  description: 'Altera nome, resolução, FPS (converte todas as posições) ou cor de fundo do projeto.',
  shape: {
    name: z.string().optional(),
    width: z.number().int().min(16).max(8192).optional(),
    height: z.number().int().min(16).max(8192).optional(),
    fps: z.number().positive().max(240).optional(),
    background: z.string().optional().describe('Cor hex, ex.: #000000'),
  },
  mutates: true,
  label: () => 'Configurações do projeto',
  run: (p, a) => {
    if (a.name) p.name = a.name;
    if (a.width) p.settings.width = a.width % 2 ? a.width + 1 : a.width;
    if (a.height) p.settings.height = a.height % 2 ? a.height + 1 : a.height;
    if (a.background) p.settings.background = toHex(a.background);
    if (a.fps && a.fps !== p.settings.fps) {
      const from = p.settings.fps;
      const cv = (f: number) => convertFrames(f, from, a.fps!);
      for (const c of p.clips) {
        const end = cv(c.start + c.duration);
        c.start = cv(c.start);
        c.duration = Math.max(1, end - c.start);
        if (c.kind === 'media') {
          c.sourceIn = cv(c.sourceIn);
          if (c.freezeFrame !== null) c.freezeFrame = cv(c.freezeFrame);
        }
        if (c.transitionIn) c.transitionIn.duration = Math.max(1, cv(c.transitionIn.duration));
        if (c.transitionOut) c.transitionOut.duration = Math.max(1, cv(c.transitionOut.duration));
        if (c.kind === 'text') c.text.animationDuration = Math.max(1, cv(c.text.animationDuration));
        for (const k of Object.values(c.keyframes)) k?.forEach((x) => (x.frame = cv(x.frame)));
      }
      for (const m of p.markers) m.frame = cv(m.frame);
      p.settings.fps = a.fps;
    }
    return describeProject(p);
  },
});

function assetFromProbe(p: Project, projectPath: string, file: string, folder: string, probe: any): MediaAsset {
  return {
    id: newId('med'),
    name: path.basename(file),
    path: file,
    relPath: path.relative(path.dirname(projectPath), file),
    kind: probe.kind,
    folder,
    sizeBytes: probe.sizeBytes,
    durationSec: probe.durationSec,
    hasVideo: probe.hasVideo,
    hasAudio: probe.hasAudio,
    width: probe.width,
    height: probe.height,
    fps: probe.fps,
    videoCodec: probe.videoCodec,
    audioCodec: probe.audioCodec,
    audioChannels: probe.audioChannels,
    audioSampleRate: probe.audioSampleRate,
    importedAt: new Date().toISOString(),
  };
}

export const importMedia = defineCommand({
  name: 'import_media',
  title: 'Importar mídias',
  description:
    'Importa arquivos de vídeo, áudio ou imagem para o projeto (analisados com FFprobe). Aceita arquivos e pastas. Mídias já importadas não são duplicadas. Retorna os ids para usar em add_clip.',
  shape: {
    paths: z.array(z.string()).min(1).describe('Caminhos de arquivos ou pastas'),
    folder: z.string().optional().describe('Pasta/coleção no painel de mídia'),
    recursive: z.boolean().optional().describe('Ao importar pastas, incluir subpastas'),
  },
  mutates: true,
  label: (a) => `Importar ${a.paths.length} item(ns)`,
  run: async (p, a, ctx) => {
    if (!ctx.probe) throw new AtlasError('Importação requer FFprobe (não disponível neste contexto).', 'NO_PROBE');
    const files = expandMediaPaths(a.paths, a.recursive);
    if (!files.length) throw new AtlasError('Nenhum arquivo de mídia suportado encontrado.', 'NOT_FOUND');
    const folder = a.folder ?? '';
    if (folder && !p.folders.includes(folder)) p.folders.push(folder);
    const imported = [];
    const errors: { path: string; error: string }[] = [];
    for (const f of files) {
      const existing = p.media.find((m) => path.resolve(m.path).toLowerCase() === f.toLowerCase());
      if (existing) {
        imported.push({ ...describeMedia(existing), alreadyImported: true });
        continue;
      }
      try {
        const probe = await ctx.probe(f);
        const asset = assetFromProbe(p, ctx.projectPath, f, folder, probe);
        p.media.push(asset);
        imported.push(describeMedia(asset));
      } catch (e: any) {
        errors.push({ path: f, error: e.message });
      }
    }
    return { imported, errors: errors.length ? errors : undefined };
  },
});

export const removeMedia = defineCommand({
  name: 'remove_media',
  title: 'Remover mídia',
  description: 'Remove uma mídia do projeto (o arquivo original não é apagado). Falha se houver clipes usando-a, a menos que removeClips=true.',
  shape: { mediaId: z.string(), removeClips: z.boolean().optional() },
  mutates: true,
  label: () => 'Remover mídia',
  run: (p, a) => {
    const m = getMedia(p, a.mediaId);
    const used = p.clips.filter((c) => c.kind === 'media' && c.mediaId === m.id);
    if (used.length && !a.removeClips)
      throw new AtlasError(`A mídia ${m.name} é usada por ${used.length} clipe(s).`, 'IN_USE', 'Passe removeClips=true para removê-los também.');
    p.clips = p.clips.filter((c) => !(c.kind === 'media' && c.mediaId === m.id));
    p.media = p.media.filter((x) => x.id !== m.id);
    return { removed: m.id, removedClips: used.map((c) => c.id) };
  },
});

export const relinkMedia = defineCommand({
  name: 'relink_media',
  title: 'Relincar mídia',
  description: 'Aponta uma mídia (ex.: ausente/movida) para um novo caminho de arquivo.',
  shape: { mediaId: z.string(), path: z.string() },
  mutates: true,
  label: () => 'Relincar mídia',
  run: async (p, a, ctx) => {
    const m = getMedia(p, a.mediaId);
    const file = path.resolve(a.path);
    if (!existsSync(file)) throw new AtlasError(`Arquivo não encontrado: ${file}`, 'NOT_FOUND');
    if (ctx.probe) {
      const pr = await ctx.probe(file);
      if (Math.abs(pr.durationSec - m.durationSec) > 0.5 && m.kind !== 'image')
        throw new AtlasError(`Duração diferente (${pr.durationSec.toFixed(2)}s vs ${m.durationSec.toFixed(2)}s); parece outro arquivo.`, 'MISMATCH');
    }
    m.path = file;
    m.relPath = path.relative(path.dirname(ctx.projectPath), file);
    m.name = path.basename(file);
    m.missing = false;
    return describeMedia(m);
  },
});

export const findMissingMedia = defineCommand({
  name: 'find_missing_media',
  title: 'Mídias ausentes',
  description: 'Lista mídias cujo arquivo não existe mais. Se searchDir for informado, tenta relincar automaticamente por nome de arquivo.',
  shape: { searchDir: z.string().optional() },
  mutates: true,
  label: () => 'Procurar mídias ausentes',
  run: (p, a, ctx) => {
    const missing = p.media.filter((m) => m.missing || !existsSync(m.path));
    const relinked: string[] = [];
    if (a.searchDir) {
      const files = expandMediaPaths([a.searchDir], true);
      for (const m of missing) {
        const hit = files.find((f) => path.basename(f).toLowerCase() === m.name.toLowerCase());
        if (hit) {
          m.path = hit;
          m.relPath = path.relative(path.dirname(ctx.projectPath), hit);
          m.missing = false;
          relinked.push(m.id);
        }
      }
    }
    return { missing: missing.filter((m) => !relinked.includes(m.id)).map(describeMedia), relinked };
  },
});

export const organizeMedia = defineCommand({
  name: 'organize_media',
  title: 'Organizar mídias',
  description: 'Cria uma pasta/coleção e/ou move mídias para ela. folder="" move para a raiz.',
  shape: { folder: z.string(), mediaIds: z.array(z.string()).optional() },
  mutates: true,
  label: (a) => `Organizar mídias em "${a.folder}"`,
  run: (p, a) => {
    if (a.folder && !p.folders.includes(a.folder)) p.folders.push(a.folder);
    for (const id of a.mediaIds ?? []) getMedia(p, id).folder = a.folder;
    return { folders: p.folders };
  },
});

export const addTrack = defineCommand({
  name: 'add_track',
  title: 'Adicionar faixa',
  description: 'Cria uma nova faixa de vídeo (fica acima das existentes) ou de áudio.',
  shape: { kind: z.enum(['video', 'audio']), name: z.string().optional() },
  mutates: true,
  label: (a) => `Nova faixa de ${a.kind === 'video' ? 'vídeo' : 'áudio'}`,
  run: (p, a) => {
    const t = makeTrack(p, a.kind, a.name);
    // Mantém vídeo antes de áudio no array.
    if (a.kind === 'video') {
      const lastVideo = p.tracks.map((x) => x.kind).lastIndexOf('video');
      p.tracks.splice(lastVideo + 1, 0, t);
    } else p.tracks.push(t);
    return t;
  },
});

export const updateTrack = defineCommand({
  name: 'update_track',
  title: 'Alterar faixa',
  description: 'Renomeia, bloqueia/desbloqueia, oculta/mostra, silencia ou ajusta o volume de uma faixa.',
  shape: {
    trackId: TrackId,
    name: z.string().optional(),
    locked: z.boolean().optional(),
    hidden: z.boolean().optional(),
    muted: z.boolean().optional(),
    volume: z.number().min(0).max(4).optional().describe('Volume linear da faixa (1 = 100%)'),
  },
  mutates: true,
  label: (a) => `Alterar faixa ${a.trackId}`,
  run: (p, a) => {
    const t = getTrack(p, a.trackId);
    if (a.name !== undefined) t.name = a.name;
    if (a.locked !== undefined) t.locked = a.locked;
    if (a.hidden !== undefined) t.hidden = a.hidden;
    if (a.muted !== undefined) t.muted = a.muted;
    if (a.volume !== undefined) t.volume = a.volume;
    return t;
  },
});

export const removeTrack = defineCommand({
  name: 'remove_track',
  title: 'Remover faixa',
  description: 'Remove uma faixa. Se tiver clipes, exige force=true (os clipes são removidos).',
  shape: { trackId: TrackId, force: z.boolean().optional() },
  mutates: true,
  label: (a) => `Remover faixa ${a.trackId}`,
  run: (p, a) => {
    const t = getTrack(p, a.trackId);
    const cs = clipsOnTrack(p, t.id);
    if (cs.length && !a.force) throw new AtlasError(`A faixa ${t.id} tem ${cs.length} clipe(s).`, 'IN_USE', 'Passe force=true.');
    if (p.tracks.filter((x) => x.kind === t.kind).length <= 1) throw new AtlasError('O projeto precisa de pelo menos uma faixa de cada tipo.');
    p.clips = p.clips.filter((c) => c.trackId !== t.id);
    p.tracks = p.tracks.filter((x) => x.id !== t.id);
    return { removed: t.id };
  },
});

export const addMarker = defineCommand({
  name: 'add_marker',
  title: 'Adicionar marcador',
  description: 'Adiciona um marcador na timeline com nome e descrição (para organizar cenas e momentos).',
  shape: {
    time: Time,
    name: z.string().optional(),
    description: z.string().optional(),
    color: z.string().optional().describe('Cor hex ou nome (ex.: yellow)'),
  },
  mutates: true,
  label: (a) => `Marcador ${a.name ?? ''}`.trim(),
  run: (p, a) => {
    const m = {
      id: newId('mk'),
      frame: Math.max(0, toFrames(p, a.time)),
      name: a.name ?? `Marcador ${p.markers.length + 1}`,
      description: a.description ?? '',
      color: toHex(a.color ?? '#ffd60a'),
    };
    p.markers.push(m);
    return m;
  },
});

export const updateMarker = defineCommand({
  name: 'update_marker',
  title: 'Alterar marcador',
  description: 'Altera posição, nome, descrição ou cor de um marcador.',
  shape: { markerId: z.string(), time: Time.optional(), name: z.string().optional(), description: z.string().optional(), color: z.string().optional() },
  mutates: true,
  label: () => 'Alterar marcador',
  run: (p, a) => {
    const m = p.markers.find((x) => x.id === a.markerId);
    if (!m) throw new AtlasError(`Marcador não encontrado: ${a.markerId}`, 'NOT_FOUND');
    if (a.time !== undefined) m.frame = Math.max(0, toFrames(p, a.time));
    if (a.name !== undefined) m.name = a.name;
    if (a.description !== undefined) m.description = a.description;
    if (a.color !== undefined) m.color = toHex(a.color);
    return m;
  },
});

export const removeMarker = defineCommand({
  name: 'remove_marker',
  title: 'Remover marcador',
  description: 'Remove um marcador.',
  shape: { markerId: z.string() },
  mutates: true,
  label: () => 'Remover marcador',
  run: (p, a) => {
    if (!p.markers.some((m) => m.id === a.markerId)) throw new AtlasError(`Marcador não encontrado: ${a.markerId}`, 'NOT_FOUND');
    p.markers = p.markers.filter((m) => m.id !== a.markerId);
    return { removed: a.markerId };
  },
});

export const projectCommands = [
  getProject,
  getTimeline,
  getClipCmd,
  listMedia,
  setProjectSettings,
  importMedia,
  removeMedia,
  relinkMedia,
  findMissingMedia,
  organizeMedia,
  addTrack,
  updateTrack,
  removeTrack,
  addMarker,
  updateMarker,
  removeMarker,
];
