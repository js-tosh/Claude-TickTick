/**
 * Reminders set by hand on events from the phone's calendars (Event → Remind me). They live only on this
 * device, are turned into stand-in "note" tasks (lib/eventReminders.ts) and scheduled with the task
 * reminders, so they ring with the app closed and use the same reminder sound.
 */
import { liveQuery } from 'dexie';
import { useEffect, useMemo } from 'react';
import { db } from '../db/db';
import type { Task } from '../db/types';
import { useToday } from '../hooks/useToday';
import { eventDayKeys, type DeviceEvent } from '../lib/deviceCalendar';
import { createStore, useStore } from '../lib/store';
import { eventReminderTasks, expiredReminders, parseEventId, reminderKey, type EventReminder } from '../lib/eventReminders';
import { calendarStore, useCalendarState } from './calendarEvents';
import type { Dialog } from './ui';

/** One shared watch on the table, so a long list of events does not open one per row. */
const reminderStore = createStore<EventReminder[]>([]);
let watching = false;

export function useEventReminders(): EventReminder[] {
  if (!watching) {
    watching = true;
    liveQuery(() => db.eventReminders.toArray()).subscribe({ next: (rows) => reminderStore.set(rows), error: () => undefined });
  }
  return useStore(reminderStore);
}

/**
 * Set (minutes) or clear (null) the reminder on an event. For a repeating event, `scope` says whether it is for
 * just this occurrence or every one; any other event keeps its reminder wherever it moves.
 */
export async function setEventReminder(event: DeviceEvent, minutes: number | null, scope: 'one' | 'all' = 'all'): Promise<void> {
  const recurring = !!event.recurring;
  const start = recurring && scope === 'one' ? event.start : null;
  const key = reminderKey(event.eventId, start);
  if (minutes === null) {
    await db.eventReminders.delete(key);
    return;
  }
  await db.eventReminders.put({ key, eventId: event.eventId, start, minutes, recurring, snapshot: event, snoozedUntil: null, createdAt: Date.now() });
}

/** Ring a snoozed event reminder again at `until` (ms). `id` is the notification's id: `ev:<eventId>:<start>`. */
export async function snoozeEventReminder(id: string, until: number): Promise<void> {
  const p = parseEventId(id);
  if (!p) return;
  const rows = await db.eventReminders.where('eventId').equals(p.eventId).toArray();
  const row = rows.find((r) => r.start !== null && r.start === p.start) ?? rows.find((r) => r.start === null);
  if (row) await db.eventReminders.update(row.key, { snoozedUntil: until });
}

/** The stand-in tasks for all event reminders, for the task reminder scheduling. Also tidies reminders with nothing left to ring. */
export function useEventReminderTasks(): Task[] {
  const reminders = useEventReminders();
  const calendar = useCalendarState();
  const today = useToday();
  // null = the phone's calendar has not been read (off, no permission, or still loading): ring from the saved copies.
  const events = calendar.from ? calendar.events : null;
  const tasks = useMemo(
    () => eventReminderTasks(reminders, events),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [reminders, events, today],
  );
  useEffect(() => {
    const gone = expiredReminders(reminders, events, Date.now());
    if (gone.length) void db.eventReminders.bulkDelete(gone);
  }, [reminders, events]);
  return tasks;
}

/** Open an event's details from a notification (`id` as above), from what the calendar says now or the saved copy. */
export async function openEventFromId(id: string, openDialog: (d: Dialog) => void): Promise<void> {
  const p = parseEventId(id);
  if (!p) return;
  const live = calendarStore.get().events.find((e) => e.eventId === p.eventId && (p.start === null || e.start === p.start));
  const rows = await db.eventReminders.where('eventId').equals(p.eventId).toArray();
  const saved = rows.find((r) => r.start === p.start)?.snapshot ?? rows[0]?.snapshot;
  const event = live ?? saved;
  if (event) openDialog({ kind: 'event', event, dayKey: eventDayKeys(event)[0] });
}
