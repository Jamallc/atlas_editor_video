import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Compositor } from '../preview/compositor';
import { store, toast, useStore } from '../store';
import { timelineEnd, tc } from '../util';
import { Icon } from './Icon';

/** Monitor de preview: composição real das faixas, sincronizada ao playhead. */
export function Monitor() {
  const project = useStore((s) => s.project);
  const playhead = useStore((s) => s.playhead);
  const playing = useStore((s) => s.playing);
  const volume = useStore((s) => s.volume);
  const previewScale = useStore((s) => s.previewScale);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const comp = useRef<Compositor | null>(null);
  const [size, setSize] = useState({ w: 640, h: 360 });

  const W = project?.settings.width ?? 1920;
  const H = project?.settings.height ?? 1080;
  const fps = project?.settings.fps ?? 30;
  const end = timelineEnd(project);

  useEffect(() => {
    const c = new Compositor(canvasRef.current!);
    c.onNeedsRedraw = () => {
      if (!store.get().playing) c.draw(store.get().playhead);
    };
    c.onMediaError = (_m, msg) => toast(msg, 'info');
    comp.current = c;
    (window as any).__atlasCompositor = c; // inspeção/depuração
    return () => c.destroy();
  }, []);

  // Dimensiona o canvas ao espaço disponível (ou à escala escolhida).
  useLayoutEffect(() => {
    const el = wrapRef.current!;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      let w: number;
      let h: number;
      if (previewScale === 'fit') {
        const k = Math.min(r.width / W, r.height / H);
        w = W * k;
        h = H * k;
      } else {
        w = W * previewScale;
        h = H * previewScale;
      }
      setSize({ w: Math.max(2, Math.floor(w)), h: Math.max(2, Math.floor(h)) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [W, H, previewScale]);

  useEffect(() => {
    const c = comp.current!;
    const dpr = window.devicePixelRatio || 1;
    c.canvas.width = Math.round(size.w * dpr);
    c.canvas.height = Math.round(size.h * dpr);
    c.draw(store.get().playhead);
  }, [size]);

  useEffect(() => {
    const c = comp.current!;
    c.project = project;
    c.masterVolume = volume;
    if (!playing) {
      c.sync(playhead, false);
      c.draw(playhead);
    }
  }, [project, playhead, playing, volume]);

  // Laço de reprodução.
  useEffect(() => {
    if (!playing) {
      comp.current?.stopAll();
      return;
    }
    const c = comp.current!;
    const startFrame = store.get().playhead >= end - 1 ? 0 : store.get().playhead;
    const t0 = performance.now();
    let raf = 0;
    let last = -1;
    const loop = () => {
      const frame = startFrame + Math.floor(((performance.now() - t0) / 1000) * fps);
      if (frame >= end) {
        store.set({ playing: false, playhead: Math.max(0, end - 1) });
        return;
      }
      if (frame !== last) {
        last = frame;
        store.set({ playhead: frame });
        c.sync(frame, true);
      }
      c.draw(frame);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [playing, fps, end]);

  const go = (fr: number) => store.set({ playhead: Math.max(0, Math.min(Math.max(0, end - 1), fr)), playing: false });
  const editPoints = () => {
    const pts = new Set<number>([0, end]);
    for (const c of project?.clips ?? []) {
      pts.add(c.start);
      pts.add(c.start + c.duration);
    }
    return [...pts].sort((a, b) => a - b);
  };

  return (
    <section className="panel monitor">
      <header className="panel-head">
        <span>Monitor de programa</span>
        <span className="muted">
          {W}×{H} · {fps} fps
        </span>
      </header>
      <div className="monitor-stage" ref={wrapRef}>
        <canvas ref={canvasRef} style={{ width: size.w, height: size.h }} className="monitor-canvas" />
        {!project?.clips.length && <div className="monitor-empty">Arraste mídias para a timeline para começar</div>}
      </div>
      <div className="transport">
        <span className="timecode">{tc(playhead, fps)}</span>
        <div className="transport-buttons">
          <button title="Ponto de edição anterior (↑)" onClick={() => go([...editPoints()].reverse().find((x) => x < playhead) ?? 0)}>
            <Icon name="toStart" />
          </button>
          <button title="Frame anterior (←)" onClick={() => go(playhead - 1)}>
            <Icon name="stepBack" />
          </button>
          <button className="play" title="Reproduzir/pausar (Espaço)" onClick={() => store.set((s) => ({ playing: !s.playing }))}>
            <Icon name={playing ? 'pause' : 'play'} size={18} />
          </button>
          <button title="Próximo frame (→)" onClick={() => go(playhead + 1)}>
            <Icon name="stepFwd" />
          </button>
          <button title="Próximo ponto de edição (↓)" onClick={() => go(editPoints().find((x) => x > playhead) ?? end)}>
            <Icon name="toEnd" />
          </button>
        </div>
        <div className="transport-right">
          <Icon name={volume === 0 ? 'mute' : 'volume'} />
          <input type="range" min={0} max={1} step={0.01} value={volume} onChange={(e) => store.set({ volume: parseFloat(e.target.value) })} title="Volume do preview" />
          <select value={String(previewScale)} onChange={(e) => store.set({ previewScale: e.target.value === 'fit' ? 'fit' : parseFloat(e.target.value) })} title="Escala do preview">
            <option value="fit">Ajustar</option>
            <option value="0.25">25%</option>
            <option value="0.5">50%</option>
            <option value="0.75">75%</option>
            <option value="1">100%</option>
          </select>
          <span className="timecode muted">{tc(end, fps)}</span>
        </div>
      </div>
    </section>
  );
}
