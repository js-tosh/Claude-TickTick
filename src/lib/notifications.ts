/**
 * Local notifications for the Android app: focus-timer alarms and habit
 * reminders. They are scheduled with the system alarm service, so they ring
 * even when the app is in the background or the screen is locked.
 * In a browser every function here is a no-op.
 */
import { LocalNotifications, type LocalNotificationSchema } from '@capacitor/local-notifications';
import type { Habit, Task } from '../db/types';
import { FOLLOW_UPS, planTaskReminders, QUICK_SNOOZE_MIN, TASK_HORIZON_DAYS, type PlannedTaskReminder } from './taskReminders';
import { formatDueLabel } from './dates';
import { FocusAlarm, type ButtonFix, type ButtonFixGroup, type FocusPlan } from './focusAlarmPlugin';
import { BREAK_MIN } from './pomodoro';
import type { LogMap } from './habitStats';
import { askUnrestrictedOnce } from './background';
import { isNative } from './platform';
import { HABIT_HORIZON_DAYS, planHabitReminders } from './reminderPlan';
import { getSettings, type AlarmSound } from '../state/settings';

// The focus alarm channel is created by the app's own FocusAlarm plugin so it can
// carry either the bundled chime or a ringtone the user picked. A channel's sound
// can't change after creation, so each sound gets its own channel id and the
// previous one is deleted.
const FOCUS_CHANNEL_PREFIX = 'focus-alarm-';
const LEGACY_FOCUS_CHANNELS = ['focus-alarm', 'focus-alarm-v2'];
const PREV_CHANNEL_KEY = 'tt.focusChannel';
/** Reminder channels with the phone's default sound; a chosen sound gets its own channel (see reminderChannelId). */
const HABIT_CHANNEL = 'habit-reminders';
const TASK_CHANNEL = 'task-reminders';
const PREV_REMINDER_CHANNELS_KEY = 'tt.reminderChannels';
const FOCUS_IDS: [number, number] = [1000, 1999];
const TASK_IDS: [number, number] = [10000, 19999];
/** Reminders posted by the old snooze (before snoozes were stored on the task); cleared on every sync. */
const LEGACY_SNOOZE_IDS: [number, number] = [20000, 20999];
/** The "still open, snooze?" follow-ups: 3 per reminder. */
const TASK_FOLLOW_IDS: [number, number] = [30000, 39999];
const TEST_REMINDER_ID = 21000;
/** "Jose assigned you a task": one id per task, so a repeat assignment replaces the earlier notice. */
export const ASSIGN_IDS: [number, number] = [22000, 22999];
const ACTION_TASK = 'TASK_REMINDER';
const ACTION_HABIT = 'HABIT_REMINDER';
/** A note's reminder: nothing to mark done, so Snooze only. */
const ACTION_NOTE = 'NOTE_REMINDER';
/** The follow-up: "still open, snooze?" with Mark done, a quick snooze and a choice of longer ones. */
const ACTION_TASK_FOLLOW = 'TASK_FOLLOW_UP';
export const HABIT_CHECK_IN_ACTION_ID = 'checkIn';
/** Buttons get background versions for at most this many upcoming notifications per kind (the app tops them up when it opens). */
const MAX_BUTTON_FIXES = 80;
export const TASK_DONE_ACTION_ID = 'done';
export const TASK_SNOOZE_ACTION_ID = 'snooze';
export const SNOOZE_MINUTES = QUICK_SNOOZE_MIN;
export const SNOOZE_MORE_ACTION_ID = 'snoozeMore';
/** Focus alarms repeat this often until the user confirms the next phase. */
export const FOCUS_REPEAT_MIN = 5;
/** Each time a focus alarm goes off it rings this many times, RING_GAP_SEC apart. */
export const FOCUS_RINGS = 3;
const RING_GAP_SEC = 20;
/** How many repeats are scheduled ahead (an hour's worth). */
const FOCUS_REPEATS = 12;
/** Notification action types (buttons). */
const ACTION_TO_BREAK = 'FOCUS_TO_BREAK';
const ACTION_TO_FOCUS = 'FOCUS_TO_FOCUS';
const ACTION_DONE = 'FOCUS_DONE';
export const CONFIRM_ACTION_ID = 'confirm';
export const SKIP_BREAK_ACTION_ID = 'skipBreak';
const HABIT_IDS: [number, number] = [2000, 9999];
const SMALL_ICON = 'ic_stat_tasks';
const ICON_COLOR = '#4772fa';

