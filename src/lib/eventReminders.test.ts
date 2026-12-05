import { describe, expect, it } from 'vitest';
import type { DeviceEvent } from './deviceCalendar';
import { eventReminderTasks, expiredReminders, leadLabel, occurrenceId, parseEventId, reminderBody, reminderFor, reminderKey, type EventReminder } from './eventReminders';
import { planTaskReminders } from './taskReminders';

const at = (y: number, m: number, d: number, h: number, min = 0) => new Date(y, m - 1, d, h, min).getTime();
const ev = (p: Partial<DeviceEvent>): DeviceEvent => ({ eventId: 7, calendarId: 1, title: 'Team standup', start: at(2026, 12, 8, 9, 30), end: at(2026, 12, 8, 10, 0), allDay: false, location: 'Meet', color: '#4285F4', ...p });
const rem = (p: Partial<EventReminder> & Pick<EventReminder, 'snapshot'>): EventReminder => ({
  key: reminderKey(p.snapshot.eventId, p.start ?? null),
  eventId: p.snapshot.eventId,
  start: null,
  minutes: 10,
  recurring: false,
  snoozedUntil: null,
  createdAt: 1,
  ...p,
});

describe('ids', () => {
  it('names a reminder and an occurrence, and reads them back', () => {
    expect(reminderKey(7, null)).toBe('ev:7');
    expect(reminderKey(7, 123)).toBe('ev:7:123');
    expect(occurrenceId({ eventId: 7, start: 456 })).toBe('ev:7:456');
    expect(parseEventId('ev:7:456')).toEqual({ eventId: 7, start: 456 });
    expect(parseEventId('ev:7')).toEqual({ eventId: 7, start: null });
    expect(parseEventId('some-task-id')).toBeNull();
  });
});

describe('eventReminderTasks', () => {
  it('makes a stand-in note for the event, timed from its start', () => {
    const e = ev({});
    const [t] = eventReminderTasks([rem({ snapshot: e })], [e]);
    expect(t).toMatchObject({
      id: occurrenceId(e),
      kind: 'note',
      title: 'Team standup',
      dueDate: '2026-12-08',
      dueTime: '09:30',
      reminderMinutes: 10,
      reminderTime: null,
      status: 'open',
    });
    expect(t.notes).toBe('9:30 AM – 10:00 AM · Meet');
  });

  it('really rings at the right moment, through the same planning as tasks', () => {
    const e = ev({});
    const tasks = eventReminderTasks([rem({ snapshot: e, minutes: 10 })], [e]);
    const plan = planTaskReminders(tasks, new Date(2026, 11, 7, 8, 0));
    expect(plan).toHaveLength(1); // a reminder only: no "still open?" follow-ups for an event
    expect(plan[0].at.getTime()).toBe(at(2026, 12, 8, 9, 20));
    expect(planTaskReminders(tasks, new Date(2026, 11, 8, 9, 25))).toHaveLength(0); // already past
  });

  it('follows an event that moved, and drops one that was deleted', () => {
    const before = ev({});
    const moved = ev({ start: at(2026, 12, 8, 14, 0), end: at(2026, 12, 8, 14, 30) });
    const r = rem({ snapshot: before });
    expect(eventReminderTasks([r], [moved])[0].dueTime).toBe('14:00');
    expect(eventReminderTasks([r], [])).toEqual([]);
  });

  it('rings from the saved copy when the calendar cannot be read', () => {
    const e = ev({});
    const tasks = eventReminderTasks([rem({ snapshot: e })], null);
    expect(tasks).toHaveLength(1);
    expect(tasks[0].dueTime).toBe('09:30');
  });

  it('for a series: "only this one" rings once, "every one" rings for each occurrence ahead', () => {
    const week1 = ev({ recurring: true });
    const week2 = ev({ recurring: true, start: at(2026, 12, 15, 9, 30), end: at(2026, 12, 15, 10, 0) });
    const only = rem({ snapshot: week1, start: week1.start, recurring: true });
    expect(eventReminderTasks([only], [week1, week2]).map((t) => t.dueDate)).toEqual(['2026-12-08']);
    const every = rem({ snapshot: week1, start: null, recurring: true });
    expect(eventReminderTasks([every], [week1, week2]).map((t) => t.dueDate)).toEqual(['2026-12-08', '2026-12-15']);
  });

  it('lets a reminder for one occurrence replace the series’ reminder for that occurrence', () => {
    const week1 = ev({ recurring: true });
    const week2 = ev({ recurring: true, start: at(2026, 12, 15, 9, 30), end: at(2026, 12, 15, 10, 0) });
    const every = rem({ snapshot: week1, start: null, recurring: true, minutes: 10 });
    const oneEarlier = rem({ snapshot: week2, start: week2.start, recurring: true, minutes: 60 });
    const tasks = eventReminderTasks([every, oneEarlier], [week1, week2]);
    expect(tasks.map((t) => [t.dueDate, t.reminderMinutes])).toEqual([['2026-12-15', 60], ['2026-12-08', 10]]);
  });

  it('reminds about an all-day event at 9:00 that day, or the day before', () => {
    const e = ev({ title: 'Christmas Day', allDay: true, location: '', start: Date.UTC(2026, 11, 25), end: Date.UTC(2026, 11, 26) });
    const [same] = eventReminderTasks([rem({ snapshot: e, minutes: 0 })], [e]);
    expect(same).toMatchObject({ dueDate: '2026-12-25', dueTime: null, reminderTime: '09:00', reminderMinutes: 0 });
    expect(same.notes).toBe('All day');
    const [before] = eventReminderTasks([rem({ snapshot: e, minutes: 1440 })], [e]);
    expect(before.notes).toBe('Fri, Dec 25 · All day');
    const plan = planTaskReminders([before], new Date(2026, 11, 20, 8, 0));
    expect(plan[0].at.getTime()).toBe(at(2026, 12, 24, 9, 0));
  });

  it('carries a snooze into the schedule', () => {
    const e = ev({});
    const [t] = eventReminderTasks([rem({ snapshot: e, snoozedUntil: at(2026, 12, 8, 9, 40) })], [e]);
    expect(t.reminderSnoozedUntil).toBe(at(2026, 12, 8, 9, 40));
  });
});

