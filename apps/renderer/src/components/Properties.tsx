import { useEffect, useState } from 'react';
import { FONT_NAMES, clipEnd, propertyAt, type Clip, type KeyframeProperty, type MediaClip, type Project } from '@atlas/shared';
import { api } from '../api';
import { run, store, useStore } from '../store';
import { cls, f, tc } from '../util';
import { ColorField, NumberField, Section, SelectField, SliderField, TextArea, TextInput, Toggle } from './fields';
import { Icon } from './Icon';

const EFFECTS: [string, string][] = [
  ['blur', 'Desfoque'],
  ['sharpen', 'Nitidez'],
  ['grayscale', 'Preto e branco'],
  ['sepia', 'Sépia'],
  ['vignette', 'Vinheta'],
  ['invert', 'Inverter'],
  ['denoise', 'Redução de ruído'],
];

function KfButton({ clip, prop, playhead }: { clip: Clip; prop: KeyframeProperty; playhead: number }) {
  const kfs = clip.keyframes[prop] ?? [];
  const lf = playhead - clip.start;
  const inside = lf >= 0 && lf < clip.duration;
  const onKey = kfs.some((k) => k.frame === lf);
  return (
    <span className="kf-btns">
      <button
        className={cls('kf', kfs.length > 0 && 'animated', onKey && 'on')}
        disabled={!inside}
        title={kfs.length ? (onKey ? 'Remover keyframe neste frame' : 'Adicionar keyframe no playhead') : 'Animar: cria um keyframe no playhead'}
        onClick={(e) => {
          e.preventDefault();
          const v = propertyAt(clip, prop, lf);
          const next = onKey ? kfs.filter((k) => k.frame !== lf) : [...kfs, { frame: lf, value: v, easing: 'linear' as const }];
          run('set_keyframes', { clipId: clip.id, property: prop, keyframes: next.map((k) => ({ time: f(k.frame), value: k.value, easing: k.easing })) });
        }}
      >
        <Icon name="diamond" size={10} />
      </button>
      {kfs.length > 0 && (
        <button className="kf clear" title="Remover animação desta propriedade" onClick={(e) => { e.preventDefault(); run('set_keyframes', { clipId: clip.id, property: prop, keyframes: [] }); }}>
          <Icon name="close" size={9} />
        </button>
      )}
    </span>
  );
}

/** Atualiza uma propriedade animável: com keyframes, grava/atualiza o keyframe no playhead. */
function setAnimatable(clip: Clip, prop: KeyframeProperty, value: number, playhead: number) {
  const kfs = clip.keyframes[prop];
  const lf = playhead - clip.start;
  if (kfs && kfs.length && lf >= 0 && lf < clip.duration) {
    const next = [...kfs.filter((k) => k.frame !== lf), { frame: lf, value, easing: kfs.find((k) => k.frame === lf)?.easing ?? 'linear' }];
    return run('set_keyframes', { clipId: clip.id, property: prop, keyframes: next.map((k) => ({ time: f(k.frame), value: k.value, easing: k.easing })) });
  }
  return run('update_clip_properties', { clipId: clip.id, [prop]: value });
}

