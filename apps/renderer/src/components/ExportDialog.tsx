import { useEffect, useState } from 'react';
import type { ExportJob } from '@atlas/shared';
import { api } from '../api';
import { safe, store, toast, useStore } from '../store';
import { cls } from '../util';
import { Icon } from './Icon';

const PRESETS = [
  { id: '1080p30', label: '1080p 30 FPS', w: 1920, h: 1080, fps: 30 },
  { id: '1080p60', label: '1080p 60 FPS', w: 1920, h: 1080, fps: 60 },
  { id: '4k30', label: '4K 30 FPS', w: 3840, h: 2160, fps: 30 },
  { id: '4k60', label: '4K 60 FPS', w: 3840, h: 2160, fps: 60 },
  { id: 'vertical', label: 'Vertical 1080×1920', w: 1080, h: 1920, fps: 30 },
  { id: 'horizontal', label: 'Horizontal 1920×1080', w: 1920, h: 1080, fps: 30 },
  { id: 'square', label: 'Quadrado 1080×1080', w: 1080, h: 1080, fps: 30 },
  { id: 'custom', label: 'Personalizado', w: 0, h: 0, fps: 0 },
];

export function ExportDialog() {
  const open = useStore((s) => s.exportOpen);
  const project = useStore((s) => s.project);
  const path = useStore((s) => s.path);
  const [preset, setPreset] = useState('custom');
  const [w, setW] = useState(1920);
  const [h, setH] = useState(1080);
  const [fps, setFps] = useState(30);
  const [crf, setCrf] = useState(20);
  const [useBitrate, setUseBitrate] = useState(false);
  const [bitrate, setBitrate] = useState(12000);
  const [codec, setCodec] = useState<'libx264' | 'libx265'>('libx264');
  const [speed, setSpeed] = useState('medium');
  const [output, setOutput] = useState('');
  const [job, setJob] = useState<ExportJob | null>(null);
  const [history, setHistory] = useState<ExportJob[]>([]);

  useEffect(() => {
    if (!open || !project || !path) return;
    setW(project.settings.width);
    setH(project.settings.height);
    setFps(project.settings.fps);
    setPreset('custom');
    const dir = path.replace(/[\\/][^\\/]+$/, '');
    const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
    setOutput(`${dir}\\exports\\${project.name.replace(/[<>:"/\\|?*]/g, '_')}_${stamp}.mp4`);
    api.exportHistory().then(setHistory).catch(() => {});
  }, [open]);

  useEffect(
    () =>
      api.onExportUpdate((j) => {
        setJob((cur) => (cur && cur.id === j.id ? j : cur));
        if (j.state !== 'running') {
          api.exportHistory().then(setHistory).catch(() => {});
          if (j.state === 'done') toast(`Exportação concluída: ${j.output}`, 'success', 6000);
          if (j.state === 'failed') toast(`Exportação falhou: ${j.error?.split('\n')[0]}`, 'error', 8000);
        }
      }),
    [],
  );

  if (!open || !project) return null;
  const running = job?.state === 'running';
  const choose = (id: string) => {
    setPreset(id);
    const p = PRESETS.find((x) => x.id === id)!;
    if (p.w) {
      setW(p.w);
      setH(p.h);
      setFps(p.fps);
    }
  };
  const start = async () => {
    const j = await safe(() =>
      api.exportStart({ output, width: w, height: h, fps, crf, videoBitrate: useBitrate ? bitrate : undefined, videoCodec: codec, preset: speed }),
    );
    if (j) setJob(j);
  };
  const aspectDiffers = Math.abs(w / h - project.settings.width / project.settings.height) > 0.01;

  return (
    <div className="modal-bg" onMouseDown={() => !running && store.set({ exportOpen: false })}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
        <header>
          <h2>Exportar vídeo</h2>
          <button className="icon-btn" onClick={() => store.set({ exportOpen: false })} title="Fechar (a exportação continua em segundo plano)"><Icon name="close" /></button>
        </header>
        <div className="export-grid">
          <div>
            <h4>Predefinição</h4>
            <div className="preset-list">
              {PRESETS.map((p) => (
                <button key={p.id} className={cls('preset', preset === p.id && 'on')} onClick={() => choose(p.id)}>
                  {p.label}
                </button>
              ))}
            </div>
          </div>
          <div className="export-form">
            <h4>Configurações</h4>
            <div className="row gap8">
              <label className="field col"><span className="field-label">Largura</span><input type="number" value={w} onChange={(e) => { setW(+e.target.value); setPreset('custom'); }} /></label>
              <label className="field col"><span className="field-label">Altura</span><input type="number" value={h} onChange={(e) => { setH(+e.target.value); setPreset('custom'); }} /></label>
              <label className="field col"><span className="field-label">FPS</span>
                <select value={fps} onChange={(e) => { setFps(+e.target.value); setPreset('custom'); }}>
                  {[24, 25, 30, 50, 60].map((x) => <option key={x} value={x}>{x}</option>)}
                </select>
              </label>
            </div>
            {aspectDiffers && <div className="note warn">Proporção diferente do projeto ({project.settings.width}×{project.settings.height}): o vídeo terá barras pretas.</div>}
            <div className="row gap8">
              <label className="field col"><span className="field-label">Codec</span>
                <select value={codec} onChange={(e) => setCodec(e.target.value as any)}>
                  <option value="libx264">H.264 (MP4) — mais compatível</option>
                  <option value="libx265">H.265/HEVC (MP4) — menor arquivo</option>
                </select>
              </label>
              <label className="field col"><span className="field-label">Velocidade de codificação</span>
                <select value={speed} onChange={(e) => setSpeed(e.target.value)}>
                  <option value="veryfast">Muito rápida</option>
                  <option value="fast">Rápida</option>
                  <option value="medium">Equilibrada</option>
                  <option value="slow">Lenta (melhor compressão)</option>
                </select>
              </label>
            </div>
            <div className="row gap8">
              <label className="field col">
                <span className="field-label">
                  <input type="radio" checked={!useBitrate} onChange={() => setUseBitrate(false)} /> Qualidade (CRF {crf})
                </span>
                <input type="range" min={14} max={32} value={crf} disabled={useBitrate} onChange={(e) => setCrf(+e.target.value)} />
              </label>
              <label className="field col">
                <span className="field-label">
                  <input type="radio" checked={useBitrate} onChange={() => setUseBitrate(true)} /> Bitrate (kbps)
                </span>
                <input type="number" value={bitrate} disabled={!useBitrate} onChange={(e) => setBitrate(+e.target.value)} />
              </label>
            </div>
            <label className="field col">
              <span className="field-label">Arquivo de saída</span>
              <span className="row gap4">
                <input className="flex1" value={output} onChange={(e) => setOutput(e.target.value)} />
                <button className="btn small" onClick={async () => { const p = await safe(() => api.chooseExportOutput(output.split(/[\\/]/).pop() ?? 'video.mp4')); if (p) setOutput(p); }}>
                  <Icon name="folder" size={13} /> Escolher
                </button>
              </span>
            </label>
            {job && (
              <div className={cls('export-status', job.state)}>
                <div className="progress"><div style={{ width: `${Math.round(job.progress * 100)}%` }} /></div>
                <div className="row gap8">
                  <span>{job.state === 'running' ? 'Exportando…' : job.state === 'done' ? 'Concluído' : job.state === 'cancelled' ? 'Cancelado' : 'Falhou'}</span>
                  <span>{Math.round(job.progress * 100)}%</span>
                  <span className="muted">{job.elapsedSec.toFixed(1)}s decorridos</span>
                  <span className="flex1" />
                  {job.state === 'done' && <button className="btn small" onClick={() => api.showItem(job.output)}>Mostrar na pasta</button>}
                  {job.state === 'done' && <button className="btn small" onClick={() => api.openPath(job.output)}>Abrir</button>}
                </div>
                {job.error && <pre className="error">{job.error}</pre>}
              </div>
            )}
            <div className="row gap8 end">
              {running ? (
                <button className="btn danger" onClick={() => api.exportCancel(job!.id)}>Cancelar</button>
              ) : (
                <button className="btn accent" onClick={start} disabled={!project.clips.length || !output}>
                  <Icon name="export" size={14} /> Exportar
                </button>
              )}
            </div>
          </div>
        </div>
        <h4>Histórico de exportações</h4>
        <div className="export-history">
          {history.length === 0 && <p className="muted">Nenhuma exportação ainda.</p>}
          {history.slice(0, 8).map((j) => (
            <div key={j.id} className="list-row">
              <span className={cls('state-dot', j.state)} title={j.state} />
              <span className="flex1 ellipsis" title={j.output}>{j.output.split(/[\\/]/).pop()}</span>
              <span className="muted small">{j.settings.width}×{j.settings.height} · {j.durationSec.toFixed(1)}s · {new Date(j.startedAt).toLocaleString()}</span>
              {j.state === 'done' && <button className="icon-btn tiny" title="Mostrar na pasta" onClick={() => api.showItem(j.output)}><Icon name="folder" size={12} /></button>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