export type NotificationPermission = 'granted' | 'denied' | 'prompt' | 'unsupported';

function soundHash(uri: string): string {
  let h = 0;
  for (const ch of uri) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h.toString(36);
}

/** Channel id for the current alarm sound choice. */
export function focusChannelId(sound: AlarmSound | null = getSettings().alarmSound): string {
  if (!sound) return `${FOCUS_CHANNEL_PREFIX}chime`;
  return `${FOCUS_CHANNEL_PREFIX}${soundHash(sound.uri)}`;
}

/**
 * Channel id for task or habit reminders with the chosen reminder sound. The
 * phone's default sound keeps the original channels, so nothing changes for
 * anyone who never picks a sound.
 */
export function reminderChannelId(kind: 'task' | 'habit', sound: AlarmSound | null = getSettings().reminderSound): string {
  const base = kind === 'task' ? TASK_CHANNEL : HABIT_CHANNEL;
  return sound ? `${base}-${soundHash(sound.uri)}` : base;
}

/**
 * Make sure the reminder channels for the chosen sound exist, and drop the
 * ones of the previous choice. Reminders already scheduled on those channels
 * must be scheduled again (TaskReminderSync and HabitReminderSync do that when
 * the sound changes).
 */
export async function ensureReminderChannels(): Promise<{ task: string; habit: string }> {
  const sound = getSettings().reminderSound;
  const ids = { task: reminderChannelId('task', sound), habit: reminderChannelId('habit', sound) };
  if (!isNative) return ids;
  let prev: { task?: string; habit?: string } = {};
  try {
    prev = JSON.parse(localStorage.getItem(PREV_REMINDER_CHANNELS_KEY) ?? '{}') as typeof prev;
  } catch {
    /* ignore */
  }
  for (const kind of ['task', 'habit'] as const) {
    const old = prev[kind];
    if (old && old !== ids[kind]) await FocusAlarm.deleteChannel({ id: old }).catch(() => undefined);
    await FocusAlarm.ensureChannel({
      id: ids[kind],
      name: (kind === 'task' ? 'Task reminders' : 'Habit reminders') + (sound ? ` (${sound.title})` : ''),
      description: kind === 'task' ? 'Reminders for tasks with a due time' : 'Reminders to check in on your habits',
      soundUri: sound?.uri ?? null,
      usage: 'notification',
      group: kind,
    }).catch(() => undefined);
  }
  try {
    localStorage.setItem(PREV_REMINDER_CHANNELS_KEY, JSON.stringify(ids));
  } catch {
    /* ignore */
  }
  return ids;
}

/** Open the task reminders' channel in Android settings (sound, vibration, pop-up). */
export async function openReminderSettings(): Promise<void> {
  const { task } = await ensureReminderChannels();
  await FocusAlarm.openChannelSettings({ id: task });
}

/** Create the channel for the chosen sound and drop the one used before. */
export async function ensureFocusChannel(): Promise<string> {
  const sound = getSettings().alarmSound;
  const id = focusChannelId(sound);
  if (!isNative) return id;
  let prev: string | null = null;
  try {
    prev = localStorage.getItem(PREV_CHANNEL_KEY);
  } catch {
    /* ignore */
  }
  for (const old of [...LEGACY_FOCUS_CHANNELS, prev]) {
    if (old && old !== id) await FocusAlarm.deleteChannel({ id: old }).catch(() => undefined);
  }
  await FocusAlarm.ensureChannel({
    id,
    name: sound ? `Focus timer alarm (${sound.title})` : 'Focus timer alarm',
    description: 'Rings when a focus block or a break ends, and repeats until you confirm',
    soundUri: sound?.uri ?? null,
    usage: 'alarm',
    group: 'focus',
  });
  try {
    localStorage.setItem(PREV_CHANNEL_KEY, id);
  } catch {
    /* ignore */
  }
  return id;
}

/** Open the alarm channel's page in Android settings (any sound, vibration, importance). */
export async function openFocusAlarmSettings(): Promise<void> {
  const id = await ensureFocusChannel();
  await FocusAlarm.openChannelSettings({ id });
}

