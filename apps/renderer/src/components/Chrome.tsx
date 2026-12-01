/** Barra superior, barra de ferramentas, boas-vindas, toasts e atalhos. */
import { useEffect, useState } from 'react';
import { api } from '../api';
import { safe, store, toast, useStore, type Tool } from '../store';
import { cls } from '../util';
import { Icon } from './Icon';
import { toggleChat } from './ChatPanel';

export async function doUndo() {
  const r = await safe(() => api.undo());
  toast(r ? `Desfeito: ${r}` : 'Nada para desfazer');
}
export async function doRedo() {
  const r = await safe(() => api.redo());
  toast(r ? `Refeito: ${r}` : 'Nada para refazer');
}
export async function doSave() {
  const r = await safe(() => api.saveProject());
  if (r) toast('Projeto salvo (ponto de restauração criado). As alterações já são gravadas automaticamente.', 'success');
}

export function TopBar() {
  const project = useStore((s) => s.project);
  const path = useStore((s) => s.path);
  const flash = useStore((s) => s.externalFlash);
  const chatOpen = useStore((s) => s.chatOpen);
  const [, force] = useState(0);
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => force((x) => x + 1), 6000);
    return () => clearTimeout(t);
  }, [flash]);
  const recent = flash && Date.now() - flash.at < 6000;
  return (
    <header className="topbar">
      <div className="brand">
        <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden>
          <path d="M12 2L2 21h5l5-10 5 10h5z" fill="var(--accent)" />
          <circle cx="12" cy="17.5" r="2.2" fill="var(--warm)" />
        </svg>
        <span>Atlas</span>
      </div>
      <div className="row gap4">
        <button className="btn ghost" onClick={() => store.set({ welcome: true })} title="Projetos">Projetos</button>
        <button className="btn ghost" onClick={() => safe(() => api.importDialog())} disabled={!project}>
          <Icon name="import" size={14} /> Importar
        </button>
        <button className="icon-btn" onClick={doUndo} disabled={!project} title="Desfazer (Ctrl+Z)"><Icon name="undo" /></button>
        <button className="icon-btn" onClick={doRedo} disabled={!project} title="Refazer (Ctrl+Shift+Z)"><Icon name="redo" /></button>
        <button className="icon-btn" onClick={doSave} disabled={!project} title="Salvar ponto de restauração (Ctrl+S)"><Icon name="save" /></button>
      </div>
      <div className="project-title" title={path ?? ''}>
        {project ? project.name : 'Nenhum projeto'}
        {project && (
          <span className={cls('rev', recent && flash?.author === 'claude' && 'claude')}>
            {recent && flash ? `${flash.author === 'claude' ? 'Claude' : flash.author === 'cli' ? 'CLI' : flash.author}: ${flash.action}` : `rev ${project.revision} · salvo`}
          </span>
        )}
      </div>
      <div className="row gap4">
        <button className={cls('btn ghost claude-toggle', chatOpen && 'on')} disabled={!project} onClick={() => toggleChat()} title="Pedir edições ao Claude (Ctrl+L)">
          <Icon name="sparkle" size={14} /> Claude
        </button>
        <button className="icon-btn" title="Atalhos de teclado" onClick={() => store.set({ shortcutsOpen: true })}><Icon name="keyboard" /></button>
        <button className="btn accent" disabled={!project} onClick={() => store.set({ exportOpen: true })}>
          <Icon name="export" size={14} /> Exportar
        </button>
      </div>
    </header>
  );
}

const TOOLS: { id: Tool; icon: string; label: string; key: string }[] = [
  { id: 'select', icon: 'select', label: 'Seleção', key: 'V' },
  { id: 'razor', icon: 'razor', label: 'Corte (razor) — Shift+clique corta todas as faixas', key: 'C' },
  { id: 'hand', icon: 'hand', label: 'Mover a visualização (mão)', key: 'H' },
  { id: 'text', icon: 'text', label: 'Texto — clique numa faixa de vídeo', key: 'T' },
  { id: 'zoom', icon: 'zoom', label: 'Zoom — clique aproxima, Alt+clique afasta', key: 'Z' },
  { id: 'marker', icon: 'marker', label: 'Marcador', key: 'M' },
  { id: 'stretch', icon: 'stretch', label: 'Ajuste de duração (altera a velocidade arrastando a borda)', key: 'R' },
];

export function Toolbar() {
  const tool = useStore((s) => s.tool);
  return (
    <aside className="toolbar">
      {TOOLS.map((t) => (
        <button key={t.id} className={cls('tool', tool === t.id && 'on')} title={`${t.label} (${t.key})`} onClick={() => store.set({ tool: t.id })}>
          <Icon name={t.icon} size={18} />
        </button>
      ))}
    </aside>
  );
}

export const TOOL_KEYS: Record<string, Tool> = Object.fromEntries(TOOLS.map((t) => [t.key.toLowerCase(), t.id]));

