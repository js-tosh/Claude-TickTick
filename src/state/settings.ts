import { useSyncExternalStore } from 'react';
import { FOCUS_MIN, FOCUS_MIN_OPTIONS, type FocusMinutes } from '../lib/pomodoro';

/** A ringtone picked from the phone; null = the app's bundled chime. */
export interface AlarmSound {
  title: string;
  uri: string;
}

export interface Settings {
  focusMin: FocusMinutes;
  alarmSound: AlarmSound | null;
  /** A short "ting" when a task is ticked off. */
  completeSound: boolean;
  /** Sound for task and habit reminders; null = the phone's notification sound. */
  reminderSound: AlarmSound | null;
  /** Show events from the phone's calendars (Android app only). */
  calendarEnabled: boolean;
  /** The phone calendars to show, by id; null = the ones the phone's calendar app shows. */
  calendarIds: number[] | null;
  /** Home-screen widgets: how solid their background is, 0 (see-through) to 100 (solid). */
  widgetOpacity: number;
  /** Home-screen widgets: light or dark, or the same as the app. */
  widgetTheme: WidgetTheme;
  /** The + popup of a home-screen widget: what Enter in the title does. */
  widgetEnter: WidgetEnter;
  /** Play the "done" sound when a task is ticked off on a widget too. */
  widgetCompleteSound: boolean;
  /** The language handwriting is read in when turned into text. */
  inkLanguage: InkLanguage;
}

export type InkLanguage = 'en' | 'es';

function phoneInkLanguage(): InkLanguage {
  try {
    return navigator.language?.toLowerCase().startsWith('es') ? 'es' : 'en';
  } catch {
    return 'en';
  }
}

export type WidgetTheme = 'app' | 'light' | 'dark';

/** Enter in a widget's + popup: go to the description, add and close, or add and stay open for the next. */
export type WidgetEnter = 'notes' | 'close' | 'keepOpen';
export const WIDGET_ENTER: { id: WidgetEnter; label: string; help: string }[] = [
  { id: 'notes', label: 'Go to notes', help: 'Enter moves to the description. The send button adds the task.' },
  { id: 'close', label: 'Add and close', help: 'Enter adds the task and closes the popup.' },
  { id: 'keepOpen', label: 'Add and keep open', help: 'Enter adds the task and clears the popup for the next one (same list, date and priority).' },
];
export const WIDGET_THEMES: { id: WidgetTheme; label: string }[] = [
  { id: 'app', label: 'Like the app' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
];

/** 0–100 in steps of 5; anything else falls back to solid. */
export function clampOpacity(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return 100;
  return Math.max(0, Math.min(100, Math.round(v / 5) * 5));
}

const KEY = 'tt.settings';
const defaults: Settings = {
  focusMin: FOCUS_MIN,
  alarmSound: null,
  completeSound: true,
  reminderSound: null,
  calendarEnabled: false,
  calendarIds: null,
  widgetOpacity: 100,
  widgetTheme: 'app',
  widgetEnter: 'notes',
  widgetCompleteSound: true,
  inkLanguage: phoneInkLanguage(),
};

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaults;
    const v = JSON.parse(raw) as Partial<Settings>;
    const focusMin = (FOCUS_MIN_OPTIONS as readonly number[]).includes(v.focusMin ?? 0) ? (v.focusMin as FocusMinutes) : FOCUS_MIN;
    const sound = (s: AlarmSound | null | undefined) => (s && typeof s.uri === 'string' && typeof s.title === 'string' ? s : null);
    const calendarIds = Array.isArray(v.calendarIds) && v.calendarIds.every((n) => typeof n === 'number') ? v.calendarIds : null;
    return {
      focusMin,
      alarmSound: sound(v.alarmSound),
      completeSound: v.completeSound !== false,
      reminderSound: sound(v.reminderSound),
      calendarEnabled: v.calendarEnabled === true,
      calendarIds,
      widgetOpacity: clampOpacity(v.widgetOpacity),
      widgetTheme: WIDGET_THEMES.some((t) => t.id === v.widgetTheme) ? (v.widgetTheme as WidgetTheme) : 'app',
      widgetEnter: WIDGET_ENTER.some((e) => e.id === v.widgetEnter)
        ? (v.widgetEnter as WidgetEnter)
        : // the earlier on/off choice
          (v as { widgetEnterKeepsOpen?: boolean }).widgetEnterKeepsOpen === true
          ? 'keepOpen'
          : 'notes',
      widgetCompleteSound: v.widgetCompleteSound !== false,
      inkLanguage: v.inkLanguage === 'en' || v.inkLanguage === 'es' ? v.inkLanguage : phoneInkLanguage(),
    };
  } catch {
    return defaults;
  }
}

let current: Settings = load();
const listeners = new Set<() => void>();

export function getSettings(): Settings {
  return current;
}

export function updateSettings(patch: Partial<Settings>): void {
  current = { ...current, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    /* ignore */
  }
  for (const l of listeners) l();
}

export function subscribeSettings(l: () => void) {
  return subscribe(l);
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useSettings(): Settings {
  return useSyncExternalStore(subscribe, getSettings);
}
