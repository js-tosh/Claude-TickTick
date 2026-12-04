/**
 * The cloud account: email + password, or Google. Firebase is only loaded once
 * someone has signed in on this device (or opens the sign-in screen).
 */
import { isNative } from '../lib/platform';
import { getFirebase } from './firebase';
import { createStore, useStore } from './store';

export interface CloudUser {
  uid: string;
  email: string | null;
  name: string | null;
  /** Google accounts always are; an email + password account is after the link in the email is opened. */
  emailVerified: boolean;
}

export interface AuthState {
  /** off: never signed in here · checking: restoring the sign-in · signedOut · signedIn */
  status: 'off' | 'checking' | 'signedOut' | 'signedIn';
  user: CloudUser | null;
}

const FLAG = 'tt.cloud.on';

function remembered(): boolean {
  try {
    return localStorage.getItem(FLAG) === '1';
  } catch {
    return false;
  }
}

function remember(on: boolean) {
  try {
    if (on) localStorage.setItem(FLAG, '1');
    else localStorage.removeItem(FLAG);
  } catch {
    /* private mode: the sign-in simply isn't re-checked on the next start */
  }
}

export const authStore = createStore<AuthState>({ status: remembered() ? 'checking' : 'off', user: null });

export function useAuth(): AuthState {
  return useStore(authStore);
}

/** Callbacks for when the signed-in user appears or goes away (the sync starts and stops here). */
let onUser: (user: CloudUser | null) => void = () => undefined;
export function setUserHandler(fn: (user: CloudUser | null) => void) {
  onUser = fn;
}

let listening: Promise<void> | null = null;

/** Start following the sign-in state (loads Firebase). Safe to call many times. */
export function connectAuth(): Promise<void> {
  listening ??= (async () => {
    const { auth, authMod } = await getFirebase();
    authMod.onAuthStateChanged(auth, (u) => {
      if (u) {
        const user: CloudUser = { uid: u.uid, email: u.email, name: u.displayName, emailVerified: u.emailVerified };
        remember(true);
        authStore.set({ status: 'signedIn', user });
        onUser(user);
      } else {
        authStore.set({ status: remembered() ? 'signedOut' : 'off', user: null });
        onUser(null);
      }
    });
  })().catch((e) => {
    listening = null;
    // Could not load (offline on the very first start): stay as we were.
    if (authStore.get().status === 'checking') authStore.set({ status: 'signedOut', user: null });
    throw e;
  });
  return listening;
}

/** Called once when the app starts: if this device signed in before, pick the session back up. */
export function startCloud() {
  if (remembered()) void connectAuth().catch(() => undefined);
}

export async function signInWithEmail(email: string, password: string): Promise<void> {
  const { auth, authMod } = await getFirebase();
  await connectAuth();
  await authMod.signInWithEmailAndPassword(auth, email.trim(), password);
}

export async function createAccount(email: string, password: string): Promise<void> {
  const { auth, authMod } = await getFirebase();
  await connectAuth();
  const created = await authMod.createUserWithEmailAndPassword(auth, email.trim(), password);
  // Invitations are only handed to a verified address, so ask for the check straight away.
  await authMod.sendEmailVerification(created.user).catch(() => undefined);
}

/** Send the "confirm your email" message again. */
export async function resendVerification(): Promise<void> {
  const { auth, authMod } = await getFirebase();
  if (auth.currentUser) await authMod.sendEmailVerification(auth.currentUser);
}

/**
 * After the link in the email was opened: ask Firebase again, and refresh the sign-in so the cloud
 * sees the verified address. Resolves true if it is verified now.
 */
export async function refreshVerification(): Promise<boolean> {
  const { auth } = await getFirebase();
  const u = auth.currentUser;
  if (!u) return false;
  await u.reload();
  await u.getIdToken(true);
  const current = authStore.get();
  if (current.user) authStore.set({ ...current, user: { ...current.user, emailVerified: u.emailVerified } });
  return u.emailVerified;
}

export async function signInWithGoogle(): Promise<void> {
  const { auth, authMod } = await getFirebase();
  await connectAuth();
  if (isNative) {
    // The phone shows its own Google account picker and hands back an ID token for Firebase.
    const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication');
    const result = await FirebaseAuthentication.signInWithGoogle();
    const idToken = result.credential?.idToken;
    if (!idToken) throw Object.assign(new Error('No Google token'), { code: 'tt/no-google-token' });
    await authMod.signInWithCredential(auth, authMod.GoogleAuthProvider.credential(idToken));
  } else {
    await authMod.signInWithPopup(auth, new authMod.GoogleAuthProvider());
  }
}

export async function sendPasswordReset(email: string): Promise<void> {
  const { auth, authMod } = await getFirebase();
  await authMod.sendPasswordResetEmail(auth, email.trim());
}

/** Plain sign-out of Firebase. (Clearing this phone's cloud copies is done by cloud/index.ts.) */
export async function firebaseSignOut(): Promise<void> {
  const { auth, authMod } = await getFirebase();
  await authMod.signOut(auth);
  remember(false);
  authStore.set({ status: 'off', user: null });
}

/**
 * Words for a sign-in error, or null if the person simply backed out (closed the
 * Google picker), which needs no message.
 */
export function friendlyAuthError(e: unknown): string | null {
  const err = e as { code?: string; message?: string } | undefined;
  const code = String(err?.code ?? '');
  const message = String(err?.message ?? e ?? '');
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return null;
  if (/cancel/i.test(message) && !code.startsWith('auth/')) return null;
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
    case 'auth/invalid-login-credentials':
      return 'That email and password do not match an account. Check them, or create an account.';
    case 'auth/invalid-email':
      return 'That does not look like an email address.';
    case 'auth/email-already-in-use':
      return 'That email already has an account. Sign in instead, or use "Forgot password?".';
    case 'auth/weak-password':
      return 'Use a password with at least 6 characters.';
    case 'auth/missing-password':
      return 'Type a password.';
    case 'auth/too-many-requests':
      return 'Too many tries. Wait a few minutes and try again, or reset the password.';
    case 'auth/network-request-failed':
      return 'No internet connection. Try again when you are online.';
    case 'auth/operation-not-allowed':
      return 'This sign-in method is not turned on in the Firebase project (Authentication → Sign-in method).';
    case 'auth/unauthorized-domain':
      return 'This web address is not allowed to sign in yet. Add it under Authentication → Settings → Authorized domains in Firebase.';
    case 'auth/too-many-requests-verification':
      return 'Too many emails sent. Wait a few minutes and try again.';
    case 'auth/user-disabled':
      return 'This account has been disabled.';
  }
  // The Android Google picker reports setup problems in its message.
  if (/developer_error|\[10\]|\[16\]|12500|invalid sha|certificate/i.test(message)) {
    return 'Google sign-in is not set up for this build of the app (the signing fingerprints in Firebase). Email sign-in still works.';
  }
  if (/no credential available|NoCredentialException/i.test(message)) {
    return 'No Google account was found on this phone. Add one in Android settings, or sign in with email.';
  }
  return 'Could not sign in. Try again, or use email and password.';
}
