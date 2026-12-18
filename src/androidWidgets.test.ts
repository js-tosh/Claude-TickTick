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

const infos = import.meta.glob('../android/app/src/main/res/xml/widget_*_info.xml', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const lightPictures = Object.keys(import.meta.glob('../android/app/src/main/res/drawable-nodpi/*.png'));
const darkPictures = Object.keys(import.meta.glob('../android/app/src/main/res/drawable-night-nodpi/*.png'));

describe('the widget picker', () => {
  for (const [path, xml] of Object.entries(infos)) {
    const name = path.split('/').pop()!;
    it(`${name} shows a picture, light and dark`, () => {
      const picture = /android:previewImage="@drawable\/(\w+)"/.exec(xml)?.[1];
      expect(picture).toBeTruthy();
      expect(lightPictures.some((p) => p.endsWith(`/${picture}.png`))).toBe(true);
      expect(darkPictures.some((p) => p.endsWith(`/${picture}.png`))).toBe(true);
    });
  }
});

describe('the handwriting widget', () => {
  it('is declared and opens the quick-add window in handwriting mode', () => {
    expect(manifest).toContain('android:name=".InkWidgetProvider"');
    expect(manifest).toContain('@xml/widget_ink_info');
    expect(source('InkWidgetProvider')).toContain('Widgets.TYPE_INK');
    expect(source('Widgets')).toContain('refresh(c, m, InkWidgetProvider.class, TYPE_INK)');
    expect(source('Widgets')).toContain('i.putExtra(QuickAddActivity.EXTRA_INK, true)');
    for (const icon of ['pen', 'eraser', 'undo', 'clear']) expect(source('QuickAddActivity')).toContain(`R.drawable.ic_qa_${icon}`);
  });

  it("doesn't reach for the typing boxes, which the handwriting window doesn't have", () => {
    // Closing the date, flag or list picker used to put the cursor back in the title: a crash in handwriting mode.
    const quickAdd = source('QuickAddActivity');
    const start = quickAdd.indexOf('public void onDismiss(DialogInterface di)');
    const onDismiss = quickAdd.slice(start, quickAdd.indexOf('d.show();', start));
    expect(onDismiss).toContain('title.requestFocus()');
    expect(onDismiss).toContain('title == null');
    expect(quickAdd).toMatch(/private void showKeyboard\(\) \{\s+if \(isFinishing\(\) \|\| title == null\) return;/);
  });

  it('leaves its pages where the app looks for them', async () => {
    const { INK_INBOX } = await import('./lib/inkInbox');
    expect(source('QuickAddActivity')).toContain(`INK_INBOX = "${INK_INBOX}"`);
    expect(source('QuickAddActivity')).toContain('id + ".json"');
    expect(source('QuickAddActivity')).toContain('id + ".png"');
  });
});

describe('widget colours', () => {
  it('take the palette’s accent, card and track (light and dark) when the app sends them', () => {
    const java = Object.entries(sources).find(([path]) => path.endsWith('/Widgets.java'))![1];
    for (const key of ['"dark" : "light"', '"softDark" : "soft"', '"bgDark" : "bg"', '"trackDark" : "track"']) expect(java).toContain(key);
  });
});

describe('the "Tasks by list" widget and the list picker', () => {
  const manifest = Object.values(import.meta.glob('../android/app/src/main/AndroidManifest.xml', { query: '?raw', import: 'default', eager: true }) as Record<string, string>)[0];
  const java = (name: string) => Object.entries(sources).find(([path]) => path.endsWith(`/${name}`))![1];
  it('is declared, with its picture, and draws the grouped ("tree:") views', () => {
    expect(manifest).toMatch(/android:name="\.ListsWidgetProvider"[\s\S]*?@xml\/widget_tree_info/);
    expect(java('Widgets.java')).toContain('refresh(c, m, ListsWidgetProvider.class, TYPE_TREE)');
    expect(java('TasksWidgetService.java')).toContain('"tree:" + key');
    expect(java('TasksWidgetConfigActivity.java')).toContain('Widgets.typeOf(this, widgetId)');
  });
  it('picks a list in its own small window: closing it goes back to the home screen, not the app (the bug)', () => {
    for (const name of ['TasksWidgetConfigActivity', 'HabitWidgetConfigActivity']) {
      expect(manifest).toMatch(new RegExp(`android:name="\\.${name}"[^>]*android:taskAffinity=""`));
    }
  });
});

describe('opening a widget’s view in the app', () => {
  const java = (name: string) => Object.entries(sources).find(([path]) => path.endsWith(`/${name}`))![1];
  const tasksLayout = Object.entries(layouts).find(([path]) => path.endsWith('/widget_tasks.xml'))![1];
  it('the task widgets have an open button that sends the view key', () => {
    expect(tasksLayout).toContain('@+id/widget_open');
    expect(java('Widgets.java')).toContain('"launchAction", "openView", "viewKey", key');
  });
  it('list headings in "Tasks by list" open that list', () => {
    expect(java('TasksWidgetService.java')).toMatch(/setOnClickFillInIntent\(R\.id\.header_text[\s\S]*?"openView"[\s\S]*?"viewKey", r\.key/);
  });
  it('the view key reaches the app, handed over directly (Android may only bring an open app forward)', () => {
    expect(java('WidgetActionActivity.java')).toContain('"viewKey" }');
    expect(java('WidgetActionActivity.java')).toContain('FocusAlarmPlugin.onLaunchIntent(what)');
    expect(java('FocusAlarmPlugin.java')).toContain('launch.put("viewKey", viewKey)');
    expect(java('FocusAlarmPlugin.java')).toContain('intent.removeExtra("viewKey")');
  });
  it('Enter in the + popup goes to notes, adds and closes, or adds and stays open, as Settings → Widgets says', () => {
    const qa = java('QuickAddActivity.java');
    expect(qa).toContain('optString("enterAction", "notes")');
    expect(qa).toContain('add(!"keepOpen".equals(mode))');
    expect(qa).toContain('setOnKeyListener');
  });
  it('a widget tick plays the done sound when asked', () => {
    expect(java('WidgetActionActivity.java')).toContain('optBoolean("doneSound", false)) CompleteSound.play()');
  });
});

describe('the focus widget works on its own', () => {
  const java = (name: string) => Object.entries(sources).find(([path]) => path.endsWith(`/${name}`))![1];
  it('Start focus starts the timer without opening the app', () => {
    expect(java('Widgets.java')).toContain('act(c, base + 1, "focusStart")');
    expect(java('Widgets.java')).not.toContain('"launchAction", "startFocus"));\n        }');
    expect(java('WidgetActionActivity.java')).toContain('NotificationActions.startFocusFromWidget(');
    expect(java('NotificationActions.java')).toContain('.put("actionId", "start")');
  });
  it('a running session has Pause, Start break and End', () => {
    const w = java('Widgets.java');
    expect(w).toContain('"Pause"');
    expect(w).toContain('isBreak ? "Start focus" : "Start break"');
    expect(w).toContain('"focus", "actionId", "next"');
    expect(java('NotificationActions.java')).toContain('"next".equals(actionId)');
  });
});

describe('a folder widget’s +', () => {
  it('starts in the folder’s top list (one I can add to), not the Inbox', () => {
    const w = Object.entries(sources).find(([path]) => path.endsWith('/Widgets.java'))![1];
    expect(w).toContain('quickAdd(c, id * 1000 + 1, addTarget(WidgetStore.data(c), key), dueToday)');
    expect(w).toMatch(/folderId\.equals\(l\.optString\("folderId"\)\) && !l\.optBoolean\("ro"\)/);
  });
});
