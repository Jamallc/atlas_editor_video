import { promises as fs, existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { EXPORT_PRESETS, type ExportJob, type ExportSettings, type Project } from '@atlas/shared';
import { buildGraph, type GraphOptions } from './graph';
import { runFFmpeg } from './ffmpeg';
import { num } from './expr';

export interface RenderJobOptions extends GraphOptions {
  output: string;
  /** Argumentos de codificação (após o grafo). */
  encodeArgs: string[];
  workDir: string;
  signal?: AbortSignal;
  onProgress?: (fraction: number, outTimeSec: number) => void;
  keepWorkDir?: boolean;
}

/** Monta e executa um render FFmpeg a partir do projeto. */
export async function renderWithGraph(p: Project, o: RenderJobOptions) {
  const g = buildGraph(p, o);
  await fs.mkdir(o.workDir, { recursive: true });
  for (const f of g.files) await fs.writeFile(path.join(o.workDir, f.name), f.content, 'utf8');
  await fs.writeFile(path.join(o.workDir, 'graph.txt'), g.filter, 'utf8');
  const out = path.resolve(o.output);
  await fs.mkdir(path.dirname(out), { recursive: true });
  const args = [
    '-y',
    '-progress',
    'pipe:1',
    '-nostats',
    ...g.inputArgs,
    '-/filter_complex',
    'graph.txt',
    '-map',
    '[vout]',
    ...(g.hasAudio ? ['-map', '[aout]'] : []),
    ...o.encodeArgs,
    '-t',
    num(g.durationSec),
    out,
  ];
  await fs.writeFile(path.join(o.workDir, 'command.txt'), JSON.stringify(args, null, 1), 'utf8');
  try {
    await runFFmpeg(args, {
      cwd: o.workDir,
      signal: o.signal,
      onProgress: (sec) => o.onProgress?.(Math.min(1, sec / g.durationSec), sec),
    });
  } catch (e) {
    await fs.rm(out, { force: true }).catch(() => {});
    throw e;
  }
  if (!o.keepWorkDir) await fs.rm(o.workDir, { recursive: true, force: true }).catch(() => {});
  return { output: out, durationSec: g.durationSec };
}

export function encodeArgsFor(s: ExportSettings): string[] {
  const v = ['-c:v', s.videoCodec, '-preset', s.preset, '-pix_fmt', 'yuv420p', '-r', String(s.fps)];
  if (s.videoBitrate) v.push('-b:v', `${s.videoBitrate}k`, '-maxrate', `${Math.round(s.videoBitrate * 1.5)}k`, '-bufsize', `${s.videoBitrate * 2}k`);
  else v.push('-crf', String(s.crf));
  if (s.videoCodec === 'libx265') v.push('-tag:v', 'hvc1');
  return [...v, '-c:a', 'aac', '-b:a', `${s.audioBitrate}k`, '-ar', '48000', '-movflags', '+faststart'];
}

export function resolveExportSettings(p: Project, partial: Partial<ExportSettings> & { output: string; preset?: string; presetId?: string }): ExportSettings {
  const pr = partial.presetId ? EXPORT_PRESETS.find((x) => x.id === partial.presetId) : undefined;
  if (partial.presetId && !pr) throw new Error(`Preset desconhecido: ${partial.presetId}. Disponíveis: ${EXPORT_PRESETS.map((x) => x.id).join(', ')}`);
  return {
    output: path.resolve(partial.output.toLowerCase().endsWith('.mp4') || partial.output.toLowerCase().endsWith('.mov') ? partial.output : partial.output + '.mp4'),
    width: partial.width ?? pr?.width ?? p.settings.width,
    height: partial.height ?? pr?.height ?? p.settings.height,
    fps: partial.fps ?? pr?.fps ?? p.settings.fps,
    videoCodec: partial.videoCodec ?? 'libx264',
    crf: partial.crf ?? pr?.crf ?? 20,
    videoBitrate: partial.videoBitrate,
    audioBitrate: partial.audioBitrate ?? pr?.audioBitrate ?? 192,
    preset: (partial.preset as ExportSettings['preset']) ?? 'medium',
    rangeStart: partial.rangeStart,
    rangeEnd: partial.rangeEnd,
  };
}

/**
 * Gerenciador de exportações. O estado de cada job é gravado em
 * <projeto>.atlasproj.d/exports/<id>.json para que GUI, CLI e MCP possam consultá-lo.
 */
export class ExportManager {
  private controllers = new Map<string, AbortController>();
  private listeners = new Set<(job: ExportJob) => void>();

  onUpdate(fn: (job: ExportJob) => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  static exportsDir(projectPath: string) {
    return path.join(projectPath + '.d', 'exports');
  }

  private save(job: ExportJob) {
    const dir = ExportManager.exportsDir(job.projectPath);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, `${job.id}.json`), JSON.stringify(job, null, 2));
    for (const l of this.listeners) l(job);
  }

  /** Inicia uma exportação em segundo plano e devolve o job imediatamente. `done` resolve ao terminar. */
  start(projectPath: string, p: Project, settings: ExportSettings): { job: ExportJob; done: Promise<ExportJob> } {
    const id = `exp_${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}_${randomBytes(2).toString('hex')}`;
    const fps = p.settings.fps;
    const totalEnd = p.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0);
    const r0 = settings.rangeStart ?? 0;
    const r1 = settings.rangeEnd ?? totalEnd;
    const job: ExportJob = {
      id,
      projectPath,
      output: settings.output,
      state: 'running',
      progress: 0,
      startedAt: new Date().toISOString(),
      elapsedSec: 0,
      durationSec: Math.max(0, (r1 - r0) / fps),
      settings,
    };
    const ac = new AbortController();
    this.controllers.set(id, ac);
    this.save(job);
    const t0 = Date.now();
    let lastSave = 0;
    const done = renderWithGraph(p, {
      output: settings.output,
      rangeStart: settings.rangeStart,
      rangeEnd: settings.rangeEnd,
      outWidth: settings.width,
      outHeight: settings.height,
      outFps: settings.fps,
      encodeArgs: encodeArgsFor(settings),
      workDir: path.join(projectPath + '.d', 'render', id),
      signal: ac.signal,
      onProgress: (f) => {
        job.progress = Math.round(f * 1000) / 1000;
        job.elapsedSec = (Date.now() - t0) / 1000;
        if (Date.now() - lastSave > 400) {
          lastSave = Date.now();
          this.save(job);
        }
      },
    })
      .then(() => {
        job.state = 'done';
        job.progress = 1;
        return job;
      })
      .catch((e: Error) => {
        job.state = ac.signal.aborted ? 'cancelled' : 'failed';
        if (!ac.signal.aborted) job.error = e.message;
        return job;
      })
      .finally(() => {
        job.finishedAt = new Date().toISOString();
        job.elapsedSec = (Date.now() - t0) / 1000;
        this.controllers.delete(id);
        this.save(job);
      });
    return { job, done };
  }

  cancel(id: string): boolean {
    const c = this.controllers.get(id);
    if (!c) return false;
    c.abort();
    return true;
  }

  static readJob(projectPath: string, id: string): ExportJob {
    const f = path.join(ExportManager.exportsDir(projectPath), `${id}.json`);
    if (!existsSync(f)) throw new Error(`Exportação não encontrada: ${id}`);
    return JSON.parse(readFileSync(f, 'utf8'));
  }

  static history(projectPath: string): ExportJob[] {
    const dir = ExportManager.exportsDir(projectPath);
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => {
        try {
          return JSON.parse(readFileSync(path.join(dir, f), 'utf8')) as ExportJob;
        } catch {
          return null;
        }
      })
      .filter((x): x is ExportJob => !!x)
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }
}

