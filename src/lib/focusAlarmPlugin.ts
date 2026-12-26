import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export type RingtoneGroup = 'alarm' | 'notification' | 'ringtone';

export interface Ringtone {
  title: string;
  uri: string;
  group: RingtoneGroup;
}

/** JS side of android/app/src/main/java/com/family/tasks/FocusAlarmPlugin.java */
export interface FocusAlarmPlugin {
  listRingtones(): Promise<{ ringtones: Ringtone[] }>;
  /** usage: 'alarm' plays at alarm volume (focus alarm), 'notification' at notification volume (reminders). */
  preview(options: { uri: string | null; usage?: SoundUsage }): Promise<void>;
  stopPreview(): Promise<void>;
  /**
   * Create a notification channel with this sound (null: the app's chime for alarms, the phone's
   * notification sound for reminders). group lets notifications posted natively use the same channel.
   */
  ensureChannel(options: {
    id: string;
    name: string;
    description: string;
    soundUri: string | null;
    usage?: SoundUsage;
    group?: 'task' | 'habit' | 'focus';
  }): Promise<void>;
  deleteChannel(options: { id: string }): Promise<void>;
  openChannelSettings(options: { id: string }): Promise<void>;
  /** Ring the showing focus alarm again at these times (ms since epoch). Replaces earlier ones. */
  scheduleRings(options: { at: number[] }): Promise<void>;
  cancelRings(): Promise<void>;
  /** unrestricted: Android won't hold back alarms to save battery while the app is closed. */
  backgroundStatus(): Promise<{ unrestricted: boolean; exactAlarms: boolean }>;
  /** Opens the app's page in Android settings (Battery → Unrestricted). */
  requestUnrestricted(): Promise<void>;
  /** Opens Android's "Alarms & reminders" switch for the app (Android 12+). */
  requestExactAlarms(): Promise<void>;
  openAppSettings(): Promise<void>;
  /**
   * Re-post each notification a second after it appears with buttons that work
   * without opening the app (on a watch or the lock screen). Replaces the group's earlier set.
   */
  setButtonFixes(options: { group: ButtonFixGroup; items: ButtonFix[] }): Promise<void>;
  /** The focus phases after the showing alarm, so "Start break" on the watch can schedule the next alarm. */
  setFocusPlan(options: { plan: FocusPlan | null }): Promise<void>;
  /** The "timer running" notification (Pause / Resume / End); null removes it. */
  setFocusStatus(options: { status: FocusStatus | null; plan?: FocusPlan }): Promise<void>;
  /** Changes made from notification buttons since last asked; the list is emptied. */
  takeQueuedActions(): Promise<{ actions: QueuedAction[] }>;
  cancelTaskSnooze(options: { taskId: string }): Promise<void>;
  /** Drop the reminders and snoozes posted natively from a watch or lock screen (the app re-plans them). */
  cancelNativeTaskPosts(): Promise<void>;
  /** What the app was opened to do from a widget or a task reminder; returned once. */
  takeLaunchAction(): Promise<{ launch?: LaunchAction }>;
  /** The snapshot the home-screen widgets draw from (lib/widgetData.ts, as JSON). */
  setWidgetData(options: { json: string }): Promise<void>;
  /**
   * Open a file the app wrote to its cache (Filesystem, Directory.Cache) in another app.
   * Rejects with code "NO_APP" when no app on the phone opens that kind of file.
   */
  openFile(options: { uri: string; mime: string }): Promise<void>;
  /** Every notification id planned per task, so a widget or watch button can cancel what is still to come. */
  setTaskAlarmIds(options: { ids: Record<string, number[]> }): Promise<void>;
  /**
   * Have the phone look for tasks assigned to this account while the app is closed (about every
   * 15 minutes) and announce them. An empty uid stops it.
   */
  setAssignmentWatch(options: AssignmentWatch): Promise<void>;
  /** The app announced these assignments itself (task id → when assigned): the check won't again. */
  markAssignmentsSeen(options: { seen: Record<string, number> }): Promise<void>;
  /** Assignments announced already, here or by that check: task id → when it was assigned. */
  assignmentsSeen(): Promise<{ seen: Record<string, number> }>;
  /** This phone's push address (Firebase Cloud Messaging), for src/lib/push.ts. */
  pushToken(): Promise<{ token: string }>;
  addListener(event: 'queuedActions', fn: () => void): Promise<PluginListenerHandle>;
  addListener(event: 'launchAction', fn: (launch: LaunchAction) => void): Promise<PluginListenerHandle>;
}