let channelsReady: Promise<void> | null = null;
function ensureChannels(): Promise<void> {
  channelsReady ??= (async () => {
    await LocalNotifications.registerActionTypes({
      types: [
        {
          id: ACTION_TASK,
          actions: [
            { id: TASK_DONE_ACTION_ID, title: 'Mark done', foreground: true },
            { id: TASK_SNOOZE_ACTION_ID, title: `Snooze ${SNOOZE_MINUTES} min`, foreground: true },
          ],
        },
        {
          id: ACTION_TASK_FOLLOW,
          actions: [
            { id: TASK_DONE_ACTION_ID, title: 'Mark done', foreground: true },
            { id: TASK_SNOOZE_ACTION_ID, title: `Snooze ${SNOOZE_MINUTES} min`, foreground: true },
            { id: SNOOZE_MORE_ACTION_ID, title: 'Snooze…', foreground: true },
          ],
        },
        { id: ACTION_NOTE, actions: [{ id: TASK_SNOOZE_ACTION_ID, title: `Snooze ${SNOOZE_MINUTES} min`, foreground: true }] },
        { id: ACTION_HABIT, actions: [{ id: HABIT_CHECK_IN_ACTION_ID, title: 'Check in', foreground: true }] },
        {
          id: ACTION_TO_BREAK,
          actions: [
            { id: CONFIRM_ACTION_ID, title: 'Start break', foreground: true },
            { id: SKIP_BREAK_ACTION_ID, title: 'Skip break', foreground: true },
          ],
        },
        { id: ACTION_TO_FOCUS, actions: [{ id: CONFIRM_ACTION_ID, title: 'Start focus', foreground: true }] },
        { id: ACTION_DONE, actions: [{ id: CONFIRM_ACTION_ID, title: 'Rate session', foreground: true }] },
      ],
    });
  })().catch(() => undefined);
  return channelsReady;
}

export async function notificationPermission(request: boolean): Promise<NotificationPermission> {
  if (!isNative) return 'unsupported';
  try {
    let p = await LocalNotifications.checkPermissions();
    if (p.display !== 'granted' && request) p = await LocalNotifications.requestPermissions();
    if (p.display === 'granted') {
      // Asked for because a reminder or alarm was just set: also make sure it can ring with the app closed.
      if (request) void askUnrestrictedOnce();
      return 'granted';
    }
    return p.display === 'denied' ? 'denied' : 'prompt';
  } catch {
    return 'unsupported';
  }
}

/**
 * Exact alarms need the person's OK on Android 14+ ("Alarms & reminders", asked once when a
 * reminder is first set: lib/background.ts). Without it, schedule inexact ones instead of
 * letting the plugin open the system settings screen on every call.
 */
async function exactAllowed(): Promise<boolean> {
  try {
    return (await LocalNotifications.checkExactNotificationSetting()).exact_alarm === 'granted';
  } catch {
    return true;
  }
}

async function cancelPendingInRange([min, max]: [number, number]): Promise<void> {
  const { notifications } = await LocalNotifications.getPending();
  const ids = notifications.filter((n) => n.id >= min && n.id <= max).map((n) => ({ id: n.id }));
  if (ids.length) await LocalNotifications.cancel({ notifications: ids });
}

// Calls are serialised so a quick pause/resume can't interleave cancel and schedule.
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T | undefined> {
  const run = queue.then(fn, fn).catch(() => undefined);
  queue = run;
  return run;
}

// ---------------------------------------------------------------------------
// Buttons that work without opening the app (watch, lock screen)
// ---------------------------------------------------------------------------

const TASK_BUTTONS: ButtonFix['actions'] = [
  { id: TASK_DONE_ACTION_ID, title: 'Mark done' },
  { id: TASK_SNOOZE_ACTION_ID, title: `Snooze ${SNOOZE_MINUTES} min` },
];

/** "Snooze…" opens a small list (15 min, 30 min, 1 hour, 1 day) in a dialog. */
const FOLLOW_BUTTONS: ButtonFix['actions'] = [
  { id: TASK_DONE_ACTION_ID, title: 'Mark done' },
  { id: TASK_SNOOZE_ACTION_ID, title: `Snooze ${SNOOZE_MINUTES} min` },
  { id: SNOOZE_MORE_ACTION_ID, title: 'Snooze…', dialog: true },
];

