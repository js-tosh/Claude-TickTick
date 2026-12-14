import { describe, expect, it } from 'vitest';

/** Handwriting to text only works if the plugin is registered under the name the app uses, and the library is in the build. */
const files = import.meta.glob(['../android/app/build.gradle', '../android/app/src/main/java/com/family/tasks/*.java', './lib/handwritingPlugin.ts'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const file = (suffix: string) => Object.entries(files).find(([path]) => path.endsWith(suffix))?.[1] ?? '';

describe('handwriting recognition on Android', () => {
  it('is registered, named like the app expects, and has every method the app calls', () => {
    expect(file('MainActivity.java')).toContain('registerPlugin(HandwritingPlugin.class)');
    const plugin = file('HandwritingPlugin.java');
    expect(plugin).toContain('@CapacitorPlugin(name = "Handwriting")');
    expect(file('handwritingPlugin.ts')).toContain("registerPlugin<HandwritingPlugin>('Handwriting')");
    for (const method of ['modelStatus', 'downloadModel', 'deleteModel', 'recognize']) expect(plugin).toContain(`public void ${method}(PluginCall call)`);
  });

  it('builds with the recognizer library', () => {
    expect(file('build.gradle')).toMatch(/implementation "com\.google\.mlkit:digital-ink-recognition:[\d.]+"/);
  });
});
