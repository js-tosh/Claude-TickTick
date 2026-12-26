import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { execSync } from 'node:child_process';

/** Which build this is (shown in Settings → About), so you can tell an old copy from a new one. */
function buildId(): string {
  let sha = process.env.GITHUB_SHA ?? '';
  if (!sha) {
    try {
      sha = execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    } catch {
      sha = 'dev';
    }
  }
  return `${new Date().toISOString().slice(0, 10)} · ${sha.slice(0, 7)}`;
}

// BASE_PATH lets the same build be served from a sub-path
// (e.g. GitHub Pages at /Claude-TickTick/). Defaults to the site root.
const base = process.env.BASE_PATH ?? '/';

export default defineConfig({
  base,
  define: {
    __APP_BUILD__: JSON.stringify(buildId()),
  },
  plugins: [
    react(),
    VitePWA({
      // PWA_DISABLE=1 builds without a service worker (for hosts that don't allow one).
      disable: process.env.PWA_DISABLE === '1',
      registerType: 'autoUpdate',
      // The logo (branding/logo.webp). New file names, so browsers and installed copies fetch the new picture.
      includeAssets: ['icons/logo-32.png', 'icons/logo-180.png'],
      manifest: {
        name: 'Just Task-it',
        short_name: 'Just Task-it',
        description: 'Offline-first to-do lists with folders, tags and priorities.',
        theme_color: '#4772fa',
        background_color: '#ffffff',
        display: 'standalone',
        start_url: base,
        scope: base,
        icons: [
          { src: 'icons/logo-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/logo-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/logo-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        navigateFallback: `${base}index.html`,
        // The privacy policy and account-deletion pages are their own pages, not the app.
        navigateFallbackDenylist: [/^\/privacy/, /^\/delete-account/],
      },
    }),
  ],
  build: {
    target: 'es2022',
  },
});
