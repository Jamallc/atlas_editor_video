/**
 * Registro único de ferramentas (núcleo de edição + análise + preview + exportação).
 * O servidor MCP e a CLI expõem exatamente esta lista.
 */
import { z } from 'zod';
import path from 'node:path';
import { existsSync } from 'node:fs';
import {
  AtlasError,
  COMMANDS,
  ProjectStore,
  describeProject,
  executeCommand,
  formatZodError,
  getClip,
  getMedia,
  timelineDuration,
  type CommandDef,
} from '@atlas/core';
import { EXPORT_PRESETS, PROJECT_PRESETS, clipEnd, framesToSec, parseTime, sourceFrameAt, type MediaClip } from '@atlas/shared';
import {
  contactSheet,
  detectScenes,
  detectSilence,
  extractAudio,
  ExportManager,
  probeMedia,
  renderFrame,
  renderPreview,
  resolveExportSettings,
  thumbnail,
  timelineImage,
} from '@atlas/render';
import { defaultProjectsDir, readState, Session } from './session';

export interface ToolResult {
  data: unknown;
  /** Imagens geradas (MCP as anexa como conteúdo de imagem). */
  images?: string[];
}

export interface ToolDef {
  name: string;
  title: string;
  description: string;
  shape: z.ZodRawShape;
  category: 'projeto' | 'mídia' | 'timeline' | 'preview' | 'exportação' | 'histórico';
  readOnly: boolean;
  run: (args: any, s: Session) => Promise<ToolResult>;
}

const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace('T', '_').slice(0, 15);
const Time = z.union([z.number(), z.string()]).describe('Segundos (número) ou "12.5s", "300f", "1:02.5"');

/** Resolve "path ou mediaId" para um caminho de arquivo. */
async function mediaPath(s: Session, ref: string): Promise<string> {
  if (existsSync(ref)) return path.resolve(ref);
  const store = await s.requireStore();
  const p = await store.refresh();
  return getMedia(p, ref).path;
}

const coreTools: ToolDef[] = COMMANDS.map((c: CommandDef<any>) => ({
  name: c.name,
  title: c.title,
  description: c.description,
  shape: c.shape,
  category: ['get_project', 'set_project_settings'].includes(c.name)
    ? 'projeto'
    : ['list_media', 'import_media', 'remove_media', 'relink_media', 'find_missing_media', 'organize_media'].includes(c.name)
      ? 'mídia'
      : 'timeline',
  readOnly: !c.mutates,
  run: async (args, s) => {
    const store = await s.requireStore();
    const r = await executeCommand(store, c.name, args, { author: s.author, probe: probeMedia });
    return { data: c.mutates ? { ok: true, revision: r.revision, result: r.result } : r.result };
  },
}));

