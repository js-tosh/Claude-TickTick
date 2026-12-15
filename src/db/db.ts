import Dexie, { type EntityTable } from 'dexie';
import type { Attachment, FocusSession, Folder, Habit, HabitLog, List, SyncShadow, Task } from './types';
import type { EventReminder } from '../lib/eventReminders';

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
  /** Reminders set by hand on events from the phone's calendars. Only on this device. */
  eventReminders!: EntityTable<EventReminder, 'key'>;
  /** Photos and files on tasks and notes. Only on this device. */
  attachments!: EntityTable<Attachment, 'id'>;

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
    // Version 4: reminders on calendar events.
    this.version(4).stores({
      eventReminders: 'key, eventId',
    });
    // Version 5: attachments on tasks and notes.
    this.version(5).stores({
      attachments: 'id, taskId',
    });
    // Version 6: attachments sync with cloud lists. They get change times, and an index that lists
    // them (task, last change, size) without reading their contents.
    this.version(6)
      .stores({
        attachments: 'id, taskId, [taskId+updatedAt+size]',
      })
      .upgrade((tx) =>
        tx
          .table('attachments')
          .toCollection()
          .modify((a: { createdAt?: number; updatedAt?: number; dataAt?: number }) => {
            const at = a.createdAt ?? Date.now();
            if (typeof a.updatedAt !== 'number') a.updatedAt = at;
            if (typeof a.dataAt !== 'number') a.dataAt = at;
          }),
      );
  }
}

export const db = new TasksDB();
