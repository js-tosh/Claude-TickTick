/**
 * Tests the Firestore security rules (firestore.rules) against the Firestore emulator.
 *
 * In CI this runs under `firebase emulators:exec` (see .github/workflows/ci.yml), which starts the
 * emulator and sets FIRESTORE_EMULATOR_HOST. To run it yourself:
 *
 *   npx firebase-tools emulators:exec --only firestore --project rules-check "npm run test:rules"
 */
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';

const FieldValue = firebase.firestore.FieldValue;
let env;

before(async () => {
  const hostPort = (process.env.FIRESTORE_EMULATOR_HOST ?? '').split(':');
  if (hostPort.length !== 2) throw new Error('FIRESTORE_EMULATOR_HOST is not set: run this under `firebase emulators:exec`.');
  env = await initializeTestEnvironment({
    projectId: 'rules-check',
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'), host: hostPort[0], port: Number(hostPort[1]) },
  });
});

after(async () => {
  await env?.cleanup();
});

const as = (uid, email, verified = true) => env.authenticatedContext(uid, { email, email_verified: verified }).firestore();
const alice = () => as('alice', 'alice@x.com');
const bob = () => as('bob', 'bob@x.com');
const carol = () => as('carol', 'carol@x.com');
const dave = () => as('dave', 'bob@x.com', false); // signed up with Bob's address but never verified it

const list = (id, extra = {}) => ({ id, name: id, ownerId: 'alice', memberIds: ['alice'], people: {}, folderId: null, updatedAt: 1, ...extra });
const folder = (id, extra = {}) => ({ id, name: id, ownerId: 'alice', memberIds: ['alice'], people: {}, updatedAt: 1, ...extra });
const task = (id, listId, extra = {}) => ({ id, listId, title: id, ownerId: 'alice', updatedAt: 1, ...extra });
const inviteDoc = (kind, targetId, email) => `${kind}:${targetId}:${email}`;
const invite = (kind, targetId, email, role, extra = {}) => ({
  key: inviteDoc(kind, targetId, email), kind, targetId, targetName: targetId, email, role, ownerId: 'alice', status: 'pending', listIds: [], updatedAt: 1, ...extra,
});

async function seed(fn) {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => fn(ctx.firestore()));
}

/** Join a list or folder with an invitation, the way the app does it (an update, not a read-then-write). */
function join(db, coll, id, role, email = 'bob@x.com', uid = 'bob') {
  return db.collection(coll).doc(id).update({
    [`people.${uid}`]: { email, role, name: null },
    memberIds: FieldValue.arrayUnion(uid),
    updatedAt: 5,
  });
}

const leave = (db, coll, id, uid = 'bob') =>
  db.collection(coll).doc(id).update({ [`people.${uid}`]: FieldValue.delete(), memberIds: FieldValue.arrayRemove(uid), updatedAt: 9 });

