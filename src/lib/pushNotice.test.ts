import { describe, expect, it } from 'vitest';
import { ANNOUNCE_WITHIN_MS, assignmentNotice, nameOn, pushMessage } from '../../functions/notify.js';

const NOW = 1_800_000_000_000;
const task = (p: Record<string, unknown> = {}) => ({ id: 't1', listId: 'L', title: 'Buy milk', status: 'open', assigneeId: 'lucia', assignedBy: 'jose', assignedAt: NOW - 1000, ...p });

describe('push: when to tell someone they were given a task', () => {
  it('when a task is given to someone (new, or reassigned)', () => {
    expect(assignmentNotice(null, task(), NOW)).toMatchObject({ taskId: 't1', listId: 'L', title: 'Buy milk', assigneeId: 'lucia', assignedBy: 'jose' });
    expect(assignmentNotice(task({ assigneeId: null, assignedAt: null }), task(), NOW)).not.toBeNull();
    expect(assignmentNotice(task({ assigneeId: 'ana' }), task(), NOW)).not.toBeNull();
    expect(assignmentNotice(task({ assignedAt: NOW - 9000 }), task(), NOW)).not.toBeNull(); // given again
  });
  it('not for other edits, done tasks, deletions, self-assignment or old assignments', () => {
    expect(assignmentNotice(task(), task({ title: 'Buy oat milk' }), NOW)).toBeNull();
    expect(assignmentNotice(null, task({ status: 'done' }), NOW)).toBeNull();
    expect(assignmentNotice(task(), null, NOW)).toBeNull();
    expect(assignmentNotice(null, task({ assignedBy: 'lucia' }), NOW)).toBeNull();
    expect(assignmentNotice(null, task({ assigneeId: null }), NOW)).toBeNull();
    expect(assignmentNotice(null, task({ assignedAt: NOW - ANNOUNCE_WITHIN_MS - 1 }), NOW)).toBeNull();
  });
  it('names the person as the list knows them (first name)', () => {
    const list = { ownerId: 'jose', ownerName: 'Jose Santana', people: { lucia: { name: null, email: 'lucia.r@x.com' } } };
    expect(nameOn(list, 'jose')).toBe('Jose');
    expect(nameOn(list, 'lucia')).toBe('lucia.r');
    expect(nameOn(list, 'ana')).toBe('Someone');
    expect(nameOn(null, 'jose')).toBe('Someone');
  });
  it('sends data only, at high priority, with what the phone needs to show it', () => {
    const m = pushMessage(assignmentNotice(null, task(), NOW)!, 'Jose');
    expect(m.data).toEqual({ kind: 'assigned', taskId: 't1', title: 'Buy milk', byName: 'Jose', assignedBy: 'jose', assignedAt: String(NOW - 1000), assigneeId: 'lucia' });
    expect(m.android.priority).toBe('high');
  });
});
