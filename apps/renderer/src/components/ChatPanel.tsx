/**
 * Painel de chat do Claude: o usuário escreve pedidos e o Claude edita o projeto aberto
 * (pelas mesmas ferramentas do MCP). Os clipes selecionados e o intervalo marcado (In/Out)
 * podem ir junto como contexto, para limitar a edição a esse trecho.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { clipEnd } from '@atlas/shared';
import { api, type ClaudeEvent, type ClaudeStatus, type EditorContextInput } from '../api';
import { store, toast, useStore } from '../store';
import { cls, tc } from '../util';
import { Icon } from './Icon';

interface ToolCall {
  id: string;
  name: string;
  input: unknown;
  ok?: boolean;
  summary?: string;
}

export interface ChatMessage {
  id: number;
  role: 'user' | 'assistant' | 'error';
  text: string;
  scope?: string[];
  context?: string | null;
  tools: ToolCall[];
  done?: boolean;
  costUsd?: number;
}

interface ChatState {
  messages: ChatMessage[];
  busy: boolean;
  phase: 'idle' | 'starting' | 'busy' | 'stopped';
  status: ClaudeStatus | null;
}

let chat: ChatState = { messages: [], busy: false, phase: 'idle', status: null };
const listeners = new Set<() => void>();
let seq = 0;

function setChat(patch: Partial<ChatState> | ((s: ChatState) => Partial<ChatState>)) {
  chat = { ...chat, ...(typeof patch === 'function' ? patch(chat) : patch) };
  for (const l of listeners) l();
}

function useChat(): ChatState {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => chat,
  );
}

/** Foca a caixa de texto só quando o usuário abre o painel (não ao restaurar na inicialização). */
let focusOnOpen = false;

export function toggleChat(open?: boolean) {
  const next = open ?? !store.get().chatOpen;
  focusOnOpen = next;
  localStorage.setItem('atlas.chatOpen', next ? '1' : '0');
  store.set({ chatOpen: next });
}

/** Atualiza a última mensagem do assistente (criando-a se preciso). */
function withAssistant(fn: (m: ChatMessage) => ChatMessage) {
  setChat((s) => {
    const msgs = [...s.messages];
    let last = msgs[msgs.length - 1];
    if (!last || last.role !== 'assistant' || last.done) {
      last = { id: ++seq, role: 'assistant', text: '', tools: [] };
      msgs.push(last);
    }
    msgs[msgs.length - 1] = fn(last);
    return { messages: msgs };
  });
}

function onEvent(e: ClaudeEvent) {
  switch (e.type) {
    case 'text':
      return withAssistant((m) => ({ ...m, text: m.text + e.text }));
    case 'tool':
      return withAssistant((m) => ({ ...m, tools: [...m.tools, { id: e.id, name: e.name, input: e.input }] }));
    case 'tool_result':
      return withAssistant((m) => ({ ...m, tools: m.tools.map((t) => (t.id === e.id ? { ...t, ok: e.ok, summary: e.summary } : t)) }));
    case 'done': {
      setChat((s) => {
        const msgs = [...s.messages];
        const last = msgs[msgs.length - 1];
        if (last && last.role === 'assistant' && !last.done) msgs[msgs.length - 1] = { ...last, done: true, costUsd: e.costUsd };
        if (!e.ok && e.error) msgs.push({ id: ++seq, role: 'error', text: e.error, tools: [] });
        return { messages: msgs, busy: false };
      });
      return;
    }
    case 'status':
      if (e.state === 'busy') return setChat({ busy: true, phase: 'busy' });
      if (e.state === 'starting') return setChat({ phase: 'starting' });
      if (e.state === 'idle') return setChat({ busy: false, phase: 'idle' });
      if (e.state === 'stopped') return setChat({ busy: false, phase: 'stopped' });
      return;
    case 'error':
      return setChat((s) => ({ messages: [...s.messages, { id: ++seq, role: 'error', text: e.message, tools: [] }] }));
  }
}

let subscribed = false;
function ensureSubscribed() {
  if (subscribed || !window.atlas?.onClaudeEvent) return;
  subscribed = true;
  api.onClaudeEvent(onEvent);
}

