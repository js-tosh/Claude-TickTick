/**
 * The phone's own calendars, read-only (android/.../DeviceCalendarPlugin.java), and the plain functions
 * that turn its events into days. Android expands repeating events, so each event here is one occurrence.
 */
import { registerPlugin } from '@capacitor/core';
import { format } from 'date-fns';

export interface DeviceCalendar {
  id: number;
  name: string;
  /** The account it belongs to, e.g. an email address. */
  account: string;
  accountType: string;
  /** '#RRGGBB' */
  color: string;
  /** Shown in the phone's calendar app. */
  visible: boolean;
  /** Synced to the phone (a calendar that is not has no events here). */
  sync: boolean;
  primary: boolean;
}

export interface DeviceEvent {
  eventId: number;
  calendarId: number;
  title: string;
  /** ms since 1970. For an all-day event, midnight UTC of its first day. */
  start: number;
  /** ms since 1970. For an all-day event, midnight UTC of the day after its last day. */
  end: number;
  allDay: boolean;
  location: string;
  color: string;
  /** One of a series (a repeating event). */
  recurring?: boolean;
}

export type CalendarPermission = 'granted' | 'denied' | 'prompt' | 'prompt-with-rationale';

export interface DeviceCalendarPlugin {
  checkPermissions(): Promise<{ calendar: CalendarPermission }>;
  requestPermissions(): Promise<{ calendar: CalendarPermission }>;
  listCalendars(): Promise<{ calendars: DeviceCalendar[] }>;
  getEvents(options: { start: number; end: number; calendarIds?: number[] }): Promise<{ events: DeviceEvent[] }>;
  openEvent(options: { eventId: number; start?: number; end?: number }): Promise<void>;
}

const webStub: DeviceCalendarPlugin = {
  checkPermissions: async () => ({ calendar: 'denied' }),
  requestPermissions: async () => ({ calendar: 'denied' }),
  listCalendars: async () => ({ calendars: [] }),
  getEvents: async () => ({ events: [] }),
  openEvent: async () => undefined,
};

export const DeviceCalendarNative = registerPlugin<DeviceCalendarPlugin>('DeviceCalendar', { web: () => Promise.resolve(webStub) });

// ---------------------------------------------------------------------------
// Events as days
// ---------------------------------------------------------------------------

const DAY = 86_400_000;
/** An event that claims to last longer than this is shown on its first days only. */
const MAX_DAYS = 60;

const localKey = (ms: number) => format(new Date(ms), 'yyyy-MM-dd');
const utcKey = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** The calendar days ('YYYY-MM-DD', the phone's own time zone) an event covers, first to last. */
export function eventDayKeys(ev: Pick<DeviceEvent, 'start' | 'end' | 'allDay'>): string[] {
  // An all-day event is stored in UTC ("Dec 5" is Dec 5 00:00 UTC to Dec 6 00:00 UTC), so read it in UTC.
  const key = ev.allDay ? utcKey : localKey;
  const first = key(ev.start);
  const last = ev.end > ev.start ? key(ev.end - 1) : first;
  const out: string[] = [];
  // Step by whole days from midnight so a clock change cannot skip or repeat a day.
  let cursor = ev.allDay ? Date.UTC(+first.slice(0, 4), +first.slice(5, 7) - 1, +first.slice(8, 10)) : new Date(ev.start).setHours(12, 0, 0, 0);
  for (let i = 0; i < MAX_DAYS; i++) {
    const k = ev.allDay ? utcKey(cursor) : localKey(cursor);
    out.push(k);
    if (k >= last) break;
    cursor += DAY;
  }
  return out;
}

const byTime = (a: DeviceEvent, b: DeviceEvent) => Number(b.allDay) - Number(a.allDay) || a.start - b.start || a.title.localeCompare(b.title);

/** Events by day for the days from `fromKey` to `toKey` (inclusive); each day: all-day events first, then by start. */
export function groupEventsByDay(events: DeviceEvent[], fromKey: string, toKey: string): Map<string, DeviceEvent[]> {
  const out = new Map<string, DeviceEvent[]>();
  for (const ev of events) {
    for (const k of eventDayKeys(ev)) {
      if (k < fromKey || k > toKey) continue;
      const list = out.get(k);
      if (list) list.push(ev);
      else out.set(k, [ev]);
    }
  }
  for (const list of out.values()) list.sort(byTime);
  return out;
}

const hm = (ms: number) => format(new Date(ms), 'h:mm a');

/** What to write beside an event on `dayKey`: "All day", "9:30 AM – 10:15 AM", "from 9:30 PM", "until 8:00 AM". */
export function eventTimeLabel(ev: Pick<DeviceEvent, 'start' | 'end' | 'allDay'>, dayKey: string): string {
  if (ev.allDay) return 'All day';
  const days = eventDayKeys(ev);
  if (days.length <= 1) return ev.end > ev.start ? `${hm(ev.start)} – ${hm(ev.end)}` : hm(ev.start);
  if (dayKey === days[0]) return `from ${hm(ev.start)}`;
  if (dayKey === days[days.length - 1]) return `until ${hm(ev.end)}`;
  return 'All day';
}