/** Renderiza um único frame da composição em PNG/JPG. */
export async function renderFrame(p: Project, projectPath: string, frame: number, output: string, width?: number) {
  const W = p.settings.width;
  const H = p.settings.height;
  const outW = width ? Math.round(width / 2) * 2 : W;
  const outH = width ? Math.max(2, Math.round((H * outW) / W / 2) * 2) : H;
  const id = `frame_${Date.now()}_${randomBytes(2).toString('hex')}`;
  const g = buildGraph(p, { rangeStart: frame, rangeEnd: frame + 1, includeAudio: false, outWidth: outW, outHeight: outH });
  const workDir = path.join(projectPath + '.d', 'render', id);
  await fs.mkdir(workDir, { recursive: true });
  for (const f of g.files) await fs.writeFile(path.join(workDir, f.name), f.content, 'utf8');
  await fs.writeFile(path.join(workDir, 'graph.txt'), g.filter, 'utf8');
  const out = path.resolve(output);
  await fs.mkdir(path.dirname(out), { recursive: true });
  await runFFmpeg(['-y', ...g.inputArgs, '-/filter_complex', 'graph.txt', '-map', '[vout]', '-frames:v', '1', '-update', '1', out], { cwd: workDir });
  await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  return { output: out, width: outW, height: outH };
}

/** Renderiza uma prévia rápida (baixa resolução) de um trecho. */
export async function renderPreview(
  p: Project,
  projectPath: string,
  o: { output: string; rangeStart?: number; rangeEnd?: number; width?: number; signal?: AbortSignal; onProgress?: (f: number) => void },
) {
  const W = p.settings.width;
  const H = p.settings.height;
  const outW = Math.round((o.width ?? Math.min(960, W)) / 2) * 2;
  const outH = Math.max(2, Math.round((H * outW) / W / 2) * 2);
  return renderWithGraph(p, {
    output: o.output,
    rangeStart: o.rangeStart,
    rangeEnd: o.rangeEnd,
    outWidth: outW,
    outHeight: outH,
    encodeArgs: ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '28', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart'],
    workDir: path.join(projectPath + '.d', 'render', `preview_${Date.now()}`),
    signal: o.signal,
    onProgress: o.onProgress,
  });
}