const projectTools: ToolDef[] = [
  {
    name: 'create_project',
    title: 'Criar projeto',
    description:
      'Cria um novo projeto .atlasproj e o torna o projeto atual. preset: 1080p30, 1080p60, 1080p25, 1080p24, 4k30, 4k60, vertical/reels (1080x1920), square. Sem "path", cria em ./projects/<nome>.atlasproj.',
    shape: {
      name: z.string(),
      path: z.string().optional(),
      preset: z.string().optional(),
      width: z.number().int().optional(),
      height: z.number().int().optional(),
      fps: z.number().optional(),
      overwrite: z.boolean().optional(),
    },
    category: 'projeto',
    readOnly: false,
    run: async (a, s) => {
      const preset = a.preset ? PROJECT_PRESETS[a.preset.toLowerCase()] : {};
      if (a.preset && !preset) throw new AtlasError(`Preset desconhecido: ${a.preset}`, 'INVALID_ARGUMENT', `Use: ${Object.keys(PROJECT_PRESETS).join(', ')}`);
      const settings = { ...preset, ...(a.width ? { width: a.width } : {}), ...(a.height ? { height: a.height } : {}), ...(a.fps ? { fps: a.fps } : {}) };
      const file = a.path ? path.resolve(a.path) : path.join(defaultProjectsDir(), `${a.name.replace(/[<>:"/\\|?*]/g, '_')}.atlasproj`);
      const store = await ProjectStore.create(file, a.name, settings, { overwrite: a.overwrite });
      s.setStore(store);
      return { data: describeProject(store.project, store.path) };
    },
  },
  {
    name: 'open_project',
    title: 'Abrir projeto',
    description: 'Abre um projeto .atlasproj existente e o torna o projeto atual (também o que estiver aberto na interface).',
    shape: { path: z.string() },
    category: 'projeto',
    readOnly: false,
    run: async (a, s) => {
      const store = await s.open(a.path);
      return { data: describeProject(store.project, store.path) };
    },
  },
  {
    name: 'list_recent_projects',
    title: 'Projetos recentes',
    description: 'Lista os projetos abertos recentemente (pela interface, CLI ou MCP) e qual é o projeto atual.',
    shape: {},
    category: 'projeto',
    readOnly: true,
    run: async () => {
      const st = readState();
      return { data: { current: st.currentProject, recent: st.recent } };
    },
  },
  {
    name: 'save_project',
    title: 'Salvar projeto',
    description:
      'Todas as alterações já são gravadas automaticamente no arquivo. save_project cria um ponto de restauração (backup) — recomendado antes de grandes modificações.',
    shape: { label: z.string().optional() },
    category: 'projeto',
    readOnly: false,
    run: async (a, s) => {
      const store = await s.requireStore();
      await store.refresh();
      const file = await store.backup(a.label ?? 'save');
      return { data: { saved: store.path, backup: file, revision: store.project.revision } };
    },
  },
  {
    name: 'list_backups',
    title: 'Backups',
    description: 'Lista os pontos de restauração do projeto.',
    shape: {},
    category: 'projeto',
    readOnly: true,
    run: async (_a, s) => ({ data: await (await s.requireStore()).listBackups() }),
  },
  {
    name: 'restore_backup',
    title: 'Restaurar backup',
    description: 'Restaura um backup (a restauração pode ser desfeita com undo).',
    shape: { file: z.string() },
    category: 'projeto',
    readOnly: false,
    run: async (a, s) => {
      const store = await s.requireStore();
      await store.restoreBackup(a.file, s.author);
      return { data: describeProject(store.project, store.path) };
    },
  },
];

const historyTools: ToolDef[] = [
  {
    name: 'undo',
    title: 'Desfazer',
    description: 'Desfaz a última alteração do projeto (de qualquer autor: usuário ou Claude).',
    shape: {},
    category: 'histórico',
    readOnly: false,
    run: async (_a, s) => {
      const r = await (await s.requireStore()).undo(s.author);
      return { data: { undone: r.undone, revision: r.project.revision } };
    },
  },
  {
    name: 'redo',
    title: 'Refazer',
    description: 'Refaz a última alteração desfeita.',
    shape: {},
    category: 'histórico',
    readOnly: false,
    run: async (_a, s) => {
      const r = await (await s.requireStore()).redo(s.author);
      return { data: { redone: r.redone, revision: r.project.revision } };
    },
  },
  {
    name: 'get_history',
    title: 'Histórico',
    description: 'Lista o histórico de alterações (rótulo, autor, horário) disponível para desfazer/refazer.',
    shape: { limit: z.number().int().optional() },
    category: 'histórico',
    readOnly: true,
    run: async (a, s) => {
      const h = await (await s.requireStore()).history();
      const n = a.limit ?? 30;
      return { data: { undo: h.undo.slice(0, n), redo: h.redo.slice(0, n) } };
    },
  },
];

