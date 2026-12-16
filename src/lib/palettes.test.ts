import { describe, expect, it } from 'vitest';
import { contrast, decorImage, isPalette, PALETTES, paletteVars } from './palettes';

describe('colour palettes', () => {
  it('every made palette keeps text on its accent readable (4.5:1), in light and dark', () => {
    for (const p of PALETTES) {
      const v = paletteVars(p);
      if (!v) continue;
      // Midnight is always dark: its light colours are never shown.
      const modes = p.alwaysDark ? [v.dark] : [v.light, v.dark];
      for (const mode of modes) {
        expect(contrast(mode.accent, mode['accent-text']), `${p.id} accent`).toBeGreaterThanOrEqual(4.5);
        expect(contrast(mode['fab-bg'], mode['fab-fg']), `${p.id} + button`).toBeGreaterThanOrEqual(4.5);
      }
      // The accent stands out from the page (links, selected items, ticks): 3:1.
      if (!p.alwaysDark) expect(contrast(v.light.accent, v.light.bg), `${p.id} accent on light page`).toBeGreaterThanOrEqual(3);
      expect(contrast(v.dark.accent, v.dark.bg), `${p.id} accent on dark page`).toBeGreaterThanOrEqual(3);
    }
  });

  it('has unique ids, and remembers only real ones', () => {
    expect(new Set(PALETTES.map((p) => p.id)).size).toBe(PALETTES.length);
    expect(isPalette('lilac')).toBe(true);
    expect(isPalette('neon')).toBe(false);
  });

  it('draws a motif for each themed palette', () => {
    for (const p of PALETTES.filter((x) => x.decor)) {
      const img = decorImage(p.decor!, p.accent!, 0.2);
      expect(img.startsWith('url("data:image/svg+xml,')).toBe(true);
      expect(decodeURIComponent(img).length).toBeGreaterThan(200);
    }
  });
});
