import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { UIProvider, applyTheme } from './state/ui';
import { isNative, requestPersistentStorage } from './lib/platform';
import { bootCloud } from './cloud';
import { bootCalendars } from './state/calendarEvents';
import { pruneAttachments } from './db/attachments';
import './styles/global.css';

// Apply the saved theme before first paint to avoid a flash.
try {
  const saved = localStorage.getItem('tt.theme');
  if (saved) applyTheme(JSON.parse(saved));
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
