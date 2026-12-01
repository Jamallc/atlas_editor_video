import { useEffect } from 'react';
import { clipEnd } from '@atlas/shared';
import { api } from './api';
import { run, safe, store, toast, useStore } from './store';
import { f, isTyping, timelineEnd } from './util';
import { MediaPanel } from './components/MediaPanel';
import { Monitor } from './components/Monitor';
import { Properties } from './components/Properties';
import { Timeline } from './components/Timeline';
import { ExportDialog } from './components/ExportDialog';
import { ChatPanel, toggleChat } from './components/ChatPanel';
import { doRedo, doSave, doUndo, ShortcutsDialog, Toasts, TOOL_KEYS, Toolbar, TopBar, Welcome } from './components/Chrome';

function applyProject(payload: Parameters<Parameters<typeof api.onProjectChanged>[0]>[0]) {
  if (!payload) return store.set({ project: null, path: null });
  const s = store.get();
  const ids = new Set(payload.project.clips.map((c) => c.id));
  const external = payload.reason === 'external' && s.project && payload.project.revision !== s.project.revision;
  const switched = s.path !== payload.path;
  store.set({
    project: payload.project,
    path: payload.path,
    selection: switched ? [] : s.selection.filter((id) => ids.has(id)),
    selectedMarker: switched ? null : s.selectedMarker,
    inPoint: switched ? null : s.inPoint,
    outPoint: switched ? null : s.outPoint,
    playhead: switched ? 0 : Math.min(s.playhead, Math.max(0, timelineEnd(payload.project))),
    welcome: switched || payload.reason === 'local' ? false : s.welcome,
    externalFlash: external ? { author: payload.project.lastAuthor, action: payload.project.lastAction, at: Date.now() } : s.externalFlash,
  });
  if (external && payload.project.lastAuthor !== 'user') toast(`${payload.project.lastAuthor === 'claude' ? 'Claude' : payload.project.lastAuthor}: ${payload.project.lastAction}`, 'info', 3000);
}

