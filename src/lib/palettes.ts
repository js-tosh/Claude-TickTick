/**
 * Colour palettes (Settings → Appearance → Colours). Classic and Mellow Green have
 * hand-tuned colours in global.css. The others are made from a few colours each:
 * an accent for light mode and one for dark mode, and a tint that colours the
 * backgrounds a little. Everything else (surfaces, borders, the text on the accent)
 * is worked out here, for light and for dark, and set on the page as --pl-* / --pd-*
 * variables that global.css maps onto the app's own (see "Made palettes" there).
 *
 * "Themed" ones also draw a small motif in the corner of the list.
 */

export type Palette =
  | 'classic'
  | 'mellow'
  | 'ocean'
  | 'mint'
  | 'matcha'
  | 'sunshine'
  | 'peach'
  | 'lilac'
  | 'pearl'
  | 'pebble'
  | 'midnight'
  | 'spring'
  | 'summer'
  | 'autumn'
  | 'winter'
  | 'aurora';

export type Decor = 'spring' | 'summer' | 'autumn' | 'winter' | 'aurora';

export interface PaletteDef {
  id: Palette;
  label: string;
  group: 'colours' | 'themed';
  /** CSS background of its tile in Settings. */
  tile: string;
  /** Made palettes: accent (light mode), accent (dark mode), background tint. */
  accent?: string;
  accentDark?: string;
  tint?: string;
  /** Always dark, whatever the Theme setting (Midnight). */
  alwaysDark?: boolean;
  /** Background of the dark mode instead of the usual charcoal (Midnight: black). */
  darkBase?: string;
  decor?: Decor;
}

export const PALETTES: PaletteDef[] = [
  { id: 'classic', label: 'Classic', group: 'colours', tile: '#4772fa' },
  { id: 'mellow', label: 'Mellow Green', group: 'colours', tile: 'linear-gradient(135deg, #1b5e48 0%, #1b5e48 55%, #cdeb6b 55%)' },
  { id: 'ocean', label: 'Ocean', group: 'colours', tile: 'linear-gradient(160deg, #b5effa, #6fc6dc)', accent: '#0b7f99', accentDark: '#4cc6de', tint: '#4fc3dc' },
  { id: 'mint', label: 'Mint', group: 'colours', tile: 'linear-gradient(160deg, #c9f3e3, #63cfae)', accent: '#0b7a5f', accentDark: '#4fd1ad', tint: '#55d0ad' },
  { id: 'matcha', label: 'Matcha', group: 'colours', tile: 'linear-gradient(160deg, #e4efd0, #b3cf92)', accent: '#557a2a', accentDark: '#a8cc74', tint: '#a9c97e' },
  { id: 'sunshine', label: 'Sunshine', group: 'colours', tile: 'linear-gradient(160deg, #fde9b8, #f7b971)', accent: '#b25d00', accentDark: '#f5b35a', tint: '#f6bf62' },
  { id: 'peach', label: 'Peach', group: 'colours', tile: 'linear-gradient(160deg, #ffd9e5, #ee9fbd)', accent: '#c23f6d', accentDark: '#f392b3', tint: '#f3a3bf' },
  { id: 'lilac', label: 'Lilac', group: 'colours', tile: 'linear-gradient(160deg, #eadffc, #b4acf4)', accent: '#6b4fd0', accentDark: '#ab97f5', tint: '#b8a6f3' },
  { id: 'pearl', label: 'Pearl', group: 'colours', tile: 'linear-gradient(160deg, #fbfbfb, #e4e4e6)', accent: '#3f4a5a', accentDark: '#c8cdd6', tint: '#c9ccd3' },
  { id: 'pebble', label: 'Pebble', group: 'colours', tile: 'linear-gradient(160deg, #9a9ea4, #6c7177)', accent: '#4f5b66', accentDark: '#b3bcc6', tint: '#8f979f' },
  {
    id: 'midnight',
    label: 'Midnight',
    group: 'colours',
    tile: 'radial-gradient(circle at 30% 78%, #9a7cff 0 6%, transparent 7%), radial-gradient(circle at 50% 78%, #9a7cff 0 6%, transparent 7%), radial-gradient(circle at 70% 78%, #9a7cff 0 6%, transparent 7%), #000',
    accent: '#9a7cff',
    accentDark: '#9a7cff',
    tint: '#7c5cff',
    alwaysDark: true,
    darkBase: '#000000',
  },
  { id: 'spring', label: 'Spring', group: 'themed', tile: 'linear-gradient(160deg, #e6f6d6, #b9e39a)', accent: '#367a27', accentDark: '#8fd16f', tint: '#a8dc86', decor: 'spring' },
  { id: 'summer', label: 'Summer', group: 'themed', tile: 'linear-gradient(170deg, #c7f0fb, #7fd0ee)', accent: '#0a78a8', accentDark: '#57c3ea', tint: '#7fd0ee', decor: 'summer' },
  { id: 'autumn', label: 'Autumn', group: 'themed', tile: 'linear-gradient(160deg, #ffe2cc, #f4ad7c)', accent: '#b4501a', accentDark: '#f39a5f', tint: '#f2b48a', decor: 'autumn' },
  { id: 'winter', label: 'Winter', group: 'themed', tile: 'linear-gradient(170deg, #e4ecfc, #b2c6f2)', accent: '#3a63b8', accentDark: '#8eaaf0', tint: '#b6c8f3', decor: 'winter' },
  { id: 'aurora', label: 'Aurora', group: 'themed', tile: 'linear-gradient(135deg, #6c8cf5, #9ee6c9 60%, #b7f07a)', accent: '#2f6fd1', accentDark: '#7fb2ff', tint: '#8fd9c4', decor: 'aurora' },
];

