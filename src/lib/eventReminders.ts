/**
 * Reminders the person sets by hand on events from the phone's calendars. They are turned into
 * small "note" tasks and handed to the same scheduling as task reminders, so they ring with the
 * app closed, use the chosen reminder sound, and have a Snooze button. Pure functions: the
 * database and the screens are in state/eventReminders.ts.
 */
import { format } from 'date-fns';
import { ALL_DAY_REMINDER_TIME, type Task } from '../db/types';
import { eventDayKeys, eventTimeLabel, type DeviceEvent } from './deviceCalendar';

export interface EventReminder {
  /** `ev:<eventId>` (the event wherever it moves, or every one of a series) or `ev:<eventId>:<start>` (only that one of a series). */
  key: string;
  eventId: number;
  /** "Only this one" of a repeating event: when that one starts (ms). Otherwise null. */
  start: number | null;
  /** Minutes before the start. For an all-day event: 0 = that morning at 9:00, 1440 = the morning before. */
  minutes: number;
  recurring: boolean;
  /** The event as it was when the reminder was set, so it still rings if the phone's calendar cannot be read. */
  snapshot: DeviceEvent;
  /** When a snoozed reminder rings again (ms). */
  snoozedUntil: number | null;
  createdAt: number;
}

export const reminderKey = (eventId: number, start: number | null) => (start === null ? `ev:${eventId}` : `ev:${eventId}:${start}`);

/** Ids of the notifications' stand-in tasks: one per occurrence. */
export const occurrenceId = (e: Pick<DeviceEvent, 'eventId' | 'start'>) => `ev:${e.eventId}:${e.start}`;

export const isEventId = (id: string) => id.startsWith('ev:');

/** Reads `ev:<eventId>:<start>` (or `ev:<eventId>`). */
export function parseEventId(id: string): { eventId: number; start: number | null } | null {
  const m = /^ev:(\d+)(?::(\d+))?$/.exec(id);
  return m ? { eventId: Number(m[1]), start: m[2] === undefined ? null : Number(m[2]) } : null;
}

export const TIMED_LEADS: { minutes: number; label: string }[] = [
  { minutes: 0, label: 'At the start' },
  { minutes: 5, label: '5 minutes before' },
  { minutes: 10, label: '10 minutes before' },
  { minutes: 15, label: '15 minutes before' },
  { minutes: 30, label: '30 minutes before' },
  { minutes: 60, label: '1 hour before' },
  { minutes: 1440, label: '1 day before' },
];

export const ALL_DAY_LEADS: { minutes: number; label: string }[] = [
  { minutes: 0, label: 'That morning (9:00)' },
  { minutes: 1440, label: 'The morning before (9:00)' },
];

export const leadOptions = (allDay: boolean) => (allDay ? ALL_DAY_LEADS : TIMED_LEADS);

export function leadLabel(minutes: number, allDay: boolean): string {
  return leadOptions(allDay).find((o) => o.minutes === minutes)?.label ?? `${minutes} minutes before`;
}

/** Which reminder (if any) covers this occurrence: one for just this one first, else the one for the event or series. */
export function reminderFor(reminders: EventReminder[], e: Pick<DeviceEvent, 'eventId' | 'start'>): EventReminder | undefined {
  return (
    reminders.find((r) => r.eventId === e.eventId && r.start !== null && r.start === e.start) ??
    reminders.find((r) => r.eventId === e.eventId && r.start === null)
  );
}

/** The text under the title in the notification: the time (with the day when it rings the day before) and the place. */
export function reminderBody(e: DeviceEvent, minutes: number): string {
  const day = eventDayKeys(e)[0];
  const when = eventTimeLabel(e, day);
  const date = minutes >= 1440 ? format(new Date(`${day}T12:00:00`), 'EEE, MMM d') : '';
  return [date, when, e.location].filter(Boolean).join(' · ');
}

/**
 * The stand-in "note" tasks to schedule for these reminders. `events` is what the phone's calendar says now
 * (so a moved event keeps its reminder, and a deleted one loses it), or null when it could not be read, in
 * which case each reminder rings from the copy it saved.
 */
export function eventReminderTasks(reminders: EventReminder[], events: DeviceEvent[] | null): Task[] {
  const out = new Map<string, Task>();
  // A reminder for one occurrence wins over the series' reminder for the same occurrence.
  const ordered = [...reminders].sort((a, b) => Number(b.start !== null) - Number(a.start !== null));
  for (const r of ordered) {
    const instances = events === null ? [r.snapshot] : events.filter((e) => e.eventId === r.eventId && (r.start === null || e.start === r.start));
    for (const e of instances) {
      const id = occurrenceId(e);
      if (out.has(id)) continue;
      out.set(id, {
        id,
        listId: 'events',
        parentId: null,
        kind: 'note',
        title: e.title || 'Event',
        notes: reminderBody(e, r.minutes),
        status: 'open',
        completedAt: null,
        dueDate: eventDayKeys(e)[0],
        dueTime: e.allDay ? null : format(new Date(e.start), 'HH:mm'),
        priority: 0,
        tags: [],
        repeat: 'none',
        reminderMinutes: r.minutes,
        reminderTime: e.allDay ? ALL_DAY_REMINDER_TIME : null,
        reminderSnoozedUntil: r.snoozedUntil,
        sortOrder: 0,
        createdAt: r.createdAt,
        updatedAt: r.createdAt,
      });
    }
  }
  return [...out.values()];
}

/** Reminders that have nothing left to ring for: their event ended over a day ago and the calendar has no later one. */
export function expiredReminders(reminders: EventReminder[], events: DeviceEvent[] | null, now: number): string[] {
  const DAY = 86_400_000;
  return reminders
    .filter((r) => {
      if (r.snapshot.end > now - DAY) return false;
      // A series keeps its reminder while the calendar still has occurrences ahead; if the calendar could not be read, wait.
      if (events === null) return false;
      return !events.some((e) => e.eventId === r.eventId && e.end > now - DAY);
    })
    .map((r) => r.key);
}
