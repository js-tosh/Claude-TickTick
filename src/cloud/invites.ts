/**
 * Sharing a list or folder with someone, by email.
 *
 * Nothing here needs a server of our own. The owner writes an invitation document named
 * `kind:targetId:email`; the person invited, once signed in with a verified copy of that
 * address, sees it, and accepting it adds themselves to the list (or folder and its lists)
 * with the role the invitation names; the security rules check exactly that. The email is
 * written by the app and sent from the owner's own email app, so it costs nothing and comes
 * from a name the person recognises.
 */
import { liveQuery } from 'dexie';
import { db } from '../db/db';
import { locationOf, type Folder, type List, type Role } from '../db/types';
import type { CloudUser } from './auth';
import { getFirebase } from './firebase';
import { WEB_URL } from './firebaseConfig';
import { createStore, useStore } from './store';
import { flushSync } from './sync';

export interface Invite {
  /** `kind:targetId:email`, which is also the document's name. */
  key: string;
  kind: 'list' | 'folder';
  targetId: string;
  targetName: string;
  /** Lower case. */
  email: string;
  role: Role;
  ownerId: string;
  ownerName: string | null;
  ownerEmail: string | null;
  status: 'pending';
  /** For a folder: the lists in it, so the person can be added to each. */
  listIds: string[];
  createdAt: number;
  updatedAt: number;
}

export interface InvitesState {
  /** Invitations to me, from other people. */
  incoming: Invite[];
  /** Invitations I sent that are still waiting. */
  outgoing: Invite[];
}

export const invitesStore = createStore<InvitesState>({ incoming: [], outgoing: [] });

export function useInvites(): InvitesState {
  return useStore(invitesStore);
}

export const inviteKey = (kind: 'list' | 'folder', targetId: string, email: string) => `${kind}:${targetId}:${email.trim().toLowerCase()}`;

export function isEmail(text: string): boolean {
  return /^[^\s@/]+@[^\s@/]+\.[^\s@/]{2,}$/.test(text.trim());
}

// ---------------------------------------------------------------------------
// The words of the email
// ---------------------------------------------------------------------------

export interface InviteMessage {
  subject: string;
  body: string;
}

export function inviteMessage(invite: Pick<Invite, 'kind' | 'targetName' | 'email' | 'role' | 'ownerName'>, ownerName?: string | null): InviteMessage {
  const from = ownerName || invite.ownerName || 'A friend';
  const what = invite.kind === 'folder' ? 'the folder' : 'the list';
  const can = invite.role === 'edit' ? 'You will be able to add and change tasks and notes in it.' : 'You will be able to look at it.';
  return {
    subject: `${from} shared "${invite.targetName}" with you on Just Task-it`,
    body: [
      'Hi!',
      '',
      `${from} invited you to ${what} "${invite.targetName}" on Just Task-it. ${can}`,
      '',
      'To open it:',
      '1. Open the Just Task-it app on your phone, or go to ' + WEB_URL,
      `2. Sign in, or create an account, with this email address: ${invite.email}`,
      '3. Open the side menu (☰): the invitation is at the top. Tap Accept.',
      '',
      from,
    ].join('\n'),
  };
}

/** A link that opens the email app with the invitation written out, addressed to the person. */
export function mailtoUrl(message: InviteMessage, to: string): string {
  return `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(message.subject)}&body=${encodeURIComponent(message.body.replace(/\n/g, '\r\n'))}`;
}

// ---------------------------------------------------------------------------
// Following the invitations
// ---------------------------------------------------------------------------

let stopFollowing: (() => void) | null = null;
let generation = 0;

/** Start following invitations for this user (replacing any earlier ones). */
export async function startInvites(user: CloudUser): Promise<void> {
  stopInvites();
  const mine = ++generation;
  const { db: fs, fsMod } = await getFirebase();
  if (mine !== generation) return;
  const col = fsMod.collection(fs, 'invites');
  const read = (snap: { docs: { data(): unknown }[] }) => snap.docs.map((d) => d.data() as Invite).sort((a, b) => b.createdAt - a.createdAt);
  const stops: (() => void)[] = [];
  stops.push(
    fsMod.onSnapshot(
      fsMod.query(col, fsMod.where('ownerId', '==', user.uid)),
      (snap) => invitesStore.set((s) => ({ ...s, outgoing: read(snap) })),
      () => undefined,
    ),
  );
  // Only a verified address is handed invitations (the rules say the same).
  if (user.email && user.emailVerified) {
    stops.push(
      fsMod.onSnapshot(
        fsMod.query(col, fsMod.where('email', '==', user.email.trim().toLowerCase())),
        (snap) => invitesStore.set((s) => ({ ...s, incoming: read(snap).filter((i) => i.ownerId !== user.uid) })),
        () => undefined,
      ),
    );
  } else {
    invitesStore.set((s) => ({ ...s, incoming: [] }));
  }
  // New lists put into a folder that has waiting invitations need to be added to them.
  const watching = liveQuery(() => db.lists.toArray()).subscribe({ next: () => scheduleFolderCheck(user), error: () => undefined });
  stops.push(() => watching.unsubscribe());
  stopFollowing = () => stops.forEach((stop) => stop());
}

