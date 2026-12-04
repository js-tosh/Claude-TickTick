import { describe, expect, it } from 'vitest';

/**
 * Android home-screen widgets can only contain a fixed set of views. Any
 * other one (even a plain <View> spacer) makes the launcher show "Can't load
 * widget" for the whole widget, and nothing fails at build time. So check here.
 */
const layouts = import.meta.glob('../android/app/src/main/res/layout/widget_*.xml', { query: '?raw', import: 'default', eager: true }) as Record<
  string,
  string
>;

const sources = import.meta.glob('../android/app/src/main/java/com/family/tasks/*.java', { query: '?raw', import: 'default', eager: true }) as Record<
  string,
  string
>;
const source = (name: string) => Object.entries(sources).find(([path]) => path.endsWith(`/${name}.java`))?.[1] ?? '';
const manifest = (
  import.meta.glob('../android/app/src/main/AndroidManifest.xml', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
)['../android/app/src/main/AndroidManifest.xml'];

const ALLOWED = new Set([
  'FrameLayout', 'LinearLayout', 'RelativeLayout', 'GridLayout', 'AnalogClock', 'Button', 'Chronometer', 'ImageButton',
  'ImageView', 'ProgressBar', 'TextView', 'ViewFlipper', 'ListView', 'GridView', 'StackView', 'AdapterViewFlipper', 'ViewStub',
]);

describe('Android widget layouts', () => {
  it('finds the widget layouts', () => {
    expect(Object.keys(layouts).length).toBeGreaterThanOrEqual(8);
  });

  for (const [path, xml] of Object.entries(layouts)) {
    it(`${path.split('/').pop()} uses only views a widget may contain`, () => {
      const tags = [...xml.matchAll(/<([A-Za-z][\w.]*)[\s/>]/g)].map((m) => m[1]);
      expect(tags.filter((t) => !ALLOWED.has(t))).toEqual([]);
    });
  }
});

describe('the + on a widget', () => {
  it('opens the quick-add window, not the app', () => {
    // A launchAction "quickAdd" would open the whole app; every + must use the popup instead.
    for (const name of ['Widgets', 'ChartWidgets']) expect(source(name)).not.toContain('"quickAdd"');
    expect(source('Widgets')).toContain('quickAdd(c, id * 1000 + 1');
    expect(source('ChartWidgets')).toContain('Widgets.quickAdd(');
  });

  it('has its window and icons declared', () => {
    expect(manifest).toContain('android:name=".QuickAddActivity"');
    for (const icon of ['calendar', 'bell', 'flag', 'inbox', 'list', 'folder', 'send', 'check']) {
      expect(Object.keys(sources).length).toBeGreaterThan(0);
      expect(source('QuickAddActivity')).toContain(`R.drawable.ic_qa_${icon}`);
    }
  });
});
