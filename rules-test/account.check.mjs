/**
 * Tests deleting an account's cloud data (functions/account.js) against the Firestore emulator,
 * with the server's own library, the way the deleteAccount function runs it.
 *
 *   npx firebase-tools emulators:exec --only firestore --project rules-check "npm run test:rules"
 * (needs `npm ci` in functions/ first)
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { after, before, describe, it } from 'node:test';

const require = createRequire(new URL('../functions/index.js', import.meta.url));
const { initializeApp, deleteApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { deleteUserData } = require('./account.js');

let app;
let db;
before(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('FIRESTORE_EMULATOR_HOST is not set: run this under `firebase emulators:exec`.');
  // Its own project in the emulator, so it never touches the rules tests' data.
  app = initializeApp({ projectId: 'account-check' }, 'account-check');
  db = getFirestore(app);
});
after(async () => {
  if (app) await deleteApp(app);
});

async function put(path, data) {
  await db.doc(path).set(data);
}
const exists = async (path) => (await db.doc(path).get()).exists;

describe('deleting an account', () => {
  it('removes what the person owns, takes them off what others shared, and leaves the rest', async () => {
    // Jose's own list (shared with Lucia), with a task and an attachment; an invitation he sent; his phone.
    await put('folders/F', { id: 'F', ownerId: 'jose', memberIds: ['jose'], people: {} });
    await put('lists/J', { id: 'J', ownerId: 'jose', memberIds: ['jose', 'lucia'], people: { lucia: { email: 'l@x.com', role: 'edit' } } });
    await put('tasks/j1', { id: 'j1', listId: 'J', ownerId: 'jose', title: 'Mine' });
    await put('attachments/a1', { id: 'a1', listId: 'J', ownerId: 'jose', taskId: 'j1' });
    await put('attachmentParts/a1_0', { listId: 'J', ownerId: 'jose' });
    await put('invites/list:J:ana@x.com', { ownerId: 'jose', email: 'ana@x.com' });
    await put('fcmTokens/T1', { uid: 'jose', platform: 'android', updatedAt: 1 });
    // Lucia's list shared with Jose, with a task given to Jose and one given to Lucia; an invitation to Jose.
    await put('lists/L', { id: 'L', ownerId: 'lucia', memberIds: ['lucia', 'jose'], people: { jose: { email: 'jose@x.com', role: 'edit' } } });
    await put('tasks/l1', { id: 'l1', listId: 'L', ownerId: 'lucia', assigneeId: 'jose', assignedBy: 'lucia', assignedAt: 5 });
    await put('tasks/l2', { id: 'l2', listId: 'L', ownerId: 'lucia', assigneeId: 'lucia', assignedBy: 'jose', assignedAt: 5 });
    await put('invites/folder:G:jose@x.com', { ownerId: 'lucia', email: 'jose@x.com' });
    await put('fcmTokens/T2', { uid: 'lucia', platform: 'android', updatedAt: 1 });

    await deleteUserData(db, 'jose', 'Jose@X.com');

    for (const p of ['folders/F', 'lists/J', 'tasks/j1', 'attachments/a1', 'attachmentParts/a1_0', 'invites/list:J:ana@x.com', 'fcmTokens/T1', 'invites/folder:G:jose@x.com']) {
      assert.equal(await exists(p), false, `${p} should be gone`);
    }
    const shared = (await db.doc('lists/L').get()).data();
    assert.deepEqual(shared.memberIds, ['lucia']);
    assert.deepEqual(shared.people, {});
    const given = (await db.doc('tasks/l1').get()).data();
    assert.equal(given.assigneeId, null);
    assert.equal(given.assignedBy, null);
    const hers = (await db.doc('tasks/l2').get()).data();
    assert.equal(hers.assigneeId, 'lucia');
    assert.equal(await exists('fcmTokens/T2'), true);
  });
});
