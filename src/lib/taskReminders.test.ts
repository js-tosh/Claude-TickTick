import { describe, expect, it } from 'vitest';
import type { Task } from '../db/types';
import { describeReminder, planTaskReminders, reminderFireTime } from './taskReminders';

const NOW = new Date(2026, 8, 29, 11, 0, 0);
let n = 0;
const task = (p: Partial<Task>): Task => ({
  id: `t${++n}`, listId: 'inbox', parentId: null, title: 'x', notes: '', status: 'open', completedAt: null,
  dueDate: '2026-09-29', dueTime: '12:10', priority: 0, tags: [], repeat: 'none', reminderMinutes: 0, reminderTime: null,
  sortOrder: 0, createdAt: 0, updatedAt: 0, ...p,
});
const hm = (d: Date | null) => (d ? `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` : null);

describe('reminderFireTime', () => {
  it('fires at the due time, or before it', () => {
    expect(hm(reminderFireTime(task({})))).toBe('9/29 12:10');
    expect(hm(reminderFireTime(task({ reminderMinutes: 30 })))).toBe('9/29 11:40');
    expect(hm(reminderFireTime(task({ reminderMinutes: 1440 })))).toBe('9/28 12:10');
  });
  it('uses the reminder time for all-day tasks, 9:00 by default', () => {
    expect(hm(reminderFireTime(task({ dueTime: null })))).toBe('9/29 9:00');
    expect(hm(reminderFireTime(task({ dueTime: null, reminderTime: '20:30' })))).toBe('9/29 20:30');
  });
  it('is null without a reminder, a date, or when done', () => {
    expect(reminderFireTime(task({ reminderMinutes: null }))).toBeNull();
    expect(reminderFireTime(task({ dueDate: null }))).toBeNull();
    expect(reminderFireTime(task({ status: 'done' }))).toBeNull();
  });
});

describe('planTaskReminders', () => {
  it("never reminds about a task marked won't do", () => {
    expect(reminderFireTime(task({ status: 'wontdo' }))).toBeNull();
    expect(planTaskReminders([task({ status: 'wontdo' }), task({})], NOW)).toHaveLength(4); // only the open one: reminder + 3 follow-ups
  });

  it('keeps future reminders inside the horizon, soonest first, and skips subtasks', () => {
    const plan = planTaskReminders(
      [
        task({ title: 'soon', dueTime: '12:10' }),
        task({ title: 'past', dueTime: '10:00' }),
        task({ title: 'tomorrow', dueDate: '2026-09-30', dueTime: '08:00' }),
        task({ title: 'far', dueDate: '2026-10-20' }),
        task({ title: 'sub', parentId: 't1', dueTime: '13:00' }),
        task({ title: 'no reminder', reminderMinutes: null, dueTime: '15:00' }),
      ],
      NOW,
    );
    expect(plan.filter((p) => p.followUp === 0).map((p) => p.task.title)).toEqual(['soon', 'tomorrow']);
  });

  it('adds up to three "still open, snooze?" follow-ups, 15 minutes apart, after each reminder', () => {
    const plan = planTaskReminders([task({ title: 'rent', dueTime: '12:10' })], NOW);
    expect(plan.map((p) => `${p.followUp}@${hm(p.at)}`)).toEqual(['0@9/29 12:10', '1@9/29 12:25', '2@9/29 12:40', '3@9/29 12:55']);
  });

  it('keeps the follow-ups of a reminder that has just rung, and drops those already past', () => {
    // 10:50 reminder: it rang 10 minutes ago, so only the 11:05 and 11:20 follow-ups are still ahead.
    const plan = planTaskReminders([task({ dueTime: '10:50' })], NOW);
    expect(plan.map((p) => `${p.followUp}@${hm(p.at)}`)).toEqual(['1@9/29 11:05', '2@9/29 11:20', '3@9/29 11:35']);
  });

  it('a snooze moves the reminder and its follow-ups later', () => {
    const until = new Date(2026, 8, 29, 11, 30).getTime();
    const plan = planTaskReminders([task({ dueTime: '10:50', reminderSnoozedUntil: until })], NOW);
    expect(plan.map((p) => `${p.followUp}@${hm(p.at)}`)).toEqual(['0@9/29 11:30', '1@9/29 11:45', '2@9/29 12:00', '3@9/29 12:15']);
  });

  it('notes get the reminder only; done tasks get nothing', () => {
    const plan = planTaskReminders([task({ kind: 'note' }), task({ status: 'done' })], NOW);
    expect(plan.map((p) => p.followUp)).toEqual([0]);
  });
});

describe('describeReminder', () => {
  it('reads naturally', () => {
    expect(describeReminder({ dueTime: '12:10', reminderMinutes: 0, reminderTime: null })).toBe('At the due time');
    expect(describeReminder({ dueTime: '12:10', reminderMinutes: 10, reminderTime: null })).toBe('10 min before');
    expect(describeReminder({ dueTime: '12:10', reminderMinutes: 120, reminderTime: null })).toBe('2 hours before');
    expect(describeReminder({ dueTime: null, reminderMinutes: 0, reminderTime: null })).toBe('On the day at 09:00');
    expect(describeReminder({ dueTime: '12:10', reminderMinutes: null, reminderTime: null })).toBe('None');
  });
});
