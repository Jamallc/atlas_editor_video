import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

let cache: { ffmpeg: string; ffprobe: string } | null = null;

function onPath(bin: string): boolean {
  const r = spawnSync(bin, ['-version'], { windowsHide: true, stdio: 'ignore' });
  return r.status === 0;
}

/** Procura o FFmpeg instalado pelo winget quando não está no PATH (ex.: app aberto pelo menu Iniciar). */
function wingetCandidates(): string[] {
  const base = process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Packages') : '';
  const out: string[] = [];
  if (base && existsSync(base)) {
    for (const d of readdirSync(base).filter((x) => /ffmpeg/i.test(x))) {
      const pkg = path.join(base, d);
      for (const sub of readdirSync(pkg)) {
        const bin = path.join(pkg, sub, 'bin');
        if (existsSync(path.join(bin, 'ffmpeg.exe'))) out.push(bin);
      }
    }
  }
  out.push('C:\\ffmpeg\\bin', 'C:\\Program Files\\ffmpeg\\bin');
  return out;
}

export function ffmpegPaths(): { ffmpeg: string; ffprobe: string } {
  if (cache) return cache;
  let ffmpeg = process.env.ATLAS_FFMPEG || 'ffmpeg';
  let ffprobe = process.env.ATLAS_FFPROBE || 'ffprobe';
  if (!onPath(ffmpeg) || !onPath(ffprobe)) {
    const dir = wingetCandidates().find((d) => existsSync(path.join(d, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg')));
    if (!dir)
      throw new Error(
        'FFmpeg/FFprobe não encontrados. Instale com "winget install Gyan.FFmpeg" ou defina ATLAS_FFMPEG e ATLAS_FFPROBE.',
      );
    const ext = process.platform === 'win32' ? '.exe' : '';
    ffmpeg = path.join(dir, 'ffmpeg' + ext);
    ffprobe = path.join(dir, 'ffprobe' + ext);
  }
  cache = { ffmpeg, ffprobe };
  return cache;
}

export function ffmpegVersion(): string {
  const r = spawnSync(ffmpegPaths().ffmpeg, ['-version'], { encoding: 'utf8', windowsHide: true });
  return (r.stdout || '').split('\n')[0].trim();
}

export interface RunOptions {
  cwd?: string;
  signal?: AbortSignal;
  /** Recebe o tempo de saída processado (s) quando "-progress pipe:1" é usado. */
  onProgress?: (outTimeSec: number) => void;
  /** Coleta stdout como Buffer (ex.: áudio cru). */
  collectStdout?: boolean;
}

export interface RunResult {
  stdout: Buffer;
  stderr: string;
}

export class FFmpegError extends Error {
  constructor(
    message: string,
    public stderr: string,
  ) {
    super(message);
  }
}

function run(bin: string, args: string[], opts: RunOptions = {}): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { cwd: opts.cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const chunks: Buffer[] = [];
    let stderr = '';
    let lineBuf = '';
    child.stdout.on('data', (d: Buffer) => {
      if (opts.collectStdout) chunks.push(d);
      if (opts.onProgress) {
        lineBuf += d.toString();
        const lines = lineBuf.split('\n');
        lineBuf = lines.pop() ?? '';
        for (const l of lines) {
          const m = /^out_time_us=(\d+)/.exec(l.trim());
          if (m) opts.onProgress(parseInt(m[1], 10) / 1e6);
        }
      }
    });
    child.stderr.on('data', (d: Buffer) => {
      stderr += d.toString();
      if (stderr.length > 200_000) stderr = stderr.slice(-100_000);
    });
    const onAbort = () => child.kill('SIGKILL');
    opts.signal?.addEventListener('abort', onAbort);
    child.on('error', (e) => reject(e));
    child.on('close', (code) => {
      opts.signal?.removeEventListener('abort', onAbort);
      if (opts.signal?.aborted) return reject(new FFmpegError('Cancelado', stderr));
      if (code === 0) resolve({ stdout: Buffer.concat(chunks), stderr });
      else {
        const tail = stderr.trim().split('\n').slice(-12).join('\n');
        reject(new FFmpegError(`FFmpeg falhou (código ${code}):\n${tail}`, stderr));
      }
    });
  });
}

export function runFFmpeg(args: string[], opts?: RunOptions) {
  return run(ffmpegPaths().ffmpeg, ['-hide_banner', '-nostdin', ...args], opts);
}

export function runFFprobe(args: string[], opts?: RunOptions) {
  return run(ffmpegPaths().ffprobe, ['-hide_banner', ...args], { ...opts, collectStdout: true });
}

/** Escapa um caminho para uso dentro de opções de filtro (ex.: fontfile). */
export function escapeFilterPath(p: string): string {
  return p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
}
