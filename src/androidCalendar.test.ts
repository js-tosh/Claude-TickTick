import { describe, expect, it } from 'vitest';

/**
 * The phone-calendar feature only works if three things line up on the Android side, and a slip in any of
 * them fails silently on the phone: the permission is declared, the plugin is registered, and its name
 * matches the one the app asks for.
 */
const files = import.meta.glob(['../android/app/src/main/AndroidManifest.xml', '../android/app/src/main/java/com/family/tasks/*.java'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const file = (suffix: string) => Object.entries(files).find(([path]) => path.endsWith(suffix))?.[1] ?? '';

describe('phone calendar on Android', () => {
  it('declares the permission, registers the plugin, and answers to the name the app uses', () => {
    expect(file('AndroidManifest.xml')).toContain('android.permission.READ_CALENDAR');
    expect(file('MainActivity.java')).toContain('registerPlugin(DeviceCalendarPlugin.class)');
    const plugin = file('DeviceCalendarPlugin.java');
    expect(plugin).toContain('@CapacitorPlugin(name = "DeviceCalendar"');
    expect(plugin).toContain('alias = "calendar"');
    for (const method of ['listCalendars', 'getEvents', 'openEvent']) expect(plugin).toContain(`public void ${method}(PluginCall call)`);
  });

  it('only ever reads: no write permission, no write calls', () => {
    expect(file('AndroidManifest.xml')).not.toContain('WRITE_CALENDAR');
    expect(file('DeviceCalendarPlugin.java')).not.toMatch(/\.(insert|update|delete)\(/);
  });
});
