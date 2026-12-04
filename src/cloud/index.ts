/**
 * Cloud, as the rest of the app sees it: start it once, then use useAuth()
 * (who is signed in) and useSyncStatus() (is everything saved). The sign-in
 * and the sync are separate modules; this joins them.
 */
import { setUserHandler, startCloud, firebaseSignOut } from './auth';
import { flushSync, forgetAccount, purgeCloudData, startSync, stopSync, unsyncedCount } from './sync';

export { useAuth, startCloud, signInWithEmail, createAccount, signInWithGoogle, sendPasswordReset, friendlyAuthError } from './auth';
export type { CloudUser, AuthState } from './auth';
export { useSyncStatus, unsyncedCount } from './sync';
export type { SyncStatus } from './sync';

// When a user appears (sign-in, or the saved sign-in coming back) their cloud items start syncing; when they go, it stops.
setUserHandler((user) => {
  if (user) void startSync(user);
  else stopSync();
});

/** Call once when the app starts. Does nothing unless this device has signed in before. */
export function bootCloud(): void {
  startCloud();
}

/**
 * Sign out. First tries to send anything unsent, then removes this phone's
 * copies of the Cloud lists (they stay in the account), so the next person to
 * sign in here starts clean.
 */
export async function signOutAndClear(): Promise<void> {
  await flushSync(6000);
  stopSync();
  await purgeCloudData();
  forgetAccount();
  await firebaseSignOut();
}

/** How many changes on this phone the cloud has not confirmed yet, for the sign-out warning. */
export function pendingChanges(): Promise<number> {
  return unsyncedCount();
}
