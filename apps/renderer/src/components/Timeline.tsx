import { useEffect, useMemo, useRef, useState } from 'react';
import { clipEnd, dissolveTail, type Clip, type MediaAsset, type Track } from '@atlas/shared';
import { api } from '../api';
import { run, safe, store, toast, useStore } from '../store';
import { cls, f, tc, timelineEnd } from '../util';
import { ClipCanvas } from './ClipCanvas';
import { Icon } from './Icon';

const HEADER_W = 168;
const RULER_H = 30;
const laneHeight = (t: Track) => (t.kind === 'video' ? 64 : 52);

type Drag =
  | { type: 'move'; ids: string[]; anchor: string; x0: number; y0: number; df: number; track: string | null; moved: boolean }
  | { type: 'trimL' | 'trimR' | 'stretch'; id: string; x0: number; edge: number; moved: boolean }
  | { type: 'scrub' }
  | { type: 'range'; anchor: number }
  | { type: 'pan'; x0: number; left0: number };

interface Menu {
  x: number;
  y: number;
  clipId: string;
  frame: number;
}

function mediaFrames(m: MediaAsset | undefined, fps: number) {
  if (!m || m.kind === 'image') return Infinity;
  return Math.floor(m.durationSec * fps + 1e-6);
}

export function Timeline() {
  const project = useStore((s) => s.project);
  const selection = useStore((s) => s.selection);
  const pxPerSec = useStore((s) => s.pxPerSec);
  const tool = useStore((s) => s.tool);
  const selectedMarker = useStore((s) => s.selectedMarker);
  const scrollRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef(new Map<string, HTMLDivElement>());
  const [drag, setDrag] = useState<Drag | null>(null);
  const [snapOn, setSnapOn] = useState(true);
  const [snapLine, setSnapLine] = useState<number | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [view, setView] = useState({ left: 0, width: 1200 });
  const dragRef = useRef<Drag | null>(null);
  dragRef.current = drag;

  const fps = project?.settings.fps ?? 30;
  const end = timelineEnd(project);
  const contentSec = Math.max(end / fps + 30, view.width / pxPerSec);
  const contentW = HEADER_W + contentSec * pxPerSec;
  const tracks = useMemo(() => (project ? [...project.tracks.filter((t) => t.kind === 'video').reverse(), ...project.tracks.filter((t) => t.kind === 'audio')] : []), [project]);
  const mediaMap = useMemo(() => new Map((project?.media ?? []).map((m) => [m.id, m])), [project]);

  const xOf = (frame: number) => HEADER_W + (frame / fps) * pxPerSec;
  const frameAt = (clientX: number) => {
    const r = scrollRef.current!.getBoundingClientRect();
    const x = clientX - r.left + scrollRef.current!.scrollLeft - HEADER_W;
    return Math.max(0, Math.round((x / pxPerSec) * fps));
  };
  const trackAt = (clientY: number): Track | null => {
    for (const t of tracks) {
      const el = rowRefs.current.get(t.id);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (clientY >= r.top && clientY < r.bottom) return t;
    }
    return null;
  };

  // Acompanha o scroll para desenhar só a régua visível.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const upd = () => setView({ left: el.scrollLeft, width: el.clientWidth });
    upd();
    el.addEventListener('scroll', upd);
    const ro = new ResizeObserver(upd);
    ro.observe(el);
    return () => {
      el.removeEventListener('scroll', upd);
      ro.disconnect();
    };
  }, [project !== null]);

  // Auto-scroll durante a reprodução.
  useEffect(
    () =>
      store.subscribe(() => {
        const s = store.get();
        const el = scrollRef.current;
        if (!s.playing || !el || !s.project) return;
        const x = HEADER_W + (s.playhead / s.project.settings.fps) * s.pxPerSec;
        if (x > el.scrollLeft + el.clientWidth - 60 || x < el.scrollLeft + HEADER_W) el.scrollLeft = x - HEADER_W - 40;
      }),
    [],
  );

  const snapTargets = (exclude: Set<string>) => {
    const pts = [0, store.get().playhead, ...(project?.markers.map((m) => m.frame) ?? [])];
    for (const c of project?.clips ?? []) if (!exclude.has(c.id)) pts.push(c.start, clipEnd(c));
    return pts;
  };
  const snap = (frame: number, exclude: Set<string>, extraOffsets: number[] = [0]) => {
    if (!snapOn) return { frame, line: null as number | null };
    const th = (10 / pxPerSec) * fps;
    let best: { d: number; frame: number; line: number } | null = null;
    for (const p of snapTargets(exclude))
      for (const off of extraOffsets) {
        const d = Math.abs(frame + off - p);
        if (d <= th && (!best || d < best.d)) best = { d, frame: p - off, line: p };
      }
    return best ? { frame: best.frame, line: best.line } : { frame, line: null };
  };

  // Arrastos globais.
  useEffect(() => {
    if (!drag) return;
    const onMove = (e: MouseEvent) => {
      const d = dragRef.current!;
      if (d.type === 'scrub') return store.set({ playhead: frameAt(e.clientX), playing: false });
      if (d.type === 'range') {
        const fr = frameAt(e.clientX);
        return store.set({ inPoint: Math.min(d.anchor, fr), outPoint: Math.max(d.anchor, fr) });
      }
      if (d.type === 'pan') {
        scrollRef.current!.scrollLeft = d.left0 - (e.clientX - d.x0);
        return;
      }
      const p = store.get().project!;
      if (d.type === 'move') {
        const anchor = p.clips.find((c) => c.id === d.anchor)!;
        let df = Math.round(((e.clientX - d.x0) / pxPerSec) * fps);
        const minStart = Math.min(...d.ids.map((id) => p.clips.find((c) => c.id === id)!.start));
        if (minStart + df < 0) df = -minStart;
        const ex = new Set(d.ids);
        const s = snap(anchor.start + df, ex, [0, anchor.duration]);
        df = s.frame - anchor.start;
        setSnapLine(s.line);
        let track: string | null = null;
        if (d.ids.length === 1) {
          const t = trackAt(e.clientY);
          const orig = p.tracks.find((x) => x.id === anchor.trackId)!;
          if (t && t.id !== anchor.trackId && !t.locked && (t.kind === orig.kind || (anchor.kind === 'media' && t.kind === 'audio' && mediaMap.get(anchor.mediaId)?.hasAudio))) track = t.id;
        }
        setDrag({ ...d, df, track, moved: d.moved || Math.abs(e.clientX - d.x0) > 3 || Math.abs(e.clientY - d.y0) > 6 });
      } else {
        const c = p.clips.find((x) => x.id === d.id)!;
        let edge = frameAt(e.clientX);
        const s = snap(edge, new Set([c.id]));
        edge = s.frame;
        setSnapLine(s.line);
        if (d.type === 'trimL') {
          let minStart = 0;
          if (c.kind === 'media' && c.freezeFrame === null && mediaMap.get(c.mediaId)?.kind !== 'image') minStart = Math.ceil(c.start - c.sourceIn / c.speed);
          const prev = p.clips.filter((o) => o.trackId === c.trackId && o.id !== c.id && clipEnd(o) <= c.start).reduce((m, o) => Math.max(m, clipEnd(o)), 0);
          edge = Math.max(edge, minStart, prev);
          edge = Math.min(edge, clipEnd(c) - 1);
        } else {
          let maxEnd = Infinity;
          if (d.type === 'trimR' && c.kind === 'media' && c.freezeFrame === null) maxEnd = c.start + Math.floor((mediaFrames(mediaMap.get(c.mediaId), fps) - c.sourceIn) / c.speed);
          const next = p.clips.filter((o) => o.trackId === c.trackId && o.id !== c.id && o.start >= clipEnd(c)).reduce((m, o) => Math.min(m, o.start), Infinity);
          if (d.type === 'trimR') edge = Math.min(edge, maxEnd, next);
          edge = Math.max(edge, c.start + 1);
        }
        setDrag({ ...d, edge, moved: true });
      }
    };
    const onUp = async () => {
      const d = dragRef.current!;
      setDrag(null);
      setSnapLine(null);
      if (d.type === 'move' && d.moved && (d.df !== 0 || d.track)) {
        await run('move_clip', { clipIds: d.ids, offset: f(d.df), trackId: d.track ?? undefined });
      } else if ((d.type === 'trimL' || d.type === 'trimR') && d.moved) {
        const c = store.get().project!.clips.find((x) => x.id === d.id)!;
        if (d.type === 'trimL' && d.edge !== c.start) await run('trim_clip', { clipId: d.id, newStart: f(d.edge) });
        if (d.type === 'trimR' && d.edge !== clipEnd(c)) await run('trim_clip', { clipId: d.id, newEnd: f(d.edge) });
      } else if (d.type === 'stretch' && d.moved) {
        const c = store.get().project!.clips.find((x) => x.id === d.id)!;
        if (c.kind === 'media' && d.edge !== clipEnd(c)) {
          const newDur = d.edge - c.start;
          await run('set_clip_speed', { clipId: c.id, speed: Math.round(((c.speed * c.duration) / newDur) * 1000) / 1000 });
        }
      }
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [drag !== null, pxPerSec, fps, snapOn]);

  if (!project) return <section className="panel timeline" />;

  /** Posição exibida (considera arrasto em andamento). */
  const viewOf = (c: Clip) => {
    let start = c.start;
    let dur = c.duration;
    let trackId = c.trackId;
    if (drag?.type === 'move' && drag.ids.includes(c.id)) {
      start += drag.df;
      if (drag.track) trackId = drag.track;
    } else if ((drag?.type === 'trimL') && drag.id === c.id) {
      dur = clipEnd(c) - drag.edge;
      start = drag.edge;
    } else if ((drag?.type === 'trimR' || drag?.type === 'stretch') && drag.id === c.id) dur = drag.edge - c.start;
    return { start, dur, trackId };
  };

  const select = (id: string, e: React.MouseEvent) => {
    const sel = store.get().selection;
    if (e.ctrlKey || e.metaKey || e.shiftKey) store.set({ selection: sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id], selectedMarker: null });
    else if (!sel.includes(id)) store.set({ selection: [id], selectedMarker: null });
  };

  const onClipDown = (e: React.MouseEvent, c: Clip, zone: 'body' | 'left' | 'right') => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const t = project.tracks.find((x) => x.id === c.trackId)!;
    const frame = frameAt(e.clientX);
    if (tool === 'razor') {
      const ph = store.get().playhead;
      const at = Math.abs(ph - frame) <= (8 / pxPerSec) * fps ? ph : frame;
      if (at > c.start && at < clipEnd(c)) run('split_clip', e.shiftKey ? { at: f(at) } : { clipId: c.id, at: f(at) });
      return;
    }
    if (tool === 'hand') return setDrag({ type: 'pan', x0: e.clientX, left0: scrollRef.current!.scrollLeft });
    if (tool === 'marker') return run('add_marker', { time: f(frame) });
    if (tool === 'zoom') return zoomAt(e.altKey ? 1 / 1.5 : 1.5, e.clientX);
    select(c.id, e);
    if (t.locked) return toast(`Faixa ${t.name} bloqueada`, 'info');
    if (zone === 'left') return setDrag({ type: 'trimL', id: c.id, x0: e.clientX, edge: c.start, moved: false });
    if (zone === 'right') return setDrag({ type: tool === 'stretch' && c.kind === 'media' ? 'stretch' : 'trimR', id: c.id, x0: e.clientX, edge: clipEnd(c), moved: false });
    const sel = store.get().selection;
    const ids = sel.includes(c.id) ? sel.filter((id) => project.clips.some((x) => x.id === id)) : [c.id];
    setDrag({ type: 'move', ids, anchor: c.id, x0: e.clientX, y0: e.clientY, df: 0, track: null, moved: false });
  };

  const onLaneDown = async (e: React.MouseEvent, t: Track) => {
    if (e.button !== 0) return;
    const frame = frameAt(e.clientX);
    if (tool === 'hand') return setDrag({ type: 'pan', x0: e.clientX, left0: scrollRef.current!.scrollLeft });
    if (tool === 'zoom') return zoomAt(e.altKey ? 1 / 1.5 : 1.5, e.clientX);
    if (tool === 'marker') return run('add_marker', { time: f(frame) });
    if (tool === 'text' && t.kind === 'video') {
      const r = await run('add_text', { content: 'Novo texto', start: f(frame), duration: 3, trackId: t.id });
      if (r) store.set({ selection: [r.id], tool: 'select' });
      return;
    }
    store.set({ selection: [], selectedMarker: null, playhead: frame, playing: false });
    setDrag({ type: 'scrub' });
  };

  const zoomAt = (k: number, clientX?: number) => {
    const el = scrollRef.current!;
    const r = el.getBoundingClientRect();
    const mx = clientX !== undefined ? clientX - r.left : el.clientWidth / 2;
    const sec = (el.scrollLeft + mx - HEADER_W) / pxPerSec;
    const next = Math.max(2, Math.min(800, pxPerSec * k));
    store.set({ pxPerSec: next });
    requestAnimationFrame(() => (el.scrollLeft = Math.max(0, sec * next + HEADER_W - mx)));
  };

  const onDrop = async (e: React.DragEvent, t: Track) => {
    e.preventDefault();
    const frame = frameAt(e.clientX);
    const mediaId = e.dataTransfer.getData('application/x-atlas-media');
    const add = async (id: string, at: number) => {
      const m = mediaMap.get(id) ?? store.get().project!.media.find((x) => x.id === id);
      const compatible = m && (m.kind === 'audio' ? t.kind === 'audio' : t.kind === 'video' || m.hasAudio);
      return run('add_clip', { mediaId: id, start: f(at), trackId: compatible && !t.locked ? t.id : undefined });
    };
    if (mediaId) {
      const r = await add(mediaId, frame);
      if (r) store.set({ selection: [r.id] });
      return;
    }
    const paths = [...e.dataTransfer.files].map((x) => api.pathForFile(x)).filter(Boolean);
    if (!paths.length) return;
    const r = await safe(() => api.importPaths(paths));
    let at = frame;
    for (const m of r?.imported ?? []) {
      const c = await add(m.id, at);
      if (c) at = Math.round(c.end * fps);
    }
  };

  // Régua visível.
  const steps = [0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
  const major = steps.find((s) => s * pxPerSec >= 90) ?? 600;
  const minor = major / (major >= 5 ? 5 : 4);
  const firstSec = Math.max(0, Math.floor((view.left - HEADER_W) / pxPerSec / major) * major);
  const lastSec = (view.left + view.width) / pxPerSec + major;
  const ticks: { sec: number; major: boolean }[] = [];
  for (let s = firstSec; s <= lastSec; s += minor) ticks.push({ sec: Math.round(s * 1000) / 1000, major: Math.abs(s / major - Math.round(s / major)) < 1e-6 });

  const menuClip = menu ? project.clips.find((c) => c.id === menu.clipId) : undefined;

  return (
    <section className="panel timeline" onMouseDown={() => menu && setMenu(null)}>
      <div className="tl-bar">
        <span className="tl-title">Timeline</span>
        <button className={cls('icon-btn', snapOn && 'on')} title="Snap (encaixe) entre clipes, playhead e marcadores" onClick={() => setSnapOn(!snapOn)}>
          <Icon name="magnet" />
        </button>
        <button className="btn small" onClick={() => run('add_track', { kind: 'video' })}>
          <Icon name="plus" size={12} /> Vídeo
        </button>
        <button className="btn small" onClick={() => run('add_track', { kind: 'audio' })}>
          <Icon name="plus" size={12} /> Áudio
        </button>
        <div className="flex1" />
        <span className="muted small">{project.clips.length} clipes · {tc(end, fps)}</span>
        <button className="icon-btn" title="Diminuir zoom (-)" onClick={() => zoomAt(1 / 1.4)}>−</button>
        <input type="range" min={Math.log(2)} max={Math.log(800)} step={0.01} value={Math.log(pxPerSec)} onChange={(e) => store.set({ pxPerSec: Math.exp(parseFloat(e.target.value)) })} title="Zoom da timeline" />
        <button className="icon-btn" title="Aumentar zoom (+)" onClick={() => zoomAt(1.4)}>+</button>
        <button className="btn small" title="Ajustar a timeline à janela" onClick={() => store.set({ pxPerSec: Math.max(2, Math.min(800, (view.width - HEADER_W - 40) / Math.max(1, end / fps))) })}>
          Ajustar
        </button>
      </div>
      <div
        className={cls('tl-scroll', `tool-${tool}`)}
        ref={scrollRef}
        onWheel={(e) => {
          if (e.ctrlKey) {
            e.preventDefault();
            zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX);
          } else if (e.altKey) {
            scrollRef.current!.scrollLeft += e.deltaY;
          }
        }}
      >
        <div className="tl-content" style={{ width: contentW }}>
          <div className="tl-ruler-row" style={{ height: RULER_H }}>
            <div className="tl-corner">{tc(store.get().playhead, fps)}</div>
            <div
              className="tl-ruler"
              onMouseDown={(e) => {
                if (tool === 'marker') return run('add_marker', { time: f(frameAt(e.clientX)) });
                if (e.shiftKey) {
                  // Shift + arrastar na régua marca o intervalo (In/Out).
                  const fr = frameAt(e.clientX);
                  store.set({ inPoint: fr, outPoint: fr });
                  return setDrag({ type: 'range', anchor: fr });
                }
                store.set({ playhead: frameAt(e.clientX), playing: false });
                setDrag({ type: 'scrub' });
              }}
            >
              <RangeBand where="ruler" />
              {ticks.map((t) => (
                <div key={t.sec} className={cls('tick', t.major && 'major')} style={{ left: (t.sec * pxPerSec) }}>
                  {t.major && <span>{fmtRuler(t.sec)}</span>}
                </div>
              ))}
              {project.markers.map((m) => (
                <div
                  key={m.id}
                  className={cls('marker-flag', selectedMarker === m.id && 'sel')}
                  style={{ left: (m.frame / fps) * pxPerSec, color: m.color }}
                  title={`${m.name}${m.description ? ` — ${m.description}` : ''}`}
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    store.set({ selectedMarker: m.id, selection: [], playhead: m.frame, playing: false });
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    run('remove_marker', { markerId: m.id });
                  }}
                >
                  <Icon name="marker" size={13} filled />
                </div>
              ))}
            </div>
          </div>
          {tracks.map((t) => {
            const h = laneHeight(t);
            return (
              <div key={t.id} className={cls('tl-row', t.kind, t.locked && 'locked', t.hidden && 'hidden')} style={{ height: h }} ref={(el) => { if (el) rowRefs.current.set(t.id, el); else rowRefs.current.delete(t.id); }}>
                <div className="tl-head">
                  <span className={cls('track-id', t.kind)}>{t.id.toUpperCase()}</span>
                  {renaming === t.id ? (
                    <input
                      autoFocus
                      defaultValue={t.name}
                      className="track-name-input"
                      onBlur={(e) => {
                        setRenaming(null);
                        if (e.target.value.trim() && e.target.value !== t.name) run('update_track', { trackId: t.id, name: e.target.value.trim() });
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                        if (e.key === 'Escape') setRenaming(null);
                      }}
                    />
                  ) : (
                    <span className="track-name" title="Duplo clique para renomear" onDoubleClick={() => setRenaming(t.id)}>{t.name}</span>
                  )}
                  <div className="track-btns">
                    <button className={cls('icon-btn tiny', t.locked && 'on')} title={t.locked ? 'Desbloquear faixa' : 'Bloquear faixa'} onClick={() => run('update_track', { trackId: t.id, locked: !t.locked })}>
                      <Icon name={t.locked ? 'lock' : 'unlock'} size={13} />
                    </button>
                    {t.kind === 'video' && (
                      <button className={cls('icon-btn tiny', t.hidden && 'on')} title={t.hidden ? 'Mostrar faixa' : 'Ocultar faixa'} onClick={() => run('update_track', { trackId: t.id, hidden: !t.hidden })}>
                        <Icon name={t.hidden ? 'eyeOff' : 'eye'} size={13} />
                      </button>
                    )}
                    <button className={cls('icon-btn tiny', t.muted && 'on')} title={t.muted ? 'Ativar som' : 'Silenciar faixa'} onClick={() => run('update_track', { trackId: t.id, muted: !t.muted })}>
                      <Icon name={t.muted ? 'mute' : 'volume'} size={13} />
                    </button>
                    {!project.clips.some((c) => c.trackId === t.id) && project.tracks.filter((x) => x.kind === t.kind).length > 1 && (
                      <button className="icon-btn tiny" title="Remover faixa vazia" onClick={() => run('remove_track', { trackId: t.id })}>
                        <Icon name="close" size={12} />
                      </button>
                    )}
                  </div>
                </div>
                <div
                  className="tl-lane"
                  onMouseDown={(e) => onLaneDown(e, t)}
                  onDragOver={(e) => {
                    if (e.dataTransfer.types.includes('application/x-atlas-media') || e.dataTransfer.types.includes('Files')) e.preventDefault();
                  }}
                  onDrop={(e) => onDrop(e, t)}
                >
                  {project.clips
                    .filter((c) => viewOf(c).trackId === t.id)
                    .map((c) => {
                      const v = viewOf(c);
                      const x = (v.start / fps) * pxPerSec;
                      const w = Math.max(2, (v.dur / fps) * pxPerSec);
                      if (x > view.left + view.width + 200 || x + w < view.left - HEADER_W - 200) return null;
                      const m = c.kind === 'media' ? mediaMap.get(c.mediaId) : undefined;
                      const sel = selection.includes(c.id);
                      const tail = c.kind === 'media' ? dissolveTail(project.clips, c) : 0;
                      const mode = t.kind === 'audio' ? 'audio' : m?.kind === 'video' && m.hasAudio && !(c as any).audioMuted ? 'both' : 'video';
                      const kf = Object.values(c.keyframes).some((k) => k && k.length);
                      return (
                        <div
                          key={c.id}
                          data-id={c.id}
                          className={cls('clip', c.kind, m?.kind, t.kind === 'audio' && 'on-audio', sel && 'sel', !c.enabled && 'disabled', m?.missing && 'missing', drag?.type === 'move' && drag.ids.includes(c.id) && drag.moved && 'dragging')}
                          style={{ left: x, width: w, height: h - 6 }}
                          onMouseDown={(e) => onClipDown(e, c, 'body')}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            select(c.id, e);
                            setMenu({ x: e.clientX, y: e.clientY, clipId: c.id, frame: frameAt(e.clientX) });
                          }}
                          onDoubleClick={() => store.set({ playhead: c.start, playing: false })}
                          title={`${c.name}\n${tc(c.start, fps)} → ${tc(clipEnd(c), fps)}${c.kind === 'media' && c.speed !== 1 ? `\nVelocidade ${c.speed}x` : ''}`}
                        >
                          {m && c.kind === 'media' && w > 6 && <ClipCanvas clip={c} media={m} width={w} height={h - 8} pxPerSec={pxPerSec} fps={fps} mode={mode} />}
                          <div className="clip-label">
                            {c.kind === 'text' && <Icon name="text" size={11} />}
                            {c.kind === 'media' && m?.kind === 'image' && <Icon name="image" size={11} />}
                            <span>{c.kind === 'text' ? c.text.content : c.name}</span>
                            {c.kind === 'media' && c.speed !== 1 && <em>{c.speed}x</em>}
                            {c.kind === 'media' && c.freezeFrame !== null && <em>congelado</em>}
                            {kf && <Icon name="diamond" size={9} className="kf-ico" />}
                            {c.effects.length > 0 && <em>fx</em>}
                          </div>
                          {c.transitionIn && <div className={cls('trans in', c.transitionIn.type)} style={{ width: Math.min(w, (c.transitionIn.duration / fps) * pxPerSec) }} title={`${c.transitionIn.type === 'crossDissolve' ? 'Dissolve cruzado' : 'Fade in'}`} />}
                          {c.transitionOut && <div className="trans out" style={{ width: Math.min(w, (c.transitionOut.duration / fps) * pxPerSec) }} title="Fade out" />}
                          {tail > 0 && <div className="tail" style={{ width: (tail / fps) * pxPerSec }} />}
                          {!t.locked && tool !== 'razor' && (
                            <>
                              <div className="edge left" onMouseDown={(e) => onClipDown(e, c, 'left')} />
                              <div className={cls('edge right', tool === 'stretch' && 'stretch')} onMouseDown={(e) => onClipDown(e, c, 'right')} />
                            </>
                          )}
                        </div>
                      );
                    })}
                </div>
              </div>
            );
          })}
          {project.markers.map((m) => (
            <div key={m.id} className="marker-line" style={{ left: xOf(m.frame), borderColor: m.color }} />
          ))}
          <RangeBand where="lanes" />
          {snapLine !== null && <div className="snap-line" style={{ left: xOf(snapLine) }} />}
          <Playhead />
        </div>
      </div>
      {menu && menuClip && (
        <div className="ctx-menu" style={{ left: menu.x, top: menu.y }} onMouseDown={(e) => e.stopPropagation()}>
          {[
            ['Dividir no playhead', () => run('split_clip', { clipId: menuClip.id, at: f(store.get().playhead) })],
            ['Dividir aqui', () => run('split_clip', { clipId: menuClip.id, at: f(menu.frame) })],
            ['Duplicar', () => run('duplicate_clip', { clipId: menuClip.id })],
            menuClip.kind === 'media' && mediaMap.get(menuClip.mediaId)?.kind === 'video' ? ['Congelar frame (2s) no playhead', () => run('freeze_frame', { clipId: menuClip.id, at: f(Math.min(Math.max(store.get().playhead, menuClip.start), clipEnd(menuClip) - 1)), duration: 2 })] : null,
            menuClip.kind === 'media' && mediaMap.get(menuClip.mediaId)?.hasAudio && project.tracks.find((t) => t.id === menuClip.trackId)?.kind === 'video' && !menuClip.audioMuted ? ['Separar áudio', () => run('detach_audio', { clipId: menuClip.id })] : null,
            [menuClip.enabled ? 'Desativar' : 'Ativar', () => run('update_clip_properties', { clipId: menuClip.id, enabled: !menuClip.enabled })],
            ['Ripple delete', () => run('remove_clip', { clipIds: [menuClip.id], ripple: true })],
            ['Excluir', () => run('remove_clip', { clipIds: [menuClip.id] })],
          ]
            .filter(Boolean)
            .map((item) => {
              const [label, fn] = item as [string, () => void];
              return (
                <button key={label} onClick={() => { setMenu(null); fn(); }}>
                  {label}
                </button>
              );
            })}
        </div>
      )}
    </section>
  );
}

