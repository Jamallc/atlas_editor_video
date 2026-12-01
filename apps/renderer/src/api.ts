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