export function stopInvites(): void {
  generation++;
  stopFollowing?.();
  stopFollowing = null;
  clearTimeout(folderTimer);
  invitesStore.set({ incoming: [], outgoing: [] });
}

let folderTimer: ReturnType<typeof setTimeout> | undefined;

function scheduleFolderCheck(user: CloudUser) {
  clearTimeout(folderTimer);
  folderTimer = setTimeout(() => void keepFolderInvitesCurrent(user), 1500);
}

/** A folder invitation lists the folder's lists; keep it equal to what the folder holds now. */
async function keepFolderInvitesCurrent(user: CloudUser): Promise<void> {
  const waiting = invitesStore.get().outgoing.filter((i) => i.kind === 'folder');
  if (!waiting.length) return;
  const lists = await db.lists.toArray();
  const { db: fs, fsMod } = await getFirebase();
  for (const invite of waiting) {
    const now = lists.filter((l) => l.folderId === invite.targetId && locationOf(l) === 'cloud').map((l) => l.id).sort();
    const before = [...invite.listIds].sort();
    if (now.length === before.length && now.every((id, i) => id === before[i])) continue;
    await fsMod.updateDoc(fsMod.doc(fs, 'invites', invite.key), { listIds: now, updatedAt: Date.now() }).catch(() => undefined);
  }
  void user;
}

// ---------------------------------------------------------------------------
// What the owner does
// ---------------------------------------------------------------------------

export class ShareError extends Error {}

/**
 * Invite someone to a list or folder I own. Resolves with the saved invitation, ready to be emailed.
 * The list or folder must already be in the cloud, so it waits (a few seconds) for unsent changes.
 */
export async function sendInvite(args: { target: List | Folder; kind: 'list' | 'folder'; email: string; role: Role; owner: CloudUser }): Promise<Invite> {
  const email = args.email.trim().toLowerCase();
  if (!isEmail(email)) throw new ShareError('That does not look like an email address.');
  if (email === args.owner.email?.toLowerCase()) throw new ShareError('That is your own address.');
  if (Object.values(args.target.people ?? {}).some((p) => p.email.toLowerCase() === email)) {
    throw new ShareError(`${email} already has access. Change their role in the list of people instead.`);
  }
  if (locationOf(args.target) !== 'cloud') throw new ShareError('Only items in Cloud can be shared.');
  if (!(await flushSync(8000))) throw new ShareError('Could not reach the cloud to save the list first. Check your connection and try again.');

  let listIds: string[] = [];
  if (args.kind === 'folder') {
    const lists = await db.lists.where('folderId').equals(args.target.id).toArray();
    listIds = lists.filter((l) => locationOf(l) === 'cloud').map((l) => l.id);
  }
  const now = Date.now();
  const invite: Invite = {
    key: inviteKey(args.kind, args.target.id, email),
    kind: args.kind,
    targetId: args.target.id,
    targetName: args.target.name,
    email,
    role: args.role,
    ownerId: args.owner.uid,
    ownerName: args.owner.name ?? args.owner.email,
    ownerEmail: args.owner.email,
    status: 'pending',
    listIds,
    createdAt: now,
    updatedAt: now,
  };
  const { db: fs, fsMod } = await getFirebase();
  await fsMod.setDoc(fsMod.doc(fs, 'invites', invite.key), invite);
  return invite;
}

export async function cancelInvite(key: string): Promise<void> {
  const { db: fs, fsMod } = await getFirebase();
  await fsMod.deleteDoc(fsMod.doc(fs, 'invites', key));
}

export async function changeInviteRole(key: string, role: Role): Promise<void> {
  const { db: fs, fsMod } = await getFirebase();
  await fsMod.updateDoc(fsMod.doc(fs, 'invites', key), { role, updatedAt: Date.now() });
}

// ---------------------------------------------------------------------------
// What the person invited does
// ---------------------------------------------------------------------------

