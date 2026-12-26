/**
 * Cloud, as the rest of the app sees it: start it once, then use useAuth()
 * (who is signed in) and useSyncStatus() (is everything saved). The sign-in
 * and the sync are separate modules; this joins them.
 */
import { authStore, setUserHandler, startCloud, firebaseSignOut } from './auth';
import { startInvites, stopInvites } from './invites';
import { flushSync, forgetAccount, purgeCloudData, startSync, stopSync, unsyncedCount } from './sync';
import { setCurrentAccount } from '../db/repo';
import { watchAssignments } from '../lib/assignmentWatch';
import { forgetPushToken, unregisterPush } from '../lib/push';
import { getFirebase } from './firebase';

export {
  useAuth,
  startCloud,
  signInWithEmail,
  createAccount,
  signInWithGoogle,
  sendPasswordReset,
  friendlyAuthError,
  resendVerification,
  refreshVerification,
} from './auth';
export {
  useInvites,
  sendInvite,
  cancelInvite,
  changeInviteRole,
  acceptInvite,
  declineInvite,
  inviteErrorText,
  openEmailApp,
  shareInviteText,
  inviteMessage,
  isEmail,
  ShareError,
} from './invites';
export type { Invite } from './invites';
export type { CloudUser, AuthState } from './auth';
export { useSyncStatus, unsyncedCount } from './sync';
export type { SyncStatus } from './sync';

// When a user appears (sign-in, or the saved sign-in coming back) their cloud items start syncing; when they go, it stops.
setUserHandler((user) => {
  setCurrentAccount(user?.uid ?? null);
  if (user) {
    void startSync(user);
    void startInvites(user).catch(() => undefined);
  } else {
    stopSync();
    stopInvites();
  }
});

// Invitations are only shown to a verified address: look again as soon as it becomes one.
let wasVerified = false;
authStore.subscribe(() => {
  const { user } = authStore.get();
  const verified = !!user?.emailVerified;
  if (user && verified && !wasVerified) void startInvites(user).catch(() => undefined);
  wasVerified = verified;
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
  // This phone stops getting this account's push notifications (while still signed in, so it may).
  await unregisterPush();
  forgetAccount();
  // The phone stops looking for tasks assigned to this account.
  await watchAssignments(null);
  await firebaseSignOut();
}

/**
 * Delete the account: the server (functions/account.js) removes the person's cloud data
 * (their Cloud lists, also for the people they shared them with), takes them off lists
 * others shared with them, and deletes their sign-in. Then this phone forgets the Cloud
 * lists, as when signing out. Local lists stay. Throws when it could not be done (offline).
 */
export async function deleteAccountAndClear(): Promise<void> {
  const { app, auth } = await getFirebase();
  if (!auth.currentUser) throw new Error('Not signed in.');
  const { getFunctions, httpsCallable } = await import('firebase/functions');
  // The same region as the server code (functions/index.js, set from the database's location).
  await httpsCallable(getFunctions(app, 'us-central1'), 'deleteAccount', { timeout: 300_000 })();
  stopSync();
  await purgeCloudData();
  forgetPushToken();
  forgetAccount();
  await watchAssignments(null);
  await firebaseSignOut().catch(() => undefined);
}

/** How many changes on this phone the cloud has not confirmed yet, for the sign-out warning. */
export function pendingChanges(): Promise<number> {
  return unsyncedCount();
}
