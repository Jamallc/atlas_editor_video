import { z } from 'zod';
import { parseTime, type Author, type ProbeResult, type Project } from '@atlas/shared';

export interface CommandContext {
  author: Author;
  projectPath: string;
  /** Leitura de metadados (FFprobe), injetada pelo adaptador. */
  probe?: (path: string) => Promise<ProbeResult>;
}

export interface CommandDef<S extends z.ZodRawShape = z.ZodRawShape> {
  name: string;
  title: string;
  description: string;
  shape: S;
  /** true = altera o projeto (gera revisão e entrada de undo). */
  mutates: boolean;
  /** Rótulo legível do histórico. */
  label?: (args: z.infer<z.ZodObject<S>>) => string;
  run: (p: Project, args: z.infer<z.ZodObject<S>>, ctx: CommandContext) => unknown | Promise<unknown>;
}

export function defineCommand<S extends z.ZodRawShape>(def: CommandDef<S>): CommandDef<S> {
  return def;
}

/** Tempo: número = segundos; texto aceita "12.5s", "300f", "mm:ss.s", "hh:mm:ss:ff". */
export const Time = z
  .union([z.number(), z.string()])
  .describe('Tempo em segundos (número) ou texto: "12.5s", "300f" (frames), "1:02.5", "00:01:02:15"');

export const ClipId = z.string().describe('Id do clipe (ex.: clip_a1b2c3). Veja get_timeline.');
export const TrackId = z.string().describe('Id da faixa (v1, v2, a1...) ou nome.');

export const toFrames = (p: Project, t: number | string) => parseTime(t, p.settings.fps);
