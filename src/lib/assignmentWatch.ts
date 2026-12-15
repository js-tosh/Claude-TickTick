/**
 * Announcing tasks assigned to me while the app is closed (Android). The app's own
 * code only runs while it is open, and the free Firebase plan has no server to push
 * notifications, so the phone itself checks the cloud about every 15 minutes
 * (AssignmentCheck.java). This hands it what it needs: who is signed in, the lists
 * shared with me, people's names, and what was announced already.
 */
import { FocusAlarm } from './focusAlarmPlugin';
import { isNative } from './platform';
import { firebaseConfig } from '../cloud/firebaseConfig';
import { getFirebase } from '../cloud/firebase';

export async function watchAssignments(uid: string | null, lists: string[] = [], names: Record<string, string> = {}): Promise<void> {
  if (!isNative) return;
  if (!uid) {
    await FocusAlarm.setAssignmentWatch({ uid: '' }).catch(() => undefined);
    return;
  }
  // The sign-in Firebase keeps on this phone, so the check can read as this account.
  const refreshToken = await getFirebase()
    .then(({ auth }) => (auth.currentUser?.uid === uid ? auth.currentUser.refreshToken : ''))
    .catch(() => '');
  await FocusAlarm.setAssignmentWatch({ uid, refreshToken, apiKey: firebaseConfig.apiKey, projectId: firebaseConfig.projectId, lists, names }).catch(
    () => undefined,
  );
}

/** Assignments the background check announced already. */
export async function announcedInBackground(): Promise<Record<string, number>> {
  if (!isNative) return {};
  return FocusAlarm.assignmentsSeen()
    .then((r) => r.seen ?? {})
    .catch(() => ({}));
}

/** Tell the background check what the app announced itself. */
export function announcedHere(seen: Record<string, number>): void {
  if (!isNative || !Object.keys(seen).length) return;
  void FocusAlarm.markAssignmentsSeen({ seen }).catch(() => undefined);
}