function useShortcuts() {
  useEffect(() => {
    const onKey = async (e: KeyboardEvent) => {
      if (isTyping(e)) return;
      const s = store.get();
      const p = s.project;
      if (!p || s.welcome) return;
      const fps = p.settings.fps;
      const ctrl = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      const end = timelineEnd(p);
      const go = (fr: number) => store.set({ playhead: Math.max(0, Math.min(Math.max(0, end), fr)), playing: false });
      if (ctrl && k === 'z' && !e.shiftKey) return e.preventDefault(), doUndo();
      if ((ctrl && k === 'z' && e.shiftKey) || (ctrl && k === 'y')) return e.preventDefault(), doRedo();
      if (ctrl && k === 's') return e.preventDefault(), doSave();
      if (ctrl && k === 'i') return e.preventDefault(), safe(() => api.importDialog());
      if (ctrl && k === 'e') return e.preventDefault(), store.set({ exportOpen: true });
      if (ctrl && k === 'l') return e.preventDefault(), toggleChat();
      if (ctrl && e.shiftKey && k === 'x') return e.preventDefault(), store.set({ inPoint: null, outPoint: null });
      if (ctrl && k === 'a') return e.preventDefault(), store.set({ selection: p.clips.map((c) => c.id) });
      if (ctrl && k === 'c') {
        const clips = p.clips.filter((c) => s.selection.includes(c.id));
        if (clips.length) {
          store.set({ clipboard: structuredClone(clips) });
          toast(`${clips.length} clipe(s) copiado(s)`);
        }
        return;
      }
      if (ctrl && k === 'v') {
        if (!s.clipboard.length) return;
        e.preventDefault();
        const r = await run<{ inserted: string[] }>('insert_clips', { clips: s.clipboard, at: f(s.playhead) });
        if (r) store.set({ selection: r.inserted });
        return;
      }
      if (ctrl && k === 'd') {
        e.preventDefault();
        for (const id of s.selection) await run('duplicate_clip', { clipId: id });
        return;
      }
      if (ctrl) return;
      switch (e.key) {
        case ' ':
          e.preventDefault();
          return store.set({ playing: !s.playing });
        case 'ArrowLeft':
          e.preventDefault();
          return go(s.playhead - (e.shiftKey ? fps : 1));
        case 'ArrowRight':
          e.preventDefault();
          return go(s.playhead + (e.shiftKey ? fps : 1));
        case 'ArrowUp':
        case 'ArrowDown': {
          e.preventDefault();
          const pts = [...new Set([0, end, ...p.clips.flatMap((c) => [c.start, clipEnd(c)])])].sort((a, b) => a - b);
          return go(e.key === 'ArrowUp' ? ([...pts].reverse().find((x) => x < s.playhead) ?? 0) : (pts.find((x) => x > s.playhead) ?? end));
        }
        case 'Home':
          return go(0);
        case 'End':
          return go(end);
        case 'Delete':
        case 'Backspace':
          if (s.selection.length) {
            e.preventDefault();
            await run('remove_clip', { clipIds: s.selection, ripple: e.shiftKey });
            store.set({ selection: [] });
          } else if (s.selectedMarker) {
            await run('remove_marker', { markerId: s.selectedMarker });
            store.set({ selectedMarker: null });
          }
          return;
        case 'i':
        case 'I':
          return store.set({ inPoint: s.playhead, outPoint: s.outPoint !== null && s.outPoint <= s.playhead ? null : s.outPoint });
        case 'o':
        case 'O':
          return store.set({ outPoint: s.playhead, inPoint: s.inPoint !== null && s.inPoint >= s.playhead ? null : s.inPoint });
        case 'x':
        case 'X': {
          if (e.altKey) return store.set({ inPoint: null, outPoint: null });
          // Marca o intervalo dos clipes selecionados (ou do clipe sob o playhead).
          const sel = p.clips.filter((c) => s.selection.includes(c.id));
          const pool = sel.length ? sel : p.clips.filter((c) => c.start <= s.playhead && clipEnd(c) > s.playhead);
          if (!pool.length) return toast('Selecione um clipe (ou posicione o playhead sobre um) para marcar o intervalo.');
          return store.set({ inPoint: Math.min(...pool.map((c) => c.start)), outPoint: Math.max(...pool.map(clipEnd)) });
        }
        case 'Escape':
          return store.set({ selection: [], selectedMarker: null, exportOpen: false, shortcutsOpen: false });
        case '+':
        case '=':
          return store.set({ pxPerSec: Math.min(800, s.pxPerSec * 1.4) });
        case '-':
        case '_':
          return store.set({ pxPerSec: Math.max(2, s.pxPerSec / 1.4) });
      }
      if (k === 's') {
        const at = s.playhead;
        const targets = s.selection.length ? p.clips.filter((c) => s.selection.includes(c.id) && c.start < at && clipEnd(c) > at) : [];
        if (s.selection.length && !targets.length) return toast('O playhead não está sobre o clipe selecionado.');
        if (targets.length) for (const c of targets) await run('split_clip', { clipId: c.id, at: f(at) });
        else await run('split_clip', { at: f(at) });
        return;
      }
      if (k === 'm' && e.shiftKey) return run('add_marker', { time: f(s.playhead) });
      const tool = TOOL_KEYS[k];
      if (tool) store.set({ tool });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

export function App() {
  const hasProject = useStore((s) => !!s.project);
  const welcome = useStore((s) => s.welcome);
  const chatOpen = useStore((s) => s.chatOpen);
  useShortcuts();
  useEffect(() => {
    api.getProject().then((p) => p && applyProject({ ...p, reason: 'local' })).catch(() => {});
    const off1 = api.onProjectChanged(applyProject);
    const off2 = api.onMenu((a) => {
      if (a === 'new' || a === 'open') store.set({ welcome: true });
      if (a === 'open') safe(() => api.openProjectDialog());
      if (a === 'import') safe(() => api.importDialog());
      if (a === 'save') doSave();
      if (a === 'export') store.set({ exportOpen: true });
      if (a === 'shortcuts') store.set({ shortcutsOpen: true });
      if (a === 'chat') toggleChat();
    });
    return () => {
      off1();
      off2();
    };
  }, []);

  return (
    <div className="app">
      <TopBar />
      {!hasProject || welcome ? (
        <Welcome />
      ) : (
        <main className={chatOpen ? 'workspace with-chat' : 'workspace'}>
          <MediaPanel />
          <Monitor />
          <Properties />
          <div className="bottom">
            <Toolbar />
            <Timeline />
          </div>
          {chatOpen && <ChatPanel />}
        </main>
      )}
      <ExportDialog />
      <ShortcutsDialog />
      <Toasts />
    </div>
  );
}