export function Welcome() {
  const [info, setInfo] = useState<Awaited<ReturnType<typeof api.info>> | null>(null);
  const [name, setName] = useState('Meu vídeo');
  const [preset, setPreset] = useState('1080p30');
  useEffect(() => {
    api.info().then(setInfo).catch(() => {});
  }, []);
  return (
    <div className="welcome">
      <div className="welcome-card">
        <div className="welcome-brand">
          <svg width="40" height="40" viewBox="0 0 24 24" aria-hidden>
            <path d="M12 2L2 21h5l5-10 5 10h5z" fill="var(--accent)" />
            <circle cx="12" cy="17.5" r="2.2" fill="var(--warm)" />
          </svg>
          <div>
            <h1>Atlas Video Editor</h1>
            <p className="muted">Edite na timeline ou peça ao Claude — os dois trabalham no mesmo projeto.</p>
          </div>
        </div>
        <div className="welcome-grid">
          <div>
            <h3>Novo projeto</h3>
            <label className="field col">
              <span className="field-label">Nome</span>
              <input value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="field col">
              <span className="field-label">Formato</span>
              <select value={preset} onChange={(e) => setPreset(e.target.value)}>
                <option value="1080p30">1080p 30 fps (16:9)</option>
                <option value="1080p60">1080p 60 fps (16:9)</option>
                <option value="1080p25">1080p 25 fps</option>
                <option value="1080p24">1080p 24 fps</option>
                <option value="4k30">4K 30 fps</option>
                <option value="4k60">4K 60 fps</option>
                <option value="vertical">Vertical 1080×1920 (Reels/TikTok)</option>
                <option value="square">Quadrado 1080×1080</option>
              </select>
            </label>
            <button className="btn accent wide" onClick={() => safe(() => api.newProject({ name, preset }))}>
              <Icon name="plus" size={14} /> Criar projeto
            </button>
            <button className="btn wide" onClick={() => safe(() => api.openProjectDialog())}>
              <Icon name="folderOpen" size={14} /> Abrir projeto…
            </button>
          </div>
          <div>
            <h3>Recentes</h3>
            {!info?.recent.length && <p className="muted">Nenhum projeto recente.</p>}
            {info?.recent.map((r) => (
              <button key={r.path} className="recent" onClick={() => safe(() => api.openProject(r.path))} title={r.path}>
                <Icon name="film" size={16} />
                <span>
                  <b>{r.name}</b>
                  <small>{r.path}</small>
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  return (
    <div className="toasts">
      {toasts.map((t) => (
        <div key={t.id} className={cls('toast', t.kind)}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

const SHORTCUTS: [string, string][] = [
  ['Espaço', 'Reproduzir / pausar'],
  ['← / →', 'Frame anterior / próximo (Shift: 1 segundo)'],
  ['↑ / ↓', 'Ponto de edição anterior / próximo'],
  ['Home / End', 'Início / fim da timeline'],
  ['S', 'Dividir no playhead (seleção, ou todas as faixas)'],
  ['Delete', 'Excluir seleção (Shift+Delete: ripple delete)'],
  ['Ctrl + C / Ctrl + V', 'Copiar / colar clipes no playhead'],
  ['Ctrl + D', 'Duplicar seleção'],
  ['Ctrl + A', 'Selecionar todos os clipes'],
  ['Ctrl + Z', 'Desfazer'],
  ['Ctrl + Shift + Z / Ctrl + Y', 'Refazer'],
  ['Ctrl + S', 'Salvar ponto de restauração'],
  ['Ctrl + I', 'Importar mídias'],
  ['Ctrl + E', 'Exportar'],
  ['+ / −', 'Zoom da timeline (Ctrl + roda do mouse)'],
  ['I / O', 'Marcar entrada / saída do intervalo (ou Shift + arrastar na régua)'],
  ['X', 'Marcar o intervalo dos clipes selecionados'],
  ['Ctrl + Shift + X / Alt + X', 'Limpar entrada/saída'],
  ['Ctrl + L', 'Abrir/fechar o painel do Claude'],
  ['V C H T Z M R', 'Ferramentas: seleção, corte, mão, texto, zoom, marcador, duração'],
  ['Esc', 'Limpar seleção'],
];

export function ShortcutsDialog() {
  const open = useStore((s) => s.shortcutsOpen);
  if (!open) return null;
  return (
    <div className="modal-bg" onMouseDown={() => store.set({ shortcutsOpen: false })}>
      <div className="modal small" onMouseDown={(e) => e.stopPropagation()}>
        <header>
          <h2>Atalhos de teclado</h2>
          <button className="icon-btn" onClick={() => store.set({ shortcutsOpen: false })}><Icon name="close" /></button>
        </header>
        <table className="shortcuts">
          <tbody>
            {SHORTCUTS.map(([k, d]) => (
              <tr key={k}>
                <td><kbd>{k}</kbd></td>
                <td>{d}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
