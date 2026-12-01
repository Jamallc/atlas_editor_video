import { useEffect, useState } from 'react';
import type { MediaAsset } from '@atlas/shared';
import { api } from '../api';
import { run, safe, store, toast, useStore } from '../store';
import { cls, fmtBytes, fmtDuration } from '../util';
import { Icon } from './Icon';

const posterCache = new Map<string, string | null>();

function Poster({ m }: { m: MediaAsset }) {
  const [src, setSrc] = useState<string | null | undefined>(posterCache.get(m.id));
  useEffect(() => {
    if (posterCache.has(m.id) || m.missing || m.kind === 'audio') return;
    let alive = true;
    api
      .poster(m.id)
      .then((p) => {
        posterCache.set(m.id, p);
        if (alive) setSrc(p);
      })
      .catch(() => posterCache.set(m.id, null));
    return () => {
      alive = false;
    };
  }, [m.id, m.missing, m.kind]);
  if (m.kind === 'audio') return <div className="poster audio"><Icon name="music" size={28} /></div>;
  if (!src) return <div className="poster"><Icon name={m.kind === 'image' ? 'image' : 'film'} size={24} /></div>;
  return <img className="poster" src={api.mediaUrl(src)} draggable={false} />;
}

export function MediaPanel() {
  const project = useStore((s) => s.project);
  const filter = useStore((s) => s.mediaFilter);
  const [selected, setSelected] = useState<string | null>(null);
  const [newFolder, setNewFolder] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  if (!project) return <section className="panel media" />;

  const media = project.media.filter(
    (m) =>
      (filter.kind === 'all' || m.kind === filter.kind) &&
      (!filter.search || m.name.toLowerCase().includes(filter.search.toLowerCase())) &&
      (filter.folder === null || m.folder === filter.folder),
  );
  const setFilter = (p: Partial<typeof filter>) => store.set((s) => ({ mediaFilter: { ...s.mediaFilter, ...p } }));
  const usage = (id: string) => project.clips.filter((c) => c.kind === 'media' && c.mediaId === id).length;

  const addToTimeline = (m: MediaAsset) => run('add_clip', { mediaId: m.id, start: `${store.get().playhead}f` });

  return (
    <section
      className={cls('panel media', dragOver && 'drop-target')}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setDragOver(true);
        }
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={async (e) => {
        setDragOver(false);
        const paths = [...e.dataTransfer.files].map((f) => api.pathForFile(f)).filter(Boolean);
        if (!paths.length) return;
        e.preventDefault();
        const r = await safe(() => api.importPaths(paths, filter.folder ?? undefined));
        if (r) toast(`${r.imported.length} mídia(s) importada(s)`, 'success');
      }}
    >
      <header className="panel-head">
        <span>Mídias</span>
        <div className="row gap4">
          <button className="icon-btn" title="Nova pasta" onClick={() => setNewFolder('')}>
            <Icon name="folder" />
          </button>
          <button className="btn small accent" onClick={async () => {
            const r = await safe(() => api.importDialog(filter.folder ?? undefined));
            if (r) toast(`${r.imported.length} mídia(s) importada(s)${r.errors ? `, ${r.errors.length} erro(s)` : ''}`, r.errors ? 'error' : 'success');
          }}>
            <Icon name="import" size={14} /> Importar
          </button>
        </div>
      </header>
      <div className="media-tools">
        <div className="search">
          <Icon name="search" size={14} />
          <input placeholder="Pesquisar mídias" value={filter.search} onChange={(e) => setFilter({ search: e.target.value })} />
        </div>
        <div className="seg">
          {(['all', 'video', 'audio', 'image'] as const).map((k) => (
            <button key={k} className={cls(filter.kind === k && 'on')} onClick={() => setFilter({ kind: k })}>
              {k === 'all' ? 'Todos' : k === 'video' ? 'Vídeo' : k === 'audio' ? 'Áudio' : 'Imagem'}
            </button>
          ))}
        </div>
        <div className="folders">
          <button className={cls('chip', filter.folder === null && 'on')} onClick={() => setFilter({ folder: null })}>Todas</button>
          <button className={cls('chip', filter.folder === '' && 'on')} onClick={() => setFilter({ folder: '' })}>Raiz</button>
          {project.folders.map((f) => (
            <button
              key={f}
              className={cls('chip', filter.folder === f && 'on')}
              onClick={() => setFilter({ folder: f })}
              onDragOver={(e) => e.dataTransfer.types.includes('application/x-atlas-media') && e.preventDefault()}
              onDrop={(e) => {
                const id = e.dataTransfer.getData('application/x-atlas-media');
                if (id) run('organize_media', { folder: f, mediaIds: [id] });
              }}
            >
              <Icon name="folder" size={12} /> {f}
            </button>
          ))}
          {newFolder !== null && (
            <input
              autoFocus
              className="chip-input"
              placeholder="Nome da pasta"
              value={newFolder}
              onChange={(e) => setNewFolder(e.target.value)}
              onBlur={() => setNewFolder(null)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && newFolder.trim()) {
                  run('organize_media', { folder: newFolder.trim(), mediaIds: selected ? [selected] : [] });
                  setNewFolder(null);
                }
                if (e.key === 'Escape') setNewFolder(null);
              }}
            />
          )}
        </div>
      </div>
      <div className="media-grid">
        {media.length === 0 && (
          <div className="empty-hint">
            <Icon name="import" size={28} />
            <p>Importe vídeos, áudios e imagens<br />ou arraste arquivos do Explorer para cá.</p>
          </div>
        )}
        {media.map((m) => (
          <div
            key={m.id}
            className={cls('media-item', selected === m.id && 'sel', m.missing && 'missing')}
            draggable={!m.missing}
            onDragStart={(e) => {
              e.dataTransfer.setData('application/x-atlas-media', m.id);
              e.dataTransfer.effectAllowed = 'copy';
            }}
            onClick={() => setSelected(m.id)}
            onDoubleClick={() => !m.missing && addToTimeline(m)}
            title={`${m.path}\nDuplo clique: adicionar no playhead · Arraste para a timeline`}
          >
            <Poster m={m} />
            <div className="media-meta">
              <div className="media-name">{m.name}</div>
              <div className="media-sub">
                {m.missing ? (
                  <button className="link danger" onClick={(e) => { e.stopPropagation(); safe(() => api.relinkDialog(m.id)); }}>Ausente — relincar</button>
                ) : (
                  <>
                    {m.kind !== 'image' && <span>{fmtDuration(m.durationSec)}</span>}
                    {m.width && <span>{m.width}×{m.height}</span>}
                    {m.fps && <span>{Math.round(m.fps * 100) / 100} fps</span>}
                    <span>{fmtBytes(m.sizeBytes)}</span>
                  </>
                )}
              </div>
            </div>
            <span className={cls('kind-badge', m.kind)}>{m.kind === 'video' ? 'VID' : m.kind === 'audio' ? 'AUD' : 'IMG'}</span>
            {usage(m.id) > 0 && <span className="usage" title="Clipes usando esta mídia">{usage(m.id)}</span>}
          </div>
        ))}
      </div>
      {selected && project.media.some((m) => m.id === selected) && (
        <footer className="media-foot">
          <button className="btn small" onClick={() => { const m = project.media.find((x) => x.id === selected)!; addToTimeline(m); }}>Inserir no playhead</button>
          <select
            value=""
            onChange={(e) => e.target.value !== '' && run('organize_media', { folder: e.target.value === '__root' ? '' : e.target.value, mediaIds: [selected] })}
          >
            <option value="">Mover para pasta…</option>
            <option value="__root">Raiz</option>
            {project.folders.map((f) => <option key={f} value={f}>{f}</option>)}
          </select>
          <button
            className="icon-btn danger"
            title="Remover do projeto (o arquivo original não é apagado)"
            onClick={async () => {
              const n = usage(selected);
              if (n && !confirm(`Esta mídia é usada por ${n} clipe(s). Remover a mídia e os clipes?`)) return;
              await run('remove_media', { mediaId: selected, removeClips: n > 0 });
              setSelected(null);
            }}
          >
            <Icon name="trash" />
          </button>
        </footer>
      )}
    </section>
  );
}