const NOTE_BUTTONS: ButtonFix['actions'] = [{ id: TASK_SNOOZE_ACTION_ID, title: `Snooze ${SNOOZE_MINUTES} min` }];

function buttonsFor(n: LocalNotificationSchema): ButtonFix['actions'] {
  if (n.actionTypeId === ACTION_NOTE) return NOTE_BUTTONS;
  return n.actionTypeId === ACTION_TASK_FOLLOW ? FOLLOW_BUTTONS : TASK_BUTTONS;
}

function focusButtons(to: 'focus' | 'break' | null): ButtonFix['actions'] {
  if (to === null) return [{ id: CONFIRM_ACTION_ID, title: 'Rate session', open: true }];
  if (to === 'break') {
    return [
      { id: CONFIRM_ACTION_ID, title: 'Start break' },
      { id: SKIP_BREAK_ACTION_ID, title: 'Skip break' },
    ];
  }
  return [{ id: CONFIRM_ACTION_ID, title: 'Start focus' }];
}

function fixFor(n: LocalNotificationSchema, actions: ButtonFix['actions']): ButtonFix {
  const at = n.schedule?.at instanceof Date ? n.schedule.at.getTime() : Date.now();
  return { id: n.id, at, actions, extra: (n.extra ?? {}) as Record<string, unknown> };
}

/** The soonest notifications get background buttons; the app tops this up each time it opens. */
async function setButtonFixes(group: ButtonFixGroup, items: ButtonFix[]): Promise<void> {
  const soonest = [...items].sort((a, b) => a.at - b.at).slice(0, MAX_BUTTON_FIXES);
  await FocusAlarm.setButtonFixes({ group, items: soonest }).catch(() => undefined);
}

// ---------------------------------------------------------------------------
// Focus timer
// ---------------------------------------------------------------------------

export interface FocusAlarm {
  /** When the running phase ends. */
  at: number;
  /** What comes next: a break, a focus block, or nothing (session over). */
  to: 'focus' | 'break' | null;
}

async function clearDeliveredInRange([min, max]: [number, number]): Promise<void> {
  const { notifications } = await LocalNotifications.getDeliveredNotifications();
  const mine = notifications.filter((n) => n.id >= min && n.id <= max);
  if (mine.length) await LocalNotifications.removeDeliveredNotifications({ notifications: mine });
}

/**
 * Notification ids rotate between calls. The plugin dismisses any visible
 * notification whose id it is asked to schedule again, so reusing ids would
 * kill an alarm that just rang.
 */
/** 39 blocks of 25 ids: 1000–1974. 1975–1999 belong to alarms started from a watch (NotificationActions.java). */
let focusIdCycle = Math.floor(Date.now() / 1000) % 39;
function nextFocusIdBase(): number {
  focusIdCycle = (focusIdCycle + 1) % 39;
  return FOCUS_IDS[0] + focusIdCycle * 25;
}

function focusTexts(alarm: FocusAlarm, activity: string, repeat: number): { title: string; body: string; actionTypeId: string } {
  if (alarm.to === null) {
    return {
      title: repeat ? 'Session still waiting for a rating' : 'Session complete',
      body: `${activity}: tap Rate session to say how useful it was.`,
      actionTypeId: ACTION_DONE,
    };
  }
  if (alarm.to === 'break') {
    return {
      title: repeat ? 'Your break is waiting' : 'Focus block done',
      body: repeat
        ? `${activity} ended ${repeat * FOCUS_REPEAT_MIN} min ago. Tap Start break when you're ready.`
        : `Nice work on ${activity}. Start your ${BREAK_MIN}-minute break, or skip it and keep going.`,
      actionTypeId: ACTION_TO_BREAK,
    };
  }
  return {
    title: repeat ? 'Ready to focus again?' : 'Break is over',
    body: repeat
      ? `Your break ended ${repeat * FOCUS_REPEAT_MIN} min ago. Tap Start focus to continue ${activity}.`
      : `Tap Start focus to get back to ${activity}.`,
    actionTypeId: ACTION_TO_FOCUS,
  };
}

/**
 * Schedule the alarm for the running phase: it rings when the phase ends and
 * again every FOCUS_REPEAT_MIN minutes until the next phase is confirmed
 * (confirming cancels the rest). Replaces any earlier focus alarms.
 */
