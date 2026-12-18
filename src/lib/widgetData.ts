/**
 * The snapshot the Android home-screen widgets draw from. The app builds it
 * whenever tasks, lists, habits or looks change and hands it to the phone
 * (see state/widgetSync.ts); the widgets then work with the app closed.
 * Plain data in, plain data out, so it is easy to test.
 */
import { format } from 'date-fns';
import { paletteDef, widgetAccent } from './palettes';
import { privateListIds } from './privacy';
import type { FocusSession, Folder, Habit, HabitLog, List, Task } from '../db/types';
import { locationOf, placeOf, shownFolderId } from '../db/types';
import { sortTasks } from '../hooks/useData';
import { addDaysKey, formatDayHeading, formatDueLabel, parseKey } from './dates';
import { currentStreak, goalAmount, groupLogs, isDoneValue, isScheduled } from './habitStats';
import type { Palette, Theme } from '../state/ui';

/** A task in a widget list: title, due text, priority, and whether it is a note. */
export interface WidgetTask {
  id: string;
  t: string;
  /** "Today 3:00 PM", "Friday", ... (empty without a due date). */
  m: string;
  p: number;
  n: 0 | 1;
}

/** A day heading between tasks ("Overdue", "Today · Wed, Dec 2", "No date"). */
export interface WidgetHeader {
  h: string;
  /** 'overdue', 'none' or the day ('YYYY-MM-DD'): lets the phone slot in a task added from the widget. */
  k?: string;
}
export type WidgetRow = WidgetTask | WidgetHeader;

/** An open task with a date, for the calendar and timeline widgets. */
export interface WidgetDated {
  id: string;
  t: string;
  d: string;
  /** 'HH:mm' or ''. */
  tm: string;
  p: number;
  /** The list's colour, or ''. */
  c: string;
}

export interface WidgetFocusStats {
  todayMs: number;
  weekMs: number;
  /** The last 7 days, oldest first, ending today. */
  days: { label: string; ms: number; parts: { a: number; ms: number }[] }[];
  /** Activities by time this week, most first (the bars' colours follow this order). */
  activities: { name: string; ms: number }[];
}

export interface WidgetHabit {
  id: string;
  name: string;
  icon: string;
  color: string;
  /** The last 7 days, oldest first, ending today. */
  week: ('done' | 'missed' | 'off')[];
  done: boolean;
  /** Not scheduled today. */
  off: boolean;
  value: number;
  goal: number;
  streak: number;
  /** Second line: the last 7 days as dots, and the streak. */
  sub: string;
}

export interface WidgetData {
  v: 1;
  palette: Palette;
  theme: Theme;
  /** A made palette's colours (src/lib/palettes.ts), for the widgets' accent; absent for Classic and Mellow Green. */
  accent?: { light: string; dark: string; soft: string; softDark: string; bg: string; bgDark: string; track: string; trackDark: string };
  /** Widgets' own light / dark choice ('app' = like the app). */
  wtheme: 'app' | 'light' | 'dark';
  /** Widget background opacity, 0 (see-through) to 100 (solid). */
  opacity: number;
  /** Language the handwriting popup reads writing in (a language tag such as es-ES). */
  inkLang: string;
  /** The + popup: what Enter in the title does (QuickAddActivity.enterMode). */
  enterAction: 'notes' | 'close' | 'keepOpen';
  /** Play the app's "done" sound when a task is ticked off on a widget. */
  doneSound: boolean;
  today: string;
  /** `ro`: shared with me to view only, so nothing can be added to it. */
  lists: { id: string; name: string; folderId: string | null; location: string; isInbox: boolean; ro?: boolean }[];
  folders: { id: string; name: string; location: string }[];
  /**
   * Task lists by view: inbox, today, week, all, `list:<id>`, `folder:<id>`,
   * grouped under day headings; and `prio:5|3|1|0` (Eisenhower quadrants).
   */
  views: Record<string, WidgetRow[]>;
  /** Open tasks with a date, around today (calendar and timeline widgets). */
  dated: WidgetDated[];
  focusStats: WidgetFocusStats;
  habits: WidgetHabit[];
  habitSummary: { done: number; total: number };
  focusMin: number;
  lastActivity: string;
}

