/**
 * Notification buttons pressed while the app wasn't running (on a watch or the
 * lock screen) are handled natively and queued (NotificationActions.java).
 * This applies the queue: when the app starts, whenever it comes back to the
 * foreground, and straight away if it is running when a button is pressed.
 */
import { db } from '../db/db';
import { setHabitValue } from '../db/habits';
import { createTaskFromWidget, setTaskDone, updateTask } from '../db/repo';
import { goalAmount } from '../lib/habitStats';
import { FocusAlarm, type QueuedAction } from '../lib/focusAlarmPlugin';
import { clearDeliveredHabitReminders, HABIT_CHECK_IN_ACTION_ID, TASK_DONE_ACTION_ID, TASK_SNOOZE_ACTION_ID } from '../lib/notifications';
import { isNative } from '../lib/platform';
import { isEventId } from '../lib/eventReminders';
import { snoozeEventReminder } from './eventReminders';
import { applyFocusButtonPresses } from './focusTimer';
import { importInkInbox } from '../lib/inkInbox';

let running: Promise<void> | null = null;

/** Applies what was pressed on a watch or lock screen. Resolves true when it changed any task. */
export function applyQueuedActions(): Promise<boolean> {
  if (!isNative) return Promise.resolve(false);
  // One at a time; a call while one runs is picked up by a second pass.
  const run = (running ?? Promise.resolve())
    .then(drain, drain)
    // Pages written in the handwriting popup join their tasks once those are here.
    .then(async (changed) => {
      await importInkInbox().catch(() => 0);
      return changed;
    });
  running = run.then(() => undefined, () => undefined);
  return run;
}

async function drain(): Promise<boolean> {
  let actions: QueuedAction[] = [];
  try {
    actions = (await FocusAlarm.takeQueuedActions()).actions ?? [];
  } catch {
    return false;
  }
  if (!actions.length) return false;
  let changedTasks = false;
  const focus: QueuedAction[] = [];
  for (const a of actions) {
    try {
      if (a.kind === 'task' && a.actionId === 'create' && a.task) {
        // Typed into the widget's quick-add popup, possibly with the app closed.
        if (await createTaskFromWidget(a.task)) changedTasks = true;
      } else if (a.kind === 'task' && a.actionId === TASK_DONE_ACTION_ID && a.taskId) {
        const task = await db.tasks.get(a.taskId);
        if (task && task.status === 'open') {
          await setTaskDone(task.id, true);
          changedTasks = true;
        }
      } else if (a.kind === 'task' && a.actionId === TASK_SNOOZE_ACTION_ID && a.taskId && a.until && isEventId(a.taskId)) {
        // Snoozed from the notification of a calendar event's reminder: remember until when (it re-plans itself).
        await snoozeEventReminder(a.taskId, a.until);
      } else if (a.kind === 'task' && a.actionId === TASK_SNOOZE_ACTION_ID && a.taskId && a.until) {
        // Snoozed from the notification: remember until when, so the reminder is planned for then.
        const task = await db.tasks.get(a.taskId);
        if (task && task.status === 'open') {
          await updateTask(task.id, { reminderSnoozedUntil: a.until });
          changedTasks = true;
        }
      } else if (a.kind === 'habit' && a.actionId === HABIT_CHECK_IN_ACTION_ID && a.habitId && a.date) {
        await checkInHabit(a.habitId, a.date);
      } else if (a.kind === 'focus') {
        focus.push(a);
      }
    } catch {
      /* a task or habit deleted meanwhile: nothing to do */
    }
  }
  if (focus.length) await applyFocusButtonPresses(focus);
  return changedTasks;
}

export async function checkInHabit(habitId: string, date: string): Promise<void> {
  const habit = await db.habits.get(habitId);
  if (!habit) return;
  const current = (await db.habitLogs.get(`${habitId}:${date}`))?.value ?? 0;
  if (current < goalAmount(habit)) await setHabitValue(habitId, date, goalAmount(habit));
  void clearDeliveredHabitReminders(habit);
}

if (isNative && typeof document !== 'undefined') {
  void applyQueuedActions();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void applyQueuedActions();
  });
  void FocusAlarm.addListener('queuedActions', () => void applyQueuedActions()).catch(() => undefined);
}
