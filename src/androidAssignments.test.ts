import { describe, expect, it } from 'vitest';
import { ASSIGN_IDS } from './lib/notifications';
import { ANNOUNCE_WITHIN_MS } from './lib/people';

/** The phone's own check for new assignments (AssignmentCheck.java) must agree with the app. */
const files = import.meta.glob(['../android/app/src/main/AndroidManifest.xml', '../android/app/src/main/java/com/family/tasks/*.java'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const file = (suffix: string) => Object.entries(files).find(([path]) => path.endsWith(suffix))?.[1] ?? '';

/** The app's notification id for a task's assignment (notifications.ts) — Java's String.hashCode. */
function appId(taskId: string) {
  let h = 0;
  for (let i = 0; i < taskId.length; i++) h = (h * 31 + taskId.charCodeAt(i)) | 0;
  return ASSIGN_IDS[0] + (Math.abs(h) % (ASSIGN_IDS[1] - ASSIGN_IDS[0] + 1));
}

describe('announcing assignments while the app is closed (Android)', () => {
  it('is a job the system may run, kept after a restart', () => {
    const manifest = file('AndroidManifest.xml');
    expect(manifest).toMatch(/android:name="\.AssignmentCheck"[\s\S]*?android:permission="android\.permission\.BIND_JOB_SERVICE"/);
    expect(manifest).toContain('android.permission.RECEIVE_BOOT_COMPLETED');
  });

  it('uses the same notification ids and the same idea of "new" as the app, so nothing is announced twice', () => {
    const java = file('AssignmentCheck.java');
    expect(java).toContain(`ASSIGN_ID_FIRST = ${ASSIGN_IDS[0]}`);
    expect(java).toContain(`ASSIGN_ID_LAST = ${ASSIGN_IDS[1]}`);
    expect(java).toContain('taskId.hashCode()');
    expect(ANNOUNCE_WITHIN_MS).toBe(3 * 86_400_000);
    expect(java).toContain('ANNOUNCE_WITHIN_MS = 3L * 86_400_000L');
    // A sample id is in range and stable.
    expect(appId('Ab3xYz')).toBeGreaterThanOrEqual(ASSIGN_IDS[0]);
    expect(appId('Ab3xYz')).toBeLessThanOrEqual(ASSIGN_IDS[1]);
  });

  it('has the plugin methods the app calls', () => {
    const plugin = file('FocusAlarmPlugin.java');
    for (const m of ['setAssignmentWatch', 'markAssignmentsSeen', 'assignmentsSeen']) expect(plugin).toContain(`public void ${m}(PluginCall call)`);
  });
});