const mediaTools: ToolDef[] = [
  {
    name: 'inspect_media',
    title: 'Inspecionar mídia',
    description: 'Analisa um arquivo com FFprobe: duração, resolução, FPS, codecs, áudio (canais, taxa), tamanho, bitrate e metadados. Aceita caminho ou id de mídia do projeto.',
    shape: { path: z.string().describe('Caminho do arquivo ou id da mídia') },
    category: 'mídia',
    readOnly: true,
    run: async (a, s) => ({ data: await probeMedia(await mediaPath(s, a.path)) }),
  },
  {
    name: 'generate_thumbnail',
    title: 'Miniatura',
    description: 'Gera uma miniatura (JPG) de um vídeo/imagem num instante e a retorna como imagem.',
    shape: { path: z.string(), time: z.number().optional(), width: z.number().int().optional(), output: z.string().optional() },
    category: 'mídia',
    readOnly: true,
    run: async (a, s) => {
      const file = await mediaPath(s, a.path);
      const out = a.output ?? path.join(await s.outDir('analysis'), `thumb_${path.parse(file).name}_${stamp()}.jpg`);
      const r = await thumbnail(file, out, { time: a.time, width: a.width ?? 480 });
      return { data: r, images: [r.output] };
    },
  },
  {
    name: 'generate_contact_sheet',
    title: 'Contact sheet',
    description:
      'Gera uma grade de frames espaçados uniformemente de um vídeo (com rótulos de tempo) para analisar visualmente as cenas. Use start/end para focar num trecho.',
    shape: {
      path: z.string(),
      columns: z.number().int().min(1).max(8).optional(),
      rows: z.number().int().min(1).max(8).optional(),
      width: z.number().int().optional(),
      start: z.number().optional(),
      end: z.number().optional(),
      output: z.string().optional(),
    },
    category: 'mídia',
    readOnly: true,
    run: async (a, s) => {
      const file = await mediaPath(s, a.path);
      const out = a.output ?? path.join(await s.outDir('analysis'), `contact_${path.parse(file).name}_${stamp()}.jpg`);
      const r = await contactSheet(file, out, { columns: a.columns, rows: a.rows, width: a.width ?? 1280, start: a.start, end: a.end });
      return { data: r, images: [r.output] };
    },
  },
  {
    name: 'extract_audio',
    title: 'Extrair áudio',
    description: 'Extrai o áudio de uma mídia (wav/mp3/m4a) e retorna codec, canais, taxa e volume médio/pico (dB).',
    shape: { path: z.string(), output: z.string().optional(), start: z.number().optional(), end: z.number().optional() },
    category: 'mídia',
    readOnly: true,
    run: async (a, s) => {
      const file = await mediaPath(s, a.path);
      const out = a.output ?? path.join(await s.outDir('analysis'), `${path.parse(file).name}_${stamp()}.wav`);
      return { data: await extractAudio(file, out, { start: a.start, end: a.end }) };
    },
  },
  {
    name: 'detect_silence',
    title: 'Detectar silêncio',
    description:
      'Detecta trechos de silêncio. Com clipId, retorna também os tempos correspondentes na TIMELINE (prontos para remove_range). noiseDb padrão -35, minDuration padrão 0.4s.',
    shape: { path: z.string().optional(), clipId: z.string().optional(), noiseDb: z.number().optional(), minDuration: z.number().optional() },
    category: 'mídia',
    readOnly: true,
    run: async (a, s) => {
      if (a.clipId) {
        const store = await s.requireStore();
        const p = await store.refresh();
        const c = getClip(p, a.clipId) as MediaClip;
        if (c.kind !== 'media') throw new AtlasError('O clipe não é de mídia.');
        const m = getMedia(p, c.mediaId);
        const fps = p.settings.fps;
        const sil = await detectSilence(m.path, { noiseDb: a.noiseDb, minDuration: a.minDuration });
        const srcIn = c.sourceIn / fps;
        const srcOut = (c.sourceIn + c.duration * c.speed) / fps;
        const mapped = sil
          .filter((x) => x.end > srcIn && x.start < srcOut)
          .map((x) => {
            const s0 = Math.max(x.start, srcIn);
            const s1 = Math.min(x.end, srcOut);
            const t0 = (c.start + ((s0 - srcIn) * fps) / c.speed) / fps;
            const t1 = (c.start + ((s1 - srcIn) * fps) / c.speed) / fps;
            return { sourceStart: s0, sourceEnd: s1, timelineStart: Math.round(t0 * 1000) / 1000, timelineEnd: Math.round(t1 * 1000) / 1000 };
          });
        return { data: { clipId: c.id, silences: mapped, tip: 'Para remover: remove_range {start: timelineStart, end: timelineEnd} — comece pelo último trecho para não deslocar os anteriores.' } };
      }
      if (!a.path) throw new AtlasError('Informe path ou clipId.');
      return { data: await detectSilence(await mediaPath(s, a.path), { noiseDb: a.noiseDb, minDuration: a.minDuration }) };
    },
  },
  {
    name: 'detect_scenes',
    title: 'Detectar cenas',
    description: 'Detecta cortes de cena em um vídeo (tempos em segundos da mídia). threshold 0..1 (padrão 0.3; maior = menos sensível).',
    shape: { path: z.string(), threshold: z.number().min(0.05).max(0.95).optional() },
    category: 'mídia',
    readOnly: true,
    run: async (a, s) => ({ data: { sceneChanges: await detectScenes(await mediaPath(s, a.path), { threshold: a.threshold }) } }),
  },
];

