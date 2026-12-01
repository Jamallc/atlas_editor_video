/**
 * Geometria compartilhada entre o preview (canvas) e a exportação (FFmpeg),
 * para que o resultado exportado corresponda ao que aparece no monitor.
 */

/** Fator que encaixa (contain) uma mídia de mw×mh num quadro W×H. */
export function fitFactor(mw: number, mh: number, W: number, H: number): number {
  if (!mw || !mh) return 1;
  return Math.min(W / mw, H / mh);
}

export interface Placement {
  /** Centro do clipe no quadro (px). */
  cx: number;
  cy: number;
  /** Tamanho desenhado (px), antes da rotação. */
  w: number;
  h: number;
  rotation: number;
}

export function placement(
  mw: number,
  mh: number,
  W: number,
  H: number,
  t: { x: number; y: number; scale: number; rotation: number },
): Placement {
  const f = fitFactor(mw, mh, W, H) * t.scale;
  return { cx: W / 2 + t.x, cy: H / 2 + t.y, w: mw * f, h: mh * f, rotation: t.rotation };
}

/** Conversão hex (#rrggbb ou #rgb) → componentes. */
export function parseHexColor(hex: string): { r: number; g: number; b: number } {
  let h = hex.trim().replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  if (!/^[0-9a-fA-F]{6}$/.test(h)) throw new Error(`Cor inválida: ${hex} (use #RRGGBB)`);
  return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
}

export function normalizeHex(hex: string): string {
  const { r, g, b } = parseHexColor(hex);
  return '#' + [r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('');
}

/** Nomes de cor comuns em português/inglês → hex (conveniência para agentes). */
export const NAMED_COLORS: Record<string, string> = {
  white: '#ffffff', branco: '#ffffff', black: '#000000', preto: '#000000',
  red: '#ff3b30', vermelho: '#ff3b30', green: '#34c759', verde: '#34c759',
  blue: '#0a84ff', azul: '#0a84ff', yellow: '#ffd60a', amarelo: '#ffd60a',
  orange: '#ff9f0a', laranja: '#ff9f0a', purple: '#bf5af2', roxo: '#bf5af2',
  pink: '#ff375f', rosa: '#ff375f', gray: '#8e8e93', grey: '#8e8e93', cinza: '#8e8e93',
};

export function toHex(color: string): string {
  const named = NAMED_COLORS[color.trim().toLowerCase()];
  return normalizeHex(named ?? color);
}
