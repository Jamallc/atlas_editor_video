/** Estado da interface (seleção, playhead, zoom, ferramenta...). O projeto vem sempre do processo principal. */
import { useSyncExternalStore, useRef } from 'react';
import type { Clip, Project } from '@atlas/shared';
import { api } from './api';

export type Tool = 'select' | 'razor' | 'hand' | 'text' | 'zoom' | 'marker' | 'stretch';

export interface Toast {
  id: number;
  kind: 'info' | 'error' | 'success';
  text: string;
}

export interface UIState {
  project: Project | null;
  path: string | null;
  selection: string[];
  selectedMarker: string | null;
  playhead: number;
  playing: boolean;
  pxPerSec: number;
  tool: Tool;
  clipboard: Clip[];
  toasts: Toast[];
  exportOpen: boolean;
  shortcutsOpen: boolean;
  welcome: boolean;
  volume: number;
  previewScale: 'fit' | number;
  externalFlash: { author: string; action: string; at: number } | null;
  mediaFilter: { kind: 'all' | 'video' | 'audio' | 'image'; search: string; folder: string | null };
  /** Intervalo marcado na timeline (frames; I/O, Shift+arrastar na régua). */
  inPoint: number | null;
  outPoint: number | null;
  /** Painel de chat do Claude aberto. */
  chatOpen: boolean;
}

let state: UIState = {
  project: null,
  path: null,
  selection: [],
  selectedMarker: null,
  playhead: 0,
  playing: false,
  pxPerSec: 60,
  tool: 'select',
  clipboard: [],
  toasts: [],
  exportOpen: false,
  shortcutsOpen: false,
  welcome: false,
  volume: 0.9,
  previewScale: 'fit',
  externalFlash: null,
  mediaFilter: { kind: 'all', search: '', folder: null },
  inPoint: null,
  outPoint: null,
  chatOpen: localStorage.getItem('atlas.chatOpen') === '1',
};
const listeners = new Set<() => void>();

export const store = {
  get: () => state,
  set(patch: Partial<UIState> | ((s: UIState) => Partial<UIState>)) {
    const p = typeof patch === 'function' ? patch(state) : patch;
    state = { ...state, ...p };
    for (const l of listeners) l();
  },
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  },
};

function shallowEqual(a: any, b: any) {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => Object.is(a[k], b[k]));
}

/** Hook com seletor: re-renderiza apenas quando a fatia selecionada muda. */
export function useStore<T>(selector: (s: UIState) => T): T {
  const cache = useRef<{ v: T } | null>(null);
  return useSyncExternalStore(store.subscribe, () => {
    const v = selector(state);
    if (cache.current && shallowEqual(cache.current.v, v)) return cache.current.v;
    cache.current = { v };
    return v;
  });
}

let toastId = 0;
export function toast(text: string, kind: Toast['kind'] = 'info', ms = 3500) {
  const id = ++toastId;
  store.set((s) => ({ toasts: [...s.toasts, { id, kind, text }] }));
  setTimeout(() => store.set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), ms);
}

/** Executa um comando do core (autor "user") e mostra erros como toast. */
export async function run<T = any>(name: string, args: unknown): Promise<T | undefined> {
  try {
    return await api.cmd<T>(name, args);
  } catch (e: any) {
    toast(`${e.message}${e.hint ? ` — ${e.hint}` : ''}`, 'error', 6000);
    return undefined;
  }
}

export async function safe<T>(fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn();
  } catch (e: any) {
    toast(e.message ?? String(e), 'error', 6000);
    return undefined;
  }
}

export function fps() {
  return state.project?.settings.fps ?? 30;
}
