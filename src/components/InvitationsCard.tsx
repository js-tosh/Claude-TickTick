import { useState } from 'react';
import { acceptInvite, declineInvite, friendlyAuthError, refreshVerification, resendVerification, ShareError, useAuth, useInvites, type Invite } from '../cloud';
import { useUI } from '../state/ui';

/** Invitations other people sent me: accept (join the list or folder) or decline. */
export function InvitationsCard() {
  const { incoming } = useInvites();
  const { user } = useAuth();
  const { showToast } = useUI();
  const [busy, setBusy] = useState<string | null>(null);
  if (!incoming.length || !user) return null;

  const accept = async (invite: Invite) => {
    setBusy(invite.key);
    try {
      await acceptInvite(invite, user);
      showToast(`Joined "${invite.targetName}"`);
    } catch (e) {
      showToast(e instanceof ShareError ? e.message : 'Could not accept the invitation. Check your connection and try again.');
    } finally {
      setBusy(null);
    }
  };

  const decline = async (invite: Invite) => {
    setBusy(invite.key);
    try {
      await declineInvite(invite);
    } catch {
      showToast('Could not decline the invitation. Try again.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div aria-label="Invitations">
      {incoming.map((invite) => (
        <div key={invite.key} className="invitation-card">
          <div className="invitation-title">
            {invite.ownerName ?? invite.ownerEmail ?? 'Someone'} invited you
          </div>
          <div className="invitation-sub">
            to the {invite.kind} “{invite.targetName}” · {invite.role === 'edit' ? 'can edit' : 'can view'}
          </div>
          <div className="btn-row">
            <button type="button" className="btn primary small" disabled={busy === invite.key} onClick={() => void accept(invite)}>
              Accept
            </button>
            <button type="button" className="btn small" disabled={busy === invite.key} onClick={() => void decline(invite)}>
              Decline
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

/** Shown to someone signed in with an email address that is not confirmed yet: invitations wait for it. */
export function VerifyNotice() {
  const { user } = useAuth();
  const { showToast } = useUI();
  const [busy, setBusy] = useState(false);
  if (!user || user.emailVerified || !user.email) return null;

  const resend = async () => {
    setBusy(true);
    try {
      await resendVerification();
      showToast(`Sent a confirmation email to ${user.email}`);
    } catch (e) {
      showToast(friendlyAuthError(e) ?? 'Could not send the email. Try again in a few minutes.');
    } finally {
      setBusy(false);
    }
  };

  const check = async () => {
    setBusy(true);
    try {
      showToast((await refreshVerification()) ? 'Email confirmed' : 'Not confirmed yet. Open the link in the email first.');
    } catch {
      showToast('Could not check. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="verify-notice" role="note">
      Confirm your email address to receive invitations. We sent a link to <strong>{user.email}</strong>.
      <div className="btn-row">
        <button type="button" className="btn small" disabled={busy} onClick={() => void check()}>
          I confirmed it
        </button>
        <button type="button" className="btn small" disabled={busy} onClick={() => void resend()}>
          Send the email again
        </button>
      </div>
    </div>
  );
}
