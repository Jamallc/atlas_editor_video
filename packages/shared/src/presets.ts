import type { ColorAdjust, ExportSettings, ProjectSettings, TextStyle, Transform } from './types';

export interface ExportPreset {
  id: string;
  label: string;
  width: number;
  height: number;
  fps: number;
  crf: number;
  audioBitrate: number;
}

export const EXPORT_PRESETS: ExportPreset[] = [
  { id: '1080p30', label: '1080p 30 FPS (1920×1080)', width: 1920, height: 1080, fps: 30, crf: 20, audioBitrate: 192 },
  { id: '1080p60', label: '1080p 60 FPS (1920×1080)', width: 1920, height: 1080, fps: 60, crf: 20, audioBitrate: 192 },
  { id: '4k30', label: '4K 30 FPS (3840×2160)', width: 3840, height: 2160, fps: 30, crf: 20, audioBitrate: 256 },
  { id: '4k60', label: '4K 60 FPS (3840×2160)', width: 3840, height: 2160, fps: 60, crf: 20, audioBitrate: 256 },
  { id: 'vertical', label: 'Vertical 1080×1920 (Reels/TikTok/Shorts)', width: 1080, height: 1920, fps: 30, crf: 20, audioBitrate: 192 },
  { id: 'horizontal', label: 'Horizontal 1920×1080', width: 1920, height: 1080, fps: 30, crf: 20, audioBitrate: 192 },
  { id: 'square', label: 'Quadrado 1080×1080', width: 1080, height: 1080, fps: 30, crf: 20, audioBitrate: 192 },
  { id: 'draft', label: 'Rascunho rápido 640 px', width: 640, height: 360, fps: 30, crf: 28, audioBitrate: 128 },
];

export const PROJECT_PRESETS: Record<string, Partial<ProjectSettings>> = {
  '1080p30': { width: 1920, height: 1080, fps: 30 },
  '1080p60': { width: 1920, height: 1080, fps: 60 },
  '1080p25': { width: 1920, height: 1080, fps: 25 },
  '1080p24': { width: 1920, height: 1080, fps: 24 },
  '4k30': { width: 3840, height: 2160, fps: 30 },
  '4k60': { width: 3840, height: 2160, fps: 60 },
  vertical: { width: 1080, height: 1920, fps: 30 },
  reels: { width: 1080, height: 1920, fps: 30 },
  square: { width: 1080, height: 1080, fps: 30 },
};

export const DEFAULT_SETTINGS: ProjectSettings = {
  width: 1920,
  height: 1080,
  fps: 30,
  sampleRate: 48000,
  background: '#000000',
};

export const DEFAULT_TRANSFORM: Transform = { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 };

export const DEFAULT_COLOR: ColorAdjust = { brightness: 0, contrast: 1, saturation: 1, temperature: 6500, exposure: 0 };

export function defaultTextStyle(projectHeight: number): TextStyle {
  return {
    content: 'Texto',
    font: 'Arial',
    size: Math.round(projectHeight * 0.07),
    color: '#ffffff',
    bold: true,
    italic: false,
    align: 'center',
    strokeColor: '#000000',
    strokeWidth: 0,
    boxColor: '#000000',
    boxOpacity: 0,
    boxPadding: Math.round(projectHeight * 0.015),
    shadow: true,
    animationIn: 'fade',
    animationOut: 'fade',
    animationDuration: 10,
  };
}

export function exportSettingsFromPreset(presetId: string, output: string): ExportSettings {
  const p = EXPORT_PRESETS.find((x) => x.id === presetId);
  if (!p) throw new Error(`Preset desconhecido: ${presetId}. Disponíveis: ${EXPORT_PRESETS.map((x) => x.id).join(', ')}`);
  return {
    output,
    width: p.width,
    height: p.height,
    fps: p.fps,
    videoCodec: 'libx264',
    crf: p.crf,
    audioBitrate: p.audioBitrate,
    preset: 'medium',
  };
}

/** Fontes do Windows mapeadas por nome (regular, bold, italic, boldItalic). */
export const WINDOWS_FONTS: Record<string, [string, string, string, string]> = {
  arial: ['arial.ttf', 'arialbd.ttf', 'ariali.ttf', 'arialbi.ttf'],
  'segoe ui': ['segoeui.ttf', 'segoeuib.ttf', 'segoeuii.ttf', 'segoeuiz.ttf'],
  verdana: ['verdana.ttf', 'verdanab.ttf', 'verdanai.ttf', 'verdanaz.ttf'],
  tahoma: ['tahoma.ttf', 'tahomabd.ttf', 'tahoma.ttf', 'tahomabd.ttf'],
  'times new roman': ['times.ttf', 'timesbd.ttf', 'timesi.ttf', 'timesbi.ttf'],
  georgia: ['georgia.ttf', 'georgiab.ttf', 'georgiai.ttf', 'georgiaz.ttf'],
  'courier new': ['cour.ttf', 'courbd.ttf', 'couri.ttf', 'courbi.ttf'],
  impact: ['impact.ttf', 'impact.ttf', 'impact.ttf', 'impact.ttf'],
  'comic sans ms': ['comic.ttf', 'comicbd.ttf', 'comici.ttf', 'comicz.ttf'],
  'trebuchet ms': ['trebuc.ttf', 'trebucbd.ttf', 'trebucit.ttf', 'trebucbi.ttf'],
  calibri: ['calibri.ttf', 'calibrib.ttf', 'calibrii.ttf', 'calibriz.ttf'],
};

export const FONT_NAMES = ['Arial', 'Segoe UI', 'Verdana', 'Tahoma', 'Times New Roman', 'Georgia', 'Courier New', 'Impact', 'Comic Sans MS', 'Trebuchet MS', 'Calibri'];