const TOOL_LABELS: Record<string, string> = {
  get_timeline: 'Lendo a timeline',
  get_project: 'Lendo o projeto',
  get_clip: 'Lendo clipe',
  list_media: 'Listando mídias',
  inspect_media: 'Analisando mídia',
  get_preview_frame: 'Conferindo o frame',
  generate_contact_sheet: 'Gerando contact sheet',
  get_project_screenshot: 'Capturando a timeline',
  detect_silence: 'Detectando silêncios',
  detect_scenes: 'Detectando cenas',
};

function toolLabel(t: ToolCall): string {
  return TOOL_LABELS[t.name] ?? t.name.replace(/_/g, ' ');
}

/** Resumo legível do que será enviado como contexto. */
function scopeChips(s: ReturnType<typeof store.get>): string[] {
  const p = s.project;
  if (!p) return [];
  const fps = p.settings.fps;
  const chips: string[] = [];
  if (s.inPoint !== null || s.outPoint !== null) {
    const a = s.inPoint ?? 0;
    const b = s.outPoint ?? Math.max(0, ...p.clips.map(clipEnd));
    if (b > a) chips.push(`Intervalo ${tc(a, fps)} → ${tc(b, fps)}`);
  }
  const sel = p.clips.filter((c) => s.selection.includes(c.id));
  if (sel.length === 1) chips.push(`Clipe: ${sel[0].kind === 'text' ? `"${sel[0].text.content.slice(0, 24)}"` : sel[0].name}`);
  else if (sel.length > 1) chips.push(`${sel.length} clipes selecionados`);
  const mk = s.selectedMarker ? p.markers.find((m) => m.id === s.selectedMarker) : null;
  if (mk) chips.push(`Marcador: ${mk.name}`);
  return chips;
}

const SUGGESTIONS = [
  'Corte os silêncios do vídeo principal',
  'Adicione um título no início com fade',
  'Aplique um zoom lento no trecho marcado',
  'Deixe a música em 15% e com fade out no final',
];

const MODELS: [string, string][] = [
  ['', 'Modelo padrão'],
  ['sonnet', 'Sonnet'],
  ['opus', 'Opus'],
  ['haiku', 'Haiku (rápido)'],
];

