import { existsSync } from 'node:fs';
import path from 'node:path';
import { WINDOWS_FONTS, type TextStyle } from '@atlas/shared';

const FONT_DIRS = [
  process.env.WINDIR ? path.join(process.env.WINDIR, 'Fonts') : 'C:\\Windows\\Fonts',
  process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Microsoft', 'Windows', 'Fonts') : '',
  '/usr/share/fonts/truetype/dejavu',
  '/System/Library/Fonts/Supplemental',
].filter(Boolean);

function find(file: string): string | undefined {
  for (const d of FONT_DIRS) {
    const p = path.join(d, file);
    if (existsSync(p)) return p;
  }
  return undefined;
}

/** Resolve o arquivo de fonte para um estilo de texto (nome + negrito/itálico). */
export function resolveFontFile(style: Pick<TextStyle, 'font' | 'fontFile' | 'bold' | 'italic'>): string {
  if (style.fontFile && existsSync(style.fontFile)) return style.fontFile;
  const idx = (style.bold ? 1 : 0) + (style.italic ? 2 : 0);
  const fam = WINDOWS_FONTS[style.font.toLowerCase()] ?? WINDOWS_FONTS.arial;
  return find(fam[idx]) ?? find(fam[0]) ?? find('arial.ttf') ?? find('DejaVuSans.ttf') ?? find('Arial.ttf') ?? 'arial.ttf';
}