describe('the owner', () => {
  it('can create, read, query, change and delete their own folder, lists and tasks', async () => {
    await seed(() => {});
    const db = alice();
    await assertSucceeds(db.collection('folders').doc('F').set(folder('F')));
    await assertSucceeds(db.collection('lists').doc('L').set(list('L')));
    await assertSucceeds(db.collection('tasks').doc('T').set(task('T', 'L')));
    await assertSucceeds(db.collection('lists').doc('L').get());
    await assertSucceeds(db.collection('lists').where('ownerId', '==', 'alice').get());
    await assertSucceeds(db.collection('lists').where('memberIds', 'array-contains', 'alice').get());
    await assertSucceeds(db.collection('folders').where('memberIds', 'array-contains', 'alice').get());
    await assertSucceeds(db.collection('tasks').where('ownerId', '==', 'alice').get());
    await assertSucceeds(db.collection('tasks').where('listId', '==', 'L').get());
    await assertSucceeds(db.collection('tasks').doc('T').update({ title: 'renamed', updatedAt: 2 }));
    await assertSucceeds(db.collection('tasks').doc('T').delete());
    await assertSucceeds(db.collection('tasks').doc('already-gone').delete());
    await assertSucceeds(db.collection('lists').doc('L').delete());
  });

  it('cannot name someone else as owner, or write a malformed list or task', async () => {
    await seed(() => {});
    const db = alice();
    await assertFails(db.collection('lists').doc('L').set(list('L', { ownerId: 'bob', memberIds: ['bob'] })));
    await assertFails(db.collection('lists').doc('L').set(list('L', { id: 'other' })));
    await assertFails(db.collection('lists').doc('L').set(list('L', { memberIds: ['bob'] })));
    await assertFails(db.collection('lists').doc('L').set(list('L', { updatedAt: 'now' })));
    await assertFails(db.collection('tasks').doc('T').set(task('T', 'missing-list')));
  });

  it('cannot hand a list over to someone else', async () => {
    await seed((db) => db.collection('lists').doc('L').set(list('L')));
    await assertFails(alice().collection('lists').doc('L').update({ ownerId: 'bob' }));
  });

  it('can still read stage-1 documents that have no people or memberIds yet', async () => {
    await seed(async (db) => {
      await db.collection('lists').doc('Old').set({ id: 'Old', name: 'Old', ownerId: 'alice', updatedAt: 1 });
      await db.collection('tasks').doc('OldT').set({ id: 'OldT', listId: 'Old', title: 'old', ownerId: 'alice', updatedAt: 1 });
    });
    const db = alice();
    await assertSucceeds(db.collection('lists').where('ownerId', '==', 'alice').get());
    await assertSucceeds(db.collection('tasks').where('ownerId', '==', 'alice').get());
    await assertSucceeds(db.collection('tasks').doc('OldT').update({ title: 'still editable', updatedAt: 2 }));
    await assertSucceeds(db.collection('lists').doc('Old').set(list('Old', { updatedAt: 3 }))); // the upgrade push
  });

  it('is the only one who can read with no sign-in: nobody signed out can do anything', async () => {
    await seed((db) => db.collection('lists').doc('L').set(list('L')));
    const anon = env.unauthenticatedContext().firestore();
    await assertFails(anon.collection('lists').doc('L').get());
    await assertFails(anon.collection('lists').doc('L').set(list('L')));
  });
});

describe('a stranger', () => {
  it('cannot read, query for or write into someone else’s list', async () => {
    await seed(async (db) => {
      await db.collection('lists').doc('L').set(list('L'));
      await db.collection('tasks').doc('T').set(task('T', 'L'));
    });
    const db = carol();
    await assertFails(db.collection('lists').doc('L').get());
    await assertFails(db.collection('tasks').doc('T').get());
    await assertFails(db.collection('tasks').where('listId', '==', 'L').get());
    await assertFails(db.collection('lists').where('ownerId', '==', 'alice').get());
    await assertSucceeds(db.collection('lists').where('memberIds', 'array-contains', 'carol').get()); // an empty answer
    await assertFails(db.collection('tasks').doc('T2').set(task('T2', 'L')));
    await assertFails(db.collection('tasks').doc('T2').set(task('T2', 'L', { ownerId: 'carol' })));
    await assertFails(db.collection('tasks').doc('T').update({ title: 'hacked', updatedAt: 9 }));
    await assertFails(db.collection('tasks').doc('T').delete());
    await assertFails(db.collection('lists').doc('L').delete());
    await assertFails(db.collection('lists').doc('L').update({ name: 'mine', updatedAt: 9 }));
  });

  it('cannot add themselves as a member without an invitation', async () => {
    await seed((db) => db.collection('lists').doc('L').set(list('L')));
    await assertFails(join(carol(), 'lists', 'L', 'edit', 'carol@x.com', 'carol'));
  });

  it('cannot read others’ invitations, create one for a list they do not own, or delete one', async () => {
    await seed(async (db) => {
      await db.collection('lists').doc('L').set(list('L'));
      await db.collection('invites').doc(inviteDoc('list', 'L', 'bob@x.com')).set(invite('list', 'L', 'bob@x.com', 'edit'));
    });
    await assertFails(carol().collection('invites').doc(inviteDoc('list', 'L', 'bob@x.com')).get());
    await assertFails(carol().collection('invites').where('email', '==', 'bob@x.com').get());
    await assertFails(
      carol().collection('invites').doc(inviteDoc('list', 'L', 'carol@x.com')).set(invite('list', 'L', 'carol@x.com', 'edit', { ownerId: 'carol' })),
    );
    await assertFails(carol().collection('invites').doc(inviteDoc('list', 'L', 'bob@x.com')).delete());
  });
});