export function scheduleFocusAlarm(
  alarm: FocusAlarm | null,
  activity: string,
  timer?: { id: string; phases: FocusPlan['phases'] },
): Promise<unknown> {
  if (!isNative) return Promise.resolve();
  return serial(async () => {
    await ensureChannels();
    const channelId = await ensureFocusChannel();
    await cancelPendingInRange(FOCUS_IDS);
    await clearDeliveredInRange(FOCUS_IDS);
    await FocusAlarm.cancelRings().catch(() => undefined);
    if (!alarm || alarm.at <= Date.now() || (await notificationPermission(false)) !== 'granted') return;
    const exact = await exactAllowed();
    const base = nextFocusIdBase();
    const notifications: LocalNotificationSchema[] = Array.from({ length: FOCUS_REPEATS }, (_, i) => {
      const t = focusTexts(alarm, activity, i);
      return {
        id: base + i,
        title: t.title,
        body: t.body,
        actionTypeId: t.actionTypeId,
        channelId,
        schedule: { at: new Date(alarm.at + i * FOCUS_REPEAT_MIN * 60_000), allowWhileIdle: true },
        isExactNotification: exact,
        autoCancel: true,
        smallIcon: SMALL_ICON,
        iconColor: ICON_COLOR,
        extra: { kind: 'focus', to: alarm.to, timerId: timer?.id ?? '' },
      };
    });
    await LocalNotifications.schedule({ notifications });
    await setButtonFixes('focus', notifications.map((n) => fixFor(n, focusButtons(alarm.to))));
    if (timer) await FocusAlarm.setFocusPlan({ plan: { timerId: timer.id, activity, channelId, phases: timer.phases } }).catch(() => undefined);
    await FocusAlarm.scheduleRings({ at: focusRingTimes(alarm.at) }).catch(() => undefined);
  });
}

/**
 * The extra rings after each alarm: the alarm itself rings once, these ring
 * the showing notification again RING_GAP_SEC apart (see FocusRingReceiver.java).
 */
export function focusRingTimes(at: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < FOCUS_REPEATS; i++) {
    for (let k = 1; k < FOCUS_RINGS; k++) out.push(at + i * FOCUS_REPEAT_MIN * 60_000 + k * RING_GAP_SEC * 1000);
  }
  return out;
}

/** Cancel pending focus alarms and remove any already showing. */
export function cancelFocusAlarms(): Promise<unknown> {
  if (!isNative) return Promise.resolve();
  return serial(async () => {
    await FocusAlarm.cancelRings().catch(() => undefined);
    await cancelPendingInRange(FOCUS_IDS);
    await clearDeliveredInRange(FOCUS_IDS);
  });
}

// ---------------------------------------------------------------------------
// Habit reminders
// ---------------------------------------------------------------------------

export const habitNotificationTitle = (h: Pick<Habit, 'icon' | 'name'>) => `${h.icon} ${h.name}`;

export function scheduleHabitReminders(habits: Habit[], logsByHabit: Map<string, LogMap>): Promise<unknown> {
  if (!isNative) return Promise.resolve();
  return serial(async () => {
    await ensureChannels();
    const channels = await ensureReminderChannels();
    await cancelPendingInRange(HABIT_IDS);
    await setButtonFixes('habit', []);
    const plan = planHabitReminders(habits, logsByHabit, new Date(), HABIT_HORIZON_DAYS);
    if (!plan.length || (await notificationPermission(false)) !== 'granted') return;
    const exact = await exactAllowed();
    const notifications: LocalNotificationSchema[] = plan.slice(0, HABIT_IDS[1] - HABIT_IDS[0]).map((p, i) => ({
      id: HABIT_IDS[0] + i,
      title: habitNotificationTitle(p.habit),
      body: p.followUp ? 'Still to do today. Tap to check in.' : 'Time to check in.',
      channelId: channels.habit,
      schedule: { at: p.at, allowWhileIdle: true },
      isExactNotification: exact,
      // A constant reminder stays pinned until it is tapped or the habit is checked in.
      ongoing: p.habit.constantReminder,
      autoCancel: true,
      smallIcon: SMALL_ICON,
      iconColor: ICON_COLOR,
      actionTypeId: ACTION_HABIT,
      extra: { kind: 'habit', habitId: p.habit.id, date: p.date },
    }));
    await LocalNotifications.schedule({ notifications });
    await setButtonFixes('habit', notifications.map((n) => fixFor(n, [{ id: HABIT_CHECK_IN_ACTION_ID, title: 'Check in' }])));
  });
}

