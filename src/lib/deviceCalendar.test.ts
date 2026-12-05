import { describe, expect, it } from 'vitest';
import { eventDayKeys, eventTimeLabel, groupEventsByDay, type DeviceEvent } from './deviceCalendar';

const timed = (y: number, m: number, d: number, h: number, min: number) => new Date(y, m - 1, d, h, min).getTime();
const ev = (p: Partial<DeviceEvent>): DeviceEvent => ({ eventId: 1, calendarId: 1, title: 'Event', start: 0, end: 0, allDay: false, location: '', color: '#4285F4', ...p });

describe('eventDayKeys', () => {
  it('puts a timed event on its day, in the phone’s time zone', () => {
    expect(eventDayKeys({ start: timed(2026, 12, 5, 9, 30), end: timed(2026, 12, 5, 10, 15), allDay: false })).toEqual(['2026-12-05']);
  });

  it('reads an all-day event in UTC, whatever the time zone', () => {
    // Dec 5 all day: midnight UTC Dec 5 to midnight UTC Dec 6.
    expect(eventDayKeys({ start: Date.UTC(2026, 11, 5), end: Date.UTC(2026, 11, 6), allDay: true })).toEqual(['2026-12-05']);
    expect(eventDayKeys({ start: Date.UTC(2026, 11, 24), end: Date.UTC(2026, 11, 27), allDay: true })).toEqual(['2026-12-24', '2026-12-25', '2026-12-26']);
  });

  it('spreads an event that runs past midnight over each day it touches', () => {
    expect(eventDayKeys({ start: timed(2026, 12, 5, 22, 0), end: timed(2026, 12, 6, 7, 0), allDay: false })).toEqual(['2026-12-05', '2026-12-06']);
    // ending exactly at midnight does not spill onto the next day
    expect(eventDayKeys({ start: timed(2026, 12, 5, 20, 0), end: timed(2026, 12, 6, 0, 0), allDay: false })).toEqual(['2026-12-05']);
  });

  it('copes with an event with no end, and with an absurdly long one', () => {
    expect(eventDayKeys({ start: timed(2026, 12, 5, 9, 0), end: timed(2026, 12, 5, 9, 0), allDay: false })).toEqual(['2026-12-05']);
    expect(eventDayKeys({ start: timed(2026, 1, 1, 9, 0), end: timed(2036, 1, 1, 9, 0), allDay: false })).toHaveLength(60);
  });
});

describe('groupEventsByDay', () => {
  it('keeps only the asked-for days, all-day first and then by start time', () => {
    const lunch = ev({ title: 'Lunch', start: timed(2026, 12, 5, 12, 0), end: timed(2026, 12, 5, 13, 0) });
    const standup = ev({ title: 'Standup', start: timed(2026, 12, 5, 9, 0), end: timed(2026, 12, 5, 9, 15) });
    const holiday = ev({ title: 'Holiday', allDay: true, start: Date.UTC(2026, 11, 5), end: Date.UTC(2026, 11, 6) });
    const later = ev({ title: 'Later', start: timed(2026, 12, 20, 9, 0), end: timed(2026, 12, 20, 10, 0) });
    const days = groupEventsByDay([lunch, later, standup, holiday], '2026-12-05', '2026-12-11');
    expect([...days.keys()]).toEqual(['2026-12-05']);
    expect(days.get('2026-12-05')!.map((e) => e.title)).toEqual(['Holiday', 'Standup', 'Lunch']);
  });
});

describe('eventTimeLabel', () => {
  it('says All day, a range, or from / until for an event that spans days', () => {
    expect(eventTimeLabel(ev({ allDay: true, start: Date.UTC(2026, 11, 5), end: Date.UTC(2026, 11, 6) }), '2026-12-05')).toBe('All day');
    const one = ev({ start: timed(2026, 12, 5, 9, 30), end: timed(2026, 12, 5, 10, 15) });
    expect(eventTimeLabel(one, '2026-12-05')).toBe('9:30 AM – 10:15 AM');
    const night = ev({ start: timed(2026, 12, 5, 22, 0), end: timed(2026, 12, 7, 7, 0) });
    expect(eventTimeLabel(night, '2026-12-05')).toBe('from 10:00 PM');
    expect(eventTimeLabel(night, '2026-12-06')).toBe('All day');
    expect(eventTimeLabel(night, '2026-12-07')).toBe('until 7:00 AM');
  });
});