describe('inviting', () => {
  it('lets the owner invite, change the role, and cancel', async () => {
    await seed((db) => db.collection('lists').doc('L').set(list('L')));
    const db = alice();
    const ref = db.collection('invites').doc(inviteDoc('list', 'L', 'bob@x.com'));
    await assertSucceeds(ref.set(invite('list', 'L', 'bob@x.com', 'view')));
    await assertSucceeds(ref.update({ role: 'edit', updatedAt: 2 }));
    await assertFails(ref.update({ email: 'carol@x.com' }));
    await assertFails(ref.update({ ownerId: 'bob' }));
    await assertSucceeds(db.collection('invites').where('ownerId', '==', 'alice').get());
    await assertSucceeds(ref.delete());
  });

  it('rejects an invitation with the wrong name, role, or capitals in the email', async () => {
    await seed((db) => db.collection('lists').doc('L').set(list('L')));
    const db = alice();
    await assertFails(db.collection('invites').doc('whatever').set(invite('list', 'L', 'bob@x.com', 'edit')));
    await assertFails(db.collection('invites').doc(inviteDoc('list', 'L', 'bob@x.com')).set(invite('list', 'L', 'bob@x.com', 'admin')));
    await assertFails(db.collection('invites').doc(inviteDoc('list', 'L', 'Bob@x.com')).set(invite('list', 'L', 'Bob@x.com', 'edit')));
  });

  it('shows it to the invitee (verified email) who can decline it; nobody else', async () => {
    await seed(async (db) => {
      await db.collection('lists').doc('L').set(list('L'));
      await db.collection('invites').doc(inviteDoc('list', 'L', 'bob@x.com')).set(invite('list', 'L', 'bob@x.com', 'edit'));
    });
    const key = inviteDoc('list', 'L', 'bob@x.com');
    await assertSucceeds(bob().collection('invites').where('email', '==', 'bob@x.com').get());
    await assertSucceeds(bob().collection('invites').doc(key).get());
    await assertFails(dave().collection('invites').where('email', '==', 'bob@x.com').get());
    await assertFails(bob().collection('invites').doc(key).update({ role: 'edit', status: 'accepted' }));
    await assertFails(dave().collection('invites').doc(key).delete());
    await assertSucceeds(bob().collection('invites').doc(key).delete());
  });
});