/** Remove a habit's reminders already showing in the tray (after checking in). */
export function clearDeliveredHabitReminders(habit: Pick<Habit, 'icon' | 'name'>): Promise<unknown> {
  if (!isNative) return Promise.resolve();
  return serial(async () => {
    const { notifications } = await LocalNotifications.getDeliveredNotifications();
    const title = habitNotificationTitle(habit);
    const mine = notifications.filter((n) => n.title === title);
    if (mine.length) await LocalNotifications.removeDeliveredNotifications({ notifications: mine });
  });
}

// ---------------------------------------------------------------------------
// Task reminders
// ---------------------------------------------------------------------------

function taskNotification(p: PlannedTaskReminder, id: number, followIds: number[], channelId: string): LocalNotificationSchema {
  const { task, at, followUp } = p;
  const when = task.dueDate ? formatDueLabel(task.dueDate, task.dueTime) : '';
  const note = task.kind === 'note';
  const snippet = note && task.notes.trim() ? task.notes.trim().slice(0, 200) : '';
  return {
    id,
    title: followUp ? `Still to do: ${task.title}` : task.title,
    body: followUp
      ? `Not marked done yet. Snooze it? Choose 15 minutes, 30 minutes, 1 hour or 1 day.`
      : snippet || (task.dueTime ? `Due ${when}` : `Due today`),
    actionTypeId: note ? ACTION_NOTE : followUp ? ACTION_TASK_FOLLOW : ACTION_TASK,
    channelId,
    schedule: { at, allowWhileIdle: true },
    autoCancel: true,
    smallIcon: SMALL_ICON,
    iconColor: ICON_COLOR,
    // followIds: the follow-ups still to come for this reminder, so Mark done or Snooze on any of them cancels the rest.
    extra: { kind: 'task', taskId: task.id, title: task.title, note, followIds },
  };
}

/**
 * Schedule the next week of task reminders, and after each one up to three
 * "still open, snooze?" follow-ups 15 minutes apart. Called whenever tasks
 * change and when the app opens; replaces the previous set. Completing or
 * snoozing a task changes it, so its remaining follow-ups disappear.
 */
export function scheduleTaskReminders(tasks: Task[]): Promise<unknown> {
  if (!isNative) return Promise.resolve();
  return serial(async () => {
    await ensureChannels();
    const channels = await ensureReminderChannels();
    // The app is looking at the tasks now, so anything posted natively from a watch or lock screen is replaced.
    await FocusAlarm.cancelNativeTaskPosts().catch(() => undefined);
    await cancelPendingInRange(TASK_IDS);
    await cancelPendingInRange(TASK_FOLLOW_IDS);
    await cancelPendingInRange(LEGACY_SNOOZE_IDS);
    await setButtonFixes('task', []);
    const plan = planTaskReminders(tasks, new Date(), TASK_HORIZON_DAYS);
    if (!plan.length || (await notificationPermission(false)) !== 'granted') return;
    const exact = await exactAllowed();

    // One slot per task, so each reminder's follow-ups have fixed ids.
    const slots = new Map<string, number>();
    for (const p of plan) if (!slots.has(p.task.id)) slots.set(p.task.id, slots.size);
    const maxSlots = Math.floor((TASK_FOLLOW_IDS[1] - TASK_FOLLOW_IDS[0] + 1) / FOLLOW_UPS);
    const idOf = (slot: number, k: number) => (k === 0 ? TASK_IDS[0] + slot : TASK_FOLLOW_IDS[0] + slot * FOLLOW_UPS + (k - 1));
    const notifications = plan
      .filter((p) => (slots.get(p.task.id) ?? 0) < Math.min(maxSlots, TASK_IDS[1] - TASK_IDS[0] + 1))
      .map((p) => {
        const slot = slots.get(p.task.id) ?? 0;
        const followIds: number[] = [];
        for (let k = p.followUp + 1; k <= FOLLOW_UPS; k++) followIds.push(idOf(slot, k));
        return { ...taskNotification(p, idOf(slot, p.followUp), p.task.kind === 'note' ? [] : followIds, channels.task), isExactNotification: exact };
      });
    await LocalNotifications.schedule({ notifications });
    await setButtonFixes('task', notifications.map((n) => fixFor(n, buttonsFor(n))));
    // For each task, every id planned (reminder and follow-ups), so Mark done from a watch or widget can cancel them all.
    const ids: Record<string, number[]> = {};
    for (const n of notifications) {
      const taskId = String(n.extra?.taskId);
      (ids[taskId] ??= []).push(n.id);
    }
    await FocusAlarm.setTaskAlarmIds({ ids }).catch(() => undefined);
  });
}

