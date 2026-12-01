import { z } from 'zod';
import type { Author, ProbeResult } from '@atlas/shared';
import type { ProjectStore } from '../store';
import { AtlasError } from '../query';
import { projectCommands } from './project';
import { clipCommands } from './clips';
import { styleCommands } from './style';
import type { CommandDef } from './registry';

export * from './registry';
export * from './project';
export * from './clips';
export * from './style';

export const COMMANDS: CommandDef<any>[] = [...projectCommands, ...clipCommands, ...styleCommands];

export function getCommand(name: string): CommandDef<any> {
  const c = COMMANDS.find((x) => x.name === name);
  if (!c) throw new AtlasError(`Comando desconhecido: ${name}`, 'UNKNOWN_COMMAND', `Comandos: ${COMMANDS.map((x) => x.name).join(', ')}`);
  return c;
}

export function formatZodError(e: z.ZodError): string {
  return e.issues.map((i) => `${i.path.join('.') || '(args)'}: ${i.message}`).join('; ');
}

export interface ExecOptions {
  author: Author;
  probe?: (path: string) => Promise<ProbeResult>;
}

/**
 * Executa um comando do core sobre um ProjectStore.
 * É o ÚNICO caminho de edição usado pela GUI, pela CLI e pelo servidor MCP.
 */
export async function executeCommand(store: ProjectStore, name: string, rawArgs: unknown, opts: ExecOptions) {
  const def = getCommand(name);
  const parsed = z.object(def.shape).safeParse(rawArgs ?? {});
  if (!parsed.success) throw new AtlasError(`Parâmetros inválidos para ${name}: ${formatZodError(parsed.error)}`, 'INVALID_ARGUMENT');
  const ctx = { author: opts.author, projectPath: store.path, probe: opts.probe };
  if (!def.mutates) {
    const p = await store.refresh();
    return { result: await def.run(p, parsed.data, ctx), revision: p.revision };
  }
  const label = def.label ? def.label(parsed.data) : def.title;
  const result = await store.mutate(label, opts.author, (draft) => def.run(draft, parsed.data, ctx));
  return { result, revision: store.project.revision };
}
