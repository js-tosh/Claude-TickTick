/**
 * Push notifications (Android): this phone's push address is saved in the cloud for the
 * account signed in here (fcmTokens/{address}), so the server (functions/index.js) can tell
 * this phone at once when someone gives this person a task. Signing out removes it.
 */
import { FocusAlarm } from './focusAlarmPlugin';
import { isNative } from './platform';
import { getFirebase } from '../cloud/firebase';

const SAVED = 'tt.pushToken';

function savedToken(): string {
  try {
    return localStorage.getItem(SAVED) ?? '';
  } catch {
    return '';
  }
}

/** Save this phone's push address for `uid` (again whenever the app starts: it can change). */
export async function registerPush(uid: string): Promise<void> {
  if (!isNative || !uid) return;
  try {
    const { token } = await FocusAlarm.pushToken();
    if (!token) return;
    const { db, fsMod } = await getFirebase();
    await fsMod.setDoc(fsMod.doc(db, 'fcmTokens', token), { uid, platform: 'android', updatedAt: Date.now() });
    const old = savedToken();
    // The phone got a new address: the old one no longer works.
    if (old && old !== token) await fsMod.deleteDoc(fsMod.doc(db, 'fcmTokens', old)).catch(() => undefined);
    localStorage.setItem(SAVED, token);
  } catch {
    // No Google Play services, offline, or not allowed yet: the phone's own check still runs.
  }
}

/** The account is gone (its push addresses with it): just forget the one saved here. */
export function forgetPushToken(): void {
  try {
    localStorage.removeItem(SAVED);
  } catch {
    /* ignore */
  }
}

/** Before signing out: this phone stops getting this account's notifications. */
export async function unregisterPush(): Promise<void> {
  if (!isNative) return;
  const token = savedToken();
  if (!token) return;
  try {
    const { db, fsMod } = await getFirebase();
    await fsMod.deleteDoc(fsMod.doc(db, 'fcmTokens', token));
  } catch {
    // offline: the server drops addresses that stop working
  }
  try {
    localStorage.removeItem(SAVED);
  } catch {
    /* ignore */
  }
}
