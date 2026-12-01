/** Representações legíveis (em segundos) para agentes, CLI e logs. */
import {
  DEFAULT_COLOR,
  DEFAULT_TRANSFORM,
  clipEnd,
  framesToSec,
  formatTimecode,
  sourceOut,
  type Clip,
  type MediaAsset,
  type Project,
} from '@atlas/shared';
import { clipsOnTrack, timelineDuration } from './query';

const r3 = (n: number) => Math.round(n * 1000) / 1000;

function diff<T extends object>(obj: T, def: T): Partial<T> | undefined {
  const out: Partial<T> = {};
  for (const k of Object.keys(def) as (keyof T)[]) if (obj[k] !== def[k]) out[k] = obj[k];
  return Object.keys(out).length ? out : undefined;
}

export function describeClip(p: Project, c: Clip) {
  const fps = p.settings.fps;
  const sec = (f: number) => r3(framesToSec(f, fps));
  const base: Record<string, unknown> = {
    id: c.id,
    kind: c.kind,
    name: c.name,
    trackId: c.trackId,
    start: sec(c.start),
    end: sec(clipEnd(c)),
    duration: sec(c.duration),
    startFrame: c.start,
    durationFrames: c.duration,
  };
  if (!c.enabled) base.enabled = false;
  if (c.kind === 'media') {
    const m = p.media.find((x) => x.id === c.mediaId);
    base.media = { id: c.mediaId, name: m?.name, kind: m?.kind, missing: m?.missing || undefined };
    base.sourceIn = sec(c.sourceIn);
    base.sourceOut = sec(sourceOut(c));
    if (c.speed !== 1) base.speed = c.speed;
    if (c.freezeFrame !== null) base.freezeFrameAt = sec(c.freezeFrame);
    if (c.audioMuted) base.audioMuted = true;
  }
  if (c.kind === 'text') base.text = c.text;
  if (c.kind === 'color') base.fill = c.fill;
  if (c.volume !== 1) base.volume = c.volume;
  if (c.gainDb !== 0) base.gainDb = c.gainDb;
  const tr = diff(c.transform, DEFAULT_TRANSFORM);
  if (tr) base.transform = tr;
  const col = diff(c.color, DEFAULT_COLOR);
  if (col) base.color = col;
  if (c.effects.length) base.effects = c.effects;
  const kf = Object.entries(c.keyframes).filter(([, v]) => v && v.length);
  if (kf.length)
    base.keyframes = Object.fromEntries(kf.map(([k, v]) => [k, v!.map((x) => ({ time: sec(x.frame), value: x.value, easing: x.easing }))]));
  if (c.transitionIn) base.transitionIn = { type: c.transitionIn.type, duration: sec(c.transitionIn.duration) };
  if (c.transitionOut) base.transitionOut = { type: c.transitionOut.type, duration: sec(c.transitionOut.duration) };
  return base;
}

export function describeMedia(m: MediaAsset) {
  return {
    id: m.id,
    name: m.name,
    kind: m.kind,
    path: m.path,
    folder: m.folder || undefined,
    duration: m.kind === 'image' ? undefined : r3(m.durationSec),
    resolution: m.width ? `${m.width}x${m.height}` : undefined,
    fps: m.fps ? r3(m.fps) : undefined,
    videoCodec: m.videoCodec,
    audio: m.hasAudio ? { codec: m.audioCodec, channels: m.audioChannels, sampleRate: m.audioSampleRate } : undefined,
    sizeMB: r3(m.sizeBytes / 1048576),
    missing: m.missing || undefined,
  };
}

export function describeProject(p: Project, projectPath?: string) {
  const dur = timelineDuration(p);
  return {
    path: projectPath,
    id: p.id,
    name: p.name,
    revision: p.revision,
    lastAuthor: p.lastAuthor,
    lastAction: p.lastAction,
    modifiedAt: p.modifiedAt,
    settings: p.settings,
    duration: r3(framesToSec(dur, p.settings.fps)),
    durationTimecode: formatTimecode(dur, p.settings.fps),
    counts: { media: p.media.length, tracks: p.tracks.length, clips: p.clips.length, markers: p.markers.length },
    missingMedia: p.media.filter((m) => m.missing).map((m) => ({ id: m.id, path: m.path })),
  };
}

export function describeTimeline(p: Project) {
  const fps = p.settings.fps;
  const dur = timelineDuration(p);
  // Exibição: vídeo de cima (V maior) para baixo, depois áudio.
  const video = p.tracks.filter((t) => t.kind === 'video').reverse();
  const audio = p.tracks.filter((t) => t.kind === 'audio');
  return {
    revision: p.revision,
    lastAuthor: p.lastAuthor,
    lastAction: p.lastAction,
    fps,
    resolution: `${p.settings.width}x${p.settings.height}`,
    duration: r3(framesToSec(dur, fps)),
    note: 'Tempos em segundos. Faixas de vídeo listadas de cima (sobreposição) para baixo.',
    tracks: [...video, ...audio].map((t) => ({
      id: t.id,
      kind: t.kind,
      name: t.name,
      locked: t.locked || undefined,
      hidden: t.hidden || undefined,
      muted: t.muted || undefined,
      volume: t.volume !== 1 ? t.volume : undefined,
      clips: clipsOnTrack(p, t.id).map((c) => describeClip(p, c)),
    })),
    markers: p.markers
      .slice()
      .sort((a, b) => a.frame - b.frame)
      .map((m) => ({ id: m.id, time: r3(framesToSec(m.frame, fps)), name: m.name, description: m.description || undefined, color: m.color })),
  };
}

/** Resumo de uma linha por clipe (útil para CLI). */
export function timelineText(p: Project): string {
  const t = describeTimeline(p);
  const lines = [`Timeline — ${t.resolution} @ ${t.fps}fps — duração ${t.duration}s — rev ${t.revision} (${t.lastAuthor}: ${t.lastAction})`];
  for (const tr of t.tracks) {
    const flags = [tr.locked && 'bloqueada', tr.hidden && 'oculta', tr.muted && 'muda'].filter(Boolean).join(', ');
    lines.push(`\n[${tr.id}] ${tr.name}${flags ? ` (${flags})` : ''}`);
    if (!tr.clips.length) lines.push('   (vazia)');
    for (const c of tr.clips as any[]) {
      const what = c.kind === 'media' ? `${c.media?.name} [${c.sourceIn}s→${c.sourceOut}s]${c.speed ? ` x${c.speed}` : ''}` : c.kind === 'text' ? `"${c.text.content}"` : c.fill;
      lines.push(`   ${c.id}  ${(c.start + 's').padStart(9)} → ${(c.end + 's').padEnd(9)}  ${c.kind.padEnd(5)} ${what}`);
    }
  }
  if (t.markers.length) {
    lines.push('\nMarcadores:');
    for (const m of t.markers) lines.push(`   ${m.id}  ${m.time}s  ${m.name}${m.description ? ` — ${m.description}` : ''}`);
  }
  return lines.join('\n');
}
