/**
 * Deleting an account's data from the cloud (Settings → Account → Delete account).
 *
 * - Everything the person owns: their Cloud folders and lists, every task and attachment in
 *   them (each carries its list owner's id), and the invitations they sent. Lists they shared
 *   go away for the people they shared them with too.
 * - Lists and folders other people shared with them: they leave (their name and id are taken
 *   off). Tasks given to them there become nobody's.
 * - Invitations sent to their email, and their phones' push addresses.
 *
 * Their Firebase sign-in is deleted by the caller (index.js) after this.
 */
const { FieldValue } = require('firebase-admin/firestore');

/** Deletes `uid`'s cloud data; returns how many documents were deleted or changed. */
async function deleteUserData(db, uid, email) {
  if (!uid) throw new Error('no account');
  const writer = db.bulkWriter();
  let count = 0;
  const removeAll = async (query) => {
    const snap = await query.get();
    for (const d of snap.docs) {
      void writer.delete(d.ref);
      count++;
    }
  };

  for (const coll of ['attachmentParts', 'attachments', 'tasks', 'lists', 'folders', 'invites']) {
    await removeAll(db.collection(coll).where('ownerId', '==', uid));
  }
  if (email) await removeAll(db.collection('invites').where('email', '==', String(email).trim().toLowerCase()));
  await removeAll(db.collection('fcmTokens').where('uid', '==', uid));

  const now = Date.now();
  for (const coll of ['lists', 'folders']) {
    const snap = await db.collection(coll).where('memberIds', 'array-contains', uid).get();
    for (const d of snap.docs) {
      if (d.get('ownerId') === uid) continue;
      void writer.update(d.ref, { [`people.${uid}`]: FieldValue.delete(), memberIds: FieldValue.arrayRemove(uid), updatedAt: now });
      count++;
    }
  }
  const given = await db.collection('tasks').where('assigneeId', '==', uid).get();
  for (const d of given.docs) {
    if (d.get('ownerId') === uid) continue;
    void writer.update(d.ref, { assigneeId: null, assignedBy: null, assignedAt: null, updatedAt: now });
    count++;
  }

  await writer.close();
  return count;
}

module.exports = { deleteUserData };
