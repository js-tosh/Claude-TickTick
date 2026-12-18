import { describe, expect, it } from 'vitest';
import type { FocusSession, Folder, Habit, HabitLog, List, Task } from '../db/types';
import { buildWidgetData, type WidgetRow } from './widgetData';

const TODAY = '2026-12-02'; // a Wednesday
let n = 0;
const task = (p: Partial<Task>): Task => ({
  id: `t${++n}`, listId: 'inbox', parentId: null, title: 'x', notes: '', status: 'open', completedAt: null,
  dueDate: null, dueTime: null, priority: 0, tags: [], repeat: 'none', reminderMinutes: null, reminderTime: null,
  sortOrder: n, createdAt: 0, updatedAt: 0, ...p,
});
const list = (p: Partial<List>): List => ({ id: 'l', name: 'L', folderId: null, color: null, sortOrder: 0, isInbox: false, createdAt: 0, updatedAt: 0, ...p });
const folder = (p: Partial<Folder>): Folder => ({ id: 'f', name: 'F', sortOrder: 0, collapsed: false, createdAt: 0, updatedAt: 0, ...p });
const habit = (p: Partial<Habit>): Habit => ({
  id: 'h1', name: 'Read', icon: '📚', color: '#fff', frequency: { type: 'interval', every: 1 }, goal: { type: 'all' },
  startDate: '2026-11-01', goalDays: null, section: 'others', reminders: [], constantReminder: false, sortOrder: 0, createdAt: 0, updatedAt: 0, ...p,
});
const log = (habitId: string, date: string, value = 1): HabitLog => ({ id: `${habitId}:${date}`, habitId, date, value, note: '', updatedAt: 0 });

const base = {
  habits: [], habitLogs: [], today: TODAY, palette: 'mellow' as const, theme: 'system' as const, focusMin: 25, lastActivity: 'Math',
  now: new Date(2026, 11, 2, 10, 0),
};