describe('accepting an invitation to a list', () => {
  const setup = (role) => async (db) => {
    await db.collection('lists').doc('L').set(list('L'));
    await db.collection('lists').doc('Other').set(list('Other'));
    await db.collection('tasks').doc('T').set(task('T', 'L'));
    await db.collection('invites').doc(inviteDoc('list', 'L', 'bob@x.com')).set(invite('list', 'L', 'bob@x.com', role));
  };

  it('joins with the invited role in the same batch that removes the invitation', async () => {
    await seed(setup('edit'));
    const db = bob();
    await assertFails(db.collection('tasks').where('listId', '==', 'L').get()); // not yet
    const batch = db.batch();
    batch.update(db.collection('lists').doc('L'), {
      'people.bob': { email: 'bob@x.com', role: 'edit', name: 'Bob' },
      memberIds: FieldValue.arrayUnion('bob'),
      updatedAt: 5,
    });
    batch.delete(db.collection('invites').doc(inviteDoc('list', 'L', 'bob@x.com')));
    await assertSucceeds(batch.commit());
    await assertSucceeds(db.collection('lists').doc('L').get());
    await assertSucceeds(db.collection('lists').where('memberIds', 'array-contains', 'bob').get());
    await assertSucceeds(db.collection('tasks').where('listId', '==', 'L').get());
    const seen = await alice().collection('lists').doc('L').get();
    assert.equal(seen.data().people.bob.role, 'edit');
    assert.ok(seen.data().memberIds.includes('bob'));
  });

  it('cannot take a better role, join another list, join unverified, or change anything else', async () => {
    await seed(setup('view'));
    await assertFails(join(bob(), 'lists', 'L', 'edit'));
    await assertFails(join(bob(), 'lists', 'Other', 'view'));
    await assertFails(join(dave(), 'lists', 'L', 'view', 'bob@x.com', 'dave'));
    await assertFails(join(carol(), 'lists', 'L', 'view', 'carol@x.com', 'carol'));
    await assertFails(join(bob(), 'lists', 'L', 'view', 'someone-else@x.com'));
    const own = { email: 'bob@x.com', role: 'view' };
    await assertFails(bob().collection('lists').doc('L').update({ 'people.bob': own, memberIds: FieldValue.arrayUnion('bob', 'carol'), updatedAt: 5 }));
    await assertFails(bob().collection('lists').doc('L').update({ 'people.bob': own, memberIds: FieldValue.arrayUnion('bob'), name: 'renamed', updatedAt: 5 }));
    await assertFails(
      bob().collection('lists').doc('L').update({ 'people.bob': own, 'people.carol': { email: 'carol@x.com', role: 'view' }, memberIds: FieldValue.arrayUnion('bob'), updatedAt: 5 }),
    );
    await assertSucceeds(join(bob(), 'lists', 'L', 'view'));
  });

  it('gives an edit member the tasks but not the list; a view member can only read', async () => {
    await seed(setup('edit'));
    await assertSucceeds(join(bob(), 'lists', 'L', 'edit'));
    const db = bob();
    await assertSucceeds(db.collection('tasks').doc('T2').set(task('T2', 'L')));
    await assertSucceeds(db.collection('tasks').doc('T').update({ title: 'edited by bob', updatedAt: 9 }));
    await assertSucceeds(db.collection('tasks').doc('T2').delete());
    await assertFails(db.collection('tasks').doc('T3').set(task('T3', 'L', { ownerId: 'bob' })));
    await assertFails(db.collection('tasks').doc('T').update({ ownerId: 'bob', updatedAt: 10 }));
    await assertFails(db.collection('tasks').doc('T').update({ listId: 'Other', updatedAt: 10 }));
    await assertFails(db.collection('lists').doc('L').update({ name: 'bob’s list', updatedAt: 9 }));
    await assertFails(db.collection('lists').doc('L').update({ 'people.bob.role': 'edit', 'people.carol': { email: 'carol@x.com', role: 'edit' }, updatedAt: 9 }));
    await assertFails(db.collection('lists').doc('L').delete());

    await seed(setup('view'));
    await assertSucceeds(join(bob(), 'lists', 'L', 'view'));
    const viewer = bob();
    await assertSucceeds(viewer.collection('tasks').where('listId', '==', 'L').get());
    await assertFails(viewer.collection('tasks').doc('T2').set(task('T2', 'L')));
    await assertFails(viewer.collection('tasks').doc('T').update({ title: 'nope', updatedAt: 9 }));
    await assertFails(viewer.collection('tasks').doc('T').delete());
    await assertFails(viewer.collection('lists').doc('L').update({ 'people.bob.role': 'edit', updatedAt: 9 })); // no self-promotion
  });

  it('lets the owner change roles and remove people, who then lose access', async () => {
    await seed(setup('edit'));
    await assertSucceeds(join(bob(), 'lists', 'L', 'edit'));
    const owner = alice();
    await assertSucceeds(owner.collection('lists').doc('L').update({ 'people.bob.role': 'view', updatedAt: 9 }));
    await assertFails(bob().collection('tasks').doc('T2').set(task('T2', 'L')));
    await assertSucceeds(owner.collection('lists').doc('L').update({ 'people.bob': FieldValue.delete(), memberIds: FieldValue.arrayRemove('bob'), updatedAt: 10 }));
    await assertFails(bob().collection('lists').doc('L').get());
    await assertFails(bob().collection('tasks').where('listId', '==', 'L').get());
  });

  it('lets a member leave, but not remove anyone else', async () => {
    await seed(setup('edit'));
    await assertSucceeds(join(bob(), 'lists', 'L', 'edit'));
    await env.withSecurityRulesDisabled((ctx) => join(ctx.firestore(), 'lists', 'L', 'edit', 'carol@x.com', 'carol'));
    await assertFails(leave(bob(), 'lists', 'L', 'carol'));
    await assertFails(bob().collection('lists').doc('L').update({ 'people.bob': FieldValue.delete(), memberIds: FieldValue.arrayRemove('bob', 'alice'), updatedAt: 9 }));
    await assertSucceeds(leave(bob(), 'lists', 'L'));
    await assertFails(bob().collection('lists').doc('L').get());
  });
});