function fmtRuler(sec: number) {
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return m ? `${m}:${String(Math.floor(s)).padStart(2, '0')}` : `${Number.isInteger(s) ? s : s.toFixed(2)}s`;
}

/** Intervalo marcado (In/Out): faixa na régua e sombreamento sobre as faixas. */
function RangeBand({ where }: { where: 'ruler' | 'lanes' }) {
  const inPoint = useStore((s) => s.inPoint);
  const outPoint = useStore((s) => s.outPoint);
  const pxPerSec = useStore((s) => s.pxPerSec);
  const project = useStore((s) => s.project);
  if (!project || (inPoint === null && outPoint === null)) return null;
  const fps = project.settings.fps;
  const a = inPoint ?? 0;
  const b = outPoint ?? Math.max(a + 1, timelineEnd(project));
  if (b <= a) return null;
  const left = (a / fps) * pxPerSec + (where === 'lanes' ? HEADER_W : 0);
  const width = Math.max(2, ((b - a) / fps) * pxPerSec);
  const title = `Intervalo marcado: ${tc(a, fps)} → ${tc(b, fps)} (${((b - a) / fps).toFixed(2)}s) — Ctrl+Shift+X limpa`;
  return <div className={cls('range-band', where)} style={{ left, width }} title={where === 'ruler' ? title : undefined} data-in={a} data-out={b} />;
}

function Playhead() {
  const playhead = useStore((s) => s.playhead);
  const pxPerSec = useStore((s) => s.pxPerSec);
  const fps = useStore((s) => s.project?.settings.fps ?? 30);
  return (
    <div className="playhead" style={{ left: HEADER_W + (playhead / fps) * pxPerSec }}>
      <div className="playhead-knob" />
    </div>
  );
}
