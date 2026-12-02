import { ALL_DAY_REMINDER_TIME, type Task } from '../db/types';
import { toDateTime } from './dates';

/** Task reminders are scheduled this many days ahead and refreshed whenever the app opens. */
export const TASK_HORIZON_DAYS = 7;

/** Snooze choices offered when a reminder asks "snooze?". */
export const SNOOZE_OPTIONS: { minutes: number; label: string }[] = [
  { minutes: 15, label: '15 minutes' },
  { minutes: 30, label: '30 minutes' },
  { minutes: 60, label: '1 hour' },
  { minutes: 1440, label: '1 day' },
];
/** The first button on a reminder: a quick snooze. */
export const QUICK_SNOOZE_MIN = 15;

/** A task that is still open this long after its reminder gets asked about again. */
export const FOLLOW_UP_MIN = 15;
/** How many times, 15 minutes apart, before giving up (so up to 45 minutes). */
export const FOLLOW_UPS = 3;

type ReminderFields = Pick<Task, 'dueDate' | 'dueTime' | 'reminderMinutes' | 'reminderTime' | 'status'> & Partial<Pick<Task, 'reminderSnoozedUntil'>>;

/**
 * When a task's reminder should fire, or null if it has none. A snooze moves
 * it later: the reminder rings again at the time it was snoozed to.
 */
export function reminderFireTime(task: ReminderFields): Date | null {
  if (task.status !== 'open' || !task.dueDate) return null;
  if (task.reminderMinutes === null || task.reminderMinutes === undefined) return null;
  const base = toDateTime(task.dueDate, task.dueTime ?? task.reminderTime ?? ALL_DAY_REMINDER_TIME);
  const at = base.getTime() - task.reminderMinutes * 60_000;
  const snoozed = task.reminderSnoozedUntil;
  return new Date(snoozed && snoozed > at ? snoozed : at);
}

export interface PlannedTaskReminder {
  task: Task;
  at: Date;
  /** 0 = the reminder itself; 1, 2, 3 = the "still open, snooze?" follow-ups after it. */
  followUp: number;
}

/**
 * Notifications to schedule from now to the horizon, soonest first: each open
 * task's reminder, and up to FOLLOW_UPS follow-ups 15 minutes apart after it
 * that ask whether to snooze (they stop as soon as the task is done or snoozed,
 * because the plan is rebuilt then). Notes have nothing to complete, so they
 * get the reminder only.
 */
export function planTaskReminders(tasks: Task[], now: Date, horizonDays = TASK_HORIZON_DAYS): PlannedTaskReminder[] {
  const end = now.getTime() + horizonDays * 86_400_000;
  const from = now.getTime() + 1000;
  const out: PlannedTaskReminder[] = [];
  for (const task of tasks) {
    if (task.parentId) continue;
    const at = reminderFireTime(task);
    if (!at) continue;
    const last = task.kind === 'note' ? 0 : FOLLOW_UPS;
    for (let k = 0; k <= last; k++) {
      const t = at.getTime() + k * FOLLOW_UP_MIN * 60_000;
      if (t > from && t <= end) out.push({ task, at: new Date(t), followUp: k });
    }
  }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime());
}

/** "At the due time", "10 min before", "On the day at 09:00" */
export function describeReminder(task: Pick<Task, 'dueTime' | 'reminderMinutes' | 'reminderTime'>): string {
  const m = task.reminderMinutes;
  if (m === null || m === undefined) return 'None';
  if (!task.dueTime) return `On the day at ${task.reminderTime ?? ALL_DAY_REMINDER_TIME}`;
  if (m === 0) return 'At the due time';
  if (m % 1440 === 0) return `${m / 1440} day${m === 1440 ? '' : 's'} before`;
  if (m % 60 === 0) return `${m / 60} hour${m === 60 ? '' : 's'} before`;
  return `${m} min before`;
}