function ClipProps({ clip, p, playhead }: { clip: Clip; p: Project; playhead: number }) {
  const fps = p.settings.fps;
  const track = p.tracks.find((t) => t.id === clip.trackId)!;
  const media = clip.kind === 'media' ? p.media.find((m) => m.id === clip.mediaId) : undefined;
  const visual = track.kind === 'video' && (clip.kind !== 'media' || media?.kind !== 'audio');
  const hasAudio = clip.kind === 'media' && !!media?.hasAudio && clip.freezeFrame === null;
  const lf = Math.max(0, Math.min(clip.duration - 1, playhead - clip.start));
  const upd = (patch: Record<string, unknown>) => run('update_clip_properties', { clipId: clip.id, ...patch });
  const anim = (prop: KeyframeProperty) => ({
    value: propertyAt(clip, prop, lf),
    onCommit: (v: number) => setAnimatable(clip, prop, v, playhead),
    extra: <KfButton clip={clip} prop={prop} playhead={playhead} />,
  });
  const sec = (fr: number) => Math.round((fr / fps) * 1000) / 1000;

  return (
    <>
      <div className="prop-title">
        <span className={cls('kind-dot', clip.kind, media?.kind)} />
        <TextInput label="" value={clip.name} onCommit={(name) => upd({ name })} />
      </div>
      <Section title="Clipe">
        <NumberField label="Início" unit="s" value={sec(clip.start)} step={1 / fps} decimals={3} min={0} onCommit={(v) => run('move_clip', { clipId: clip.id, start: v })} />
        <NumberField label="Duração" unit="s" value={sec(clip.duration)} step={1 / fps} decimals={3} min={1 / fps} onCommit={(v) => run('trim_clip', { clipId: clip.id, newEnd: f(clip.start + Math.round(v * fps)) })} />
        {clip.kind === 'media' && (
          <>
            <NumberField label="Entrada" unit="s" value={sec(clip.sourceIn)} step={1 / fps} decimals={3} min={0} onCommit={(v) => run('trim_clip', { clipId: clip.id, sourceIn: v })} />
            <div className="field ro">
              <span className="field-label">Saída</span>
              <span>{sec(clip.sourceIn + clip.duration * clip.speed)} s</span>
            </div>
            <NumberField label="Velocidade" unit="x" value={clip.speed} step={0.05} min={0.1} max={16} onCommit={(v) => run('set_clip_speed', { clipId: clip.id, speed: v })} />
            {clip.freezeFrame !== null && <div className="note">Frame congelado em {sec(clip.freezeFrame)}s da mídia</div>}
          </>
        )}
        {clip.kind === 'color' && <ColorField label="Cor" value={clip.fill} onCommit={(fill) => upd({ fill })} />}
        <Toggle label="Ativado" value={clip.enabled} onCommit={(enabled) => upd({ enabled })} />
        <div className="field ro">
          <span className="field-label">Timeline</span>
          <span className="mono">{tc(clip.start, fps)} → {tc(clipEnd(clip), fps)}</span>
        </div>
      </Section>

      {clip.kind === 'text' && (
        <Section title="Texto">
          <TextArea label="Conteúdo" value={clip.text.content} onCommit={(content) => upd({ content })} />
          <SelectField label="Fonte" value={clip.text.font} options={FONT_NAMES.map((n) => [n, n] as [string, string])} onCommit={(font) => upd({ font })} />
          <NumberField label="Tamanho" unit="px" value={clip.text.size} min={4} max={1000} onCommit={(size) => upd({ size })} decimals={0} />
          <ColorField label="Cor" value={clip.text.color} onCommit={(textColor) => upd({ textColor })} />
          <div className="row gap4 field">
            <span className="field-label">Estilo</span>
            <button className={cls('btn small', clip.text.bold && 'on')} onClick={() => upd({ bold: !clip.text.bold })}><b>N</b></button>
            <button className={cls('btn small', clip.text.italic && 'on')} onClick={() => upd({ italic: !clip.text.italic })}><i>I</i></button>
            {(['left', 'center', 'right'] as const).map((a) => (
              <button key={a} className={cls('btn small', clip.text.align === a && 'on')} onClick={() => upd({ align: a })}>
                {a === 'left' ? '⟸' : a === 'center' ? '≡' : '⟹'}
              </button>
            ))}
          </div>
          <ColorField label="Contorno" value={clip.text.strokeColor} onCommit={(strokeColor) => upd({ strokeColor })} />
          <NumberField label="Espessura" unit="px" value={clip.text.strokeWidth} min={0} max={50} onCommit={(strokeWidth) => upd({ strokeWidth })} decimals={0} />
          <ColorField label="Caixa" value={clip.text.boxColor} onCommit={(boxColor) => upd({ boxColor })} />
          <SliderField label="Opac. caixa" value={clip.text.boxOpacity} min={0} max={1} step={0.05} onCommit={(boxOpacity) => upd({ boxOpacity })} format={(v) => `${Math.round(v * 100)}%`} />
          <Toggle label="Sombra" value={clip.text.shadow} onCommit={(shadow) => upd({ shadow })} />
          <SelectField label="Entrada" value={clip.text.animationIn} options={[['none', 'Nenhuma'], ['fade', 'Fade'], ['slideUp', 'Subir'], ['slideDown', 'Descer']]} onCommit={(animationIn) => upd({ animationIn })} />
          <SelectField label="Saída" value={clip.text.animationOut} options={[['none', 'Nenhuma'], ['fade', 'Fade'], ['slideUp', 'Subir'], ['slideDown', 'Descer']]} onCommit={(animationOut) => upd({ animationOut })} />
          <NumberField label="Dur. animação" unit="s" value={sec(clip.text.animationDuration)} step={0.05} min={0.04} onCommit={(v) => upd({ animationDuration: v })} />
        </Section>
      )}

      {visual && (
        <Section title="Transformação" right={<span className="muted small">◆ = keyframe</span>}>
          <NumberField label="Posição X" unit="px" {...anim('x')} decimals={1} />
          <NumberField label="Posição Y" unit="px" {...anim('y')} decimals={1} />
          <NumberField label="Escala" unit="%" step={1} min={1} max={2000} decimals={1} value={propertyAt(clip, 'scale', lf) * 100} onCommit={(v) => setAnimatable(clip, 'scale', v / 100, playhead)} extra={<KfButton clip={clip} prop="scale" playhead={playhead} />} />
          {clip.kind !== 'text' && <NumberField label="Rotação" unit="°" {...anim('rotation')} decimals={1} />}
          <NumberField label="Opacidade" unit="%" step={1} min={0} max={100} decimals={0} value={propertyAt(clip, 'opacity', lf) * 100} onCommit={(v) => setAnimatable(clip, 'opacity', v / 100, playhead)} extra={<KfButton clip={clip} prop="opacity" playhead={playhead} />} />
          {clip.kind !== 'text' && (
            <div className="row gap4 field">
              <span className="field-label" />
              <button className="btn small" onClick={() => run('apply_zoom', { clipId: clip.id, from: clip.transform.scale, to: clip.transform.scale * 1.2 })}>Zoom gradual</button>
              <button className="btn small" onClick={() => upd({ x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 })}>Redefinir</button>
            </div>
          )}
        </Section>
      )}

      {visual && clip.kind !== 'text' && (
        <Section title="Correção de cor" defaultOpen={false}>
          <SliderField label="Brilho" value={clip.color.brightness} min={-1} max={1} step={0.01} neutral={0} onCommit={(brightness) => upd({ brightness })} format={(v) => v.toFixed(2)} />
          <SliderField label="Contraste" value={clip.color.contrast} min={0} max={3} step={0.01} neutral={1} onCommit={(contrast) => upd({ contrast })} format={(v) => v.toFixed(2)} />
          <SliderField label="Saturação" value={clip.color.saturation} min={0} max={3} step={0.01} neutral={1} onCommit={(saturation) => upd({ saturation })} format={(v) => v.toFixed(2)} />
          <SliderField label="Temperatura" value={clip.color.temperature} min={2000} max={12000} step={50} neutral={6500} onCommit={(temperature) => upd({ temperature })} format={(v) => `${v}K`} />
          <SliderField label="Exposição" value={clip.color.exposure} min={-3} max={3} step={0.05} neutral={0} onCommit={(exposure) => upd({ exposure })} format={(v) => `${v.toFixed(2)} EV`} />
          <div className="note">Duplo clique no nome redefine o valor.</div>
        </Section>
      )}

      {visual && clip.kind !== 'text' && (
        <Section title={`Efeitos (${clip.effects.length})`} defaultOpen={clip.effects.length > 0}>
          {clip.effects.map((fx) => (
            <div key={fx.id} className="effect">
              <div className="row gap4">
                <button className={cls('switch small', fx.enabled && 'on')} onClick={() => run('update_effect', { clipId: clip.id, effectId: fx.id, enabled: !fx.enabled })}><span /></button>
                <span className="flex1">{EFFECTS.find((e) => e[0] === fx.type)?.[1] ?? fx.type}</span>
                <button className="icon-btn tiny" title="Remover efeito" onClick={() => run('remove_effect', { clipId: clip.id, effectId: fx.id })}><Icon name="trash" size={12} /></button>
              </div>
              {Object.entries(fx.params).map(([k, v]) => (
                <NumberField key={k} label={k} value={v} step={0.1} onCommit={(nv) => run('update_effect', { clipId: clip.id, effectId: fx.id, params: { [k]: nv } })} />
              ))}
            </div>
          ))}
          <select value="" onChange={(e) => e.target.value && run('add_effect', { clipId: clip.id, type: e.target.value })}>
            <option value="">+ Adicionar efeito…</option>
            {EFFECTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </Section>
      )}

      <Section title="Transições">
        <SelectField
          label="Entrada"
          value={clip.transitionIn?.type ?? 'none'}
          options={[['none', 'Nenhuma'], ['fade', track.kind === 'audio' ? 'Fade in' : 'Fade (do preto)'], ['crossDissolve', 'Dissolve cruzado']]}
          onCommit={(v) => (v === 'none' ? run('remove_transition', { clipId: clip.id, edge: 'in' }) : run('add_transition', { clipId: clip.id, type: v, edge: 'in', duration: clip.transitionIn ? clip.transitionIn.duration / fps : 0.5 }))}
        />
        {clip.transitionIn && <NumberField label="Duração" unit="s" value={sec(clip.transitionIn.duration)} step={0.05} min={1 / fps} onCommit={(v) => run('add_transition', { clipId: clip.id, type: clip.transitionIn!.type, edge: 'in', duration: v })} />}
        <SelectField
          label="Saída"
          value={clip.transitionOut ? 'fade' : 'none'}
          options={[['none', 'Nenhuma'], ['fade', track.kind === 'audio' ? 'Fade out' : 'Fade (para o preto)']]}
          onCommit={(v) => (v === 'none' ? run('remove_transition', { clipId: clip.id, edge: 'out' }) : run('add_transition', { clipId: clip.id, type: 'fade', edge: 'out', duration: 0.5 }))}
        />
        {clip.transitionOut && <NumberField label="Duração" unit="s" value={sec(clip.transitionOut.duration)} step={0.05} min={1 / fps} onCommit={(v) => run('add_transition', { clipId: clip.id, type: 'fade', edge: 'out', duration: v })} />}
      </Section>

      {hasAudio && (
        <Section title="Áudio">
          {track.kind === 'video' && <Toggle label="Áudio do vídeo" value={!(clip as MediaClip).audioMuted} onCommit={(on) => upd({ audioMuted: !on })} />}
          <NumberField label="Volume" unit="%" step={1} min={0} max={400} decimals={0} value={propertyAt(clip, 'volume', lf) * 100} onCommit={(v) => setAnimatable(clip, 'volume', v / 100, playhead)} extra={<KfButton clip={clip} prop="volume" playhead={playhead} />} />
          <NumberField label="Ganho" unit="dB" step={0.5} min={-60} max={24} decimals={1} value={clip.gainDb} onCommit={(gainDb) => upd({ gainDb })} />
          <NumberField label="Fade in" unit="s" step={0.1} min={0} decimals={2} value={clip.transitionIn?.type === 'fade' ? sec(clip.transitionIn.duration) : 0} onCommit={(v) => run('set_clip_volume', { clipIds: [clip.id], fadeIn: v })} />
          <NumberField label="Fade out" unit="s" step={0.1} min={0} decimals={2} value={clip.transitionOut ? sec(clip.transitionOut.duration) : 0} onCommit={(v) => run('set_clip_volume', { clipIds: [clip.id], fadeOut: v })} />
        </Section>
      )}
    </>
  );
}

function ProjectProps({ p }: { p: Project }) {
  const [history, setHistory] = useState<{ undo: any[]; redo: any[] } | null>(null);
  useEffect(() => {
    api.history().then(setHistory).catch(() => {});
  }, [p.revision]);
  const selectedMarker = useStore((s) => s.selectedMarker);
  const marker = p.markers.find((m) => m.id === selectedMarker);
  const fps = p.settings.fps;
  return (
    <>
      {marker && (
        <Section title="Marcador">
          <TextInput label="Nome" value={marker.name} onCommit={(name) => run('update_marker', { markerId: marker.id, name })} />
          <TextArea label="Descrição" value={marker.description} onCommit={(description) => run('update_marker', { markerId: marker.id, description })} />
          <ColorField label="Cor" value={marker.color} onCommit={(color) => run('update_marker', { markerId: marker.id, color })} />
          <NumberField label="Tempo" unit="s" value={marker.frame / fps} step={1 / fps} decimals={3} min={0} onCommit={(v) => run('update_marker', { markerId: marker.id, time: v })} />
          <button className="btn small danger" onClick={() => { run('remove_marker', { markerId: marker.id }); store.set({ selectedMarker: null }); }}>Remover marcador</button>
        </Section>
      )}
      <Section title="Projeto">
        <TextInput label="Nome" value={p.name} onCommit={(name) => run('set_project_settings', { name })} />
        <NumberField label="Largura" unit="px" value={p.settings.width} decimals={0} step={2} min={16} onCommit={(width) => run('set_project_settings', { width })} />
        <NumberField label="Altura" unit="px" value={p.settings.height} decimals={0} step={2} min={16} onCommit={(height) => run('set_project_settings', { height })} />
        <SelectField label="FPS" value={String(p.settings.fps)} options={['24', '25', '30', '50', '60'].map((x) => [x, `${x} fps`] as [string, string])} onCommit={(v) => run('set_project_settings', { fps: parseFloat(v) })} />
        <ColorField label="Fundo" value={p.settings.background} onCommit={(background) => run('set_project_settings', { background })} />
        <div className="row gap4 field">
          <span className="field-label">Formato</span>
          <button className="btn small" onClick={() => run('set_project_settings', { width: 1920, height: 1080 })}>16:9</button>
          <button className="btn small" onClick={() => run('set_project_settings', { width: 1080, height: 1920 })}>9:16</button>
          <button className="btn small" onClick={() => run('set_project_settings', { width: 1080, height: 1080 })}>1:1</button>
        </div>
      </Section>
      <Section title={`Marcadores (${p.markers.length})`} defaultOpen={p.markers.length > 0}>
        {p.markers.length === 0 && <div className="note">Use a ferramenta Marcador (M) ou clique na régua com ela.</div>}
        {[...p.markers].sort((a, b) => a.frame - b.frame).map((m) => (
          <button key={m.id} className="list-row" onClick={() => store.set({ selectedMarker: m.id, playhead: m.frame, playing: false })}>
            <span className="dot" style={{ background: m.color }} />
            <span className="mono">{tc(m.frame, fps)}</span>
            <span className="flex1 ellipsis">{m.name}</span>
          </button>
        ))}
      </Section>
      <Section title="Histórico">
        {history?.undo.length === 0 && <div className="note">Nenhuma alteração ainda.</div>}
        {history?.undo.slice(0, 25).map((h, i) => (
          <div key={i} className="list-row hist">
            <span className={cls('author', h.author)}>{h.author === 'claude' ? 'Claude' : h.author === 'user' ? 'Você' : h.author}</span>
            <span className="flex1 ellipsis">{h.label}</span>
            <span className="muted small">{new Date(h.time).toLocaleTimeString()}</span>
          </div>
        ))}
      </Section>
    </>
  );
}

export function Properties() {
  const project = useStore((s) => s.project);
  const selection = useStore((s) => s.selection);
  const playhead = useStore((s) => s.playhead);
  if (!project) return <section className="panel props" />;
  const clips = selection.map((id) => project.clips.find((c) => c.id === id)).filter(Boolean) as Clip[];
  return (
    <section className="panel props">
      <header className="panel-head">
        <span>{clips.length === 1 ? 'Propriedades do clipe' : clips.length > 1 ? `${clips.length} clipes selecionados` : 'Propriedades'}</span>
      </header>
      <div className="props-body">
        {clips.length === 1 && <ClipProps clip={clips[0]} p={project} playhead={playhead} />}
        {clips.length > 1 && (
          <Section title="Seleção múltipla">
            <NumberField label="Volume" unit="%" value={100} decimals={0} min={0} max={400} onCommit={(v) => run('set_clip_volume', { clipIds: selection, percent: v })} />
            <NumberField label="Opacidade" unit="%" value={100} decimals={0} min={0} max={100} onCommit={(v) => run('update_clip_properties', { clipIds: selection.filter((id) => project.tracks.find((t) => t.id === project.clips.find((c) => c.id === id)?.trackId)?.kind === 'video'), opacity: v / 100 })} />
            <div className="row gap4">
              <button className="btn small" onClick={() => run('arrange_clips', { clipIds: [...clips].sort((a, b) => a.start - b.start).map((c) => c.id) })}>Encostar em sequência</button>
              <button className="btn small danger" onClick={() => run('remove_clip', { clipIds: selection, ripple: true })}>Ripple delete</button>
            </div>
          </Section>
        )}
        {clips.length === 0 && <ProjectProps p={project} />}
      </div>
    </section>
  );
}
