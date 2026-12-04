import Dexie, { type EntityTable } from 'dexie';
import type { FocusSession, Folder, Habit, HabitLog, List, SyncShadow, Task } from './types';

/**
 * Local database. Everything lives in the browser's / WebView's IndexedDB,
 * so each device (and each family member's browser) holds its own data.
 */
export class TasksDB extends Dexie {
  folders!: EntityTable<Folder, 'id'>;
  lists!: EntityTable<List, 'id'>;
  tasks!: EntityTable<Task, 'id'>;
  habits!: EntityTable<Habit, 'id'>;
  habitLogs!: EntityTable<HabitLog, 'id'>;
  focusSessions!: EntityTable<FocusSession, 'id'>;
  /** What the cloud copy of each item looked like when it was last in sync (src/cloud/sync.ts). */
  syncShadow!: EntityTable<SyncShadow, 'key'>;

  constructor(name = 'ticktick-clone') {
    super(name);
    this.version(1).stores({
      folders: 'id, sortOrder',
      lists: 'id, folderId, sortOrder, isInbox',
      tasks: 'id, listId, parentId, status, dueDate, priority, sortOrder, *tags, [listId+status], [parentId+status]',
    });
    // Version 2 only adds tables, so existing data is kept as-is.
    this.version(2).stores({
      habits: 'id, sortOrder',
      habitLogs: 'id, habitId, date, [habitId+date]',
      focusSessions: 'id, startedAt, activity',
    });
    // Version 3 adds the cloud sync bookkeeping, again without touching existing data.
    this.version(3).stores({
      syncShadow: 'key',
    });
  }
}

export const db = new TasksDB();
