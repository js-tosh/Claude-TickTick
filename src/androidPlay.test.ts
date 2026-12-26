import { describe, expect, it } from 'vitest';

const files = import.meta.glob(['../android/app/src/main/AndroidManifest.xml', '../android/app/src/main/java/com/family/tasks/FocusAlarmPlugin.java', '../android/app/build.gradle'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const file = (end: string) => Object.entries(files).find(([p]) => p.endsWith(end))![1];
const uses = (xml: string) => [...xml.matchAll(/<uses-permission android:name="([^"]+)"/g)].map((m) => m[1]);

describe('Google Play rules', () => {
  it('asks for exact alarms the way Play allows a reminder app to (not USE_EXACT_ALARM)', () => {
    const perms = uses(file('AndroidManifest.xml'));
    expect(perms).toContain('android.permission.SCHEDULE_EXACT_ALARM');
    expect(perms).not.toContain('android.permission.USE_EXACT_ALARM');
    expect(file('FocusAlarmPlugin.java')).toContain('Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM');
  });
  it('does not ask Android to skip battery optimisation directly (Play restricts that permission)', () => {
    expect(uses(file('AndroidManifest.xml'))).not.toContain('android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS');
    expect(file('FocusAlarmPlugin.java')).not.toContain('ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS');
  });
});
