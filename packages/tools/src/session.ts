/**
 * Sessão de trabalho compartilhada por CLI, MCP e GUI: projeto atual, exportações,
 * e o "projeto atual" global (o que o usuário abriu na interface fica visível para Claude).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Author } from '@atlas/shared';
import { AtlasError, ProjectStore } from '@atlas/core';
import { ExportManager, probeMedia } from '@atlas/render';

export function stateDir(): string {
  const base = process.env.ATLAS_STATE_DIR || (process.env.APPDATA ? path.join(process.env.APPDATA, 'atlas-video') : path.join(os.homedir(), '.atlas-video'));
  mkdirSync(base, { recursive: true });
  return base;
}

interface GlobalState {
  currentProject?: string;
  recent: { path: string; name: string; openedAt: string }[];
}

export function readState(): GlobalState {
  const f = path.join(stateDir(), 'state.json');
  try {
    const s = JSON.parse(readFileSync(f, 'utf8'));
    return { recent: [], ...s };
  } catch {
    return { recent: [] };
  }
}

export function rememberProject(p: string, name: string) {
  const s = readState();
  s.currentProject = p;
  s.recent = [{ path: p, name, openedAt: new Date().toISOString() }, ...s.recent.filter((r) => r.path.toLowerCase() !== p.toLowerCase())].slice(0, 20);
  writeFileSync(path.join(stateDir(), 'state.json'), JSON.stringify(s, null, 2));
}

export class Session {
  store?: ProjectStore;
  readonly exports = new ExportManager();
  constructor(
    public author: Author,
    /** Projeto explícito (ex.: --project). Se ausente, usa o projeto atual global. */
    private explicitProject?: string,
  ) {}

  readonly probe = probeMedia;

  async open(p: string): Promise<ProjectStore> {
    let file = path.resolve(p);
    if (!file.toLowerCase().endsWith('.atlasproj') && existsSync(file + '.atlasproj')) file += '.atlasproj';
    this.store = await ProjectStore.open(file);
    rememberProject(this.store.path, this.store.project.name);
    return this.store;
  }

  setStore(s: ProjectStore) {
    this.store = s;
    rememberProject(s.path, s.project.name);
  }

  /** Retorna o projeto atual (sempre relido do disco pelos comandos). */
  async requireStore(): Promise<ProjectStore> {
    if (this.store) return this.store;
    const target = this.explicitProject ?? process.env.ATLAS_PROJECT ?? readState().currentProject;
    if (!target)
      throw new AtlasError('Nenhum projeto aberto.', 'NO_PROJECT', 'Use create_project ou open_project (ou --project <arquivo.atlasproj>).');
    if (!existsSync(target)) throw new AtlasError(`Projeto atual não encontrado: ${target}`, 'NO_PROJECT', 'Use open_project.');
    this.store = await ProjectStore.open(target);
    return this.store;
  }

  /** Pasta padrão para arquivos gerados (prévias, frames) do projeto. */
  async outDir(kind: 'previews' | 'frames' | 'analysis' | 'exports'): Promise<string> {
    const s = await this.requireStore();
    const d = kind === 'exports' ? path.join(path.dirname(s.path), 'exports') : path.join(s.sidecar, kind);
    mkdirSync(d, { recursive: true });
    return d;
  }
}

export function defaultProjectsDir(): string {
  return process.env.ATLAS_PROJECTS_DIR || path.join(process.cwd(), 'projects');
}
