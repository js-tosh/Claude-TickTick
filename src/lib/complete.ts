import { setTaskDone } from '../db/repo';
import { getSettings } from '../state/settings';
import { playTick } from './sound';

/**
 * Tick a task off (or back on) from the UI: a short "ting" when it is
 * completed, unless switched off in Settings. Completing from a notification
 * or a widget goes through setTaskDone directly and stays silent.
 */
export function completeTask(id: string, done: boolean): Promise<void> {
  if (done && getSettings().completeSound) playTick();
  return setTaskDone(id, done);
}
