/**
 * Push notifications: "Jose assigned you a task", on the other person's phone within
 * seconds, even when their app is closed.
 *
 * When a task in the cloud is given to someone, this sends a message to each phone
 * that person is signed in on (the app saves each phone's push address in
 * fcmTokens/{token}: src/lib/push.ts). The phone shows the notification itself
 * (PushService.java), the same one the app shows, so it is never shown twice.
 *
 * Deployed by GitHub (.github/workflows/deploy-server.yml) whenever this folder changes;
 * by hand: scripts/deploy-push.sh (see docs/PUSH_NOTIFICATIONS.md).
 */
const { setGlobalOptions } = require('firebase-functions/v2');
const { onDocumentWritten } = require('firebase-functions/v2/firestore');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { getAuth } = require('firebase-admin/auth');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { getMessaging } = require('firebase-admin/messaging');
const { assignmentNotice, nameOn, pushMessage } = require('./notify');
const { deleteUserData } = require('./account');

initializeApp();
// The same region as the database (written to .env by scripts/deploy-push.sh).
setGlobalOptions({ region: process.env.TASKS_REGION || 'us-central1', maxInstances: 3 });

/** Push addresses that no longer work: the app was removed, or the phone signed out. */
const GONE = new Set(['messaging/registration-token-not-registered', 'messaging/invalid-registration-token', 'messaging/invalid-argument']);

exports.notifyAssignee = onDocumentWritten({ document: 'tasks/{taskId}', retry: false }, async (event) => {
  const before = event.data && event.data.before.exists ? event.data.before.data() : null;
  const after = event.data && event.data.after.exists ? event.data.after.data() : null;
  const notice = assignmentNotice(before, after, Date.now());
  if (!notice) return;
  if (!notice.taskId) notice.taskId = event.params.taskId;

  const db = getFirestore();
  const [phones, list] = await Promise.all([
    db.collection('fcmTokens').where('uid', '==', notice.assigneeId).get(),
    notice.listId ? db.collection('lists').doc(notice.listId).get() : Promise.resolve(null),
  ]);
  if (phones.empty) return;
  const message = pushMessage(notice, nameOn(list && list.exists ? list.data() : null, notice.assignedBy));
  const tokens = phones.docs.map((d) => d.id);
  const result = await getMessaging().sendEachForMulticast({ ...message, tokens });
  await Promise.all(
    result.responses.map((r, i) => (!r.success && r.error && GONE.has(r.error.code) ? phones.docs[i].ref.delete().catch(() => undefined) : null)),
  );
});

/**
 * Settings → Account → Delete account: removes the signed-in person's cloud data (account.js)
 * and then their sign-in. Called from the app (src/cloud/deleteAccount.ts).
 */
exports.deleteAccount = onCall({ timeoutSeconds: 300 }, async (request) => {
  const uid = request.auth && request.auth.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in first.');
  const email = (request.auth.token && request.auth.token.email) || '';
  await deleteUserData(getFirestore(), uid, email);
  await getAuth().deleteUser(uid);
  return { deleted: true };
});
