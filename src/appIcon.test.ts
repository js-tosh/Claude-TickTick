import { describe, expect, it } from 'vitest';

/** The logo (branding/logo.webp) on the phone and on the website. */
const files = import.meta.glob(
  ['../android/app/src/main/res/mipmap-anydpi-v26/*.xml', '../android/app/src/main/res/drawable/ic_launcher_background.xml', '../index.html', '../vite.config.ts'],
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>;
const file = (suffix: string) => Object.entries(files).find(([path]) => path.endsWith(suffix))?.[1] ?? '';
const pictures = import.meta.glob(['../public/icons/*.png', '../android/app/src/main/res/mipmap-*/ic_launcher*.png'], { query: '?url', import: 'default', eager: true });
const has = (suffix: string) => Object.keys(pictures).some((p) => p.endsWith(suffix));

describe('the app icon', () => {
  it('on Android: the green gradient behind the drawing, at every density', () => {
    for (const f of ['ic_launcher.xml', 'ic_launcher_round.xml']) {
      expect(file(f)).toContain('@drawable/ic_launcher_background');
      expect(file(f)).toContain('@mipmap/ic_launcher_foreground');
    }
    expect(file('drawable/ic_launcher_background.xml')).toContain('<gradient');
    for (const d of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) {
      for (const n of ['ic_launcher', 'ic_launcher_round', 'ic_launcher_foreground']) expect(has(`mipmap-${d}/${n}.png`)).toBe(true);
    }
  });

  it('on the website: every picture the page and its manifest name exists', () => {
    const named = [...(file('index.html') + file('vite.config.ts')).matchAll(/icons\/([\w-]+\.png)/g)].map((m) => m[1]);
    expect(named.length).toBeGreaterThanOrEqual(5);
    for (const n of named) expect(has(`public/icons/${n}`)).toBe(true);
  });
});
