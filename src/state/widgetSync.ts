/**
 * Keeps the Android home-screen widgets in step with the app: builds the
 * snapshot (lib/widgetData.ts) and hands it to the phone whenever it changes.
 */
import { useEffect } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import type { Folder, List, Task } from '../db/types';
import { addDaysKey } from '../lib/dates';
import { FocusAlarm } from '../lib/focusAlarmPlugin';
import { isNative } from '../lib/platform';
import { buildWidgetData } from '../lib/widgetData';
import { INK_LANGUAGES } from '../lib/handwriting';
import { useToday } from '../hooks/useToday';
import { useSettings } from './settings';
import { getFocusSnapshot } from './focusTimer';
import { useUI } from './ui';

export function useWidgetSync(tasks: Task[] | undefined, lists: List[] | undefined, folders: Folder[] | undefined) {
  const today = useToday();
  const { palette, theme } = useUI();
  const { focusMin, widgetOpacity, widgetTheme, widgetEnter, widgetCompleteSound, completeSound, inkLanguage } = useSettings();
  const habits = useLiveQuery(() => db.habits.toArray(), []);
  const logs = useLiveQuery(() => db.habitLogs.where('date').aboveOrEqual(addDaysKey(today, -7)).toArray(), [today]);
  const sessions = useLiveQuery(() => db.focusSessions.where('startedAt').aboveOrEqual(Date.now() - 8 * 86_400_000).toArray(), [today]);
  const lastActivity = useLiveQuery(async () => (await db.focusSessions.orderBy('startedAt').last())?.activity ?? '', []);

  useEffect(() => {
    // Not before everything has loaded: an empty snapshot would blank the widgets.
    if (!isNative || !tasks || !lists || !folders || !habits || !logs || !sessions) return;
    const data = buildWidgetData({
      tasks,
      lists,
      folders,
      habits,
      habitLogs: logs,
      sessions,
      today,
      palette,
      theme,
      widgetTheme,
      widgetOpacity,
      enterAction: widgetEnter,
      doneSound: completeSound && widgetCompleteSound,
      inkLang: INK_LANGUAGES.find((l) => l.id === inkLanguage)?.tag,
      focusMin,
      lastActivity: getFocusSnapshot().lastActivity || lastActivity || '',
    });
    const json = JSON.stringify(data);
    const t = setTimeout(() => {
      if (json === lastSent) return;
      lastSent = json;
      void FocusAlarm.setWidgetData({ json }).catch(() => undefined);
    }, 700);
    return () => clearTimeout(t);
  }, [tasks, lists, folders, habits, logs, sessions, today, palette, theme, widgetTheme, widgetOpacity, widgetEnter, widgetCompleteSound, completeSound, inkLanguage, focusMin, lastActivity]);
}

let lastSent = '';
