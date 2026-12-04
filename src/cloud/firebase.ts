/**
 * Loads Firebase the first time the cloud is needed, so people who never sign
 * in don't download or start any of it.
 */
import type { FirebaseApp } from 'firebase/app';
import type { Auth } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';
import { isNative } from '../lib/platform';
import { firebaseConfig } from './firebaseConfig';

export interface Firebase {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
  authMod: typeof import('firebase/auth');
  fsMod: typeof import('firebase/firestore');
}

let loaded: Promise<Firebase> | null = null;

export function getFirebase(): Promise<Firebase> {
  loaded ??= (async () => {
    const [{ initializeApp }, authMod, fsMod] = await Promise.all([import('firebase/app'), import('firebase/auth'), import('firebase/firestore')]);
    const app = initializeApp(firebaseConfig);
    // In the phone's WebView there are no pop-ups: the Google account picker is native, and
    // only the stored sign-in is needed here.
    const auth = isNative
      ? authMod.initializeAuth(app, { persistence: [authMod.indexedDBLocalPersistence, authMod.browserLocalPersistence] })
      : authMod.getAuth(app);
    // Our own database on the device is the working copy and remembers unsent changes,
    // so Firestore only needs its in-memory cache.
    const db = fsMod.initializeFirestore(app, { localCache: fsMod.memoryLocalCache(), ignoreUndefinedProperties: true });
    return { app, auth, db, authMod, fsMod };
  })().catch((e) => {
    loaded = null; // try again next time (e.g. the chunk could not be fetched while offline)
    throw e;
  });
  return loaded;
}
