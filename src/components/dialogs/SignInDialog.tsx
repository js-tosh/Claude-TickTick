import { useState } from 'react';
import { createAccount, friendlyAuthError, sendPasswordReset, signInWithEmail, signInWithGoogle } from '../../cloud';
import { useUI } from '../../state/ui';
import { Modal } from '../Modal';

function GoogleG() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.4-4.1 7-10.1 7-17.6z" />
      <path fill="#FBBC05" d="M10.5 28.7a14.5 14.5 0 0 1 0-9.4l-7.9-6.1a24 24 0 0 0 0 21.6l7.9-6.1z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" />
    </svg>
  );
}

/** Sign in or create an account, with email and password or with Google. */
export function SignInDialog() {
  const { closeDialog, showToast } = useUI();
  const [mode, setMode] = useState<'signin' | 'create'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const finish = () => {
    showToast('Signed in. Cloud lists are syncing.');
    closeDialog();
  };

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      await action();
      finish();
    } catch (e) {
      const message = friendlyAuthError(e);
      if (message) setError(message);
    } finally {
      setBusy(false);
    }
  };

  const submit = () => {
    if (!email.trim()) return setError('Type your email address.');
    if (!password) return setError('Type a password.');
    void run(() => (mode === 'signin' ? signInWithEmail(email, password) : createAccount(email, password)));
  };

  const forgot = async () => {
    if (!email.trim()) return setError('Type your email address first, then tap "Forgot password?".');
    setBusy(true);
    setError(null);
    try {
      await sendPasswordReset(email);
      setInfo(`If ${email.trim()} has an account, a link to choose a new password is on its way. Check the spam folder too.`);
    } catch (e) {
      const message = friendlyAuthError(e);
      if (message) setError(message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Cloud account" onClose={closeDialog}>
      <p className="muted">Sign in to keep lists in the cloud and use them on all your devices. Lists on this phone only (Local) never leave it.</p>

      <div className="segmented full" role="tablist" aria-label="Sign in or create an account">
        <button type="button" role="tab" aria-selected={mode === 'signin'} className={mode === 'signin' ? 'on' : ''} onClick={() => setMode('signin')}>
          Sign in
        </button>
        <button type="button" role="tab" aria-selected={mode === 'create'} className={mode === 'create' ? 'on' : ''} onClick={() => setMode('create')}>
          Create account
        </button>
      </div>

      <button type="button" className="btn big auth-google" onClick={() => void run(signInWithGoogle)} disabled={busy}>
        <GoogleG /> Continue with Google
      </button>

      <div className="auth-or" aria-hidden="true">
        <span>or with email</span>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label className="field">
          <span className="field-label">Email</span>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" inputMode="email" placeholder="you@example.com" />
        </label>
        <label className="field">
          <span className="field-label">Password</span>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
            placeholder={mode === 'create' ? 'At least 6 characters' : 'Your password'}
          />
        </label>
        {error && (
          <p className="auth-error" role="alert">
            {error}
          </p>
        )}
        {info && (
          <p className="auth-info" role="status">
            {info}
          </p>
        )}
        <div className="btn-row">
          <button type="submit" className="btn primary big" disabled={busy}>
            {busy ? 'One moment…' : mode === 'signin' ? 'Sign in' : 'Create account'}
          </button>
          {mode === 'signin' && (
            <button type="button" className="btn" onClick={() => void forgot()} disabled={busy}>
              Forgot password?
            </button>
          )}
        </div>
      </form>
    </Modal>
  );
}