export const PALETTE_IDS = PALETTES.map((p) => p.id);
export const paletteDef = (id: Palette): PaletteDef => PALETTES.find((p) => p.id === id) ?? PALETTES[0];
export const isPalette = (v: unknown): v is Palette => typeof v === 'string' && (PALETTE_IDS as string[]).includes(v);

// ---- colour arithmetic -----------------------------------------------------------------------

type RGB = [number, number, number];
const parse = (hex: string): RGB => {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
};
const toHex = (c: RGB) => '#' + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
/** `amount` (0–1) of `a` over `b`. */
export const mix = (a: string, b: string, amount: number): string => {
  const x = parse(a), y = parse(b);
  return toHex([0, 1, 2].map((i) => x[i] * amount + y[i] * (1 - amount)) as RGB);
};
const rgba = (hex: string, alpha: number) => `rgba(${parse(hex).join(', ')}, ${alpha})`;

const luminance = (hex: string) => {
  const [r, g, b] = parse(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** WCAG contrast ratio of two colours. */
export const contrast = (a: string, b: string) => {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
};
/** White or near-black, whichever reads better on `bg`. */
export const onColour = (bg: string) => (contrast(bg, '#ffffff') >= contrast(bg, '#14161a') ? '#ffffff' : '#14161a');

// ---- the variables ---------------------------------------------------------------------------

export type Vars = Record<string, string>;

/** The light and dark colours of a made palette (null for the hand-tuned ones). */
export function paletteVars(def: PaletteDef): { light: Vars; dark: Vars } | null {
  if (!def.accent || !def.accentDark || !def.tint) return null;
  const { accent, accentDark, tint } = def;
  const white = '#ffffff';
  const light: Vars = {
    accent,
    'accent-soft': rgba(accent, 0.13),
    'accent-text': onColour(accent),
    bg: mix(tint, white, 0.14),
    'bg-sidebar': mix(tint, white, 0.24),
    'bg-elev': white,
    'bg-hover': mix(tint, white, 0.3),
    'bg-active': mix(accent, white, 0.17),
    'bg-input': mix(tint, '#f3f4f6', 0.2),
    'bg-card': white,
    border: mix(tint, '#e5e7eb', 0.3),
    'border-strong': mix(tint, '#d1d5db', 0.32),
    // Icons of things you tap: the accent, deepened toward the text so they stay calm.
    'nav-icon': mix(accent, '#1f2329', 0.7),
    // The side panel and the page: a soft wash of the colour, stronger at the bottom.
    'sidebar-paint': `linear-gradient(180deg, ${mix(tint, white, 0.26)}, ${mix(accent, mix(tint, white, 0.3), 0.12)})`,
    'page-paint': `linear-gradient(180deg, ${mix(tint, white, 0.16)}, ${mix(accent, mix(tint, white, 0.18), 0.07)})`,
    'fab-bg': accent,
    'fab-fg': onColour(accent),
    'fab-shadow': rgba(accent, 0.42),
    'ring-empty': mix(tint, '#d5d9e0', 0.3),
    'ring-empty-fill': mix(tint, '#eceef2', 0.18),
    'theme-color': accent,
  };
  const base = def.darkBase ?? '#141317';
  const lift = def.darkBase ? 0.05 : 0;
  const darkSurface = (n: number) => mix(tint, mix('#ffffff', base, n + lift), def.darkBase ? 0.07 : 0.11);
  const dark: Vars = {
    accent: accentDark,
    'accent-soft': rgba(accentDark, 0.18),
    'accent-text': onColour(accentDark),
    bg: mix(tint, base, def.darkBase ? 0 : 0.08),
    'bg-sidebar': darkSurface(0.025),
    'bg-elev': darkSurface(0.06),
    'bg-hover': darkSurface(0.09),
    'bg-active': mix(accentDark, base, 0.2),
    'bg-input': darkSurface(0.1),
    'bg-card': darkSurface(0.06),
    border: darkSurface(0.12),
    'border-strong': darkSurface(0.19),
    'fab-bg': accentDark,
    'fab-fg': onColour(accentDark),
    'fab-shadow': 'rgba(0, 0, 0, 0.5)',
    'ring-empty': darkSurface(0.2),
    'ring-empty-fill': darkSurface(0.11),
    'nav-icon': mix(accentDark, '#e8eaed', 0.75),
    'sidebar-paint': `linear-gradient(180deg, ${darkSurface(0.03)}, ${mix(accentDark, darkSurface(0.03), 0.08)})`,
    'page-paint': `linear-gradient(180deg, ${mix(tint, base, def.darkBase ? 0 : 0.08)}, ${mix(accentDark, mix(tint, base, def.darkBase ? 0 : 0.08), def.darkBase ? 0.04 : 0.06)})`,
    'theme-color': mix(tint, base, def.darkBase ? 0 : 0.08),
  };
  return { light, dark };
}

// ---- motifs for the themed palettes ----------------------------------------------------------

/** A small drawing for the top-right corner of the list (an SVG data URL), in `ink` at `alpha`. */
export function decorImage(decor: Decor, ink: string, alpha: number): string {
  const a = alpha;
  const shapes: Record<Decor, string> = {
    spring: [
      flower(190, 34, 13, ink, a),
      flower(226, 78, 9, ink, a * 0.8),
      flower(150, 88, 7, ink, a * 0.7),
      leaf(205, 120, 30, ink, a * 0.7),
      leaf(120, 40, -40, ink, a * 0.55),
    ].join(''),
    summer: [0, 1, 2, 3]
      .map((i) => `<path d="M${40 + i * 12} ${30 + i * 26} q20 -12 40 0 t40 0 t40 0 t40 0" fill="none" stroke="${ink}" stroke-opacity="${(a * (1 - i * 0.18)).toFixed(2)}" stroke-width="5" stroke-linecap="round"/>`)
      .join('') + `<circle cx="222" cy="30" r="16" fill="${ink}" fill-opacity="${(a * 0.7).toFixed(2)}"/>`,
    autumn: [leaf(196, 40, 25, ink, a, 1.3), leaf(150, 92, -35, ink, a * 0.8, 1), leaf(228, 104, 70, ink, a * 0.7, 0.9), leaf(110, 34, 120, ink, a * 0.55, 0.8)].join(''),
    winter: [flake(196, 44, 20, ink, a), flake(140, 98, 13, ink, a * 0.8), flake(232, 108, 10, ink, a * 0.7), flake(100, 36, 8, ink, a * 0.6)].join('') + dots(ink, a * 0.6),
    aurora: [0, 1, 2]
      .map((i) => `<path d="M${10 + i * 20} ${150 - i * 30} C 80 ${60 - i * 20}, 160 ${130 - i * 30}, 260 ${20 - i * 10}" fill="none" stroke="${ink}" stroke-opacity="${(a * (0.9 - i * 0.22)).toFixed(2)}" stroke-width="${14 - i * 3}" stroke-linecap="round"/>`)
      .join(''),
  };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="260" height="150" viewBox="0 0 260 150">${shapes[decor]}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

function flower(x: number, y: number, r: number, ink: string, a: number) {
  const petals = [0, 72, 144, 216, 288]
    .map((deg) => {
      const rad = (deg * Math.PI) / 180;
      return `<circle cx="${(x + Math.cos(rad) * r).toFixed(1)}" cy="${(y + Math.sin(rad) * r).toFixed(1)}" r="${(r * 0.72).toFixed(1)}" fill="${ink}" fill-opacity="${a.toFixed(2)}"/>`;
    })
    .join('');
  return petals + `<circle cx="${x}" cy="${y}" r="${(r * 0.5).toFixed(1)}" fill="#ffffff" fill-opacity="${Math.min(1, a * 1.6).toFixed(2)}"/>`;
}

function leaf(x: number, y: number, rot: number, ink: string, a: number, s = 1) {
  return `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})"><path d="M0 -22 C 14 -12 14 12 0 22 C -14 12 -14 -12 0 -22 Z" fill="${ink}" fill-opacity="${a.toFixed(2)}"/><path d="M0 -18 L0 26" stroke="#ffffff" stroke-opacity="${Math.min(1, a * 1.4).toFixed(2)}" stroke-width="2"/></g>`;
}

function flake(x: number, y: number, r: number, ink: string, a: number) {
  const arms = [0, 60, 120]
    .map((deg) => `<line x1="${-r}" y1="0" x2="${r}" y2="0" transform="rotate(${deg})"/>`)
    .join('');
  return `<g transform="translate(${x} ${y})" stroke="${ink}" stroke-opacity="${a.toFixed(2)}" stroke-width="3" stroke-linecap="round">${arms}</g>`;
}

function dots(ink: string, a: number) {
  return [
    [170, 20],
    [120, 70],
    [210, 80],
    [70, 110],
    [250, 140],
    [160, 135],
  ]
    .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3" fill="${ink}" fill-opacity="${a.toFixed(2)}"/>`)
    .join('');
}

export interface WidgetColours {
  accent: string;
  accentDark: string;
  /** The handwriting widget's pad. */
  soft: string;
  softDark: string;
  /** The widget card, tinted like the app's side panel. */
  bg: string;
  bgDark: string;
  /** Empty progress rings and bars. */
  track: string;
  trackDark: string;
}

/** What the home-screen widgets need of the palette: accent, card and track colours, light and dark. */
export function widgetAccent(id: Palette): WidgetColours | null {
  const def = paletteDef(id);
  const v = paletteVars(def);
  if (!v || !def.accent || !def.accentDark || !def.tint) return null;
  return {
    accent: def.accent,
    accentDark: def.accentDark,
    soft: mix(def.tint, '#ffffff', 0.3),
    softDark: mix(def.accentDark, v.dark['bg-elev'], 0.25),
    bg: v.light['bg-sidebar'],
    bgDark: v.dark['bg-elev'],
    // A faint shade of the accent, so empty rings and bars still show on the tinted card.
    track: mix(def.accent, v.light['bg-sidebar'], 0.18),
    trackDark: mix(def.accentDark, v.dark['bg-elev'], 0.2),
  };
}

/** The colour band at the top of the list in themed palettes: `colour` at `alpha`, fading out. */
export function tintBand(colour: string, alpha: number): string {
  return `linear-gradient(to bottom, ${rgba(colour, alpha)}, ${rgba(colour, 0)} 200px)`;
}
