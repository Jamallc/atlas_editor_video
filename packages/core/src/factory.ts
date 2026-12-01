import {
  DEFAULT_COLOR,
  DEFAULT_SETTINGS,
  DEFAULT_TRANSFORM,
  defaultTextStyle,
  type ColorClip,
  type MediaAsset,
  type MediaClip,
  type Project,
  type ProjectSettings,
  type TextClip,
  type TextStyle,
  type Track,
  type TrackKind,
} from '@atlas/shared';
import { randomBytes } from 'node:crypto';

export function newId(prefix: string): string {
  return `${prefix}_${randomBytes(4).toString('hex').slice(0, 6)}`;
}

export function nextTrackId(p: Project, kind: TrackKind): string {
  const letter = kind === 'video' ? 'v' : 'a';
  let n = 1;
  while (p.tracks.some((t) => t.id === `${letter}${n}`)) n++;
  return `${letter}${n}`;
}

export function makeTrack(p: Project, kind: TrackKind, name?: string): Track {
  const id = nextTrackId(p, kind);
  return {
    id,
    kind,
    name: name ?? (kind === 'video' ? `Vídeo ${id.slice(1)}` : `Áudio ${id.slice(1)}`),
    locked: false,
    hidden: false,
    muted: false,
    volume: 1,
  };
}

export function createProject(name: string, settings: Partial<ProjectSettings> = {}): Project {
  const now = new Date().toISOString();
  const p: Project = {
    format: 'atlasproj',
    version: 1,
    id: newId('prj'),
    name,
    createdAt: now,
    modifiedAt: now,
    revision: 0,
    lastAuthor: 'system',
    lastAction: 'Projeto criado',
    settings: { ...DEFAULT_SETTINGS, ...settings },
    folders: [],
    media: [],
    tracks: [],
    clips: [],
    markers: [],
  };
  p.tracks.push(makeTrack(p, 'video'));
  p.tracks.push(makeTrack(p, 'video'));
  p.tracks.push(makeTrack(p, 'audio'));
  p.tracks.push(makeTrack(p, 'audio'));
  return p;
}

function base(trackId: string, start: number, duration: number, name: string) {
  return {
    id: newId('clip'),
    trackId,
    name,
    start,
    duration,
    enabled: true,
    transform: { ...DEFAULT_TRANSFORM },
    color: { ...DEFAULT_COLOR },
    effects: [],
    keyframes: {},
    transitionIn: null,
    transitionOut: null,
    volume: 1,
    gainDb: 0,
  };
}

export function makeMediaClip(media: MediaAsset, trackId: string, start: number, duration: number, sourceIn: number): MediaClip {
  return {
    ...base(trackId, start, duration, media.name),
    kind: 'media',
    mediaId: media.id,
    sourceIn,
    speed: 1,
    freezeFrame: null,
    audioMuted: false,
  };
}

export function makeTextClip(p: Project, trackId: string, start: number, duration: number, style: Partial<TextStyle>): TextClip {
  const text = { ...defaultTextStyle(p.settings.height), ...style };
  return {
    ...base(trackId, start, duration, text.content.slice(0, 40) || 'Texto'),
    kind: 'text',
    text,
  };
}

export function makeColorClip(trackId: string, start: number, duration: number, fill: string): ColorClip {
  return { ...base(trackId, start, duration, `Cor ${fill}`), kind: 'color', fill };
}
