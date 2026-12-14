import { describe, expect, it } from 'vitest';
import { duePatch, reminderSummary } from './dueReminder';

describe('new-task due date', () => {
  const blank = { dueDate: null, dueTime: null, reminderMinutes: null };

  it('turns the reminder on with the date', () => {
    expect(duePatch(blank, { dueDate: '2026-12-15' })).toEqual({ dueDate: '2026-12-15', dueTime: null, reminderMinutes: 0 });
    expect(duePatch({ ...blank, dueDate: '2026-12-15', reminderMinutes: 0 }, { dueTime: '15:30' })).toEqual({
      dueDate: '2026-12-15',
      dueTime: '15:30',
      reminderMinutes: 0,
    });
  });

  it('keeps a reminder chosen under More settings', () => {
    expect(duePatch({ dueDate: '2026-12-15', dueTime: '09:00', reminderMinutes: 15 }, { dueDate: '2026-12-16' })).toEqual({
      dueDate: '2026-12-16',
      dueTime: '09:00',
      reminderMinutes: 15,
    });
  });

  it('clears time and reminder with the date', () => {
    expect(duePatch({ dueDate: '2026-12-15', dueTime: '09:00', reminderMinutes: 0 }, { dueDate: null })).toEqual({
      dueDate: null,
      dueTime: null,
      reminderMinutes: null,
    });
    expect(duePatch({ dueDate: '2026-12-15', dueTime: '09:00', reminderMinutes: 0 }, { dueTime: '' })).toMatchObject({ dueTime: null, reminderMinutes: 0 });
  });

  it('says when it will remind', () => {
    expect(reminderSummary({ dueDate: '2026-12-15', dueTime: '15:30', reminderMinutes: 0 })).toMatch(/^Reminds you at 3:30\sPM$/);
    expect(reminderSummary({ dueDate: '2026-12-15', dueTime: null, reminderMinutes: 0 })).toMatch(/^Reminds you on the day at 9:00\sAM$/);
    expect(reminderSummary({ dueDate: '2026-12-15', dueTime: '15:30', reminderMinutes: 60 })).toBe('Reminds you 1 hour before');
    expect(reminderSummary({ dueDate: null, dueTime: null, reminderMinutes: null })).toBe('No reminder');
  });
});
