import { useState } from 'react';
import {
  cancelInvite,
  changeInviteRole,
  friendlyAuthError,
  isEmail,
  openEmailApp,
  sendInvite,
  shareInviteText,
  ShareError,
  useAuth,
  useInvites,
  type Invite,
} from '../../cloud';
import { deleteFolder, deleteList, setFolderLocation, setListLocation, setPerson } from '../../db/repo';
import { locationOf, type Folder, type List, type Person, type Role } from '../../db/types';
import { useUI } from '../../state/ui';
import { Modal } from '../Modal';

interface Props {
  target: 'list' | 'folder';
  id: string;
  lists: List[];
  folders: Folder[];
}

const ROLE_LABEL: Record<Role, string> = { edit: 'Can edit', view: 'Can view' };

function RoleSelect({ value, onChange, label }: { value: Role; onChange: (r: Role) => void; label: string }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value as Role)} aria-label={label}>
      <option value="edit">{ROLE_LABEL.edit}</option>
      <option value="view">{ROLE_LABEL.view}</option>
    </select>
  );
}

/**
 * Share a list or folder: who it is shared with and what they may do, inviting people by email,
 * and the invitations still waiting. For something shared with me: who owns it, and a way to leave.
 */
export function ShareDialog({ target, id, lists, folders }: Props) {
  const { closeDialog, openDialog, showToast } = useUI();
  const auth = useAuth();
  const { outgoing } = useInvites();
  const item: List | Folder | undefined = target === 'list' ? lists.find((l) => l.id === id) : folders.find((f) => f.id === id);
  const what = target === 'list' ? 'list' : 'folder';

  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('edit');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!item) {
    return (
      <Modal title="Share" onClose={closeDialog}>
        <p>This {what} no longer exists.</p>
      </Modal>
    );
  }

  const location = locationOf(item);
  const signedIn = auth.status === 'signedIn' && !!auth.user;
  const people = Object.entries(item.people ?? {});
  const waiting = outgoing.filter((i) => i.kind === target && i.targetId === id);
  const myName = auth.user?.name ?? auth.user?.email ?? null;

  // ---- Someone else's list or folder ---------------------------------------------------------

  if (location === 'shared') {
    const others = people.filter(([uid]) => uid !== auth.user?.uid);
    const leave = () =>
      openDialog({
        kind: 'confirm',
        title: `Leave "${item.name}"?`,
        message: `It will be removed from this phone and you will stop seeing it. ${item.ownerName ?? 'The owner'}'s ${what} is not changed, and they can invite you again.`,
        confirmLabel: `Leave ${what}`,
        danger: true,
        onConfirm: async () => {
          if (target === 'list') await deleteList(id);
          else await deleteFolder(id, false);
          showToast(`Left "${item.name}"`);
        },
      });
    return (
      <Modal title={`Sharing: ${item.name}`} onClose={closeDialog}>
        <p>
          Shared with you by <strong>{item.ownerName ?? item.ownerEmail ?? 'someone'}</strong>
          {item.ownerEmail && item.ownerName ? ` (${item.ownerEmail})` : ''}.
        </p>
        <p className="muted">{item.access === 'view' ? 'You can look at it but not change it.' : 'You can add and change tasks and notes in it.'}</p>
        {others.length > 0 && (
          <div className="people-list" aria-label="People with access">
            <div className="field-label">Also shared with</div>
            {others.map(([uid, p]) => (
              <div key={uid} className="people-row">
                <div className="people-who">
                  <div className="people-name">{p.name || p.email}</div>
                  {p.name && <div className="people-sub">{p.email}</div>}
                </div>
                <span className="muted small">{ROLE_LABEL[p.role]}</span>
              </div>
            ))}
          </div>
        )}
        <div className="btn-row">
          <button type="button" className="btn danger" onClick={leave}>
            Leave {what}
          </button>
        </div>
      </Modal>
    );
  }

  // ---- Mine, but only on this phone ------------------------------------------------------------

  if (location === 'local') {
    const moveToCloud = async () => {
      setBusy(true);
      try {
        if (target === 'list') await setListLocation(id, 'cloud');
        else await setFolderLocation(id, 'cloud');
      } finally {
        setBusy(false);
      }
    };
    return (
      <Modal title={`Share: ${item.name}`} onClose={closeDialog}>
        <p>
          To share this {what} it has to be in <strong>Cloud</strong>, so everyone sees the same one. Its {target === 'folder' ? 'lists and ' : ''}tasks will be
          uploaded to your account. Nothing else on your phone is uploaded.
        </p>
        <div className="btn-row">
          {signedIn ? (
            <button type="button" className="btn primary" onClick={() => void moveToCloud()} disabled={busy}>
              Move to Cloud and share
            </button>
          ) : (
            <button type="button" className="btn primary" onClick={() => openDialog({ kind: 'signin' })}>
              Sign in first
            </button>
          )}
        </div>
      </Modal>
    );
  }

  // ---- Mine, in the cloud: invite, and manage -------------------------------------------------------

  const emailInvite = (invite: Invite) => {
    openEmailApp(invite, myName);
  };

  const send = async () => {
    if (!auth.user) return;
    setError(null);
    if (!isEmail(email)) return setError('Type the email address of the person to invite.');
    setBusy(true);
    try {
      const invite = await sendInvite({ target: item, kind: target, email, role, owner: auth.user });
      setEmail('');
      showToast('Invitation saved. Send the email to finish.');
      emailInvite(invite);
    } catch (e) {
      setError(e instanceof ShareError ? e.message : (friendlyAuthError(e) ?? 'Could not send the invitation. Check your connection and try again.'));
    } finally {
      setBusy(false);
    }
  };

  const shareElsewhere = async (invite: Invite) => {
    try {
      const result = await shareInviteText(invite, myName);
      if (result === 'copied') showToast('Invitation text copied');
    } catch {
      showToast('Could not share the invitation');
    }
  };

  const removePerson = (uid: string, p: Person) =>
    openDialog({
      kind: 'confirm',
      title: `Remove ${p.name || p.email}?`,
      message: `They will lose access to "${item.name}"${target === 'folder' ? ' and the lists in it' : ''}. You can invite them again later.`,
      confirmLabel: 'Remove',
      danger: true,
      onConfirm: () => setPerson({ kind: target, id }, uid, null),
    });

  return (
    <Modal title={`Share: ${item.name}`} onClose={closeDialog}>
      <p className="muted">
        {target === 'folder' ? 'Everyone you add can see every list in this folder, including lists you add later. ' : ''}
        Only you can invite people or change who has access.
      </p>

      <div className="field">
        <span className="field-label">Invite by email</span>
        <form
          className="invite-form"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@example.com"
            autoComplete="off"
            inputMode="email"
            aria-label="Email address to invite"
          />
          <RoleSelect value={role} onChange={setRole} label="What they can do" />
          <button type="submit" className="btn primary" disabled={busy}>
            {busy ? 'Saving…' : 'Invite'}
          </button>
        </form>
        {error && (
          <p className="auth-error" role="alert">
            {error}
          </p>
        )}
        <span className="muted small">
          This opens your email app with the invitation ready to send. They sign in with that address and accept it at the top of the side menu; it then shows under Cloud with a +1.
        </span>
      </div>

      <div className="people-list" aria-label="People with access">
        <div className="field-label">People with access</div>
        <div className="people-row">
          <div className="people-who">
            <div className="people-name">{auth.user?.name || auth.user?.email || 'You'} (you)</div>
            {auth.user?.name && <div className="people-sub">{auth.user.email}</div>}
          </div>
          <span className="muted small">Owner</span>
        </div>
        {people.map(([uid, p]) => (
          <div key={uid} className="people-row">
            <div className="people-who">
              <div className="people-name">{p.name || p.email}</div>
              {p.name && <div className="people-sub">{p.email}</div>}
            </div>
            <RoleSelect value={p.role} label={`Role of ${p.email}`} onChange={(r) => void setPerson({ kind: target, id }, uid, { ...p, role: r })} />
            <button type="button" className="btn small" onClick={() => removePerson(uid, p)} aria-label={`Remove ${p.email}`}>
              Remove
            </button>
          </div>
        ))}
        {people.length === 0 && waiting.length === 0 && <div className="muted small">Nobody yet.</div>}
      </div>

      {waiting.length > 0 && (
        <div className="people-list" aria-label="Invitations waiting">
          <div className="field-label">Waiting to accept</div>
          {waiting.map((invite) => (
            <div key={invite.key} className="people-row" style={{ flexWrap: 'wrap' }}>
              <div className="people-who">
                <div className="people-name">{invite.email}</div>
                <div className="people-sub">Invitation sent, not accepted yet</div>
              </div>
              <RoleSelect value={invite.role} label={`Role of ${invite.email}`} onChange={(r) => void changeInviteRole(invite.key, r)} />
              <div className="invite-actions" style={{ width: '100%' }}>
                <button type="button" className="btn small" onClick={() => emailInvite(invite)}>
                  Email again
                </button>
                <button type="button" className="btn small" onClick={() => void shareElsewhere(invite)}>
                  Send another way…
                </button>
                <button type="button" className="btn small" onClick={() => void cancelInvite(invite.key)}>
                  Cancel invitation
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}
