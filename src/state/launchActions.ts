/**
 * "Open the app to do X": a widget button or a task reminder that opens the
 * app to a task, quick add, a focus session or a tab. The phone hands the
 * action over once (cold start) or as an event (app already running).
 */
import { useEffect } from 'react';
import { db } from '../db/db';
import { FocusAlarm, type LaunchAction } from '../lib/focusAlarmPlugin';
import { isNative } from '../lib/platform';
import { isEventId } from '../lib/eventReminders';
import { openEventFromId } from './eventReminders';
import { getFocusSnapshot, startFocus } from './focusTimer';
import { useUI, type Tab } from './ui';

export function useLaunchActions(setTab: (t: Tab) => void, selectTask: (id: string | null) => void) {
  const { openDialog } = useUI();
  useEffect(() => {
    if (!isNative) return;
    let off: (() => void) | null = null;
    let cancelled = false;

    const run = async (a: LaunchAction) => {
      switch (a.action) {
        case 'openTask':
          if (a.taskId && isEventId(a.taskId)) {
            // The reminder of a calendar event: show the event.
            await openEventFromId(a.taskId, openDialog);
          } else if (a.taskId && (await db.tasks.get(a.taskId))) {
            setTab('tasks');
            selectTask(a.taskId);
          } else {
            setTab('tasks');
          }
          break;
        case 'quickAdd':
          setTab('tasks');
          // MainPane listens for this and opens its "add" sheet.
          setTimeout(() => window.dispatchEvent(new Event('tt:quick-add')), 150);
          break;
        case 'startFocus': {
          setTab('focus');
          if (getFocusSnapshot().timer) break; // one is already running
          const habit = a.habitId ? await db.habits.get(a.habitId) : undefined;
          const activity = habit?.name || getFocusSnapshot().lastActivity || (await db.focusSessions.orderBy('startedAt').last())?.activity || 'Focus';
          startFocus({ activity, mode: 'endless', habitId: habit?.id ?? null });
          break;
        }
        case 'openFocus':
          setTab('focus');
          break;
        case 'openHabits':
          setTab('habits');
          break;
        case 'openCalendar':
          setTab('calendar');
          break;
        case 'openMatrix':
          setTab('matrix');
          break;
        default:
          setTab('tasks');
      }
    };

    void FocusAlarm.takeLaunchAction()
      .then((r) => {
        if (r.launch && !cancelled) void run(r.launch);
      })
      .catch(() => undefined);
    void FocusAlarm.addListener('launchAction', (a) => {
      void run(a);
      void FocusAlarm.takeLaunchAction().catch(() => undefined); // already handled: drop the stored copy
    }).then((h) => {
      if (cancelled) void h.remove();
      else off = () => void h.remove();
    });
    return () => {
      cancelled = true;
      off?.();
    };
  }, [setTab, selectTask, openDialog]);
}
