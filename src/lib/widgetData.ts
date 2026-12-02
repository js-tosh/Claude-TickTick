/**
 * The snapshot the Android home-screen widgets draw from. The app builds it
 * whenever tasks, lists, habits or looks change and hands it to the phone
 * (see state/widgetSync.ts); the widgets then work with the app closed.
 * Plain data in, plain data out, so it is easy to test.
 */
import type { Folder, Habit, HabitLog, List, Task } from '../db/types';
import { locationOf } from '../db/types';
import { sortTasks } from '../hooks/useData';
import { addDaysKey, formatDayHeading, formatDueLabel } from './dates';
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

export interface WidgetHabit {
  id: string;
  name: string;
  icon: string;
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
  today: string;
  lists: { id: string; name: string; folderId: string | null; location: string; isInbox: boolean }[];
  folders: { id: string; name: string; location: string }[];
  /** Task lists by view: inbox, today, week, all, `list:<id>`, `folder:<id>`. */
  views: Record<string, WidgetTask[]>;
  /** The next 7 days: Overdue first, then each day with tasks. */
  week: { label: string; tasks: WidgetTask[] }[];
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
  today: string;
  palette: Palette;
  theme: Theme;
  focusMin: number;
  lastActivity: string;
  /** For "Today", "Tomorrow" in due labels (a parameter so tests need no clock). */
  now?: Date;
}

function widgetTask(t: Task, now: Date): WidgetTask {
  return { id: t.id, t: t.title, m: t.dueDate ? formatDueLabel(t.dueDate, t.dueTime, now) : '', p: t.priority, n: t.kind === 'note' ? 1 : 0 };
}

/** The last 7 days as dots: ● done, ○ missed, · not scheduled (oldest first, today last). */
function weekDots(habit: Habit, logs: Map<string, HabitLog> | undefined, today: string): string {
  let out = '';
  for (let i = 6; i >= 0; i--) {
    const key = addDaysKey(today, -i);
    if (!isScheduled(habit, key)) out += '·';
    else out += logs?.get(key) && isDoneValue(habit, logs.get(key)!.value) ? '●' : '○';
  }
  return out;
}

export function buildWidgetData(input: WidgetInput): WidgetData {
  const { today } = input;
  const now = input.now ?? new Date();
  const toWidget = (t: Task) => widgetTask(t, now);
  const open = input.tasks.filter((t) => t.status === 'open' && !t.parentId);
  const byDue = (ts: Task[]) => sortTasks(ts, 'dueDate').slice(0, MAX_PER_VIEW).map(toWidget);
  const inbox = input.lists.find((l) => l.isInbox);

  const views: Record<string, WidgetTask[]> = {
    inbox: byDue(open.filter((t) => t.listId === inbox?.id)),
    today: byDue(open.filter((t) => t.dueDate && t.dueDate <= today)),
    all: byDue(open),
  };
  const weekEnd = addDaysKey(today, 6);
  const inWeek = sortTasks(open.filter((t) => t.dueDate && t.dueDate <= weekEnd), 'dueDate');
  views.week = inWeek.slice(0, MAX_PER_VIEW).map(toWidget);
  for (const l of input.lists) views[`list:${l.id}`] = byDue(open.filter((t) => t.listId === l.id));
  for (const f of input.folders) {
    const ids = new Set(input.lists.filter((l) => l.folderId === f.id).map((l) => l.id));
    views[`folder:${f.id}`] = byDue(open.filter((t) => ids.has(t.listId)));
  }

  // Next 7 days, grouped: overdue, then each day.
  const week: WidgetData['week'] = [];
  const groups = new Map<string, WidgetTask[]>();
  for (const t of inWeek.slice(0, MAX_PER_VIEW)) {
    const key = t.dueDate! < today ? 'overdue' : t.dueDate!;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(toWidget(t));
  }
  for (const [key, tasks] of groups) week.push({ label: key === 'overdue' ? 'Overdue' : formatDayHeading(key, now), tasks });

  // Habits: today's state, streak and the last week.
  const logs = groupLogs(input.habitLogs);
  const habits: WidgetHabit[] = [...input.habits]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((h) => {
      const mine = logs.get(h.id);
      const value = mine?.get(today)?.value ?? 0;
      const streak = currentStreak(h, mine ?? new Map(), today);
      return {
        id: h.id,
        name: h.name,
        icon: h.icon,
        done: isDoneValue(h, value),
        off: !isScheduled(h, today),
        value,
        goal: goalAmount(h),
        streak,
        sub: `${weekDots(h, mine, today)}${streak ? `  🔥 ${streak}` : ''}`,
      };
    });
  const scheduled = habits.filter((h) => !h.off);

  return {
    v: 1,
    palette: input.palette,
    theme: input.theme,
    today,
    lists: input.lists.map((l) => ({ id: l.id, name: l.name, folderId: l.folderId, location: locationOf(l), isInbox: l.isInbox })),
    folders: input.folders.map((f) => ({ id: f.id, name: f.name, location: locationOf(f) })),
    views,
    week,
    habits,
    habitSummary: { done: scheduled.filter((h) => h.done).length, total: scheduled.length },
    focusMin: input.focusMin,
    lastActivity: input.lastActivity,
  };
}
