/**
 * Modelo de dados do Atlas Video Editor.
 *
 * Regra de ouro: todas as posições/durações da timeline são inteiros em FRAMES
 * na taxa do projeto (settings.fps). Segundos só existem nas bordas (UI, CLI, FFmpeg).
 */

export type Frames = number;

export type MediaKind = 'video' | 'audio' | 'image';
export type TrackKind = 'video' | 'audio';
export type Author = 'user' | 'claude' | 'cli' | 'system';

export interface ProjectSettings {
  width: number;
  height: number;
  fps: number;
  sampleRate: number;
  /** Cor de fundo da composição (hex). */
  background: string;
}

export interface MediaAsset {
  id: string;
  name: string;
  /** Caminho absoluto do arquivo original (nunca modificado). */
  path: string;
  /** Caminho relativo à pasta do projeto (usado para relincar automaticamente se a pasta mudar). */
  relPath?: string;
  kind: MediaKind;
  folder: string;
  sizeBytes: number;
  durationSec: number;
  hasVideo: boolean;
  hasAudio: boolean;
  width?: number;
  height?: number;
  fps?: number;
  videoCodec?: string;
  audioCodec?: string;
  audioChannels?: number;
  audioSampleRate?: number;
  /** Proxy H.264 para preview quando o Chromium não decodifica o original. */
  proxyPath?: string;
  missing?: boolean;
  importedAt: string;
}

export interface Track {
  id: string;
  kind: TrackKind;
  name: string;
  locked: boolean;
  hidden: boolean;
  muted: boolean;
  /** Volume da faixa (linear, 1 = 100%). */
  volume: number;
}

export interface Transform {
  /** Deslocamento horizontal em px a partir do centro do quadro. */
  x: number;
  /** Deslocamento vertical em px a partir do centro do quadro (positivo = para baixo). */
  y: number;
  /** 1 = mídia encaixada (contain) no quadro do projeto. */
  scale: number;
  /** Graus, sentido horário. */
  rotation: number;
  /** 0..1 */
  opacity: number;
}

export interface ColorAdjust {
  /** -1..1 (0 = neutro) */
  brightness: number;
  /** 0..3 (1 = neutro) */
  contrast: number;
  /** 0..3 (1 = neutro) */
  saturation: number;
  /** Kelvin, 1000..40000 (6500 = neutro) */
  temperature: number;
  /** Stops, -3..3 (0 = neutro) */
  exposure: number;
}

export type EffectType = 'blur' | 'sharpen' | 'grayscale' | 'sepia' | 'vignette' | 'invert' | 'denoise';

export interface Effect {
  id: string;
  type: EffectType;
  enabled: boolean;
  params: Record<string, number>;
}

export type TransitionType = 'fade' | 'crossDissolve';

export interface Transition {
  type: TransitionType;
  duration: Frames;
}

export type Easing = 'linear' | 'easeIn' | 'easeOut' | 'easeInOut' | 'hold';
export type KeyframeProperty = 'x' | 'y' | 'scale' | 'rotation' | 'opacity' | 'volume';

export interface Keyframe {
  /** Frame relativo ao início do clipe. */
  frame: Frames;
  value: number;
  /** Curva usada do keyframe atual até o próximo. */
  easing: Easing;
}

export type TextAlign = 'left' | 'center' | 'right';
export type TextAnimation = 'none' | 'fade' | 'slideUp' | 'slideDown' | 'typewriter';

export interface TextStyle {
  content: string;
  font: string;
  /** Caminho de um arquivo .ttf/.otf (opcional; padrão = fonte do sistema mapeada por `font`). */
  fontFile?: string;
  size: number;
  color: string;
  bold: boolean;
  italic: boolean;
  align: TextAlign;
  strokeColor: string;
  strokeWidth: number;
  /** Caixa de fundo; opacity 0 = sem caixa. */
  boxColor: string;
  boxOpacity: number;
  boxPadding: number;
  shadow: boolean;
  animationIn: TextAnimation;
  animationOut: TextAnimation;
  animationDuration: Frames;
}

interface ClipBase {
  id: string;
  trackId: string;
  name: string;
  /** Posição na timeline (frames). */
  start: Frames;
  /** Duração na timeline (frames). */
  duration: Frames;
  enabled: boolean;
  transform: Transform;
  color: ColorAdjust;
  effects: Effect[];
  keyframes: Partial<Record<KeyframeProperty, Keyframe[]>>;
  transitionIn: Transition | null;
  transitionOut: Transition | null;
  /** Volume linear (1 = 100%). */
  volume: number;
  /** Ganho adicional em dB. */
  gainDb: number;
}

export interface MediaClip extends ClipBase {
  kind: 'media';
  mediaId: string;
  /** Ponto de entrada na mídia, em frames do projeto. */
  sourceIn: Frames;
  /** Velocidade de reprodução (1 = normal). */
  speed: number;
  /** Se definido, o clipe mostra este frame (da mídia) congelado. */
  freezeFrame: Frames | null;
  /** Áudio embutido do vídeo desativado (ex.: após "separar áudio"). */
  audioMuted: boolean;
}

export interface TextClip extends ClipBase {
  kind: 'text';
  text: TextStyle;
}

export interface ColorClip extends ClipBase {
  kind: 'color';
  fill: string;
}

export type Clip = MediaClip | TextClip | ColorClip;

export interface Marker {
  id: string;
  frame: Frames;
  name: string;
  description: string;
  color: string;
}

export interface Project {
  format: 'atlasproj';
  version: 1;
  id: string;
  name: string;
  createdAt: string;
  modifiedAt: string;
  /** Incrementa a cada alteração gravada (usado na sincronização). */
  revision: number;
  lastAuthor: Author;
  lastAction: string;
  settings: ProjectSettings;
  folders: string[];
  media: MediaAsset[];
  /** Ordem: faixas de vídeo de baixo (V1) para cima, depois áudio (A1, A2...). */
  tracks: Track[];
  clips: Clip[];
  markers: Marker[];
}

export interface HistoryEntry {
  revision: number;
  label: string;
  author: Author;
  time: string;
}

/** Resultado de FFprobe normalizado. */
export interface ProbeResult {
  path: string;
  kind: MediaKind;
  sizeBytes: number;
  durationSec: number;
  formatName: string;
  bitRate?: number;
  hasVideo: boolean;
  hasAudio: boolean;
  width?: number;
  height?: number;
  fps?: number;
  videoCodec?: string;
  pixelFormat?: string;
  rotation?: number;
  audioCodec?: string;
  audioChannels?: number;
  audioSampleRate?: number;
  tags: Record<string, string>;
}

export interface ExportSettings {
  output: string;
  width: number;
  height: number;
  fps: number;
  videoCodec: 'libx264' | 'libx265';
  /** CRF (qualidade). Ignorado se videoBitrate for definido. */
  crf: number;
  /** kbps; opcional. */
  videoBitrate?: number;
  audioBitrate: number;
  preset: 'ultrafast' | 'superfast' | 'veryfast' | 'faster' | 'fast' | 'medium' | 'slow';
  /** Intervalo opcional da timeline (frames). */
  rangeStart?: Frames;
  rangeEnd?: Frames;
}

export type ExportState = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

export interface ExportJob {
  id: string;
  projectPath: string;
  output: string;
  state: ExportState;
  progress: number;
  startedAt: string;
  finishedAt?: string;
  elapsedSec: number;
  durationSec: number;
  error?: string;
  settings: ExportSettings;
}
