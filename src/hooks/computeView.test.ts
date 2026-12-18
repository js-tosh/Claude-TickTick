import { describe, expect, it } from 'vitest';
import type { Task } from '../db/types';
import { computeView, sortTasks } from './useData';

const NOW = new Date(2026, 8, 16, 10, 0, 0); // Wed Sep 16 2026
const INBOX = 'inbox';

let n = 0;
function task(p: Partial<Task>): Task {
  n++;
  return {
    id: p.id ?? `t${n}`,
    listId: INBOX,
    parentId: null,
    title: `Task ${n}`,
    notes: '',
    status: 'open',
    completedAt: null,
    dueDate: null,
    dueTime: null,
    priority: 0,
    tags: [],
    repeat: 'none',
    sortOrder: n,
    createdAt: 0,
    updatedAt: 0,
    ...p,
  };
}

const tasks: Task[] = [
  task({ id: 'overdue', dueDate: '2026-09-10', priority: 5 }),
  task({ id: 'today', dueDate: '2026-09-16', tags: ['home'] }),
  task({ id: 'tomorrow', dueDate: '2026-09-17', listId: 'work' }),
  task({ id: 'nextMonth', dueDate: '2026-10-16' }),
  task({ id: 'nodate', title: 'Alpha thing', priority: 3 }),
  task({ id: 'sub', parentId: 'nodate', title: 'child' }),
  task({ id: 'doneToday', status: 'done', completedAt: NOW.getTime() - 1000 }),
  task({ id: 'doneOld', status: 'done', completedAt: NOW.getTime() - 5 * 86400000, listId: 'work' }),
];

const ids = (ts: Task[]) => ts.map((t) => t.id);

describe('computeView', () => {
  it('inbox shows only top-level open tasks in the inbox, completed separately', () => {
    const v = computeView({ kind: 'inbox' }, tasks, INBOX, 'manual', NOW);
    expect(ids(v.sections[0].tasks)).toEqual(['overdue', 'today', 'nextMonth', 'nodate']);
    expect(ids(v.completed)).toEqual(['doneToday']);
  });

  it('today splits overdue from due today and only shows tasks completed today', () => {
    const v = computeView({ kind: 'today' }, tasks, INBOX, 'manual', NOW);
    expect(v.sections.map((s) => s.key)).toEqual(['overdue', 'today']);
    expect(ids(v.sections[0].tasks)).toEqual(['overdue']);
    expect(ids(v.sections[1].tasks)).toEqual(['today']);
    expect(ids(v.completed)).toEqual(['doneToday']);
    expect(v.total).toBe(2);
  });

  it('next 7 days has one section per day plus overdue', () => {
    const v = computeView({ kind: 'week' }, tasks, INBOX, 'manual', NOW);
    expect(v.sections[0].key).toBe('overdue');
    expect(v.sections).toHaveLength(8);
    expect(ids(v.sections[1].tasks)).toEqual(['today']);
    expect(ids(v.sections[2].tasks)).toEqual(['tomorrow']);
    expect(v.total).toBe(3);
  });

  it('completed groups by completion day, newest first', () => {
    const v = computeView({ kind: 'completed' }, tasks, INBOX, 'manual', NOW);
    expect(v.sections.map((s) => s.key)).toEqual(['2026-09-16', '2026-09-11']);
  });

  it('tag and search views include subtasks', () => {
    expect(ids(computeView({ kind: 'tag', tag: 'home' }, tasks, INBOX, 'manual', NOW).sections[0].tasks)).toEqual(['today']);
    expect(ids(computeView({ kind: 'search', query: 'CHILD' }, tasks, INBOX, 'manual', NOW).sections[0].tasks)).toEqual(['sub']);
    expect(computeView({ kind: 'search', query: '  ' }, tasks, INBOX, 'manual', NOW).total).toBe(0);
  });

  it('list view filters by list', () => {
    const v = computeView({ kind: 'list', listId: 'work' }, tasks, INBOX, 'manual', NOW);
    expect(ids(v.sections[0].tasks)).toEqual(['tomorrow']);
    expect(ids(v.completed)).toEqual(['doneOld']);
  });
});