export function ChatPanel() {
  ensureSubscribed();
  const c = useChat();
  const chips = useStore((s) => scopeChips(s));
  const hasProject = useStore((s) => !!s.project);
  const [text, setText] = useState('');
  const [useScope, setUseScope] = useState(true);
  const [model, setModel] = useState(() => localStorage.getItem('atlas.chatModel') ?? '');
  const [openCtx, setOpenCtx] = useState<number | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    api.claudeStatus().then((st) => setChat({ status: st })).catch(() => {});
    if (focusOnOpen) inputRef.current?.focus();
    focusOnOpen = false;
  }, []);
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [c.messages]);

  const send = async (raw?: string) => {
    const body = (raw ?? text).trim();
    if (!body || c.busy || !hasProject) return;
    const s = store.get();
    const ctx: EditorContextInput = useScope
      ? { clipIds: s.selection, inPoint: s.inPoint, outPoint: s.outPoint, playhead: s.playhead, markerId: s.selectedMarker }
      : { playhead: s.playhead };
    const id = ++seq;
    setChat((st) => ({ messages: [...st.messages, { id, role: 'user', text: body, scope: useScope ? chips : [], tools: [] }], busy: true }));
    setText('');
    try {
      const r = await api.claudeSend(body, ctx, model || null);
      setChat((st) => ({ messages: st.messages.map((m) => (m.id === id ? { ...m, context: r.context } : m)) }));
    } catch (e: any) {
      setChat((st) => ({ busy: false, messages: [...st.messages, { id: ++seq, role: 'error', text: e.message ?? String(e), tools: [] }] }));
    }
  };

  const unavailable = c.status && !c.status.available;

  return (
    <section className="panel chat" data-testid="chat-panel">
      <div className="panel-head">
        <span className="row gap4">
          <Icon name="sparkle" size={14} /> Claude
          {c.phase === 'starting' && <span className="muted">iniciando…</span>}
          {c.busy && c.phase !== 'starting' && <span className="muted">trabalhando…</span>}
        </span>
        <span className="row gap4">
          <select
            className="chat-model"
            value={model}
            title="Modelo usado nos próximos pedidos"
            onChange={(e) => {
              setModel(e.target.value);
              localStorage.setItem('atlas.chatModel', e.target.value);
            }}
          >
            {MODELS.map(([v, l]) => (
              <option key={v} value={v}>{l}</option>
            ))}
          </select>
          <button
            className="icon-btn"
            title="Nova conversa"
            disabled={c.busy}
            onClick={async () => {
              await api.claudeReset().catch(() => {});
              setChat({ messages: [], busy: false, phase: 'idle' });
            }}
          >
            <Icon name="plus" />
          </button>
          <button className="icon-btn" title="Fechar (Ctrl+L)" onClick={() => toggleChat(false)}>
            <Icon name="close" />
          </button>
        </span>
      </div>

      <div className="chat-list" ref={listRef}>
        {unavailable && (
          <div className="chat-msg error">
            Não encontrei o Claude Code neste computador. Instale o Claude Code (ou o app Claude Desktop), faça login uma vez e reabra este painel.
            Você também pode apontar o executável com a variável de ambiente <code>ATLAS_CLAUDE</code>.
          </div>
        )}
        {!c.messages.length && !unavailable && (
          <div className="chat-empty">
            <p>Peça edições em linguagem natural. O Claude altera o projeto aberto e você vê o resultado na hora (Ctrl+Z desfaz).</p>
            <p className="muted">Para limitar o pedido a um trecho, selecione clipes ou marque um intervalo: <kbd>I</kbd>/<kbd>O</kbd>, <kbd>X</kbd> ou Shift + arrastar na régua.</p>
            <div className="chat-suggestions">
              {SUGGESTIONS.map((s) => (
                <button key={s} className="btn ghost" onClick={() => setText(s)}>{s}</button>
              ))}
            </div>
          </div>
        )}
        {c.messages.map((m) => (
          <div key={m.id} className={cls('chat-msg', m.role)} data-role={m.role}>
            {m.role === 'user' && !!m.scope?.length && (
              <div className="chat-scope">
                {m.scope.map((x) => (
                  <span key={x} className="chip">{x}</span>
                ))}
                {m.context && (
                  <button className="link" onClick={() => setOpenCtx(openCtx === m.id ? null : m.id)}>
                    {openCtx === m.id ? 'ocultar contexto' : 'ver contexto'}
                  </button>
                )}
              </div>
            )}
            {openCtx === m.id && m.context && <pre className="chat-ctx">{m.context}</pre>}
            {!!m.tools.length && (
              <ul className="chat-tools">
                {m.tools.map((t) => (
                  <li key={t.id} className={cls(t.ok === false && 'fail', t.ok === undefined && 'running')} title={t.summary ?? JSON.stringify(t.input)}>
                    <span className="dot" />
                    {toolLabel(t)}
                    {t.ok === false && t.summary ? <span className="muted"> — {t.summary}</span> : null}
                  </li>
                ))}
              </ul>
            )}
            {m.text && <div className="chat-text">{m.text}</div>}
            {m.role === 'assistant' && !m.done && c.busy && !m.text && !m.tools.length && <div className="muted">pensando…</div>}
          </div>
        ))}
        {c.busy && c.messages[c.messages.length - 1]?.role === 'user' && <div className="chat-msg assistant"><span className="muted">{c.phase === 'starting' ? 'Iniciando o Claude…' : 'pensando…'}</span></div>}
      </div>

      <div className="chat-compose">
        {!!chips.length && (
          <label className="chat-scope-bar" title="Envia a seleção/intervalo como contexto, para o Claude editar só esse trecho">
            <input type="checkbox" checked={useScope} onChange={(e) => setUseScope(e.target.checked)} />
            <span>Limitar a:</span>
            {chips.map((x) => (
              <span key={x} className={cls('chip', !useScope && 'off')}>{x}</span>
            ))}
          </label>
        )}
        <textarea
          ref={inputRef}
          value={text}
          placeholder={hasProject ? 'Peça uma edição… (Enter envia, Shift+Enter quebra linha)' : 'Abra um projeto primeiro'}
          disabled={!hasProject || !!unavailable}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
        />
        <div className="row gap4 chat-actions">
          {c.busy ? (
            <button
              className="btn"
              onClick={() =>
                api.claudeCancel().catch((e) => toast(e.message, 'error'))
              }
            >
              Parar
            </button>
          ) : (
            <button className="btn accent" disabled={!text.trim() || !hasProject || !!unavailable} onClick={() => send()}>
              Enviar
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
