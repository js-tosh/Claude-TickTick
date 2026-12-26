import { format } from 'date-fns';
import { deleteAccountAndClear, pendingChanges, signOutAndClear, useAuth, useSyncStatus } from '../cloud';
import { VerifyNotice } from './InvitationsCard';
import { useUI } from '../state/ui';
import { useAttachmentSyncStatus } from '../cloud/attachmentSync';

/** Settings → Cloud account: who is signed in and whether everything is saved. */
export function AccountSection() {
  const { openDialog, showToast } = useUI();
  const auth = useAuth();
  const sync = useSyncStatus();
  const files = useAttachmentSyncStatus();

  if (auth.status === 'checking') {
    return <p className="muted">Checking your sign-in…</p>;
  }

  if (auth.status !== 'signedIn' || !auth.user) {
    return (
      <>
        <p className="muted">
          {auth.status === 'signedOut'
            ? 'You are signed out. Cloud lists stay on this phone but are not syncing until you sign in again.'
            : 'Sign in to keep lists in the cloud and use them on all your devices. Lists marked Local stay on this phone only.'}
        </p>
        <div className="btn-row">
          <button type="button" className="btn primary" onClick={() => openDialog({ kind: 'signin' })}>
            Sign in or create account
          </button>
        </div>
      </>
    );
  }

  const who = auth.user.email ?? auth.user.name ?? 'your account';
  let line: string;
  if (sync.phase === 'error') line = sync.error ?? 'Sync problem.';
  else if (sync.phase === 'offline') line = sync.pending ? `Offline. ${sync.pending} change${sync.pending === 1 ? '' : 's'} will be sent when you are back online.` : 'Offline. Changes will sync when you are back online.';
  else if (sync.phase === 'syncing') line = `Saving ${sync.pending} change${sync.pending === 1 ? '' : 's'}…`;
  else if (sync.phase === 'starting') line = 'Connecting…';
  else line = sync.lastSyncAt ? `Up to date. Last change saved at ${format(sync.lastSyncAt, 'p')}.` : 'Up to date.';

  const signOut = async () => {
    const n = await pendingChanges();
    openDialog({
      kind: 'confirm',
      title: 'Sign out?',
      message:
        (n > 0
          ? `${n} change${n === 1 ? ' has' : 's have'} not reached the cloud yet and will be lost if you sign out now. `
          : '') +
        'Cloud lists will be removed from this phone. They stay in your account and come back when you sign in. Lists marked Local are not touched.',
      confirmLabel: 'Sign out',
      danger: n > 0,
      onConfirm: async () => {
        await signOutAndClear();
        showToast('Signed out');
      },
    });
  };

  const deleteAccount = () =>
    openDialog({
      kind: 'confirm',
      title: 'Delete your account?',
      message:
        'This permanently deletes your account and everything in your Cloud lists, including lists you shared: the people you shared them with lose them too. ' +
        'You are taken off lists other people shared with you. Lists marked Local stay on this phone. This cannot be undone.',
      confirmLabel: 'Delete account',
      danger: true,
      onConfirm: async () => {
        try {
          await deleteAccountAndClear();
          showToast('Your account was deleted');
        } catch {
          showToast('Could not delete the account. Check your connection and try again.');
        }
      },
    });

  return (
    <>
      <p>
        Signed in as <strong>{who}</strong>
      </p>
      <p className={sync.phase === 'error' ? 'auth-error' : 'muted'} role={sync.phase === 'error' ? 'alert' : undefined}>
        {line}
      </p>
      {files.on && (
        <p className={files.refused ? 'auth-error' : 'muted'} role={files.refused ? 'alert' : undefined}>
          {files.refused
            ? files.refusedWhat === 'read'
              ? 'Attachments: the cloud refused to send them here. If you just published the security rules, this clears by itself within a few minutes (or reload). Otherwise publish the latest rules in Firebase (Firestore Database → Rules).'
              : 'Attachments: the cloud refused to save one from here. If you just published the security rules, this clears by itself within a few minutes. Otherwise publish the latest rules in Firebase (Firestore Database → Rules).'
            : files.pending
              ? `Attachments: sending ${files.pending}…`
              : 'Attachments: up to date.'}
        </p>
      )}
      <VerifyNotice />
      <div className="btn-row">
        <button type="button" className="btn" onClick={() => void signOut()}>
          Sign out
        </button>
      </div>
      <details className="account-danger">
        <summary>Delete account</summary>
        <p className="muted small">
          Deletes your account and your Cloud lists for good. To keep a copy first, use Settings → Backup &amp; data.
        </p>
        <button type="button" className="btn danger" onClick={deleteAccount}>
          Delete my account…
        </button>
      </details>
    </>
  );
}