describe('looking things up', () => {
  it('finds the reminder for an occurrence, preferring one set for just that occurrence', () => {
    const e = ev({ recurring: true });
    const series = rem({ snapshot: e, start: null, recurring: true });
    const one = rem({ snapshot: e, start: e.start, recurring: true, minutes: 30 });
    expect(reminderFor([series], e)).toBe(series);
    expect(reminderFor([series, one], e)).toBe(one);
    expect(reminderFor([series, one], ev({ start: e.start + 7 * 86_400_000 }))).toBe(series);
    expect(reminderFor([series], ev({ eventId: 99 }))).toBeUndefined();
  });

  it('words the lead time, and the notification text', () => {
    expect(leadLabel(10, false)).toBe('10 minutes before');
    expect(leadLabel(1440, true)).toBe('The morning before (9:00)');
    expect(reminderBody(ev({ location: '' }), 10)).toBe('9:30 AM – 10:00 AM');
  });
});

describe('expiredReminders', () => {
  const DAY = 86_400_000;
  it('drops a past event’s reminder, but keeps one while the calendar still has later occurrences or cannot be read', () => {
    const past = ev({ start: at(2026, 12, 1, 9), end: at(2026, 12, 1, 10) });
    const now = at(2026, 12, 8, 12);
    const single = rem({ snapshot: past });
    expect(expiredReminders([single], [], now)).toEqual([single.key]);
    expect(expiredReminders([single], null, now)).toEqual([]);
    const next = ev({ start: now + DAY, end: now + DAY + 3600_000 });
    expect(expiredReminders([rem({ snapshot: past, recurring: true })], [next], now)).toEqual([]);
    const soon = ev({ start: now + 3600_000, end: now + 7200_000 });
    expect(expiredReminders([rem({ snapshot: soon })], [soon], now)).toEqual([]);
  });
});