/** Enough for a widget to scroll through; more would only bloat the snapshot. */
export const MAX_PER_VIEW = 40;

export interface WidgetInput {
  tasks: Task[];
  lists: List[];
  folders: Folder[];
  habits: Habit[];
  /** Habit logs from the last week up to today. */
  habitLogs: HabitLog[];
  /** Focus sessions of the last week. */
  sessions?: FocusSession[];
  today: string;
  palette: Palette;
  theme: Theme;
  /** Widgets' light / dark choice; default 'app'. */
  widgetTheme?: 'app' | 'light' | 'dark';
  /** Widget background opacity 0–100; default 100 (solid). */
  widgetOpacity?: number;
  /** Handwriting language tag; default en-US. */
  inkLang?: string;
  /** The + popup: what Enter in the title does; default 'notes'. */
  enterAction?: 'notes' | 'close' | 'keepOpen';
  /** The "done" sound for widget ticks; default off. */
  doneSound?: boolean;
  focusMin: number;
  lastActivity: string;
  /** For "Today", "Tomorrow" in due labels (a parameter so tests need no clock). */
  now?: Date;
}

function widgetTask(t: Task, now: Date): WidgetTask {
  return { id: t.id, t: t.title, m: t.dueDate ? formatDueLabel(t.dueDate, t.dueTime, now) : '', p: t.priority, n: t.kind === 'note' ? 1 : 0 };
}

/** The last 7 days as dots: ● done, ○ missed, · not scheduled (oldest first, today last). */
function weekStates(habit: Habit, logs: Map<string, HabitLog> | undefined, today: string): ('done' | 'missed' | 'off')[] {
  const out: ('done' | 'missed' | 'off')[] = [];
  for (let i = 6; i >= 0; i--) {
    const key = addDaysKey(today, -i);
    if (!isScheduled(habit, key)) out.push('off');
    else out.push(logs?.get(key) && isDoneValue(habit, logs.get(key)!.value) ? 'done' : 'missed');
  }
  return out;
}

const DOT: Record<'done' | 'missed' | 'off', string> = { done: '●', missed: '○', off: '·' };

const DAY = 86_400_000;

/** Focus time of the last 7 days, by day and by activity (for the focus widget's chart). */
function focusStats(sessions: FocusSession[], today: string): WidgetFocusStats {
  const keys = Array.from({ length: 7 }, (_, i) => addDaysKey(today, i - 6));
  const perActivity = new Map<string, number>();
  const perDay = keys.map(() => new Map<string, number>());
  for (const s of sessions) {
    const key = format(s.startedAt, 'yyyy-MM-dd');
    const i = keys.indexOf(key);
    if (i < 0) continue;
    const name = s.activity.trim() || 'Focus';
    perActivity.set(name, (perActivity.get(name) ?? 0) + s.focusMs);
    perDay[i].set(name, (perDay[i].get(name) ?? 0) + s.focusMs);
  }
  const activities = [...perActivity.entries()].map(([name, ms]) => ({ name, ms })).sort((a, b) => b.ms - a.ms).slice(0, 8);
  const index = new Map(activities.map((a, i) => [a.name, i]));
  const days = keys.map((key, i) => {
    const parts = [...perDay[i].entries()].map(([name, ms]) => ({ a: index.get(name) ?? activities.length, ms })).sort((x, y) => x.a - y.a);
    return { label: format(parseKey(key), 'EEEEE'), ms: parts.reduce((n, p) => n + p.ms, 0), parts };
  });
  const todayMs = days[6].ms;
  void DAY;
  return { todayMs, weekMs: days.reduce((n, d) => n + d.ms, 0), days, activities };
}

/** Tasks under day headings: Overdue, then each day, then No date. */
function withHeadings(tasks: Task[], today: string, now: Date, toWidget: (t: Task) => WidgetTask): WidgetRow[] {
  const out: WidgetRow[] = [];
  let current: string | null = null;
  for (const t of tasks) {
    const key = !t.dueDate ? 'none' : t.dueDate < today ? 'overdue' : t.dueDate;
    if (key !== current) {
      current = key;
      out.push({ h: key === 'none' ? 'No date' : key === 'overdue' ? 'Overdue' : formatDayHeading(key, now), k: key });
    }
    out.push(toWidget(t));
  }
  return out;
}

