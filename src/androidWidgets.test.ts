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
