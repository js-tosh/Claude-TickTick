import type { InkDoc } from '../lib/ink';
/**
 * Priority levels: 0 low (the default), 1 medium, 3 high, 5 urgent. The
 * numbers are stored, so they are kept apart to allow new levels later.
 * They map onto the Eisenhower matrix: urgent = I, high = II, medium = III,
 * low = IV.
 */
export type Priority = 0 | 1 | 3 | 5;

/** open; done (ticked off); wontdo (decided not to do it: neither open nor done). */
export type TaskStatus = 'open' | 'done' | 'wontdo';

/**
 * Where a folder or list lives. Local: only on this device. Cloud: in the
 * user's cloud account (synced across devices, can be shared). Shared: owned
 * by someone else who shared it with this user. Missing = local.
 */
export type Location = 'local' | 'cloud' | 'shared';

/** What someone a list is shared with may do: only look, or also add and change tasks and notes. */
export type Role = 'view' | 'edit';

/** Someone a list or folder is shared with. */
export interface Person {
  email: string;
  name?: string | null;
  role: Role;
}

/** Cloud and shared items: who owns them, who they are shared with, and what I may do. */
export interface SharingInfo {
  /** The account that owns it (missing for Local items). */
  ownerId?: string;
  ownerName?: string | null;
  ownerEmail?: string | null;
  /** The people it is shared with, by account id (the owner is not listed). */
  people?: Record<string, Person>;
  /** Shared with me: what I may do. Missing = everything (it is mine). */
  access?: Role;
}

export function locationOf(x: { location?: Location }): Location {
  return x.location ?? 'local';
}

/**
 * The two places shown: Local, and Cloud, which holds my cloud lists and the
 * ones other people share with me. ('shared' stays in the data: it marks
 * what someone else owns.)
 */
export type Place = 'local' | 'cloud';

export const PLACES: { id: Place; label: string; hint: string }[] = [
  { id: 'local', label: 'Local', hint: 'On this phone only' },
  { id: 'cloud', label: 'Cloud', hint: 'Your account; lists shared with you are here too' },
];

export function placeOf(x: { location?: Location }): Place {
  return locationOf(x) === 'local' ? 'local' : 'cloud';
}

/** How many other people it is shared with (0: not shared). Mine: the people I invited; theirs: the owner and the others. */
export function sharedWith(x: SharingInfo): number {
  return Object.keys(x.people ?? {}).length;
}

/**
 * The folder a list shows under: its folder, if that folder is on this device.
 * A list someone shared with me can point at its owner's folder, which isn't
 * shared with me: it then shows at the top level instead of nowhere.
 */
export function shownFolderId(list: Pick<List, 'folderId'>, foldersHere: ReadonlySet<string>): string | null {
  return list.folderId && foldersHere.has(list.folderId) ? list.folderId : null;
}

/** Can tasks in this list be added to and changed? (Not in a list someone shared with view-only rights.) */
export function canEditList(list: { access?: Role } | undefined): boolean {
  return list?.access !== 'view';
}

/**
 * Items in a list: a task (with a checkbox) or a note (a title and a page of
 * text, with the same dates and reminders, but nothing to tick off). Missing = task.
 */
export type ItemKind = 'task' | 'note';

export const ITEM_KINDS: { id: ItemKind; label: string }[] = [
  { id: 'task', label: 'Task' },
  { id: 'note', label: 'Note' },
];

export function isNote(t: { kind?: ItemKind }): boolean {
  return t.kind === 'note';
}

export type Repeat = 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'yearly';

