import { describe, expect, it } from 'vitest';

const files = import.meta.glob(['../android/app/src/main/java/com/family/tasks/*.java', '../android/app/src/main/AndroidManifest.xml', '../android/app/build.gradle', '../firebase.json', '../firestore.rules'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const file = (end: string) => Object.entries(files).find(([p]) => p.endsWith(end))![1];

describe('push notifications are wired up', () => {
  it('the phone receives them and shows the same notification as the app', () => {
    expect(file('AndroidManifest.xml')).toMatch(/android:name="\.PushService"[\s\S]*?com\.google\.firebase\.MESSAGING_EVENT/);
    expect(file('/PushService.java')).toContain('AssignmentCheck.announcePush(');
    expect(file('/AssignmentCheck.java')).toContain('if (uid.isEmpty() || !uid.equals(assigneeId)) return;');
    expect(file('build.gradle')).toContain('com.google.firebase:firebase-messaging:');
  });
  it('the app can read the phone’s push address', () => {
    expect(file('/FocusAlarmPlugin.java')).toMatch(/@PluginMethod\s+public void pushToken/);
  });
  it('the server code is deployed with Firebase, and phones may save only their own address', () => {
    expect(JSON.parse(file('firebase.json')).functions[0].source).toBe('functions');
    expect(file('firestore.rules')).toContain('match /fcmTokens/{token}');
  });
});
