/**
 * ProjectStore — o arquivo .atlasproj é a fonte da verdade compartilhada entre
 * a interface gráfica, a CLI e o servidor MCP.
 *
 * Cada alteração: lock → relê o arquivo (estado mais recente) → aplica o comando →
 * revisão+1 → grava atomicamente → registra no histórico (undo) → libera o lock.
 * Como o comando é sempre reaplicado sobre o estado mais novo, alterações concorrentes
 * de usuário e Claude nunca se sobrescrevem.
 */
import { promises as fs, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import type { Author, HistoryEntry, Project, ProjectSettings } from '@atlas/shared';
import { createProject } from './factory';
import { AtlasError } from './query';
import { validateProject } from './validate';

const HISTORY_LIMIT = 100;
const BACKUP_LIMIT = 30;
const LOCK_STALE_MS = 20_000;
const LOCK_TIMEOUT_MS = 30_000;

interface Snapshot extends HistoryEntry {
  project: Project;
}
interface HistoryFile {
  undo: Snapshot[];
  redo: Snapshot[];
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function sidecarDir(projectPath: string) {
  return projectPath + '.d';
}

async function writeAtomic(file: string, data: string) {
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  await fs.writeFile(tmp, data, 'utf8');
  for (let i = 0; ; i++) {
    try {
      await fs.rename(tmp, file);
      return;
    } catch (e: any) {
      // No Windows o rename falha se outro processo estiver lendo o arquivo naquele instante.
      if (i >= 20 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) {
        await fs.rm(tmp, { force: true });
        throw e;
      }
      await sleep(25 * (i + 1));
    }
  }
}

async function readJsonRetry(file: string): Promise<any> {
  let lastErr: unknown;
  for (let i = 0; i < 5; i++) {
    try {
      return JSON.parse(await fs.readFile(file, 'utf8'));
    } catch (e: any) {
      lastErr = e;
      if (e.code === 'ENOENT') throw e;
      await sleep(30);
    }
  }
  throw lastErr;
}

export class ProjectStore {
  readonly path: string;
  readonly sidecar: string;
  project!: Project;

  private constructor(p: string) {
    this.path = path.resolve(p);
    this.sidecar = sidecarDir(this.path);
  }

  static async create(
    projectPath: string,
    name: string,
    settings: Partial<ProjectSettings> = {},
    opts: { overwrite?: boolean } = {},
  ): Promise<ProjectStore> {
    if (!projectPath.toLowerCase().endsWith('.atlasproj')) projectPath += '.atlasproj';
    const s = new ProjectStore(projectPath);
    if (existsSync(s.path) && !opts.overwrite)
      throw new AtlasError(`Já existe um projeto em ${s.path}`, 'EXISTS', 'Use open_project ou passe overwrite=true.');
    await fs.mkdir(path.dirname(s.path), { recursive: true });
    await fs.mkdir(s.sidecar, { recursive: true });
    const p = createProject(name, settings);
    p.revision = 1;
    await writeAtomic(s.path, JSON.stringify(p, null, 2));
    await writeAtomic(path.join(s.sidecar, 'history.json'), JSON.stringify({ undo: [], redo: [] }));
    s.project = p;
    return s;
  }

  static async open(projectPath: string): Promise<ProjectStore> {
    const s = new ProjectStore(projectPath);
    if (!existsSync(s.path)) {
      const recovered = await s.tryRecover();
      if (!recovered) throw new AtlasError(`Projeto não encontrado: ${s.path}`, 'NOT_FOUND');
    }
    await fs.mkdir(s.sidecar, { recursive: true });
    try {
      await s.refresh();
    } catch (e) {
      if (!(await s.tryRecover())) throw e;
      await s.refresh();
    }
    return s;
  }

  /** Relê o arquivo do disco (estado mais recente) e marca mídias ausentes. */
  async refresh(): Promise<Project> {
    const p = (await readJsonRetry(this.path)) as Project;
    validateProject(p);
    this.resolveMediaPaths(p);
    this.project = p;
    return p;
  }

  /** Revisão atual gravada no disco (leitura barata para sincronização). */
  async diskRevision(): Promise<number> {
    const p = await readJsonRetry(this.path);
    return p.revision;
  }

  private resolveMediaPaths(p: Project) {
    const dir = path.dirname(this.path);
    for (const m of p.media) {
      if (existsSync(m.path)) {
        m.missing = false;
        continue;
      }
      if (m.relPath) {
        const cand = path.resolve(dir, m.relPath);
        if (existsSync(cand)) {
          m.path = cand;
          m.missing = false;
          continue;
        }
      }
      m.missing = true;
    }
  }

  private async lock(): Promise<() => Promise<void>> {
    const lockFile = this.path + '.lock';
    const t0 = Date.now();
    for (let i = 0; ; i++) {
      try {
        const h = await fs.open(lockFile, 'wx');
        await h.writeFile(JSON.stringify({ pid: process.pid, time: Date.now() }));
        await h.close();
        return async () => {
          await fs.rm(lockFile, { force: true });
        };
      } catch (e: any) {
        if (e.code !== 'EEXIST' && e.code !== 'EPERM') throw e;
        try {
          const st = statSync(lockFile);
          if (Date.now() - st.mtimeMs > LOCK_STALE_MS) {
            await fs.rm(lockFile, { force: true });
            continue;
          }
        } catch {
          continue;
        }
        if (Date.now() - t0 > LOCK_TIMEOUT_MS)
          throw new AtlasError('Projeto ocupado por outra operação (lock).', 'LOCKED', `Se nenhuma operação estiver rodando, apague ${lockFile}.`);
        await sleep(Math.min(200, 10 + i * 10));
      }
    }
  }

  private historyPath() {
    return path.join(this.sidecar, 'history.json');
  }

  private async readHistory(): Promise<HistoryFile> {
    try {
      const h = await readJsonRetry(this.historyPath());
      return { undo: h.undo ?? [], redo: h.redo ?? [] };
    } catch {
      return { undo: [], redo: [] };
    }
  }

  private async writeHistory(h: HistoryFile) {
    h.undo = h.undo.slice(-HISTORY_LIMIT);
    h.redo = h.redo.slice(-HISTORY_LIMIT);
    await fs.mkdir(this.sidecar, { recursive: true });
    await writeAtomic(this.historyPath(), JSON.stringify(h));
  }

  private async persist(p: Project, label: string, author: Author) {
    p.revision += 1;
    p.modifiedAt = new Date().toISOString();
    p.lastAuthor = author;
    p.lastAction = label;
    const clean = structuredClone(p);
    for (const m of clean.media) delete m.missing;
    await writeAtomic(this.path, JSON.stringify(clean, null, 2));
    this.project = p;
  }

  /**
   * Aplica uma alteração sobre o estado mais recente do disco.
   * `fn` recebe um rascunho mutável; se lançar erro, nada é gravado.
   */
  async mutate<R>(label: string, author: Author, fn: (draft: Project) => R | Promise<R>): Promise<R> {
    const unlock = await this.lock();
    try {
      const current = await this.refresh();
      const before = structuredClone(current);
      const draft = structuredClone(current);
      const result = await fn(draft);
      validateProject(draft);
      if (JSON.stringify(draft) === JSON.stringify(before)) return result;
      const h = await this.readHistory();
      h.undo.push({ revision: before.revision, label, author, time: new Date().toISOString(), project: before });
      h.redo = [];
      await this.persist(draft, label, author);
      await this.writeHistory(h);
      return result;
    } finally {
      await unlock();
    }
  }

  async undo(author: Author): Promise<{ undone: string | null; project: Project }> {
    return this.stepHistory('undo', author);
  }

  async redo(author: Author): Promise<{ redone: string | null; project: Project } & { undone?: string | null }> {
    const r = await this.stepHistory('redo', author);
    return { redone: r.undone, project: r.project };
  }

  private async stepHistory(dir: 'undo' | 'redo', author: Author) {
    const unlock = await this.lock();
    try {
      const current = await this.refresh();
      const h = await this.readHistory();
      const from = dir === 'undo' ? h.undo : h.redo;
      const to = dir === 'undo' ? h.redo : h.undo;
      const snap = from.pop();
      if (!snap) return { undone: null, project: current };
      to.push({ revision: current.revision, label: snap.label, author, time: new Date().toISOString(), project: structuredClone(current) });
      const restored = structuredClone(snap.project);
      restored.revision = current.revision;
      this.resolveMediaPaths(restored);
      await this.persist(restored, `${dir === 'undo' ? 'Desfazer' : 'Refazer'}: ${snap.label}`, author);
      await this.writeHistory(h);
      return { undone: snap.label, project: restored };
    } finally {
      await unlock();
    }
  }

  async history(): Promise<{ undo: HistoryEntry[]; redo: HistoryEntry[] }> {
    const h = await this.readHistory();
    const strip = (s: Snapshot): HistoryEntry => ({ revision: s.revision, label: s.label, author: s.author, time: s.time });
    return { undo: h.undo.map(strip).reverse(), redo: h.redo.map(strip).reverse() };
  }

  /** Cópia de segurança do arquivo atual em .d/backups (mantém as 30 mais recentes). */
  async backup(reason = 'manual'): Promise<string> {
    const dir = path.join(this.sidecar, 'backups');
    await fs.mkdir(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const file = path.join(dir, `${stamp}_r${this.project?.revision ?? 0}_${reason.replace(/[^\w-]/g, '')}.atlasproj`);
    await fs.copyFile(this.path, file);
    const all = (await fs.readdir(dir)).filter((f) => f.endsWith('.atlasproj')).sort();
    for (const old of all.slice(0, Math.max(0, all.length - BACKUP_LIMIT))) await fs.rm(path.join(dir, old), { force: true });
    return file;
  }

  async listBackups(): Promise<string[]> {
    const dir = path.join(this.sidecar, 'backups');
    if (!existsSync(dir)) return [];
    return (await fs.readdir(dir)).filter((f) => f.endsWith('.atlasproj')).sort().reverse().map((f) => path.join(dir, f));
  }

  async restoreBackup(file: string, author: Author) {
    const p = (await readJsonRetry(file)) as Project;
    validateProject(p);
    return this.mutate(`Restaurar backup ${path.basename(file)}`, author, (draft) => {
      const rev = draft.revision;
      Object.assign(draft, p, { revision: rev });
    });
  }

  /** Recuperação após falha: usa o último snapshot do histórico ou o backup mais recente. */
  private async tryRecover(): Promise<boolean> {
    const candidates: Project[] = [];
    try {
      const h = await this.readHistory();
      // O snapshot mais recente do "undo" é o estado anterior à última alteração.
      if (h.undo.length) candidates.push(h.undo[h.undo.length - 1].project);
    } catch {}
    for (const b of await this.listBackups()) {
      try {
        candidates.push(await readJsonRetry(b));
      } catch {}
    }
    for (const c of candidates) {
      try {
        validateProject(c);
        if (existsSync(this.path)) await fs.copyFile(this.path, this.path + `.corrupt-${Date.now()}`);
        await writeAtomic(this.path, JSON.stringify(c, null, 2));
        return true;
      } catch {}
    }
    return false;
  }
}