/** A reminder one minute from now, to check reminders arrive with the app closed. */
export function sendTestReminder(): Promise<unknown> {
  if (!isNative) return Promise.resolve();
  return serial(async () => {
    await ensureChannels();
    const channels = await ensureReminderChannels();
    const exact = await exactAllowed();
    await LocalNotifications.cancel({ notifications: [{ id: TEST_REMINDER_ID }] }).catch(() => undefined);
    await LocalNotifications.schedule({
      notifications: [
        {
          id: TEST_REMINDER_ID,
          title: 'Test reminder',
          body: 'Reminders reach you even with the app closed.',
          channelId: channels.task,
          schedule: { at: new Date(Date.now() + 60_000), allowWhileIdle: true },
          isExactNotification: exact,
          autoCancel: true,
          smallIcon: SMALL_ICON,
          iconColor: ICON_COLOR,
          extra: { kind: 'test' },
        },
      ],
    });
  });
}

/**
 * Tell me a task was assigned to me: "Jose assigned you a task", with its title.
 * Tapping it opens the task. Posted when the assignment reaches this phone.
 */
export function notifyAssigned(items: { task: Task; by: string }[]): Promise<unknown> {
  if (!isNative || !items.length) return Promise.resolve();
  return serial(async () => {
    if ((await notificationPermission(false)) !== 'granted') return;
    await ensureChannels();
    const channels = await ensureReminderChannels();
    const idFor = (taskId: string) => {
      let h = 0;
      for (let i = 0; i < taskId.length; i++) h = (h * 31 + taskId.charCodeAt(i)) | 0;
      return ASSIGN_IDS[0] + (Math.abs(h) % (ASSIGN_IDS[1] - ASSIGN_IDS[0] + 1));
    };
    await LocalNotifications.schedule({
      notifications: items.map(({ task, by }) => ({
        id: idFor(task.id),
        title: `${by} assigned you a task`,
        body: task.title,
        channelId: channels.task,
        schedule: { at: new Date(Date.now() + 1000), allowWhileIdle: true },
        autoCancel: true,
        smallIcon: SMALL_ICON,
        iconColor: ICON_COLOR,
        extra: { kind: 'task', taskId: task.id, title: task.title },
      })),
    });
  });
}

/** Drop any tray notification for a task that was just completed or deleted. */
export function clearDeliveredTaskReminders(taskId: string): Promise<unknown> {
  if (!isNative) return Promise.resolve();
  return serial(async () => {
    await FocusAlarm.cancelTaskSnooze({ taskId }).catch(() => undefined);
    const { notifications } = await LocalNotifications.getDeliveredNotifications();
    const mine = notifications.filter((n) => n.extra?.taskId === taskId || n.data?.taskId === taskId);
    if (mine.length) await LocalNotifications.removeDeliveredNotifications({ notifications: mine });
  });
}

// ---------------------------------------------------------------------------
// Taps
// ---------------------------------------------------------------------------

export interface NotificationTap {
  kind: 'focus' | 'habit' | 'task' | 'test' | undefined;
  /** 'tap' for the notification body, or a button's id. */
  actionId: string;
  taskId?: string;
  habitId?: string;
  date?: string;
}

export async function onNotificationTap(handler: (tap: NotificationTap) => void): Promise<() => void> {
  if (!isNative) return () => undefined;
  const sub = await LocalNotifications.addListener('localNotificationActionPerformed', (e) => {
    const x = e.notification.extra ?? {};
    handler({ kind: x.kind, actionId: e.actionId, taskId: x.taskId, habitId: x.habitId, date: x.date });
  });
  return () => void sub.remove();
}