export interface Folder extends SharingInfo {
  id: string;
  name: string;
  location?: Location;
  sortOrder: number;
  collapsed: boolean;
  /** "Exclude from All Items": its lists' tasks show only inside them (see lib/privacy.ts). Each person's own choice. */
  excludeFromAll?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface List extends SharingInfo {
  id: string;
  name: string;
  /** null = top level (not inside a folder) */
  folderId: string | null;
  /** Always the same as its folder's. Missing = local. */
  location?: Location;
  /** Hex color used for the list dot; null = default. */
  color: string | null;
  sortOrder: number;
  /** The Inbox is created on first run and cannot be deleted. */
  isInbox: boolean;
  /** "Exclude from All Items": its tasks show only inside it (see lib/privacy.ts). Each person's own choice. */
  excludeFromAll?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface Task {
  id: string;
  listId: string;
  /** null = top-level task; otherwise this is a subtask of parentId. */
  parentId: string | null;
  /** Task or note. Missing = task. */
  kind?: ItemKind;
  title: string;
  /** A task's notes, or a note's text. */
  notes: string;
  status: TaskStatus;
  completedAt: number | null;
  /** Local calendar date 'YYYY-MM-DD' or null. */
  dueDate: string | null;
  /** Local time 'HH:mm' or null (only meaningful with dueDate). */
  dueTime: string | null;
  priority: Priority;
  tags: string[];
  repeat: Repeat;
  /**
   * Reminder: minutes before the due time (0 = at the due time), or null for
   * no reminder. For an all-day task the "due time" is reminderTime (default
   * 09:00). Notifications only exist in the Android app.
   */
  reminderMinutes?: number | null;
  /** 'HH:mm' used for all-day tasks (tasks without a due time). */
  reminderTime?: string | null;
  /**
   * Set when the reminder was snoozed: the time (ms) it rings again. It
   * replaces the reminder's own time until the due date or reminder changes.
   */
  reminderSnoozedUntil?: number | null;
  /**
   * In a list shared with others: who should do it (an account id), who said so and
   * when (ms). Only the assignee's phone rings for its reminders.
   */
  assigneeId?: string | null;
  assignedBy?: string | null;
  assignedAt?: number | null;
  /** The account that created it (cloud tasks). Missing: created on this device, or before this was kept. */
  createdBy?: string | null;
  /** The account that last changed it (cloud tasks), shown as "Edited by". Missing: not signed in, or before this was kept. */
  updatedBy?: string | null;
  /** "Hide outside the app": shown only in its own list, not in All, Today, the calendar, the matrix or widgets. Reminders still ring. */
  hidden?: boolean;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
}

export const REMINDER_OPTIONS: { minutes: number; label: string }[] = [
  { minutes: 0, label: 'At the due time' },
  { minutes: 5, label: '5 minutes before' },
  { minutes: 10, label: '10 minutes before' },
  { minutes: 15, label: '15 minutes before' },
  { minutes: 30, label: '30 minutes before' },
  { minutes: 60, label: '1 hour before' },
  { minutes: 120, label: '2 hours before' },
  { minutes: 1440, label: '1 day before' },
];
export const ALL_DAY_REMINDER_TIME = '09:00';

// ---------------------------------------------------------------------------
// Habits
// ---------------------------------------------------------------------------

/** Sunday = 0 … Saturday = 6, like Date#getDay(). */
export type WeekdayIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type HabitFrequency =
  | { type: 'weekdays'; days: WeekdayIndex[] }
  | { type: 'interval'; every: number };

export type HabitGoal = { type: 'all' } | { type: 'amount'; amount: number; unit: string };

export type HabitSection = 'morning' | 'afternoon' | 'night' | 'others';

export interface Habit {
  id: string;
  name: string;
  /** A single emoji shown in the colored circle. */
  icon: string;
  color: string;
  frequency: HabitFrequency;
  goal: HabitGoal;
  /** 'YYYY-MM-DD'. Days before this are never scheduled. */
  startDate: string;
  /** Number of check-ins aimed for; null = forever. */
  goalDays: number | null;
  section: HabitSection;
  /** Reminder times 'HH:mm'. */
  reminders: string[];
  /** Pinned reminder that re-alerts until checked in. */
  constantReminder: boolean;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
}

/** One row per habit per day that has a value or a note. */
export interface HabitLog {
  /** `${habitId}:${date}` so a day can only have one entry. */
  id: string;
  habitId: string;
  date: string;
  /** 1 = done for "achieve it all"; a count for amount goals. */
  value: number;
  note: string;
  updatedAt: number;
}

export const MAX_HABITS = 4;
export const MAX_REMINDERS = 3;

export const HABIT_SECTIONS: { id: HabitSection; label: string }[] = [
  { id: 'morning', label: 'Morning' },
  { id: 'afternoon', label: 'Afternoon' },
  { id: 'night', label: 'Night' },
  { id: 'others', label: 'Others' },
];

export const GOAL_DAY_OPTIONS: (number | null)[] = [null, 7, 21, 30, 60, 100, 365];

export const HABIT_ICONS = [
  '😊', '🥗', '💪', '🏃', '📚', '💧', '🧘', '🛏️', '🦷', '🍎', '🚶', '✍️',
  '🎸', '🌱', '💊', '🧹', '☀️', '🌙', '🚭', '📵', '🙏', '🎯', '💰', '❤️',
] as const;

export const HABIT_COLORS = ['#a7e27a', '#7cc8f8', '#ffb86b', '#ff8a8a', '#c7a4ff', '#ffe066', '#6fe0c0', '#f7a8d8'] as const;

// ---------------------------------------------------------------------------
// Focus (Pomodoro)
// ---------------------------------------------------------------------------

export type FocusMode = 'endless' | 'scheduled';

export interface FocusSession {
  id: string;
  activity: string;
  mode: FocusMode;
  /** Scheduled sessions only: the length that was picked, in minutes. */
  plannedMinutes: number | null;
  startedAt: number;
  endedAt: number;
  focusMs: number;
  breakMs: number;
  /** Focus blocks that ran to the end. */
  pomodoros: number;
  /** 1–5, or null when the user skipped rating. */
  rating: number | null;
  /** The habit this session was started from and checked in, if any. */
  habitId?: string | null;
  /**
   * Break record. Missing on sessions saved before breaks were tracked.
   * On time = ended within its time (or within a minute of the alarm).
   */
  breaksSkipped?: number;
  breaksOnTime?: number;
  breaksOver?: number;
  /** Total time those breaks ran past their end. */
  breakOverMs?: number;
  updatedAt: number;
}

/** Shape of a JSON backup file. */
export interface BackupFile {
  app: 'ticktick-clone';
  schemaVersion: number;
  exportedAt: string;
  folders: Folder[];
  lists: List[];
  tasks: Task[];
  habits: Habit[];
  habitLogs: HabitLog[];
  focusSessions: FocusSession[];
  /** Photos and files on tasks, with their contents in base64. Missing in older files. */
  attachments?: BackupAttachment[];
}

/**
 * A photo or file attached to a task or note. Attachments are kept only on the
 * device they were added on: they are not sent to the cloud or to people a
 * list is shared with (file storage would need a paid Firebase plan).
 */
export interface Attachment {
  id: string;
  taskId: string;
  name: string;
  /** MIME type, e.g. image/jpeg or application/pdf ('' if unknown). */
  type: string;
  /** Bytes. */
  size: number;
  /** The file's contents. */
  data: ArrayBuffer;
  /** Pixel size, for images. */
  width?: number;
  height?: number;
  /** A handwritten page: its strokes, so it can be edited again and read as text. `data` is its picture. */
  ink?: InkDoc;
  createdAt: number;
  /** Last change (added, renamed, or its contents replaced): what cloud sync compares. */
  updatedAt: number;
  /** When its contents (data, ink) last changed: the cloud copy is only re-uploaded when this moves. */
  dataAt: number;
}

export type BackupAttachment = Omit<Attachment, 'data'> & { data: string };

/** 2 added habits, habit logs and focus sessions. Version-1 files still import. */
export const SCHEMA_VERSION = 2;

export const PRIORITIES: Priority[] = [5, 3, 1, 0];
/** Title given to a task created by "open the full editor" before any text was typed. */
export const NEW_TASK_TITLE = 'New task';
/** The same, for a note. */
export const NEW_NOTE_TITLE = 'New note';
export const DEFAULT_PRIORITY: Priority = 0;

export const PRIORITY_LABELS: Record<Priority, string> = {
  0: 'Low',
  1: 'Medium',
  3: 'High',
  5: 'Urgent',
};

export const REPEAT_LABELS: Record<Repeat, string> = {
  none: 'Never',
  daily: 'Every day',
  weekdays: 'Every weekday',
  weekly: 'Every week',
  monthly: 'Every month',
  yearly: 'Every year',
};

export const LIST_COLORS = [
  '#4772fa',
  '#ff6161',
  '#ffac38',
  '#ffd324',
  '#35d19d',
  '#39c8f0',
  '#b98cf5',
  '#f571b6',
  '#8d99ae',
] as const;

/**
 * Bookkeeping for cloud sync: one row per folder, list or task that is in the
 * cloud, with the `updatedAt` it had when this device and the cloud last agreed.
 * Comparing it with the current copies says what changed where, and a row
 * whose item has vanished says it was deleted.
 */
export interface SyncShadow {
  /** 'folders:<id>', 'lists:<id>' or 'tasks:<id>' */
  key: string;
  at: number;
}
