import type { ExportJob, Project } from '@atlas/shared';

export interface Filmstrip {
  path: string;
  count: number;
  interval: number;
  frameWidth: number;
  frameHeight: number;
}
export interface Waveform {
  peaksPerSecond: number;
  peaks: number[];
  durationSec: number;
}

export interface ClaudeStatus {
  available: boolean;
  executable: string | null;
  source: string | null;
  busy: boolean;
  running: boolean;
  sessionId: string | null;
  projectPath: string | null;
}

export interface EditorContextInput {
  clipIds?: string[];
  inPoint?: number | null;
  outPoint?: number | null;
  playhead?: number;
  markerId?: string | null;
}

export type ClaudeEvent =
  | { type: 'init'; sessionId: string; model?: string; tools: number; mcpOk: boolean }
  | { type: 'text'; text: string }
  | { type: 'tool'; id: string; name: string; input: unknown }
  | { type: 'tool_result'; id: string; ok: boolean; summary: string }
  | { type: 'done'; ok: boolean; error?: string; costUsd?: number; durationMs?: number }
  | { type: 'status'; state: 'starting' | 'busy' | 'idle' | 'stopped' | 'unavailable'; detail?: string }
  | { type: 'error'; message: string };

export interface AtlasApi {
  info(): Promise<{ version: string; presets: any[]; projectPresets: string[]; recent: { path: string; name: string; openedAt: string }[] }>;
  getProject(): Promise<{ project: Project; path: string } | null>;
  newProject(opts: { name: string; preset?: string }): Promise<string | null>;
  openProjectDialog(): Promise<string | null>;
  openProject(p: string): Promise<string>;
  saveProject(): Promise<string>;
  cmd<T = any>(name: string, args: unknown): Promise<T>;
  tool(name: string, args: unknown): Promise<{ data: any; images?: string[] }>;
  undo(): Promise<string | null>;
  redo(): Promise<string | null>;
  history(): Promise<{ undo: { revision: number; label: string; author: string; time: string }[]; redo: any[] }>;
  importDialog(folder?: string): Promise<any>;
  importPaths(paths: string[], folder?: string): Promise<any>;
  relinkDialog(mediaId: string): Promise<any>;
  poster(mediaId: string): Promise<string | null>;
  filmstrip(mediaId: string): Promise<Filmstrip | null>;
  waveform(mediaId: string): Promise<Waveform | null>;
  proxy(mediaId: string): Promise<string>;
  renderFrame(frame: number): Promise<string>;
  chooseExportOutput(name: string): Promise<string | null>;
  exportStart(settings: unknown): Promise<ExportJob>;
  exportCancel(id: string): Promise<boolean>;
  exportHistory(): Promise<ExportJob[]>;
  showItem(p: string): Promise<void>;
  openPath(p: string): Promise<void>;
  mediaUrl(p: string): string;
  pathForFile(f: File): string;
  claudeStatus(): Promise<ClaudeStatus>;
  claudeSend(text: string, ctx: EditorContextInput, model?: string | null): Promise<{ context: string | null }>;
  claudeCancel(): Promise<boolean>;
  claudeReset(): Promise<void>;
  onClaudeEvent(cb: (e: ClaudeEvent) => void): () => void;
  onProjectChanged(cb: (p: { project: Project; path: string; reason: 'local' | 'external' } | null) => void): () => void;
  onExportUpdate(cb: (j: ExportJob) => void): () => void;
  onMenu(cb: (action: string) => void): () => void;
}

declare global {
  interface Window {
    atlas: AtlasApi;
  }
}

export const api: AtlasApi = window.atlas;
