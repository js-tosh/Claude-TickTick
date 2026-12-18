import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../db/db';
import { clearAll } from '../db/repo';
import { applyFocusButtonPresses, getFocusSnapshot, stopFocus } from './focusTimer';

const MIN = 60_000;

beforeEach(async () => {
  if (getFocusSnapshot().timer) await stopFocus();
  await clearAll();
});

describe('a focus session started on the widget', () => {
  it('becomes the app’s timer, from the moment of the tap, with its id and name', async () => {
    const at = Date.now() - 3 * MIN;
    await applyFocusButtonPresses([{ at, actionId: 'start', timerId: 'w1', activity: 'Reading', focusMin: 25 }]);
    const t = getFocusSnapshot().timer!;
    expect([t.id, t.activity, t.mode, t.focusMin, t.startedAt, t.phaseIndex]).toEqual(['w1', 'Reading', 'endless', 25, at, 0]);
    expect(getFocusSnapshot().lastActivity).toBe('Reading');
  });

  it('"Start break" on the widget ends the focus block then and starts the break', async () => {
    const at = Date.now() - 12 * MIN; // the 5-minute break, started at 10 min, is still on
    await applyFocusButtonPresses([
      { at, actionId: 'start', timerId: 'w2', activity: 'Math', focusMin: 25 },
      { at: at + 10 * MIN, actionId: 'next', timerId: 'w2' },
    ]);
    const t = getFocusSnapshot().timer!;
    expect(t.phaseIndex).toBe(1);
    expect(t.focusMs).toBe(10 * MIN);
    expect(t.phaseStart).toBe(at + 10 * MIN);
  });

  it('End on the widget saves the session', async () => {
    const at = Date.now() - 20 * MIN;
    await applyFocusButtonPresses([
      { at, actionId: 'start', timerId: 'w3', activity: 'Write', focusMin: 25 },
      { at: at + 12 * MIN, actionId: 'end', timerId: 'w3' },
    ]);
    expect(getFocusSnapshot().timer).toBeNull();
    const s = await db.focusSessions.get('w3');
    expect([s?.activity, s?.focusMs]).toEqual(['Write', 12 * MIN]);
  });

  it('a second start while one runs is ignored', async () => {
    const at = Date.now() - 5 * MIN;
    await applyFocusButtonPresses([{ at, actionId: 'start', timerId: 'a', activity: 'One', focusMin: 25 }]);
    await applyFocusButtonPresses([{ at: at + MIN, actionId: 'start', timerId: 'b', activity: 'Two', focusMin: 25 }]);
    expect(getFocusSnapshot().timer?.id).toBe('a');
  });
});