describe('sharing a folder', () => {
  const setup = async (db) => {
    await db.collection('folders').doc('F').set(folder('F'));
    await db.collection('lists').doc('L1').set(list('L1', { folderId: 'F' }));
    await db.collection('lists').doc('L2').set(list('L2', { folderId: 'F' }));
    await db.collection('lists').doc('Loose').set(list('Loose'));
    await db.collection('tasks').doc('T1').set(task('T1', 'L1'));
    await db.collection('invites').doc(inviteDoc('folder', 'F', 'bob@x.com')).set(invite('folder', 'F', 'bob@x.com', 'edit', { listIds: ['L1', 'L2'] }));
  };

  it('joins the folder and every list in it in one batch, and not a list outside it', async () => {
    await seed(setup);
    const db = bob();
    await assertFails(join(db, 'lists', 'Loose', 'edit'));
    const batch = db.batch();
    for (const [coll, id] of [['folders', 'F'], ['lists', 'L1'], ['lists', 'L2']]) {
      batch.update(db.collection(coll).doc(id), {
        'people.bob': { email: 'bob@x.com', role: 'edit', name: null },
        memberIds: FieldValue.arrayUnion('bob'),
        updatedAt: 5,
      });
    }
    batch.delete(db.collection('invites').doc(inviteDoc('folder', 'F', 'bob@x.com')));
    await assertSucceeds(batch.commit());
    await assertSucceeds(db.collection('tasks').where('listId', '==', 'L1').get());
    await assertSucceeds(db.collection('tasks').doc('T9').set(task('T9', 'L2')));
    await assertFails(db.collection('tasks').where('listId', '==', 'Loose').get());
  });

  it('joins a folder when already in one of its lists: that list is left out (the bug: one refused write sank it all)', async () => {
    await seed(async (db) => {
      await setup(db);
      await db.collection('lists').doc('L1').update({ 'people.bob': { email: 'bob@x.com', role: 'edit', name: null }, memberIds: FieldValue.arrayUnion('bob') });
    });
    const db = bob();
    const batchWith = (ids) => {
      const batch = db.batch();
      for (const [coll, id] of ids) {
        batch.update(db.collection(coll).doc(id), { 'people.bob': { email: 'bob@x.com', role: 'edit', name: null }, memberIds: FieldValue.arrayUnion('bob'), updatedAt: 5 });
      }
      batch.delete(db.collection('invites').doc(inviteDoc('folder', 'F', 'bob@x.com')));
      return batch.commit();
    };
    await assertFails(batchWith([['folders', 'F'], ['lists', 'L1'], ['lists', 'L2']]));
    await assertSucceeds(batchWith([['folders', 'F'], ['lists', 'L2']]));
  });

  it('lets the owner add a new list to a shared folder with the same people', async () => {
    await seed(setup);
    await assertSucceeds(join(bob(), 'folders', 'F', 'edit'));
    const people = { bob: { email: 'bob@x.com', role: 'edit', name: null } };
    await assertSucceeds(alice().collection('lists').doc('L3').set(list('L3', { folderId: 'F', people, memberIds: ['alice', 'bob'] })));
    await assertSucceeds(bob().collection('tasks').doc('T3').set(task('T3', 'L3')));
  });
});

