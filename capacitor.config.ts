/// <reference types="@capacitor-firebase/authentication" />
import type { CapacitorConfig } from '@capacitor/cli';

// The Android app is the same Vite build wrapped in a native WebView.
// Data stays on the device: IndexedDB inside the app's private storage.
const config: CapacitorConfig = {
  appId: 'com.family.tasks',
  appName: 'Just Task-it',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
  },
  plugins: {
    FirebaseAuthentication: {
      // The phone only does the Google account picker; the Firebase JS SDK (src/cloud) keeps the
      // sign-in itself, so the web and Android versions behave the same.
      skipNativeAuth: true,
      providers: ['google.com'],
    },
    LocalNotifications: {
      // res/drawable/ic_stat_tasks.xml: white check-box glyph for the status bar.
      smallIcon: 'ic_stat_tasks',
      iconColor: '#4772FA',
    },
  },
};

export default config;