describe("won't do in views", () => {
  const skipped = task({ id: 'skipped', status: 'wontdo', completedAt: new Date(2026, 8, 15, 9).getTime(), dueDate: '2026-09-16' });
  const finished = task({ id: 'finished', status: 'done', completedAt: new Date(2026, 8, 15, 8).getTime() });
  const all = [...tasks, skipped, finished];
  const ids = (v: ReturnType<typeof computeView>) => v.sections.flatMap((s) => s.tasks.map((t) => t.id));

  it('lists them under Won\'t Do only, newest first, not under Completed', () => {
    const wont = computeView({ kind: 'wontdo' }, all, INBOX, 'manual', NOW);
    expect(ids(wont)).toEqual(['skipped']);
    expect(wont.total).toBe(1);
    const completed = ids(computeView({ kind: 'completed' }, all, INBOX, 'manual', NOW));
    expect(completed).toContain('finished');
    expect(completed).not.toContain('skipped');
  });

  it('keeps them out of every other view, including the completed part of a list', () => {
    for (const view of [{ kind: 'inbox' }, { kind: 'today' }, { kind: 'week' }, { kind: 'all' }] as const) {
      const v = computeView(view, all, INBOX, 'manual', NOW);
      expect(ids(v)).not.toContain('skipped');
      expect(v.completed.map((t) => t.id)).not.toContain('skipped');
    }
  });
});

describe('sortTasks', () => {
  const open = tasks.filter((t) => t.status === 'open' && !t.parentId);
  it('sorts by due date with undated last', () => {
    expect(ids(sortTasks(open, 'dueDate'))).toEqual(['overdue', 'today', 'tomorrow', 'nextMonth', 'nodate']);
  });
  it('sorts by priority high first', () => {
    expect(ids(sortTasks(open, 'priority')).slice(0, 2)).toEqual(['overdue', 'nodate']);
  });
  it('sorts by title', () => {
    expect(ids(sortTasks(open, 'title'))[0]).toBe('nodate');
  });
});

describe('computeView: keeping things to their own list', () => {
  const ts: Task[] = [
    task({ id: 'plain', listId: 'work', dueDate: '2026-09-16' }),
    task({ id: 'secret', listId: 'work', dueDate: '2026-09-16', hidden: true }),
    task({ id: 'private', listId: 'diary', dueDate: '2026-09-16', tags: ['home'] }),
    task({ id: 'privateDone', listId: 'diary', status: 'done', completedAt: NOW.getTime() - 1000 }),
  ];
  const priv = new Set(['diary']);
  const shown = (v: Parameters<typeof computeView>[0]) => {
    const d = computeView(v, ts, INBOX, 'manual', NOW, priv);
    return [...d.sections.flatMap((s) => ids(s.tasks)), ...ids(d.completed)];
  };
  it('All, Today, Next 7 days, Completed and tags leave out hidden tasks and excluded lists', () => {
    expect(shown({ kind: 'all' })).toEqual(['plain']);
    expect(shown({ kind: 'today' })).toEqual(['plain']);
    expect(shown({ kind: 'week' })).toEqual(['plain']);
    expect(shown({ kind: 'completed' })).toEqual([]);
    expect(shown({ kind: 'tag', tag: 'home' })).toEqual([]);
  });
  it('their own list shows everything, and search still finds them', () => {
    expect(shown({ kind: 'list', listId: 'work' })).toEqual(['plain', 'secret']);
    expect(shown({ kind: 'list', listId: 'diary' })).toEqual(['private', 'privateDone']);
    expect(shown({ kind: 'search', query: 'task' }).sort()).toEqual(['plain', 'private', 'privateDone', 'secret']);
  });
});

describe('computeView: a folder', () => {
  const ts: Task[] = [
    task({ id: 'a1', listId: 'a' }),
    task({ id: 'b1', listId: 'b' }),
    task({ id: 'bHidden', listId: 'b', hidden: true }),
    task({ id: 'secret1', listId: 'secret' }),
    task({ id: 'aDone', listId: 'a', status: 'done', completedAt: NOW.getTime() - 1000 }),
    task({ id: 'elsewhere', listId: 'work' }),
  ];
  const lists = [
    { id: 'b', name: 'Groceries' },
    { id: 'a', name: 'Chores' },
    { id: 'secret', name: 'Diary' },
  ];
  it('shows its lists in order, under their names, without hidden tasks or lists excluded on their own', () => {
    const d = computeView({ kind: 'folder', folderId: 'f' }, ts, INBOX, 'manual', NOW, new Set(['secret']), { lists, excluded: false });
    expect(d.sections.map((s) => [s.title, ids(s.tasks)])).toEqual([
      ['Groceries', ['b1']],
      ['Chores', ['a1']],
    ]);
    expect(ids(d.completed)).toEqual(['aDone']);
    expect(d.total).toBe(2);
  });
  it('an excluded folder shows all its lists (it is its own place)', () => {
    const d = computeView({ kind: 'folder', folderId: 'f' }, ts, INBOX, 'manual', NOW, new Set(['a', 'b', 'secret']), { lists, excluded: true });
    expect(d.sections.flatMap((s) => ids(s.tasks))).toEqual(['b1', 'a1', 'secret1']);
  });
});