describe('attachments', () => {
  const people = (role) => ({ bob: { email: 'bob@x.com', role, name: null } });
  const setup = (role) => async (db) => {
    await db.collection('lists').doc('L').set(list('L', { people: people(role), memberIds: ['alice', 'bob'] }));
    await db.collection('lists').doc('Other').set(list('Other'));
    await db.collection('tasks').doc('T').set(task('T', 'L'));
    await db.collection('attachments').doc('A').set(meta('A', 'L'));
    await db.collection('attachmentParts').doc('A_0').set(part('A', 0, 'L'));
  };
  const meta = (id, listId, extra = {}) => ({
    id, taskId: 'T', listId, ownerId: 'alice', name: 'page.png', type: 'image/png', size: 3, createdAt: 1, updatedAt: 1, dataAt: 1, parts: 1, ...extra,
  });
  const part = (attachmentId, i, listId, extra = {}) => ({ attachmentId, i, listId, ownerId: 'alice', dataAt: 1, part: '{"d":"AAAA"}', ...extra });
  /** An attachment saved the way the app does it: its parts and its description in one batch. */
  const save = (db, id, listId, extra = {}) => {
    const batch = db.batch();
    batch.set(db.collection('attachmentParts').doc(`${id}_0`), part(id, 0, listId, extra));
    batch.set(db.collection('attachments').doc(id), meta(id, listId, extra));
    return batch.commit();
  };

  it('lets the owner add, read, find, change and delete them', async () => {
    await seed(setup('edit'));
    const db = alice();
    await assertSucceeds(save(db, 'B', 'L'));
    await assertSucceeds(db.collection('attachments').where('ownerId', '==', 'alice').get());
    await assertSucceeds(db.collection('attachmentParts').doc('B_0').get());
    await assertSucceeds(save(db, 'B', 'L', { dataAt: 2, updatedAt: 2 }));
    const batch = db.batch();
    batch.delete(db.collection('attachments').doc('B'));
    batch.delete(db.collection('attachmentParts').doc('B_0'));
    await assertSucceeds(batch.commit());
  });

  it('lets someone with the edit role add, change and remove them, still owned by the list’s owner', async () => {
    await seed(setup('edit'));
    const db = bob();
    await assertSucceeds(db.collection('attachments').where('listId', '==', 'L').get());
    await assertSucceeds(db.collection('attachmentParts').doc('A_0').get());
    await assertSucceeds(save(db, 'A', 'L', { dataAt: 5, updatedAt: 5 })); // an edited handwritten page
    await assertSucceeds(save(db, 'C', 'L'));
    await assertFails(save(db, 'D', 'L', { ownerId: 'bob' }));
    await assertFails(save(db, 'E', 'Other'));
    await assertSucceeds(db.collection('attachments').doc('C').delete());
    await assertSucceeds(db.collection('attachmentParts').doc('C_0').delete());
  });

  it('refuses malformed ones: a part under the wrong name, too many parts, no list', async () => {
    await seed(setup('edit'));
    const db = alice();
    await assertFails(db.collection('attachmentParts').doc('A_7').set(part('A', 1, 'L')));
    await assertFails(db.collection('attachmentParts').doc('A_12').set(part('A', 12, 'L')));
    await assertFails(db.collection('attachments').doc('F').set(meta('F', 'L', { parts: 13 })));
    await assertFails(db.collection('attachments').doc('G').set(meta('G', 'L', { id: 'other' })));
    await assertFails(db.collection('attachments').doc('H').set(meta('H', 'Missing')));
  });

  it('lets someone with the view role see them, but not change or remove them', async () => {
    await seed(setup('view'));
    const db = bob();
    await assertSucceeds(db.collection('attachments').where('listId', '==', 'L').get());
    await assertSucceeds(db.collection('attachmentParts').doc('A_0').get());
    await assertFails(save(db, 'A', 'L', { dataAt: 5, updatedAt: 5 }));
    await assertFails(save(db, 'C', 'L'));
    await assertFails(db.collection('attachments').doc('A').delete());
    await assertFails(db.collection('attachmentParts').doc('A_0').delete());
  });

  it('keeps them from strangers, and from people the list is no longer shared with', async () => {
    await seed(setup('edit'));
    await assertFails(carol().collection('attachments').where('listId', '==', 'L').get());
    await assertFails(carol().collection('attachments').doc('A').get());
    await assertFails(carol().collection('attachmentParts').doc('A_0').get());
    await assertFails(save(carol(), 'C', 'L'));
    await assertSucceeds(alice().collection('lists').doc('L').update({ 'people.bob': FieldValue.delete(), memberIds: FieldValue.arrayRemove('bob'), updatedAt: 10 }));
    await assertFails(bob().collection('attachments').where('listId', '==', 'L').get());
    await assertFails(bob().collection('attachmentParts').doc('A_0').get());
  });
});

describe('push addresses', () => {
  const tok = (uid, extra = {}) => ({ uid, platform: 'android', updatedAt: 1, ...extra });
  it('a phone saves its own address for whoever is signed in, and only they see or remove it', async () => {
    await seed(async () => undefined);
    await assertSucceeds(alice().collection('fcmTokens').doc('T1').set(tok('alice')));
    await assertSucceeds(alice().collection('fcmTokens').doc('T1').get());
    await assertFails(bob().collection('fcmTokens').doc('T1').get());
    await assertFails(bob().collection('fcmTokens').doc('T1').delete());
    await assertFails(bob().collection('fcmTokens').where('uid', '==', 'alice').get());
    await assertSucceeds(alice().collection('fcmTokens').doc('T1').delete());
  });
  it('cannot be saved for someone else, or with other fields', async () => {
    await seed(async () => undefined);
    await assertFails(bob().collection('fcmTokens').doc('T2').set(tok('alice')));
    await assertFails(alice().collection('fcmTokens').doc('T2').set(tok('alice', { extra: 1 })));
    await assertFails(alice().collection('fcmTokens').doc('T2').set(tok('alice', { platform: 'ios' })));
    await assertFails(env.unauthenticatedContext().firestore().collection('fcmTokens').doc('T2').set(tok('alice')));
  });
  it('a new sign-in on the same phone takes the address over', async () => {
    await seed(async () => undefined);
    await assertSucceeds(alice().collection('fcmTokens').doc('T3').set(tok('alice')));
    await assertSucceeds(bob().collection('fcmTokens').doc('T3').set(tok('bob', { updatedAt: 2 })));
    await assertFails(alice().collection('fcmTokens').doc('T3').get());
  });
});
