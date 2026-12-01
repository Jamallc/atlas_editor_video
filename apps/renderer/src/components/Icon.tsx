/** Ícones próprios em SVG (traço), sem dependências externas. */
const P: Record<string, string> = {
  play: 'M7 4l13 8-13 8z',
  pause: 'M7 4h4v16H7zM14 4h4v16h-4z',
  stepBack: 'M19 5l-9 7 9 7zM5 5h2.5v14H5z',
  stepFwd: 'M5 5l9 7-9 7zM16.5 5H19v14h-2.5z',
  toStart: 'M19 5l-8 7 8 7zM11 5l-8 7 8 7z',
  toEnd: 'M5 5l8 7-8 7zM13 5l8 7-8 7z',
  select: 'M5 3l13 8-6 1.5 3.5 7-2.5 1.2-3.5-7L5 18z',
  razor: 'M6 3a3 3 0 100 6 3 3 0 000-6zM6 15a3 3 0 100 6 3 3 0 000-6zM8.5 7.5L20 19M8.5 16.5L20 5',
  hand: 'M8 12V5a1.5 1.5 0 013 0v6M11 11V4a1.5 1.5 0 013 0v7M14 11V5.5a1.5 1.5 0 013 0V14c0 4-2.5 7-6 7s-5-1.5-7-5l-1.5-3a1.5 1.5 0 012.5-1.5L8 14',
  text: 'M5 6V4h14v2M12 4v16M9 20h6',
  zoom: 'M10.5 4a6.5 6.5 0 100 13 6.5 6.5 0 000-13zM15.5 15.5L21 21M8 10.5h5M10.5 8v5',
  marker: 'M6 21V4M6 4h11l-2.5 4L17 12H6',
  stretch: 'M3 12h18M7 8l-4 4 4 4M17 8l4 4-4 4',
  undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3',
  redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 000 12h3',
  save: 'M5 3h11l3 3v15H5zM8 3v6h8V3M8 21v-7h8v7',
  import: 'M12 3v12M7 10l5 5 5-5M4 17v4h16v-4',
  export: 'M12 15V3M7 8l5-5 5 5M4 17v4h16v-4',
  folder: 'M3 6h6l2 2h10v12H3z',
  folderOpen: 'M3 6h6l2 2h8v3M3 6v14h15l3-9H8l-3 9',
  plus: 'M12 5v14M5 12h14',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14',
  film: 'M4 4h16v16H4zM8 4v16M16 4v16M4 8h4M4 12h4M4 16h4M16 8h4M16 12h4M16 16h4',
  music: 'M9 18V5l11-2v13M9 18a3 3 0 11-6 0 3 3 0 016 0zM20 16a3 3 0 11-6 0 3 3 0 016 0z',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9.5a1.5 1.5 0 100-.01',
  lock: 'M6 11h12v10H6zM8.5 11V7.5a3.5 3.5 0 017 0V11',
  unlock: 'M6 11h12v10H6zM8.5 11V7.5a3.5 3.5 0 016.8-1.2',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z',
  eyeOff: 'M3 3l18 18M10.6 5.1A10 10 0 0112 5c6.5 0 10 7 10 7a17 17 0 01-3 3.8M6.5 6.6C3.8 8.4 2 12 2 12s3.5 7 10 7a9.6 9.6 0 004.4-1',
  volume: 'M4 9h4l5-4v14l-5-4H4zM16 9a4 4 0 010 6M18.5 6.5a8 8 0 010 11',
  mute: 'M4 9h4l5-4v14l-5-4H4zM16 9l5 6M21 9l-5 6',
  close: 'M6 6l12 12M18 6L6 18',
  check: 'M5 12l5 5 9-10',
  diamond: 'M12 3l9 9-9 9-9-9z',
  search: 'M10.5 4a6.5 6.5 0 100 13 6.5 6.5 0 000-13zM15.5 15.5L21 21',
  sparkle: 'M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z',
  magnet: 'M6 4v8a6 6 0 0012 0V4M6 4h4v8a2 2 0 004 0V4h4M6 8h4M14 8h4',
  keyboard: 'M3 6h18v12H3zM7 10h.01M11 10h.01M15 10h.01M7 14h10',
  history: 'M3 12a9 9 0 103-6.7L3 8M3 3v5h5M12 7v5l3 3',
};

export function Icon({ name, size = 16, className, filled }: { name: keyof typeof P | string; size?: number; className?: string; filled?: boolean }) {
  const d = P[name] ?? P.sparkle;
  const fill = filled || name === 'play' || name === 'pause' || name === 'stepBack' || name === 'stepFwd' || name === 'toStart' || name === 'toEnd' || name === 'diamond';
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={fill ? 0 : 1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}
