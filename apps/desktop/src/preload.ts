/** API mínima exposta ao renderer (contextIsolation). Nenhum acesso direto a Node/arquivos. */
import { contextBridge, ipcRenderer, webUtils } from 'electron';

type Res<T> = { ok: true; data: T } | { ok: false; error: string; hint?: string };

async function call<T = any>(channel: string, ...args: unknown[]): Promise<T> {
  const r = (await ipcRenderer.invoke(channel, ...args)) as Res<T>;
  if (!r.ok) {
    const e = new Error(r.error);
    (e as any).hint = r.hint;
    throw e;
  }
  return r.data;
}

function on(channel: string, cb: (payload: any) => void) {
  const fn = (_e: unknown, p: unknown) => cb(p);
  ipcRenderer.on(channel, fn);
  return () => ipcRenderer.removeListener(channel, fn);
}

const api = {
  info: () => call('app:info'),
  getProject: () => call('project:get'),
  newProject: (opts: unknown) => call('project:new', opts),
  openProjectDialog: () => call('project:openDialog'),
  openProject: (p: string) => call('project:open', p),
  saveProject: () => call('project:save'),
  cmd: (name: string, args: unknown) => call('cmd', name, args),
  tool: (name: string, args: unknown) => call('tool', name, args),
  undo: () => call('history:undo'),
  redo: () => call('history:redo'),
  history: () => call('history:list'),
  importDialog: (folder?: string) => call('media:importDialog', folder),
  importPaths: (paths: string[], folder?: string) => call('media:importPaths', paths, folder),
  relinkDialog: (mediaId: string) => call('media:relinkDialog', mediaId),
  poster: (mediaId: string) => call<string | null>('media:poster', mediaId),
  filmstrip: (mediaId: string) => call('media:filmstrip', mediaId),
  waveform: (mediaId: string) => call('media:waveform', mediaId),
  proxy: (mediaId: string) => call<string>('media:proxy', mediaId),
  renderFrame: (frame: number) => call<string>('render:frame', frame),
  chooseExportOutput: (name: string) => call<string | null>('export:chooseOutput', name),
  exportStart: (settings: unknown) => call('export:start', settings),
  exportCancel: (id: string) => call('export:cancel', id),
  exportHistory: () => call('export:history'),
  showItem: (p: string) => call('shell:showItem', p),
  openPath: (p: string) => call('shell:openPath', p),
  /** URL segura para arquivos de mídia/caches do projeto. */
  mediaUrl: (p: string) => `atlas-media://media/${encodeURIComponent(p)}`,
  /** Caminho de um arquivo arrastado do Explorer. */
  pathForFile: (f: File) => webUtils.getPathForFile(f),
  claudeStatus: () => call('claude:status'),
  claudeSend: (text: string, ctx: unknown, model?: string | null) => call('claude:send', text, ctx, model),
  claudeCancel: () => call('claude:cancel'),
  claudeReset: () => call('claude:reset'),
  onClaudeEvent: (cb: (e: any) => void) => on('claude:event', cb),
  onProjectChanged: (cb: (p: any) => void) => on('project:changed', cb),
  onExportUpdate: (cb: (j: any) => void) => on('export:update', cb),
  onMenu: (cb: (action: string) => void) => on('menu', cb),
};

contextBridge.exposeInMainWorld('atlas', api);
export type AtlasApi = typeof api;
