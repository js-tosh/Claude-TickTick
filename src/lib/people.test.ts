import { describe, expect, it } from 'vitest';
import type { List, Task } from '../db/types';
import { assignable, firstName, membersOf, nameOn, newAssignments, remindsHere, type Me } from './people';

const JOSE: Me = { uid: 'jose', name: 'Jose S', email: 'jose@x.com' };
const LUCIA: Me = { uid: 'lucia', name: 'Lucía Santana', email: 'lucia@x.com' };
const list = (p: Partial<List> = {}): List => ({
  id: 'L', name: 'Home', folderId: null, color: null, sortOrder: 0, isInbox: false, createdAt: 0, updatedAt: 0, location: 'cloud', ...p,
});
/** Jose's list, shared with Lucía (edit) and Ana (view), as each of them has it. */
const josesList = list({ ownerId: 'jose', people: { lucia: { email: 'lucia@x.com', name: 'Lucía Santana', role: 'edit' }, ana: { email: 'ana@x.com', role: 'view' } } });
const asLucia = list({
  ...josesList,
  location: 'shared',
  access: 'edit',
  ownerName: 'Jose S',
  ownerEmail: 'jose@x.com',
});
const task = (p: Partial<Task> = {}) => ({ assigneeId: null, createdBy: null, ...p }) as Task;

describe('people on a shared list', () => {
  it('lists the owner first, then the others, from either side', () => {
    expect(membersOf(josesList, JOSE).map((m) => [m.uid, m.name, m.me, m.role])).toEqual([
      ['jose', 'Jose S', true, 'owner'],
      ['lucia', 'Lucía Santana', false, 'edit'],
      ['ana', 'ana@x.com', false, 'view'],
    ]);
    expect(membersOf(asLucia, LUCIA).map((m) => [m.uid, m.name, m.me])).toEqual([
      ['jose', 'Jose S', false],
      ['lucia', 'Lucía Santana', true],
      ['ana', 'ana@x.com', false],
    ]);
    expect(membersOf(list(), JOSE)).toEqual([]); // nobody else on it
  });

  it('gives tasks only to people who can change the list', () => {
    expect(assignable(josesList, JOSE).map((m) => m.uid)).toEqual(['jose', 'lucia']);
  });

  it('names people briefly', () => {
    expect(firstName('Lucía Santana')).toBe('Lucía');
    expect(firstName('ana@x.com')).toBe('ana');
    expect(nameOn(asLucia, 'jose', LUCIA)).toBe('Jose S');
    expect(nameOn(asLucia, 'gone', LUCIA)).toBe(null);
  });
});

describe('whose phone rings for a reminder', () => {
  it('always rings in a list nobody else is on', () => {
    expect(remindsHere(task({ createdBy: 'someone' }), list(), 'jose')).toBe(true);
    expect(remindsHere(task(), undefined, 'jose')).toBe(true);
  });

  it('rings only for the assignee when there is one', () => {
    const t = task({ assigneeId: 'lucia', createdBy: 'jose' });
    expect(remindsHere(t, josesList, 'jose')).toBe(false);
    expect(remindsHere(t, asLucia, 'lucia')).toBe(true);
  });

  it('rings for whoever created it while nobody is assigned', () => {
    const mine = task({ createdBy: 'jose' });
    expect(remindsHere(mine, josesList, 'jose')).toBe(true);
    expect(remindsHere(mine, asLucia, 'lucia')).toBe(false); // she isn't assigned
    expect(remindsHere(task({ createdBy: 'lucia' }), asLucia, 'lucia')).toBe(true);
  });

  it('counts older tasks without a creator as the owner\'s', () => {
    expect(remindsHere(task(), josesList, 'jose')).toBe(true);
    expect(remindsHere(task(), asLucia, 'lucia')).toBe(false);
  });
});

describe('announcing assignments', () => {
  const now = 1_000_000_000_000;
  const assigned = (id: string, p: Partial<Task> = {}) =>
    ({ id, status: 'open', assigneeId: 'lucia', assignedBy: 'jose', assignedAt: now - 60_000, ...p }) as Task;

  it('announces what someone else just gave me, once', () => {
    const tasks = [assigned('a'), assigned('b', { assignedBy: 'lucia' }), assigned('c', { assigneeId: 'jose' }), assigned('d', { status: 'done' })];
    expect(newAssignments(tasks, 'lucia', {}, now).map((t) => t.id)).toEqual(['a']);
    expect(newAssignments(tasks, 'lucia', { a: now - 60_000 }, now)).toEqual([]);
  });

  it('announces it again when it is given to me again, but not old news', () => {
    expect(newAssignments([assigned('a', { assignedAt: now - 1000 })], 'lucia', { a: now - 60_000 }, now)).toHaveLength(1);
    expect(newAssignments([assigned('a', { assignedAt: now - 5 * 86_400_000 })], 'lucia', {}, now)).toEqual([]);
  });
});
