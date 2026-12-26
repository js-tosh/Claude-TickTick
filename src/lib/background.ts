/**
 * Whether Android lets the app's reminders ring on time while it is closed:
 * - "Alarms & reminders" (Android 14+ asks the person): without it reminders can be minutes late.
 * - Battery optimisation (or a maker's own "sleeping apps" list) can hold back or drop the
 *   alarms of an app that isn't open. Battery → Unrestricted in the app's settings fixes that.
 */
import { useEffect, useState } from 'react';
import { FocusAlarm } from './focusAlarmPlugin';
import { isNative } from './platform';

export interface BackgroundStatus {
  unrestricted: boolean;
  exactAlarms: boolean;
}

const ASKED_EXACT_KEY = 'tt.askedExactAlarms';

export async function backgroundStatus(): Promise<BackgroundStatus> {
  if (!isNative) return { unrestricted: true, exactAlarms: true };
  try {
    return await FocusAlarm.backgroundStatus();
  } catch {
    return { unrestricted: true, exactAlarms: true };
  }
}

/** The app's page in Android settings, where Battery → Unrestricted is. */
export async function requestUnrestricted(): Promise<void> {
  if (!isNative) return;
  await FocusAlarm.requestUnrestricted();
}

/** Android's "Alarms & reminders" switch for the app. */
export async function requestExactAlarms(): Promise<void> {
  if (!isNative) return;
  try {
    localStorage.setItem(ASKED_EXACT_KEY, '1');
  } catch {
    /* ignore */
  }
  await FocusAlarm.requestExactAlarms();
}

/**
 * The first time the user sets a reminder or starts a focus session: if reminders can't ring
 * on the minute, open Android's "Alarms & reminders" switch, once. After that the notices in
 * Settings and the task panel remain. (Battery is only suggested there, never opened unasked.)
 */
let asking: Promise<void> | null = null;
export function askUnrestrictedOnce(): Promise<void> {
  if (!isNative) return Promise.resolve();
  asking ??= (async () => {
    try {
      if (localStorage.getItem(ASKED_EXACT_KEY)) return;
    } catch {
      return;
    }
    const s = await backgroundStatus();
    if (!s.exactAlarms) await requestExactAlarms().catch(() => undefined);
  })();
  return asking;
}

/** Live status, re-checked whenever the app comes back (e.g. from the settings screen). */
export function useBackgroundStatus(): BackgroundStatus | null {
  const [status, setStatus] = useState<BackgroundStatus | null>(isNative ? null : { unrestricted: true, exactAlarms: true });
  useEffect(() => {
    if (!isNative) return;
    let alive = true;
    const check = () => {
      if (document.visibilityState === 'visible') void backgroundStatus().then((s) => alive && setStatus(s));
    };
    check();
    document.addEventListener('visibilitychange', check);
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', check);
    };
  }, []);
  return status;
}
