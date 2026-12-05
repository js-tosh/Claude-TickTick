/**
 * Events from the phone's calendars, kept in memory only. Switched on in Settings → Calendars;
 * nothing is saved or uploaded, and the events are read again whenever the app comes back to the front.
 */
import { addDays, format, parseISO, startOfDay } from 'date-fns';
import { useEffect, useMemo } from 'react';
import { createStore, useStore } from '../lib/store';
import {
  DeviceCalendarNative,
  groupEventsByDay,
  type CalendarPermission,
  type DeviceCalendar,
  type DeviceEvent,
} from '../lib/deviceCalendar';
import { isNative } from '../lib/platform';
import { getSettings, subscribeSettings, updateSettings, type Settings } from './settings';

export interface CalendarState {
  permission: 'unknown' | CalendarPermission;
  calendars: DeviceCalendar[];
  events: DeviceEvent[];
  /** The days ('YYYY-MM-DD') the loaded events cover; empty when nothing is loaded. */
  from: string;
  to: string;
  loading: boolean;
  /** Plain words when something went wrong. */
  error: string | null;
}

const EMPTY: CalendarState = { permission: 'unknown', calendars: [], events: [], from: '', to: '', loading: false, error: null };
export const calendarStore = createStore<CalendarState>(EMPTY);

export function useCalendarState(): CalendarState {
  return useStore(calendarStore);
}

const key = (d: Date) => format(d, 'yyyy-MM-dd');

/** What to read by default: a little of the past, and a few months ahead. */
function defaultWindow(): [string, string] {
  const today = startOfDay(new Date());
  return [key(addDays(today, -35)), key(addDays(today, 120))];
}

/** The calendars to read events from: the ones chosen, or by default those the phone's calendar app shows. */
export function effectiveCalendarIds(settings: Pick<Settings, 'calendarIds'>, calendars: DeviceCalendar[]): number[] {
  if (settings.calendarIds) return settings.calendarIds;
  return calendars.filter((c) => c.visible && c.sync).map((c) => c.id);
}

let running: Promise<void> | null = null;
let again: [string, string] | null = null;

async function load(fromKey: string, toKey: string): Promise<void> {
  const settings = getSettings();
  if (!isNative || !settings.calendarEnabled) {
    calendarStore.set((s) => ({ ...EMPTY, permission: s.permission }));
    return;
  }
  calendarStore.set((s) => ({ ...s, loading: true }));
  try {
    const perm = (await DeviceCalendarNative.checkPermissions()).calendar;
    if (perm !== 'granted') {
      calendarStore.set({ ...EMPTY, permission: perm });
      return;
    }
    const { calendars } = await DeviceCalendarNative.listCalendars();
    const ids = effectiveCalendarIds(settings, calendars);
    // A day of slack each side: an all-day event is stored in UTC, which can sit a day off the phone's own midnight.
    const start = addDays(startOfDay(parseISO(fromKey)), -1).getTime();
    const end = addDays(startOfDay(parseISO(toKey)), 2).getTime();
    const { events } = await DeviceCalendarNative.getEvents({ start, end, calendarIds: ids });
    calendarStore.set({ permission: 'granted', calendars, events, from: fromKey, to: toKey, loading: false, error: null });
  } catch (e) {
    const message = String((e as { message?: string })?.message ?? e);
    if (message.includes('permission')) calendarStore.set({ ...EMPTY, permission: 'denied' });
    else calendarStore.set((s) => ({ ...s, loading: false, error: 'Could not read the phone’s calendars. They will be tried again shortly.' }));
  }
}

/** Read the events again for `[from, to]` (the usual window if not given); one read at a time. */
export function refreshEvents(range?: [string, string]): Promise<void> {
  const want = range ?? (calendarStore.get().from ? ([calendarStore.get().from, calendarStore.get().to] as [string, string]) : defaultWindow());
  if (running) {
    again = want;
    return running;
  }
  running = (async () => {
    let next: [string, string] | null = want;
    while (next) {
      again = null;
      await load(next[0], next[1]);
      next = again;
    }
  })().finally(() => {
    running = null;
  });
  return running;
}

/** Make sure events for these days are loaded (reading more if they fall outside what is). */
export function ensureRange(fromKey: string, toKey: string): void {
  const s = calendarStore.get();
  if (!isNative || !getSettings().calendarEnabled || s.permission === 'denied') return;
  if (s.from && fromKey >= s.from && toKey <= s.to) return;
  const [dFrom, dTo] = defaultWindow();
  void refreshEvents([min(fromKey, s.from || dFrom, dFrom), max(toKey, s.to || dTo, dTo)]);
}
const min = (...k: string[]) => k.reduce((a, b) => (a < b ? a : b));
const max = (...k: string[]) => k.reduce((a, b) => (a > b ? a : b));

/** Turn the feature on: ask Android for the calendar permission if needed. Resolves false if it was refused. */
export async function enableCalendars(): Promise<boolean> {
  if (!isNative) return false;
  let perm = (await DeviceCalendarNative.checkPermissions()).calendar;
  if (perm !== 'granted') perm = (await DeviceCalendarNative.requestPermissions()).calendar;
  calendarStore.set((s) => ({ ...s, permission: perm }));
  if (perm !== 'granted') return false;
  updateSettings({ calendarEnabled: true });
  await refreshEvents();
  return true;
}

export function disableCalendars(): void {
  updateSettings({ calendarEnabled: false });
}

/** Choose which calendars to show. `ids` null goes back to "what the phone's calendar app shows". */
export function chooseCalendars(ids: number[] | null): void {
  updateSettings({ calendarIds: ids });
}

/** Called once at start: read events if switched on, and again whenever the app returns to the front or the choice changes. */
export function bootCalendars(): void {
  if (!isNative) return;
  let last = `${getSettings().calendarEnabled}|${JSON.stringify(getSettings().calendarIds)}`;
  subscribeSettings(() => {
    const now = `${getSettings().calendarEnabled}|${JSON.stringify(getSettings().calendarIds)}`;
    if (now === last) return;
    last = now;
    void refreshEvents();
  });
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && getSettings().calendarEnabled) void refreshEvents();
    });
  }
  if (getSettings().calendarEnabled) void refreshEvents();
}

/** The events on each day from `fromKey` to `toKey`, for showing; loads them if needed. */
export function useDeviceEvents(fromKey: string, toKey: string): Map<string, DeviceEvent[]> {
  const state = useCalendarState();
  useEffect(() => ensureRange(fromKey, toKey), [fromKey, toKey]);
  return useMemo(() => groupEventsByDay(state.events, fromKey, toKey), [state.events, fromKey, toKey]);
}

export function calendarOf(id: number): DeviceCalendar | undefined {
  return calendarStore.get().calendars.find((c) => c.id === id);
}
