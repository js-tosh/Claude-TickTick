import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { UIProvider, applyPalette, applyTheme, effectiveTheme } from './state/ui';
import { isPalette } from './lib/palettes';
import { isNative, requestPersistentStorage } from './lib/platform';
import { bootCloud } from './cloud';
import { bootCalendars } from './state/calendarEvents';
import { pruneAttachments } from './db/attachments';
import './styles/global.css';

// Apply the saved theme and colours before first paint to avoid a flash.
try {
  const savedPalette = JSON.parse(localStorage.getItem('tt.palette') ?? 'null') as unknown;
  const palette = isPalette(savedPalette) ? savedPalette : 'classic';
  const saved = localStorage.getItem('tt.theme');
  applyTheme(effectiveTheme(saved ? JSON.parse(saved) : 'system', palette));
  applyPalette(palette);
} catch {
  /* ignore */
}

// The service worker is only for the installable web version. Inside the
// Android app the files already ship with the APK, and a service worker there
// could keep serving an old version after an update.
if (!isNative) {
  void import('virtual:pwa-register').then(({ registerSW }) => registerSW({ immediate: true }));
  requestPersistentStorage();
}

// Pick the cloud sign-in back up if this device used it before (loads nothing otherwise).
bootCloud();
// Read the phone's calendar events if they were switched on (Android only).
bootCalendars();
// Drop photos and files whose task is gone (e.g. deleted by someone else in a shared list).
setTimeout(() => void pruneAttachments().catch(() => undefined), 8000);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <UIProvider>
      <App />
    </UIProvider>
  </StrictMode>,
);