export function buildWidgetData(input: WidgetInput): WidgetData {
  const { today } = input;
  const now = input.now ?? new Date();
  const toWidget = (t: Task) => widgetTask(t, now);
  // No widget shows a task hidden outside the app; the tasks of lists excluded from All Items
  // show only in a widget set to that list (or to its excluded folder). See lib/privacy.ts.
  const privateLists = privateListIds(input.lists, input.folders);
  const visible = input.tasks.filter((t) => t.status === 'open' && !t.parentId && !t.hidden);
  const open = visible.filter((t) => !privateLists.has(t.listId));
  const sorted = (ts: Task[]) => sortTasks(ts, 'dueDate').slice(0, MAX_PER_VIEW);
  const grouped = (ts: Task[]) => withHeadings(sorted(ts), today, now, toWidget);
  const inbox = input.lists.find((l) => l.isInbox);

  const views: Record<string, WidgetRow[]> = {
    inbox: grouped(visible.filter((t) => t.listId === inbox?.id)),
    today: grouped(open.filter((t) => t.dueDate && t.dueDate <= today)),
    all: grouped(open),
  };
  const weekEnd = addDaysKey(today, 6);
  views.week = grouped(open.filter((t) => t.dueDate && t.dueDate <= weekEnd));
  for (const l of input.lists) views[`list:${l.id}`] = grouped(visible.filter((t) => t.listId === l.id));
  for (const f of input.folders) {
    const ids = new Set(input.lists.filter((l) => l.folderId === f.id).map((l) => l.id));
    views[`folder:${f.id}`] = grouped((f.excludeFromAll ? visible : open).filter((t) => ids.has(t.listId)));
  }
  addTreeViews(views, input, open, visible, toWidget);

  // Eisenhower quadrants: tasks only (notes have nothing to tick off).
  for (const p of [5, 3, 1, 0]) views[`prio:${p}`] = sorted(open.filter((t) => t.kind !== 'note' && t.priority === p)).map(toWidget);

  // Tasks with a date, around today, for the calendar and timeline.
  const colorOf = new Map(input.lists.map((l) => [l.id, l.color ?? '']));
  const from = addDaysKey(today, -40);
  const to = addDaysKey(today, 140);
  const dated: WidgetDated[] = sortTasks(
    open.filter((t) => t.dueDate && t.dueDate >= from && t.dueDate <= to),
    'dueDate',
  )
    .slice(0, 500)
    .map((t) => ({ id: t.id, t: t.title, d: t.dueDate!, tm: t.dueTime ?? '', p: t.priority, c: colorOf.get(t.listId) ?? '' }));

  // Habits: today's state, streak and the last week.
  const logs = groupLogs(input.habitLogs);
  const habits: WidgetHabit[] = [...input.habits]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((h) => {
      const mine = logs.get(h.id);
      const value = mine?.get(today)?.value ?? 0;
      const streak = currentStreak(h, mine ?? new Map(), today);
      const week = weekStates(h, mine, today);
      return {
        id: h.id,
        name: h.name,
        icon: h.icon,
        color: h.color,
        week,
        done: isDoneValue(h, value),
        off: !isScheduled(h, today),
        value,
        goal: goalAmount(h),
        streak,
        sub: `${week.map((d) => DOT[d]).join('')}${streak ? `  🔥 ${streak}` : ''}`,
      };
    });
  const scheduled = habits.filter((h) => !h.off);

  return {
    v: 1,
    palette: input.palette,
    // Midnight is always dark.
    theme: paletteDef(input.palette).alwaysDark ? 'dark' : input.theme,
    ...accentOf(input.palette),
    wtheme: input.widgetTheme ?? 'app',
    opacity: input.widgetOpacity ?? 100,
    inkLang: input.inkLang ?? 'en-US',
    enterAction: input.enterAction ?? 'notes',
    doneSound: input.doneSound === true,
    today,
    lists: [...input.lists].sort((a, b) => a.sortOrder - b.sortOrder).map((l) => ({ id: l.id, name: l.name, folderId: l.folderId, location: locationOf(l), isInbox: l.isInbox, ...(l.access === 'view' ? { ro: true } : {}) })),
    folders: input.folders.map((f) => ({ id: f.id, name: f.name, location: locationOf(f) })),
    views,
    dated,
    focusStats: focusStats(input.sessions ?? [], today),
    habits,
    habitSummary: { done: scheduled.filter((h) => h.done).length, total: scheduled.length },
    focusMin: input.focusMin,
    lastActivity: input.lastActivity,
  };
}

