/**
 * Localiza o executável do Claude Code já instalado no computador do usuário.
 * O painel usa o login existente do Claude (claude.ai ou chave configurada no Claude Code);
 * nenhuma chave de API é pedida pelo Atlas.
 *
 * Ordem: ATLAS_CLAUDE → `claude` no PATH → instalador nativo (~/.local/bin) →
 * pacote npm global → Claude Code embutido no app Claude Desktop (versão mais recente).
 */
import { existsSync, readdirSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface ClaudeExecutable {
  /** Programa a executar. */
  command: string;
  /** Argumentos antes dos do Claude (ex.: o cli.js quando rodado via Node). */
  prefixArgs: string[];
  /** true quando `command` é o Node (precisa de ELECTRON_RUN_AS_NODE no Electron). */
  viaNode: boolean;
  source: string;
}

const isWin = process.platform === 'win32';
const exeName = isWin ? 'claude.exe' : 'claude';

function isFile(p: string): boolean {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}

function dirs(p: string): string[] {
  try {
    return readdirSync(p, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => path.join(p, d.name));
  } catch {
    return [];
  }
}

function versionKey(v: string): number[] {
  return v.split(/[.\-]/).map((x) => parseInt(x, 10) || 0);
}

function cmpVersion(a: string, b: string): number {
  const x = versionKey(a);
  const y = versionKey(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/** Procura `<base>/claude-code/<versão>[/<hash>]/claude(.exe)` e devolve o da maior versão. */
export function newestEmbedded(base: string): string | null {
  const root = path.join(base, 'claude-code');
  const versions = dirs(root).sort((a, b) => cmpVersion(path.basename(b), path.basename(a)));
  for (const v of versions) {
    const direct = path.join(v, exeName);
    if (isFile(direct)) return direct;
    const nested = dirs(v)
      .map((h) => path.join(h, exeName))
      .filter(isFile)
      .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
    if (nested[0]) return nested[0];
  }
  return null;
}

function onPath(): string | null {
  const sep = isWin ? ';' : ':';
  for (const d of (process.env.PATH ?? '').split(sep)) {
    if (!d) continue;
    const p = path.join(d.replace(/^"|"$/g, ''), exeName);
    if (isFile(p)) return p;
  }
  return null;
}

export function locateClaude(env: NodeJS.ProcessEnv = process.env): ClaudeExecutable | null {
  const exe = (p: string, source: string): ClaudeExecutable => ({ command: p, prefixArgs: [], viaNode: false, source });
  const override = env.ATLAS_CLAUDE;
  if (override) {
    if (override.toLowerCase().endsWith('.js') && isFile(override)) return { command: process.execPath, prefixArgs: [override], viaNode: true, source: 'ATLAS_CLAUDE' };
    if (isFile(override)) return exe(override, 'ATLAS_CLAUDE');
  }
  const fromPath = onPath();
  if (fromPath) return exe(fromPath, 'PATH');

  const home = os.homedir();
  const native = path.join(home, '.local', 'bin', exeName);
  if (isFile(native)) return exe(native, 'instalador nativo');

  const appData = env.APPDATA ?? path.join(home, 'AppData', 'Roaming');
  const localAppData = env.LOCALAPPDATA ?? path.join(home, 'AppData', 'Local');
  const npmPkg = path.join(appData, 'npm', 'node_modules', '@anthropic-ai', 'claude-code');
  if (isFile(path.join(npmPkg, 'bin', exeName))) return exe(path.join(npmPkg, 'bin', exeName), 'npm');
  if (isFile(path.join(npmPkg, 'cli.js'))) return { command: process.execPath, prefixArgs: [path.join(npmPkg, 'cli.js')], viaNode: true, source: 'npm' };

  // Claude Desktop: %APPDATA%\Claude, %LOCALAPPDATA%\Claude-Data\<pacote> (versão da Microsoft Store), macOS.
  const bases = [
    path.join(appData, 'Claude'),
    ...dirs(path.join(localAppData, 'Claude-Data')),
    path.join(localAppData, 'Claude-Data'),
    path.join(localAppData, 'AnthropicClaude'),
    path.join(home, 'Library', 'Application Support', 'Claude'),
  ];
  for (const b of bases) {
    if (!existsSync(b)) continue;
    const found = newestEmbedded(b);
    if (found) return exe(found, 'Claude Desktop');
  }
  return null;
}
