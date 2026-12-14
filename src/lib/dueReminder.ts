import type { Task } from '../db/types';
import type { TaskPatch } from '../db/repo';
import { formatTime } from './dates';
import { ALL_DAY_REMINDER_TIME } from '../db/types';

/**
 * The new-task form's due date: setting a date (and maybe a time) also turns the
 * reminder on, at the due time, or on the day at the usual all-day time when no
 * time is given. A reminder chosen earlier under More settings is kept. Clearing
 * the date clears the time and the reminder.
 */
export function duePatch(
  task: Pick<Task, 'dueDate' | 'dueTime' | 'reminderMinutes'>,
  change: { dueDate?: string | null; dueTime?: string | null },
): TaskPatch {
  const dueDate = change.dueDate !== undefined ? change.dueDate : task.dueDate;
  if (!dueDate) return { dueDate: null, dueTime: null, reminderMinutes: null };
  const dueTime = change.dueTime !== undefined ? change.dueTime : task.dueTime;
  return { dueDate, dueTime: dueTime || null, reminderMinutes: task.reminderMinutes ?? 0 };
}

/** "Reminds you at 3:00 PM", "Reminds you 15 min before", "Reminds you on the day at 9:00 AM". */
export function reminderSummary(task: Pick<Task, 'dueDate' | 'dueTime' | 'reminderMinutes' | 'reminderTime'>): string {
  const m = task.reminderMinutes;
  if (!task.dueDate || m === null || m === undefined) return 'No reminder';
  if (!task.dueTime) return `Reminds you on the day at ${formatTime(task.reminderTime ?? ALL_DAY_REMINDER_TIME)}`;
  if (m === 0) return `Reminds you at ${formatTime(task.dueTime)}`;
  if (m % 1440 === 0) return `Reminds you ${m / 1440} day${m === 1440 ? '' : 's'} before`;
  if (m % 60 === 0) return `Reminds you ${m / 60} hour${m === 60 ? '' : 's'} before`;
  return `Reminds you ${m} min before`;
}
