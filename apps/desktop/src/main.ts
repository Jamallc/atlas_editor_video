/**
 * Processo principal do Electron.
 * - Janela segura (contextIsolation, sandbox, sem Node no renderer).
 * - Toda edição da interface passa por @atlas/core (executeCommand) com autor "user".
 * - Observa o arquivo do projeto: alterações feitas por Claude (MCP/CLI) aparecem na hora.
 */
import { app, BrowserWindow, dialog, ipcMain, Menu, protocol, shell } from 'electron';
import { createReadStream, existsSync, statSync, watch, type FSWatcher } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { describeEditorContext, executeCommand, ProjectStore, AtlasError, type EditorContext } from '@atlas/core';
import { EXPORT_PRESETS, PROJECT_PRESETS, type ExportSettings } from '@atlas/shared';
import { cacheKey, makeProxy, probeMedia, renderFrame, resolveExportSettings, thumbnail, waveformPeaks, runFFmpeg, ExportManager } from '@atlas/render';
import { readState, runTool, Session } from '@atlas/tools';
import { ClaudeChat } from './claude/chat';

protocol.registerSchemesAsPrivileged([
  { scheme: 'atlas-media', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
]);

let win: BrowserWindow | null = null;
const session = new Session('user');
let watcher: FSWatcher | null = null;
let pollTimer: NodeJS.Timeout | null = null;
let lastRevision = -1;
let lastBackupRevision = -1;
/** Painel de chat: Claude Code headless + servidor MCP atlas-video (dist/mcp.cjs). */
const chat = new ClaudeChat({ mcpScript: path.join(__dirname, '..', 'mcp.cjs'), emit: (e) => send('claude:event', e) });

const MIME: Record<string, string> = {
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mkv': 'video/x-matroska',
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.flac': 'audio/flac',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.bmp': 'image/bmp',
};

function send(channel: string, payload: unknown) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function pushProject(reason: 'local' | 'external') {
  const s = session.store;
  if (!s) return send('project:changed', null);
  lastRevision = s.project.revision;
  send('project:changed', { project: s.project, path: s.path, reason });
}

/** Só arquivos de mídia do projeto ou do cache do projeto podem ser servidos ao renderer. */
function isAllowedFile(file: string): boolean {
  const s = session.store;
  if (!s) return false;
  const norm = path.resolve(file).toLowerCase();
  if (norm.startsWith(s.sidecar.toLowerCase() + path.sep)) return true;
  return s.project.media.some((m) => path.resolve(m.path).toLowerCase() === norm);
}

function registerMediaProtocol() {
  protocol.handle('atlas-media', async (req) => {
    try {
      const url = new URL(req.url);
      const file = decodeURIComponent(url.pathname.slice(1));
      if (!isAllowedFile(file) || !existsSync(file)) return new Response('Not found', { status: 404 });
      const size = statSync(file).size;
      const type = MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
      const range = req.headers.get('range');
      if (range) {
        const m = /bytes=(\d*)-(\d*)/.exec(range);
        const start = m && m[1] ? parseInt(m[1], 10) : 0;
        const end = m && m[2] ? Math.min(parseInt(m[2], 10), size - 1) : size - 1;
        if (start >= size) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
        const stream = Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream;
        return new Response(stream, {
          status: 206,
          headers: { 'Content-Type': type, 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${size}`, 'Accept-Ranges': 'bytes' },
        });
      }
      return new Response(Readable.toWeb(createReadStream(file)) as ReadableStream, {
        status: 200,
        headers: { 'Content-Type': type, 'Content-Length': String(size), 'Accept-Ranges': 'bytes' },
      });
    } catch (e: any) {
      return new Response(String(e?.message ?? e), { status: 500 });
    }
  });
}

/** Observa o arquivo do projeto para refletir alterações externas (Claude via MCP/CLI). */
function watchProject() {
  watcher?.close();
  if (pollTimer) clearInterval(pollTimer);
  const s = session.store;
  if (!s) return;
  let timer: NodeJS.Timeout | null = null;
  const check = async () => {
    try {
      const rev = await s.diskRevision();
      if (rev !== lastRevision) {
        await s.refresh();
        pushProject('external');
      }
    } catch {}
  };
  try {
    watcher = watch(path.dirname(s.path), (_e, f) => {
      if (f && path.basename(s.path).toLowerCase() === String(f).toLowerCase()) {
        if (timer) clearTimeout(timer);
        timer = setTimeout(check, 60);
      }
    });
  } catch {}
  // Rede de segurança: alguns renomes atômicos no Windows não disparam eventos.
  pollTimer = setInterval(check, 700);
}

async function setProject(store: ProjectStore) {
  session.setStore(store);
  lastRevision = -1;
  watchProject();
  pushProject('local');
  win?.setTitle(`${store.project.name} — Atlas Video Editor`);
}

function wrap<T extends unknown[], R>(fn: (...a: T) => Promise<R>) {
  return async (_e: unknown, ...a: T) => {
    try {
      return { ok: true, data: await fn(...a) };
    } catch (e: any) {
      return { ok: false, error: e?.message ?? String(e), hint: e instanceof AtlasError ? e.hint : undefined };
    }
  };
}

async function requireStore() {
  if (!session.store) throw new AtlasError('Nenhum projeto aberto.');
  return session.store;
}

function registerIpc() {
  ipcMain.handle('app:info', wrap(async () => ({ version: app.getVersion(), presets: EXPORT_PRESETS, projectPresets: Object.keys(PROJECT_PRESETS), recent: readState().recent })));
  ipcMain.handle('project:get', wrap(async () => (session.store ? { project: session.store.project, path: session.store.path } : null)));
  ipcMain.handle(
    'project:new',
    wrap(async (opts: { name: string; preset?: string; width?: number; height?: number; fps?: number }) => {
      const r = await dialog.showSaveDialog(win!, {
        title: 'Criar projeto',
        defaultPath: path.join(app.getPath('documents'), `${opts.name || 'Novo projeto'}.atlasproj`),
        filters: [{ name: 'Projeto Atlas', extensions: ['atlasproj'] }],
      });
      if (r.canceled || !r.filePath) return null;
      await runTool(session, 'create_project', { name: opts.name || path.parse(r.filePath).name, path: r.filePath, preset: opts.preset, width: opts.width, height: opts.height, fps: opts.fps, overwrite: true });
      await setProject(session.store!);
      return session.store!.path;
    }),
  );
  ipcMain.handle(
    'project:openDialog',
    wrap(async () => {
      const r = await dialog.showOpenDialog(win!, { title: 'Abrir projeto', properties: ['openFile'], filters: [{ name: 'Projeto Atlas', extensions: ['atlasproj'] }] });
      if (r.canceled || !r.filePaths[0]) return null;
      await setProject(await ProjectStore.open(r.filePaths[0]));
      return session.store!.path;
    }),
  );
  ipcMain.handle(
    'project:open',
    wrap(async (file: string) => {
      await setProject(await ProjectStore.open(file));
      return session.store!.path;
    }),
  );
  ipcMain.handle(
    'cmd',
    wrap(async (name: string, args: unknown) => {
      const store = await requireStore();
      const r = await executeCommand(store, name, args, { author: 'user', probe: probeMedia });
      pushProject('local');
      return r.result;
    }),
  );
  ipcMain.handle(
    'tool',
    wrap(async (name: string, args: unknown) => {
      const r = await runTool(session, name, args);
      if (session.store && session.store.project.revision !== lastRevision) pushProject('local');
      return r;
    }),
  );
  ipcMain.handle(
    'history:undo',
    wrap(async () => {
      const r = await (await requireStore()).undo('user');
      pushProject('local');
      return r.undone;
    }),
  );
  ipcMain.handle(
    'history:redo',
    wrap(async () => {
      const r = await (await requireStore()).redo('user');
      pushProject('local');
      return r.redone;
    }),
  );
  ipcMain.handle('history:list', wrap(async () => (await requireStore()).history()));
  ipcMain.handle(
    'project:save',
    wrap(async () => {
      const s = await requireStore();
      const f = await s.backup('ctrl-s');
      lastBackupRevision = s.project.revision;
      return f;
    }),
  );
  ipcMain.handle(
    'media:importDialog',
    wrap(async (folder?: string) => {
      const r = await dialog.showOpenDialog(win!, {
        title: 'Importar mídias',
        properties: ['openFile', 'multiSelections'],
        filters: [
          { name: 'Mídias', extensions: ['mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v', 'mts', 'wmv', 'mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg', 'opus', 'png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'] },
          { name: 'Todos', extensions: ['*'] },
        ],
      });
      if (r.canceled || !r.filePaths.length) return null;
      const store = await requireStore();
      const res = await executeCommand(store, 'import_media', { paths: r.filePaths, folder }, { author: 'user', probe: probeMedia });
      pushProject('local');
      return res.result;
    }),
  );
  ipcMain.handle(
    'media:importPaths',
    wrap(async (paths: string[], folder?: string) => {
      const store = await requireStore();
      const res = await executeCommand(store, 'import_media', { paths, folder }, { author: 'user', probe: probeMedia });
      pushProject('local');
      return res.result;
    }),
  );
  ipcMain.handle(
    'media:relinkDialog',
    wrap(async (mediaId: string) => {
      const r = await dialog.showOpenDialog(win!, { title: 'Localizar mídia', properties: ['openFile'] });
      if (r.canceled || !r.filePaths[0]) return null;
      const store = await requireStore();
      const res = await executeCommand(store, 'relink_media', { mediaId, path: r.filePaths[0] }, { author: 'user', probe: probeMedia });
      pushProject('local');
      return res.result;
    }),
  );
  const cacheDir = async () => path.join((await requireStore()).sidecar, 'cache');
  const mediaById = async (id: string) => {
    const s = await requireStore();
    const m = s.project.media.find((x) => x.id === id);
    if (!m) throw new AtlasError('Mídia não encontrada');
    if (!existsSync(m.path)) throw new AtlasError('Arquivo ausente');
    return m;
  };
  const inflight = new Map<string, Promise<unknown>>();
  const once = <T>(key: string, fn: () => Promise<T>): Promise<T> => {
    if (!inflight.has(key)) inflight.set(key, fn().finally(() => inflight.delete(key)));
    return inflight.get(key) as Promise<T>;
  };
  ipcMain.handle(
    'media:poster',
    wrap(async (id: string) => {
      const m = await mediaById(id);
      if (m.kind === 'audio') return null;
      if (m.kind === 'image') return m.path;
      const out = path.join(await cacheDir(), `poster_${cacheKey(m.path)}.jpg`);
      if (!existsSync(out)) await once(out, () => thumbnail(m.path, out, { width: 240, time: Math.min(1, m.durationSec / 3) }));
      return out;
    }),
  );
  ipcMain.handle(
    'media:filmstrip',
    wrap(async (id: string) => {
      const m = await mediaById(id);
      if (m.kind !== 'video') return null;
      const count = Math.max(2, Math.min(80, Math.ceil(m.durationSec / 1.5)));
      const interval = m.durationSec / count;
      const h = 54;
      const w = Math.max(2, Math.round(((m.width ?? 16) / (m.height ?? 9)) * h / 2) * 2);
      const out = path.join(await cacheDir(), `strip_${cacheKey(m.path, String(count))}.jpg`);
      if (!existsSync(out))
        await once(out, () =>
          runFFmpeg(['-y', '-i', m.path, '-vf', `fps=1/${interval},scale=${w}:${h},tile=${count}x1`, '-frames:v', '1', '-q:v', '5', '-update', '1', out]),
        );
      return { path: out, count, interval, frameWidth: w, frameHeight: h };
    }),
  );
  ipcMain.handle(
    'media:waveform',
    wrap(async (id: string) => {
      const m = await mediaById(id);
      if (!m.hasAudio) return null;
      const dir = await cacheDir();
      return once(`wave_${m.id}`, () => waveformPeaks(m.path, { peaksPerSecond: 40, cacheDir: dir }));
    }),
  );
  ipcMain.handle(
    'media:proxy',
    wrap(async (id: string) => {
      const m = await mediaById(id);
      const out = path.join(await cacheDir(), `proxy_${cacheKey(m.path)}.mp4`);
      if (!existsSync(out)) await once(out, () => makeProxy(m.path, out));
      return out;
    }),
  );
  ipcMain.handle(
    'render:frame',
    wrap(async (frame: number) => {
      const s = await requireStore();
      const out = path.join(s.sidecar, 'frames', `gui_frame.png`);
      await renderFrame(s.project, s.path, frame, out, 960);
      return out;
    }),
  );
  ipcMain.handle(
    'export:chooseOutput',
    wrap(async (defaultName: string) => {
      const s = await requireStore();
      const r = await dialog.showSaveDialog(win!, {
        title: 'Exportar vídeo',
        defaultPath: path.join(path.dirname(s.path), 'exports', defaultName),
        filters: [{ name: 'MP4', extensions: ['mp4'] }],
      });
      return r.canceled ? null : r.filePath;
    }),
  );
  ipcMain.handle(
    'export:start',
    wrap(async (partial: Partial<ExportSettings> & { output: string; presetId?: string }) => {
      const s = await requireStore();
      const p = await s.refresh();
      const settings = resolveExportSettings(p, partial);
      const { job, done } = session.exports.start(s.path, p, settings);
      done.catch(() => {});
      return job;
    }),
  );
  ipcMain.handle('export:cancel', wrap(async (id: string) => session.exports.cancel(id)));
  ipcMain.handle('export:history', wrap(async () => ExportManager.history((await requireStore()).path)));
  ipcMain.handle('shell:showItem', wrap(async (p: string) => shell.showItemInFolder(p)));
  ipcMain.handle('shell:openPath', wrap(async (p: string) => shell.openPath(p)));
  ipcMain.handle('claude:status', wrap(async () => chat.status()));
  ipcMain.handle(
    'claude:send',
    wrap(async (text: string, ctx: EditorContext = {}, model?: string | null) => {
      const s = await requireStore();
      if (!text || !text.trim()) throw new AtlasError('Mensagem vazia.');
      const p = await s.refresh();
      const context = describeEditorContext(p, ctx);
      chat.send({ text: text.trim(), projectPath: s.path, context, model });
      return { context };
    }),
  );
  ipcMain.handle('claude:cancel', wrap(async () => chat.cancel()));
  ipcMain.handle('claude:reset', wrap(async () => chat.reset()));
  session.exports.onUpdate((job) => send('export:update', job));
}

function buildMenu() {
  const menuSend = (action: string) => () => send('menu', action);
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: 'Arquivo',
      submenu: [
        { label: 'Novo projeto…', click: menuSend('new') },
        { label: 'Abrir projeto…', click: menuSend('open') },
        { type: 'separator' },
        { label: 'Importar mídias…', click: menuSend('import') },
        { label: 'Salvar ponto de restauração', click: menuSend('save') },
        { label: 'Exportar vídeo…', click: menuSend('export') },
        { type: 'separator' },
        { role: 'quit', label: 'Sair' },
      ],
    },
    {
      label: 'Editar',
      submenu: [
        { role: 'cut', label: 'Recortar' },
        { role: 'copy', label: 'Copiar' },
        { role: 'paste', label: 'Colar' },
        { role: 'selectAll', label: 'Selecionar tudo' },
      ],
    },
    {
      label: 'Exibir',
      submenu: [{ label: 'Painel do Claude', click: menuSend('chat') }, { type: 'separator' }, { role: 'reload', label: 'Recarregar' }, { role: 'toggleDevTools', label: 'Ferramentas de desenvolvedor' }, { type: 'separator' }, { role: 'togglefullscreen', label: 'Tela cheia' }],
    },
    {
      label: 'Ajuda',
      submenu: [
        { label: 'Atalhos de teclado', click: menuSend('shortcuts') },
        { label: 'Pasta do projeto', click: () => session.store && shell.showItemInFolder(session.store.path) },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function createWindow() {
  win = new BrowserWindow({
    width: 1600,
    height: 950,
    minWidth: 1100,
    minHeight: 680,
    backgroundColor: '#15171c',
    title: 'Atlas Video Editor',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });
  win.once('ready-to-show', () => win?.show());
  // Links externos abrem no navegador, nunca dentro do app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file:') && !url.startsWith(process.env.ATLAS_DEV_URL ?? '\0')) e.preventDefault();
  });
  if (process.env.ATLAS_DEV_URL) await win.loadURL(process.env.ATLAS_DEV_URL);
  else await win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
}

const argProject = process.argv.find((a) => a.toLowerCase().endsWith('.atlasproj'));

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (_e, argv) => {
    const p = argv.find((a) => a.toLowerCase().endsWith('.atlasproj'));
    if (p) ProjectStore.open(p).then(setProject).catch(() => {});
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
  app.whenReady().then(async () => {
    registerMediaProtocol();
    registerIpc();
    buildMenu();
    await createWindow();
    const initial = argProject ?? process.env.ATLAS_PROJECT ?? readState().currentProject;
    if (initial && existsSync(initial)) {
      try {
        await setProject(await ProjectStore.open(initial));
      } catch {}
    }
    // Backup automático a cada 5 minutos quando houver alterações.
    setInterval(async () => {
      const s = session.store;
      if (s && s.project.revision !== lastBackupRevision) {
        lastBackupRevision = s.project.revision;
        await s.backup('auto').catch(() => {});
      }
    }, 5 * 60 * 1000);
  });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => chat.dispose());
}