const previewTools: ToolDef[] = [
  {
    name: 'get_preview_frame',
    title: 'Frame da edição',
    description: 'Renderiza (FFmpeg, igual à exportação) o frame da composição num instante da timeline e o retorna como imagem para inspeção visual.',
    shape: { time: Time, width: z.number().int().optional().describe('Largura (padrão 960)'), output: z.string().optional() },
    category: 'preview',
    readOnly: true,
    run: async (a, s) => {
      const store = await s.requireStore();
      const p = await store.refresh();
      const f = parseTime(a.time, p.settings.fps);
      const out = a.output ?? path.join(await s.outDir('frames'), `frame_${f}_${stamp()}.png`);
      const r = await renderFrame(p, store.path, Math.max(0, f), out, a.width ?? 960);
      return { data: { ...r, time: framesToSec(f, p.settings.fps) }, images: [r.output] };
    },
  },
  {
    name: 'render_preview',
    title: 'Prévia em vídeo',
    description:
      'Renderiza uma prévia rápida (baixa resolução) de um trecho ou da edição inteira em MP4. Para inspecionar, use generate_contact_sheet no arquivo gerado.',
    shape: { start: Time.optional(), end: Time.optional(), width: z.number().int().optional(), output: z.string().optional() },
    category: 'preview',
    readOnly: true,
    run: async (a, s) => {
      const store = await s.requireStore();
      const p = await store.refresh();
      const fps = p.settings.fps;
      const out = a.output ?? path.join(await s.outDir('previews'), `preview_${stamp()}.mp4`);
      const r = await renderPreview(p, store.path, {
        output: out,
        rangeStart: a.start !== undefined ? parseTime(a.start, fps) : undefined,
        rangeEnd: a.end !== undefined ? parseTime(a.end, fps) : undefined,
        width: a.width ?? 640,
      });
      return { data: r };
    },
  },
  {
    name: 'get_project_screenshot',
    title: 'Imagem da timeline',
    description: 'Gera uma imagem da timeline (faixas, clipes com ids e tempos, marcadores) para inspecionar a estrutura da edição.',
    shape: { width: z.number().int().optional(), playhead: Time.optional(), output: z.string().optional() },
    category: 'preview',
    readOnly: true,
    run: async (a, s) => {
      const store = await s.requireStore();
      const p = await store.refresh();
      const out = a.output ?? path.join(await s.outDir('frames'), `timeline_${stamp()}.png`);
      const r = await timelineImage(p, out, {
        width: a.width ?? 1600,
        playheadFrame: a.playhead !== undefined ? parseTime(a.playhead, p.settings.fps) : undefined,
        workDir: path.join(store.sidecar, 'render', `tl_${stamp()}`),
      });
      return { data: r, images: [r.output] };
    },
  },
];