function accentOf(palette: Palette): { accent?: WidgetData['accent'] } {
  const a = widgetAccent(palette);
  return a
    ? { accent: { light: a.accent, dark: a.accentDark, soft: a.soft, softDark: a.softDark, bg: a.bg, bgDark: a.bgDark, track: a.track, trackDark: a.trackDark } }
    : {};
}

// ---- The "Lists" widget: tasks under their folder and list ---------------------------------------

/** At most this many tasks per list, and in all, in the "Lists" widget. */
const TREE_PER_LIST = 15;
const TREE_MAX = 80;

/**
 * Views "tree:<key>" for the widget that groups tasks by folder and list (keys as for the
 * Tasks widget: all, today, week, inbox, folder:<id>, list:<id>). Lists come in the side
 * panel's order: Inbox, then Local and Cloud, each folder's lists, then lists outside folders.
 * Tasks keep their own order in the list.
 */
function addTreeViews(views: Record<string, WidgetRow[]>, input: WidgetInput, open: Task[], visible: Task[], toWidget: (t: Task) => WidgetTask) {
  const bySort = <T extends { sortOrder: number }>(xs: T[]) => [...xs].sort((a, b) => a.sortOrder - b.sortOrder);
  const foldersHere = new Set(input.folders.map((f) => f.id));
  const ordered: { list: List; heading: string; folderId: string | null }[] = [];
  const inbox = input.lists.find((l) => l.isInbox);
  if (inbox) ordered.push({ list: inbox, heading: inbox.name || 'Inbox', folderId: null });
  for (const place of ['local', 'cloud'] as const) {
    const lists = bySort(input.lists.filter((l) => !l.isInbox && placeOf(l) === place));
    for (const f of bySort(input.folders.filter((x) => placeOf(x) === place))) {
      for (const l of lists.filter((x) => shownFolderId(x, foldersHere) === f.id)) ordered.push({ list: l, heading: `${f.name} › ${l.name}`, folderId: f.id });
    }
    for (const l of lists.filter((x) => shownFolderId(x, foldersHere) === null)) ordered.push({ list: l, heading: l.name, folderId: null });
  }
  const tree = (pick: typeof ordered, tasks: Task[], headings = true): WidgetRow[] => {
    const out: WidgetRow[] = [];
    let n = 0;
    for (const { list, heading } of pick) {
      const mine = sortTasks(tasks.filter((t) => t.listId === list.id), 'manual').slice(0, TREE_PER_LIST);
      if (!mine.length) continue;
      if (headings) out.push({ h: heading, k: `list:${list.id}` });
      for (const t of mine) {
        out.push(toWidget(t));
        if (++n >= TREE_MAX) return out;
      }
    }
    return out;
  };
  const weekEnd = addDaysKey(input.today, 6);
  views['tree:all'] = tree(ordered, open);
  views['tree:today'] = tree(ordered, open.filter((t) => t.dueDate && t.dueDate <= input.today));
  views['tree:week'] = tree(ordered, open.filter((t) => t.dueDate && t.dueDate <= weekEnd));
  if (inbox) views['tree:inbox'] = tree([{ list: inbox, heading: '', folderId: null }], visible, false);
  for (const f of input.folders) {
    views[`tree:folder:${f.id}`] = tree(
      ordered.filter((o) => o.folderId === f.id).map((o) => ({ ...o, heading: o.list.name })),
      f.excludeFromAll ? visible : open,
    );
  }
  for (const o of ordered) views[`tree:list:${o.list.id}`] = tree([o], visible, false);
}