export interface AssignmentWatch {
  uid: string;
  refreshToken?: string;
  apiKey?: string;
  projectId?: string;
  /** Lists other people own and shared with me (my own are found by owner). */
  lists?: string[];
  /** First names by account id, for "Lucía assigned you a task". */
  names?: Record<string, string>;
}

/** The app was opened by a widget button or a task reminder, to do something. */
export interface LaunchAction {
  action: 'openTask' | 'quickAdd' | 'startFocus' | 'openFocus' | 'openHabits' | 'openTasks' | 'openCalendar' | 'openMatrix' | string;
  taskId?: string;
  habitId?: string;
  /** For openView: a widget's view key (inbox, today, week, all, list:<id>, folder:<id>). */
  viewKey?: string;
}

export type SoundUsage = 'alarm' | 'notification';

export type ButtonFixGroup = 'task' | 'habit' | 'focus' | 'snooze';

export interface ButtonFix {
  id: number;
  /** When the notification appears (ms since epoch). */
  at: number;
  /** open: the button opens the app instead of working in the background. */
  actions: { id: string; title: string; open?: boolean; dialog?: boolean }[];
  extra: Record<string, unknown>;
}

export interface FocusPlan {
  timerId: string;
  activity: string;
  channelId: string;
  /** The phases after the one that is running, in order. */
  phases: { kind: 'focus' | 'break'; ms: number }[];
}

export interface FocusStatus {
  timerId: string;
  activity: string;
  /** When the session started. */
  startedAt: number;
  phase: 'focus' | 'break';
  state: 'running' | 'paused' | 'waiting';
  /** Running: when the phase ends. */
  endsAt?: number;
  /** Paused: time left in the phase. */
  remainingMs?: number;
  /** What follows the running phase (null: the session ends). */
  to: 'focus' | 'break' | null;
  /** Waiting: the phase waiting to be started. */
  waitingFor?: 'focus' | 'break';
}

/** A notification button pressed while the app may not have been running. */
export interface QueuedAction {
  at: number;
  kind: 'task' | 'habit' | 'focus';
  actionId: string;
  taskId?: string;
  habitId?: string;
  date?: string;
  timerId?: string;
  /** A snooze pressed natively: when the reminder rings again (ms). */
  until?: number;
  /** A task typed into the widget's quick-add popup (actionId 'create'). */
  task?: QueuedNewTask;
  /** A focus session started on the widget (actionId 'start'): its name and block length. */
  activity?: string;
  focusMin?: number;
}

/** What the widget's quick-add popup hands over; dates are 'YYYY-MM-DD' and times 'HH:mm'. */
export interface QueuedNewTask {
  id: string;
  listId: string;
  title: string;
  notes: string;
  dueDate: string | null;
  dueTime: string | null;
  priority: number;
  reminderMinutes: number | null;
  reminderTime: string | null;
}

const webStub: FocusAlarmPlugin = {
  listRingtones: async () => ({ ringtones: [] }),
  preview: async () => undefined,
  stopPreview: async () => undefined,
  ensureChannel: async () => undefined,
  deleteChannel: async () => undefined,
  openChannelSettings: async () => undefined,
  scheduleRings: async () => undefined,
  cancelRings: async () => undefined,
  backgroundStatus: async () => ({ unrestricted: true, exactAlarms: true }),
  requestUnrestricted: async () => undefined,
  requestExactAlarms: async () => undefined,
  openAppSettings: async () => undefined,
  setButtonFixes: async () => undefined,
  setFocusPlan: async () => undefined,
  setFocusStatus: async () => undefined,
  takeQueuedActions: async () => ({ actions: [] }),
  cancelTaskSnooze: async () => undefined,
  cancelNativeTaskPosts: async () => undefined,
  takeLaunchAction: async () => ({}),
  setWidgetData: async () => undefined,
  setTaskAlarmIds: async () => undefined,
  setAssignmentWatch: async () => undefined,
  markAssignmentsSeen: async () => undefined,
  assignmentsSeen: async () => ({ seen: {} }),
  pushToken: async () => ({ token: '' }),
  openFile: async () => undefined,
  addListener: async () => ({ remove: async () => undefined }),
};

export const FocusAlarm = registerPlugin<FocusAlarmPlugin>('FocusAlarm', { web: () => Promise.resolve(webStub) });