describe('buildWidgetData: task views', () => {
  const lists = [list({ id: 'inbox', name: 'Inbox', isInbox: true }), list({ id: 'work', name: 'Work', folderId: 'f1' }), list({ id: 'home', name: 'Home' })];
  const folders = [folder({ id: 'f1', name: 'Jobs' })];
  const tasks = [
    task({ id: 'a', title: 'Overdue', dueDate: '2026-12-01' }),
    task({ id: 'b', title: 'Today 3pm', dueDate: TODAY, dueTime: '15:00', priority: 5 }),
    task({ id: 'c', title: 'Friday', dueDate: '2026-12-04', listId: 'work' }),
    task({ id: 'd', title: 'Far', dueDate: '2026-12-20', listId: 'home' }),
    task({ id: 'e', title: 'Someday', listId: 'home' }),
    task({ id: 'f', title: 'Done', status: 'done', dueDate: TODAY }),
    task({ id: 'g', title: 'Sub', parentId: 'b', dueDate: TODAY }),
  ];
  const data = buildWidgetData({ ...base, tasks, lists, folders });
  // Tasks only: the day headings between them are checked separately.
  const ids = (k: string) => data.views[k].flatMap((r) => ('id' in r ? [r.id] : []));
  const headings = (k: string) => data.views[k].flatMap((r) => ('h' in r ? [r.h] : []));

  it('builds Inbox, Today (with overdue), Next 7 days and All from open top-level tasks', () => {
    expect(ids('inbox')).toEqual(['a', 'b']);
    expect(ids('today')).toEqual(['a', 'b']);
    expect(ids('week')).toEqual(['a', 'b', 'c']);
    expect(ids('all')).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('builds a view for every list and folder', () => {
    expect(ids('list:work')).toEqual(['c']);
    expect(ids('list:home')).toEqual(['d', 'e']);
    expect(ids('folder:f1')).toEqual(['c']);
  });

  it('puts day headings between tasks: Overdue first, each day, then No date', () => {
    expect(headings('week')).toEqual(['Overdue', 'Today · Wednesday, Dec 2', 'Friday, Dec 4']);
    expect(headings('all')).toEqual(['Overdue', 'Today · Wednesday, Dec 2', 'Friday, Dec 4', 'Sunday, Dec 20', 'No date']);
    const today = data.views.week.find((r): r is Exclude<WidgetRow, { h: string }> => 'id' in r && r.id === 'b');
    expect(today).toMatchObject({ p: 5, m: 'Today 3:00 PM' });
  });

  it('fills the four Eisenhower quadrants with open tasks by priority', () => {
    expect(ids('prio:5')).toEqual(['b']);
    expect(ids('prio:0')).toEqual(['a', 'c', 'd', 'e']);
    expect(ids('prio:3')).toEqual([]);
  });

  it('lists dated tasks for the calendar and timeline, with their time and list colour', () => {
    const colored = buildWidgetData({ ...base, tasks, lists: [list({ id: 'inbox', isInbox: true, color: '#ff0000' }), ...lists.slice(1)], folders });
    expect(data.dated.map((d) => d.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(data.dated.find((d) => d.id === 'b')).toMatchObject({ d: TODAY, tm: '15:00', p: 5 });
    expect(colored.dated.find((d) => d.id === 'a')?.c).toBe('#ff0000');
  });

  it('carries where lists live so the widget can group them as Local / Cloud / Shared', () => {
    expect(data.lists.find((l) => l.id === 'work')).toMatchObject({ folderId: 'f1', location: 'local' });
    expect(data.folders).toEqual([{ id: 'f1', name: 'Jobs', location: 'local' }]);
  });

  it('marks notes, so the widget shows no check circle for them', () => {
    const withNote = buildWidgetData({ ...base, tasks: [task({ id: 'n1', kind: 'note', title: 'Bogota' })], lists, folders });
    expect(withNote.views.inbox.find((r) => 'n' in r)).toMatchObject({ n: 1 });
    expect(withNote.views['prio:0']).toEqual([]); // and keeps them out of the quadrants
  });
});

describe('buildWidgetData: habits', () => {
  const lists = [list({ id: 'inbox', isInbox: true })];
  it('shows today, the streak and the last 7 days as dots', () => {
    const logs = ['2026-11-30', '2026-12-01', TODAY].map((d) => log('h1', d));
    const data = buildWidgetData({ ...base, tasks: [], lists, folders: [], habits: [habit({})], habitLogs: logs });
    expect(data.habits[0]).toMatchObject({ id: 'h1', done: true, off: false, streak: 3 });
    expect(data.habits[0].week).toEqual(['missed', 'missed', 'missed', 'missed', 'done', 'done', 'done']);
    expect(data.habits[0].sub).toBe('○○○○●●●  🔥 3');
    expect(data.habitSummary).toEqual({ done: 1, total: 1 });
  });

  it('counts only habits scheduled today, and keeps an amount goal partly done', () => {
    const rest = habit({ id: 'h2', name: 'Run', frequency: { type: 'weekdays', days: [0, 6] } }); // weekends only
    const water = habit({ id: 'h3', name: 'Water', goal: { type: 'amount', amount: 8, unit: 'glasses' } });
    const data = buildWidgetData({ ...base, tasks: [], lists, folders: [], habits: [rest, water], habitLogs: [log('h3', TODAY, 3)] });
    expect(data.habits.find((h) => h.id === 'h2')).toMatchObject({ off: true, done: false });
    expect(data.habits.find((h) => h.id === 'h3')).toMatchObject({ done: false, value: 3, goal: 8 });
    expect(data.habitSummary).toEqual({ done: 0, total: 1 });
  });
});

describe('buildWidgetData: focus stats', () => {
  const session = (activity: string, day: string, minutes: number): FocusSession => ({
    id: `${activity}${day}`, activity, mode: 'endless', plannedMinutes: null, startedAt: new Date(`${day}T10:00:00`).getTime(),
    endedAt: 0, focusMs: minutes * 60_000, breakMs: 0, pomodoros: 1, rating: null, updatedAt: 0,
  });
  it('totals today and the week, by day and by activity, most time first', () => {
    const sessions = [session('Math', TODAY, 50), session('Reading', TODAY, 25), session('Math', '2026-11-30', 30), session('Old', '2026-11-20', 99)];
    const data = buildWidgetData({ ...base, tasks: [], lists: [], folders: [], sessions });
    expect(data.focusStats.todayMs).toBe(75 * 60_000);
    expect(data.focusStats.weekMs).toBe(105 * 60_000);
    expect(data.focusStats.activities.map((a) => a.name)).toEqual(['Math', 'Reading']);
    expect(data.focusStats.days).toHaveLength(7);
    expect(data.focusStats.days[6]).toMatchObject({ label: 'W', ms: 75 * 60_000 });
    expect(data.focusStats.days[6].parts).toEqual([{ a: 0, ms: 50 * 60_000 }, { a: 1, ms: 25 * 60_000 }]);
  });
});

describe('buildWidgetData: how the widgets look', () => {
  it('is solid and follows the app unless chosen otherwise', () => {
    const data = buildWidgetData({ ...base, tasks: [], lists: [], folders: [] });
    expect(data).toMatchObject({ wtheme: 'app', opacity: 100 });
  });

  it('passes on the chosen opacity and light / dark', () => {
    const data = buildWidgetData({ ...base, tasks: [], lists: [], folders: [], widgetOpacity: 35, widgetTheme: 'dark' });
    expect(data).toMatchObject({ wtheme: 'dark', opacity: 35, theme: 'system' });
  });
});

describe('buildWidgetData: palette colours for the widgets', () => {
  const lists = [list({ id: 'inbox', name: 'Inbox', isInbox: true })];
  it('sends a made palette’s accent, card and track, light and dark', () => {
    const data = buildWidgetData({ ...base, palette: 'lilac', tasks: [], lists, folders: [] });
    expect(data.accent).toBeDefined();
    for (const k of ['light', 'dark', 'soft', 'softDark', 'bg', 'bgDark', 'track', 'trackDark'] as const) expect(data.accent![k]).toMatch(/^#[0-9a-f]{6}$/);
    // The card is tinted, not plain white.
    expect(data.accent!.bg).not.toBe('#ffffff');
  });
  it('leaves Classic and Mellow Green to their own widget colours', () => {
    expect(buildWidgetData({ ...base, palette: 'classic', tasks: [], lists, folders: [] }).accent).toBeUndefined();
    expect(buildWidgetData({ ...base, palette: 'mellow', tasks: [], lists, folders: [] }).accent).toBeUndefined();
  });
  it('makes Midnight widgets dark', () => {
    expect(buildWidgetData({ ...base, palette: 'midnight', theme: 'light', tasks: [], lists, folders: [] }).theme).toBe('dark');
  });
});

describe('buildWidgetData: the Lists widget (grouped by folder and list)', () => {
  const lists = [
    list({ id: 'inbox', name: 'Inbox', isInbox: true, sortOrder: 0 }),
    list({ id: 'org', name: 'Org', folderId: 'work', sortOrder: 2 }),
    list({ id: 'big', name: 'Big', folderId: 'work', sortOrder: 1 }),
    list({ id: 'home', name: 'Home', sortOrder: 3 }),
    list({ id: 'empty', name: 'Empty', sortOrder: 4 }),
  ];
  const folders = [folder({ id: 'work', name: 'Work' })];
  const tasks = [
    task({ id: 'i1', title: 'Inbox thing', listId: 'inbox', sortOrder: 1 }),
    task({ id: 'o2', title: 'Second', listId: 'org', sortOrder: 2, dueDate: '2026-12-01' }),
    task({ id: 'o1', title: 'First', listId: 'org', sortOrder: 1 }),
    task({ id: 'b1', title: 'Big one', listId: 'big', sortOrder: 1, dueDate: TODAY }),
    task({ id: 'h1', title: 'Home one', listId: 'home', sortOrder: 1 }),
    task({ id: 'hd', title: 'Done', listId: 'home', status: 'done' }),
  ];
  const data = buildWidgetData({ ...base, tasks, lists, folders });
  const shape = (k: string) => data.views[k].map((r) => ('h' in r ? `# ${r.h}` : r.id));

  it('puts tasks under Folder › List headings, in the side panel’s order, each list in its own order', () => {
    expect(shape('tree:all')).toEqual(['# Inbox', 'i1', '# Work › Big', 'b1', '# Work › Org', 'o1', 'o2', '# Home', 'h1']);
  });
  it('a folder shows its lists by name; a list or the Inbox shows its tasks in order without headings', () => {
    expect(shape('tree:folder:work')).toEqual(['# Big', 'b1', '# Org', 'o1', 'o2']);
    expect(shape('tree:list:org')).toEqual(['o1', 'o2']);
    expect(shape('tree:inbox')).toEqual(['i1']);
  });
  it('Today keeps only what is due by today, still grouped', () => {
    expect(shape('tree:today')).toEqual(['# Work › Big', 'b1', '# Work › Org', 'o2']);
  });
});

describe('buildWidgetData: things kept to their own list', () => {
  const lists = [
    list({ id: 'inbox', name: 'Inbox', isInbox: true }),
    list({ id: 'diary', name: 'Diary', excludeFromAll: true }),
    list({ id: 'work', name: 'Work', folderId: 'priv' }),
    list({ id: 'home', name: 'Home' }),
  ];
  const folders = [folder({ id: 'priv', name: 'Private', excludeFromAll: true })];
  const tasks = [
    task({ id: 'h', listId: 'home', dueDate: TODAY }),
    task({ id: 'hid', listId: 'home', dueDate: TODAY, hidden: true, priority: 5 }),
    task({ id: 'd', listId: 'diary', dueDate: TODAY, priority: 5 }),
    task({ id: 'w', listId: 'work', dueDate: TODAY }),
  ];
  const data = buildWidgetData({ ...base, tasks, lists, folders });
  const taskIds = (k: string) => (data.views[k] ?? []).flatMap((r) => ('id' in r ? [r.id] : []));
  it('no widget view shows a hidden task, nor excluded lists in the views across lists', () => {
    for (const k of ['all', 'today', 'week', 'tree:all', 'tree:today', 'prio:5', 'prio:0']) {
      expect(taskIds(k), k).not.toContain('hid');
      expect(taskIds(k), k).not.toContain('d');
      expect(taskIds(k), k).not.toContain('w');
    }
    expect(taskIds('all')).toEqual(['h']);
    expect(data.dated.map((t) => t.id)).toEqual(['h']);
  });
  it('a widget set to the excluded list or folder shows its tasks (never the hidden one)', () => {
    expect(taskIds('list:diary')).toEqual(['d']);
    expect(taskIds('folder:priv')).toEqual(['w']);
    expect(taskIds('tree:list:diary')).toEqual(['d']);
    expect(taskIds('list:home')).toEqual(['h']);
  });
});

describe('buildWidgetData: the + popup', () => {
  const lists = [list({ id: 'inbox', name: 'Inbox', isInbox: true })];
  it('tells the popup what Enter does (to the description unless chosen) and whether ticks make the sound', () => {
    const plain = buildWidgetData({ ...base, tasks: [], lists, folders: [] });
    expect([plain.enterAction, plain.doneSound]).toEqual(['notes', false]);
    const set = buildWidgetData({ ...base, tasks: [], lists, folders: [], enterAction: 'keepOpen', doneSound: true });
    expect([set.enterAction, set.doneSound]).toEqual(['keepOpen', true]);
  });
});

describe('buildWidgetData: lists for the + popup', () => {
  it('come in the side panel order, so a folder widget adds to its top list', () => {
    const lists = [list({ id: 'b', sortOrder: 2, folderId: 'f' }), list({ id: 'inbox', isInbox: true, sortOrder: 0 }), list({ id: 'a', sortOrder: 1, folderId: 'f' })];
    expect(buildWidgetData({ ...base, tasks: [], lists, folders: [folder({ id: 'f' })] }).lists.map((l) => l.id)).toEqual(['inbox', 'a', 'b']);
  });
});