const exportTools: ToolDef[] = [
  {
    name: 'list_export_presets',
    title: 'Presets de exportação',
    description: 'Lista os presets de exportação disponíveis.',
    shape: {},
    category: 'exportação',
    readOnly: true,
    run: async () => ({ data: EXPORT_PRESETS }),
  },
  {
    name: 'export_video',
    title: 'Exportar vídeo',
    description:
      'Exporta a edição para MP4 (H.264 + AAC) com FFmpeg. preset: 1080p30, 1080p60, 4k30, 4k60, vertical, horizontal, square, draft. wait=true espera terminar; wait=false (padrão no MCP) retorna o jobId para acompanhar com get_export_status.',
    shape: {
      output: z.string().optional().describe('Arquivo de saída .mp4 (padrão: <pasta do projeto>/exports/<nome>_<data>.mp4)'),
      preset: z.string().optional(),
      width: z.number().int().optional(),
      height: z.number().int().optional(),
      fps: z.number().optional(),
      crf: z.number().min(0).max(51).optional().describe('Qualidade (menor = melhor; padrão 20)'),
      videoBitrate: z.number().optional().describe('kbps (substitui crf)'),
      audioBitrate: z.number().optional(),
      codec: z.enum(['libx264', 'libx265']).optional(),
      speedPreset: z.enum(['ultrafast', 'superfast', 'veryfast', 'faster', 'fast', 'medium', 'slow']).optional(),
      start: Time.optional(),
      end: Time.optional(),
      wait: z.boolean().optional(),
    },
    category: 'exportação',
    readOnly: true,
    run: async (a, s) => {
      const store = await s.requireStore();
      const p = await store.refresh();
      if (!p.clips.length) throw new AtlasError('A timeline está vazia.');
      const missing = p.media.filter((m) => m.missing && p.clips.some((c) => c.kind === 'media' && c.mediaId === m.id));
      if (missing.length) throw new AtlasError(`Mídias ausentes: ${missing.map((m) => m.name).join(', ')}`, 'MEDIA_MISSING', 'Use relink_media.');
      const fps = p.settings.fps;
      const output = a.output ?? path.join(await s.outDir('exports'), `${p.name.replace(/[<>:"/\\|?*]/g, '_')}_${stamp()}.mp4`);
      const settings = resolveExportSettings(p, {
        output,
        presetId: a.preset,
        width: a.width,
        height: a.height,
        fps: a.fps,
        crf: a.crf,
        videoBitrate: a.videoBitrate,
        audioBitrate: a.audioBitrate,
        videoCodec: a.codec,
        preset: a.speedPreset,
        rangeStart: a.start !== undefined ? parseTime(a.start, fps) : undefined,
        rangeEnd: a.end !== undefined ? parseTime(a.end, fps) : undefined,
      });
      const { job, done } = s.exports.start(store.path, p, settings);
      if (a.wait) {
        const fin = await done;
        if (fin.state === 'failed') throw new AtlasError(`Exportação falhou: ${fin.error}`, 'EXPORT_FAILED');
        const out = await probeMedia(fin.output);
        return { data: { ...fin, result: { duration: out.durationSec, width: out.width, height: out.height, sizeMB: Math.round(out.sizeBytes / 10485.76) / 100 } } };
      }
      done.catch(() => {});
      return { data: { jobId: job.id, state: job.state, output: job.output, durationSec: job.durationSec, tip: 'Acompanhe com get_export_status.' } };
    },
  },
  {
    name: 'get_export_status',
    title: 'Status da exportação',
    description: 'Retorna estado (running, done, failed, cancelled), progresso (0..1), tempo decorrido e erros de uma exportação. Sem jobId, retorna a mais recente.',
    shape: { jobId: z.string().optional() },
    category: 'exportação',
    readOnly: true,
    run: async (a, s) => {
      const store = await s.requireStore();
      if (a.jobId) return { data: ExportManager.readJob(store.path, a.jobId) };
      const h = ExportManager.history(store.path);
      if (!h.length) throw new AtlasError('Nenhuma exportação encontrada.', 'NOT_FOUND');
      return { data: h[0] };
    },
  },
  {
    name: 'cancel_export',
    title: 'Cancelar exportação',
    description: 'Cancela uma exportação em andamento (iniciada por esta sessão).',
    shape: { jobId: z.string() },
    category: 'exportação',
    readOnly: false,
    run: async (a, s) => ({ data: { cancelled: s.exports.cancel(a.jobId) } }),
  },
  {
    name: 'list_exports',
    title: 'Histórico de exportações',
    description: 'Lista as exportações do projeto (mais recentes primeiro).',
    shape: { limit: z.number().int().optional() },
    category: 'exportação',
    readOnly: true,
    run: async (a, s) => ({ data: ExportManager.history((await s.requireStore()).path).slice(0, a.limit ?? 20) }),
  },
];

export const TOOLS: ToolDef[] = [...projectTools, ...historyTools, ...mediaTools, ...coreTools, ...previewTools, ...exportTools];

export function getTool(name: string): ToolDef {
  const t = TOOLS.find((x) => x.name === name);
  if (!t) throw new AtlasError(`Ferramenta desconhecida: ${name}`, 'UNKNOWN_TOOL', `Disponíveis: ${TOOLS.map((x) => x.name).join(', ')}`);
  return t;
}

export async function runTool(s: Session, name: string, rawArgs: unknown): Promise<ToolResult> {
  const t = getTool(name);
  const parsed = z.object(t.shape).safeParse(rawArgs ?? {});
  if (!parsed.success) throw new AtlasError(`Parâmetros inválidos para ${name}: ${formatZodError(parsed.error)}`, 'INVALID_ARGUMENT');
  return t.run(parsed.data, s);
}

// Reexporta utilitários usados pela GUI.
export { timelineDuration, clipEnd, sourceFrameAt };