/** Join the list (or the folder and the lists in it) with the role the invitation names. */
export async function acceptInvite(invite: Invite, me: CloudUser): Promise<void> {
  if (!me.email) throw new ShareError('Sign in with the email address that was invited.');
  if (!me.emailVerified) throw new ShareError('Verify your email address first (Settings → Cloud account).');
  const { db: fs, fsMod, auth } = await getFirebase();
  const person = { email: me.email.trim().toLowerCase(), name: me.name ?? null, role: invite.role };
  const all: [string, string][] =
    invite.kind === 'folder' ? [['folders', invite.targetId], ...invite.listIds.map((id) => ['lists', id] as [string, string])] : [['lists', invite.targetId]];
  const joining = () => ({ [`people.${me.uid}`]: person, memberIds: fsMod.arrayUnion(me.uid), updatedAt: Date.now() });
  const inviteRef = fsMod.doc(fs, 'invites', invite.key);

  // The rules check the "verified" mark in the sign-in itself: an address confirmed after signing
  // in only counts once the sign-in is renewed.
  const u = auth.currentUser;
  if (u && !(await u.getIdTokenResult()).claims.email_verified) await u.getIdToken(true).catch(() => undefined);

  // Already in some of them (e.g. a list shared on its own before its folder was): the rules only let
  // someone join what they are not in yet, so those are left out. Ones I can't read I'm not in.
  const isIn = await Promise.all(
    all.map(([coll, id]) =>
      fsMod
        .getDoc(fsMod.doc(fs, coll, id))
        .then((d) => d.exists() && ((d.data().memberIds as string[] | undefined) ?? []).includes(me.uid))
        .catch(() => false),
    ),
  );
  const targets = all.filter((_, i) => !isIn[i]);

  try {
    const batch = fsMod.writeBatch(fs);
    for (const [coll, id] of targets) batch.update(fsMod.doc(fs, coll, id), joining());
    batch.delete(inviteRef);
    await batch.commit();
    return;
  } catch (e) {
    const code = codeOf(e);
    if (!code.includes('not-found') && !code.includes('permission-denied')) throw e;
  }
  // Something in it was deleted or changed since the invitation was sent: join what can still be joined.
  let joined = isIn.filter(Boolean).length;
  for (const [coll, id] of targets) {
    try {
      await fsMod.updateDoc(fsMod.doc(fs, coll, id), joining());
      joined++;
    } catch {
      /* gone, or no longer offered */
    }
  }
  if (!joined) {
    throw new ShareError(`This invitation can't be accepted any more (“${invite.targetName}” was deleted or changed). Ask for a new one, or decline it.`);
  }
  await fsMod.deleteDoc(inviteRef).catch(() => undefined);
}

const codeOf = (e: unknown) => String((e as { code?: string })?.code ?? '');

/** Plain words for a failed accept, decline or invite. */
export function inviteErrorText(e: unknown, doing: string): string {
  if (e instanceof ShareError) return e.message;
  const code = codeOf(e);
  if (code.includes('permission-denied')) return `Could not ${doing}: the cloud refused. Ask for a new invitation, or decline this one.`;
  if (code.includes('unauthenticated')) return `Could not ${doing}: sign in again (Settings → Cloud account).`;
  return `Could not ${doing}. Check your connection and try again.`;
}

export async function declineInvite(invite: Invite): Promise<void> {
  await cancelInvite(invite.key);
}

// ---------------------------------------------------------------------------
// Sending the email
// ---------------------------------------------------------------------------

/** Open the email app with the invitation written out and addressed. */
export function openEmailApp(invite: Invite, ownerName?: string | null): void {
  const url = mailtoUrl(inviteMessage(invite, ownerName), invite.email);
  const a = document.createElement('a');
  a.href = url;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** Offer the invitation to any app (messages, WhatsApp...), or copy it where sharing is not available. */
export async function shareInviteText(invite: Invite, ownerName?: string | null): Promise<'shared' | 'copied' | 'cancelled'> {
  const message = inviteMessage(invite, ownerName);
  const text = `${message.subject}\n\n${message.body}`;
  try {
    const { Share } = await import('@capacitor/share');
    if ((await Share.canShare()).value) {
      await Share.share({ title: message.subject, text: message.body, dialogTitle: 'Send the invitation' });
      return 'shared';
    }
  } catch (e) {
    if (/cancel/i.test(String((e as Error)?.message))) return 'cancelled';
  }
  await navigator.clipboard.writeText(text);
  return 'copied';
}
