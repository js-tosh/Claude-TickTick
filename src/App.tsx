import { useEffect, useMemo, useState } from 'react';
import { privateListIds, showsOutside } from './lib/privacy';
import { useLiveQuery } from 'dexie-react-hooks';
import { SystemBars, SystemBarsStyle } from '@capacitor/core';
import { db } from './db/db';
import { ensureInbox } from './db/repo';
import type { Folder, List, Task } from './db/types';
import { useAllTasks, useCounts, useFolders, useInbox, useLists, useTags } from './hooks/useData';
import { useToday } from './hooks/useToday';
import { runTopBackHandler, useBackHandler } from './lib/backStack';
import { useSwipeSidebar } from './lib/useSwipeSidebar';
import { useLaunchActions } from './state/launchActions';
import { useSettings } from './state/settings';
import { useWidgetSync } from './state/widgetSync';
import { groupLogs } from './lib/habitStats';
import {
  CONFIRM_ACTION_ID,
  onNotificationTap,
  scheduleHabitReminders,
  SKIP_BREAK_ACTION_ID,
  HABIT_CHECK_IN_ACTION_ID,
  scheduleTaskReminders,
  TASK_DONE_ACTION_ID,
  TASK_SNOOZE_ACTION_ID,
  SNOOZE_MINUTES as SNOOZE_MIN,
  SNOOZE_MORE_ACTION_ID,
} from './lib/notifications';
import { notifyAssigned } from './lib/notifications';
import { firstName, membersOf, nameOn, newAssignments, remindsHere } from './lib/people';
import { announcedHere, announcedInBackground, watchAssignments } from './lib/assignmentWatch';
import { registerPush } from './lib/push';
import { locationOf, sharedWith } from './db/types';
import { useAuth } from './cloud';
import { setTaskDone, snoozeTask } from './db/repo';
import { confirmFocusPhase, skipFocusBreak } from './state/focusTimer';
import { applyQueuedActions, checkInHabit } from './state/queuedActions';
import { openEventFromId, snoozeEventReminder, useEventReminderTasks } from './state/eventReminders';
import { isEventId } from './lib/eventReminders';
import { isNative } from './lib/platform';
import { useUI, type Dialog, type Theme } from './state/ui';
import { Sidebar } from './components/Sidebar';
import { MainPane } from './components/MainPane';
import { TaskDetail } from './components/TaskDetail';
import { Dialogs } from './components/dialogs';
import { TabBar } from './components/TabBar';
import { SelectionBar } from './components/SelectionBar';
import { CalendarTab } from './components/calendar/CalendarTab';
import { MatrixTab } from './components/matrix/MatrixTab';
import { FocusTab } from './components/focus/FocusTab';
import { FocusRatingDialog } from './components/focus/FocusRatingDialog';
import { HabitsTab } from './components/habits/HabitsTab';

export default function App() {
  const folders = useFolders();
  const lists = useLists();
  const inbox = useInbox();
  const tasks = useAllTasks();
  const habitCount = useLiveQuery(() => db.habits.count(), []) ?? 0;
  const sessionCount = useLiveQuery(() => db.focusSessions.count(), []) ?? 0;
  const { tab, setTab, selectedTaskId, selectTask, dialog, toast, showToast, view, setView, theme, selection, sidebarOpen, setSidebarOpen, openDialog } = useUI();
  const keyboardOpen = useKeyboardOpen();

  useEffect(() => {
    void ensureInbox();
  }, []);

  // If the current list or folder was deleted (or the saved view points at a missing one) fall back to Inbox.
  useEffect(() => {
    if (lists && view.kind === 'list' && !lists.some((l) => l.id === view.listId)) setView({ kind: 'inbox' });
    if (folders && view.kind === 'folder' && !folders.some((f) => f.id === view.folderId)) setView({ kind: 'inbox' });
  }, [lists, folders, view, setView]);

  // Escape closes the detail panel when no dialog is open (dialogs handle their own Escape).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !dialog && selectedTaskId && !document.querySelector('dialog[open]')) selectTask(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dialog, selectedTaskId, selectTask]);

  // Anything that tries to change a view-only list is refused in the database layer; say so instead of failing quietly.
  useEffect(() => {
    const onRejected = (e: PromiseRejectionEvent) => {
      if (e.reason instanceof Error && e.reason.name === 'ReadOnlyError') {
        e.preventDefault();
        showToast(e.reason.message);
      }
    };
    window.addEventListener('unhandledrejection', onRejected);
    return () => window.removeEventListener('unhandledrejection', onRejected);
  }, [showToast]);

  // Android back: close the top layer; on another tab go back to Tasks; else leave the app.
  useBackHandler(tab !== 'tasks', () => setTab('tasks'));
  useAndroidBackButton();
  useSwipeSidebar(tab === 'tasks' && !selectedTaskId && !dialog && !selection, sidebarOpen, setSidebarOpen);
  useNotificationTaps(setTab, selectTask, showToast, openDialog);
  useLaunchActions(setTab, selectTask);
  useWidgetSync(tasks, lists, folders);
  useSystemBarStyle(theme);
  // Lists excluded from All Items, and what may show outside its own list (lib/privacy.ts).
  const privateLists = useMemo(() => privateListIds(lists ?? [], folders ?? []), [lists, folders]);
  const outside = useMemo(() => tasks?.filter((t) => showsOutside(t, privateLists)), [tasks, privateLists]);

  if (!folders || !lists || !inbox || !tasks || !outside) {
    return <div className="boot">Loading…</div>;
  }

  return (
    <div className={`shell${keyboardOpen ? ' kb-open' : ''}${selection ? ' selecting' : ''}`}>
      <TabBar />
      <div className="tab-panel">
        {tab === 'tasks' && <TasksTab folders={folders} lists={lists} inbox={inbox} tasks={tasks} privateLists={privateLists} />}
        {tab === 'calendar' && <CalendarTab tasks={outside} lists={lists} folders={folders} inbox={inbox} />}
        {tab === 'matrix' && <MatrixTab tasks={outside} lists={lists} folders={folders} inbox={inbox} />}
        {tab === 'focus' && <FocusTab />}
        {tab === 'habits' && <HabitsTab />}
      </div>
      <SelectionBar />
      <Dialogs folders={folders} lists={lists} taskCount={tasks.length} habitCount={habitCount} sessionCount={sessionCount} />
      <FocusRatingDialog />
      <HabitReminderSync />
      <TaskReminderSync tasks={tasks} lists={lists} />
      <AssignmentNotices tasks={tasks} lists={lists} />
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}

function TasksTab({ folders, lists, inbox, tasks, privateLists }: { folders: Folder[]; lists: List[]; inbox: List; tasks: Task[]; privateLists: ReadonlySet<string> }) {
  const tags = useTags(tasks);
  const counts = useCounts(tasks, inbox.id, privateLists);
  const { selectedTaskId } = useUI();
  return (
    <div className={`app${selectedTaskId ? ' has-detail' : ''}`}>
      <Sidebar folders={folders} lists={lists} tags={tags} counts={counts} />
      <MainPane tasks={tasks} lists={lists} folders={folders} inbox={inbox} privateLists={privateLists} />
      {selectedTaskId && <TaskDetail key={selectedTaskId} taskId={selectedTaskId} lists={lists} folders={folders} />}
    </div>
  );
}

/** Keeps task reminder notifications in step with the tasks (Android only). */
function TaskReminderSync({ tasks: taskList, lists }: { tasks: Task[]; lists: List[] }) {
  const today = useToday();
  const myUid = useAuth().user?.uid ?? null;
  // Reminders set by hand on events from the phone's calendar are scheduled along with the tasks' own.
  const eventTasks = useEventReminderTasks();
  const tasks = useMemo(() => {
    // In a shared list only the assignee's phone rings (or, while nobody is assigned, the creator's).
    const listById = new Map(lists.map((l) => [l.id, l]));
    const mine = taskList.filter((t) => remindsHere(t, listById.get(t.listId), myUid));
    return eventTasks.length ? [...mine, ...eventTasks] : mine;
  }, [taskList, eventTasks, lists, myUid]);
  const resumes = useResumeCount();
  // A new reminder sound means a new channel: everything is scheduled again on it.
  const sound = useSettings().reminderSound?.uri ?? '';
  // Only what can affect the schedule, so typing in a task's notes doesn't re-sync.
  const key = useMemo(
    () =>
      tasks
        .filter((t) => t.status === 'open' && !t.parentId && t.dueDate && t.reminderMinutes !== null && t.reminderMinutes !== undefined)
        .map((t) => `${t.id}|${t.kind}|${t.title}|${t.kind === 'note' ? t.notes.slice(0, 200) : ''}|${t.dueDate}|${t.dueTime}|${t.reminderMinutes}|${t.reminderTime}|${t.reminderSnoozedUntil ?? ''}`)
        .join('\n'),
    [tasks],
  );
  useEffect(() => {
    if (!isNative) return;
    // Buttons pressed on a watch or the lock screen are applied first, so their snoozes and completions count.
    // If they changed tasks, the update re-runs this with the new list; so schedule only when nothing changed.
    const t = setTimeout(() => void applyQueuedActions().then((changed) => (changed ? undefined : scheduleTaskReminders(tasks))), 800);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, today, resumes, sound]);
  return null;
}

/**
 * "Jose assigned you a task": a notification on this phone when a task someone
 * else assigned to me arrives (the cloud sync brings it while the app runs).
 */
function AssignmentNotices({ tasks, lists }: { tasks: Task[]; lists: List[] }) {
  const user = useAuth().user;
  const key = useMemo(
    () =>
      user
        ? tasks
            .filter((t) => t.assigneeId === user.uid && t.assignedBy !== user.uid)
            .map((t) => `${t.id}:${t.assignedAt}:${t.status}`)
            .join(',')
        : '',
    [tasks, user],
  );
  useEffect(() => {
    if (!isNative || !user || !key) return;
    let live = true;
    void (async () => {
      // Those the phone already announced while the app was closed count as seen.
      const seen = readSeenAssignments();
      for (const [id, at] of Object.entries(await announcedInBackground())) seen[id] = Math.max(seen[id] ?? 0, at);
      if (!live) return;
      const fresh = newAssignments(tasks, user.uid, seen);
      if (fresh.length) {
        const listById = new Map(lists.map((l) => [l.id, l]));
        const me = { uid: user.uid, name: user.name, email: user.email };
        void notifyAssigned(fresh.map((task) => ({ task, by: firstName(nameOn(listById.get(task.listId), task.assignedBy, me) ?? 'Someone') })));
        const now: Record<string, number> = {};
        for (const t of fresh) now[t.id] = seen[t.id] = t.assignedAt ?? Date.now();
        announcedHere(now);
      }
      writeSeenAssignments(seen, new Set(tasks.map((t) => t.id)));
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // While the app is closed, the phone checks for new assignments itself: tell it what to look at.
  const watch = useMemo(() => {
    if (!user) return null;
    const me = { uid: user.uid, name: user.name, email: user.email };
    const names: Record<string, string> = {};
    for (const l of lists) if (sharedWith(l)) for (const m of membersOf(l, me)) if (!m.me) names[m.uid] = firstName(m.name);
    const shared = lists.filter((l) => locationOf(l) === 'shared').map((l) => l.id).sort();
    return { uid: user.uid, shared, names, key: `${user.uid}|${shared.join(',')}|${JSON.stringify(names)}` };
  }, [user, lists]);
  const watchKey = watch?.key ?? '';
  // Push notifications: save this phone's address for the account (each start: it can change).
  const pushUid = user?.uid ?? '';
  useEffect(() => {
    if (isNative && pushUid) void registerPush(pushUid);
  }, [pushUid]);
  useEffect(() => {
    // Not signed in (yet): leave it as it is. Signing out stops it (signOutAndClear).
    if (!isNative || !watch) return;
    void watchAssignments(watch.uid, watch.shared, watch.names).then(() => announcedHere(readSeenAssignments()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watchKey]);
  return null;
}

const SEEN_ASSIGNMENTS = 'tt.assignmentsSeen';
function readSeenAssignments(): Record<string, number> {
  try {
    const v = JSON.parse(localStorage.getItem(SEEN_ASSIGNMENTS) ?? '{}') as unknown;
    return v && typeof v === 'object' ? (v as Record<string, number>) : {};
  } catch {
    return {};
  }
}
function writeSeenAssignments(seen: Record<string, number>, still: Set<string>) {
  // Forget tasks that are gone, so the list stays small.
  const keep = Object.fromEntries(Object.entries(seen).filter(([id]) => still.has(id)));
  try {
    localStorage.setItem(SEEN_ASSIGNMENTS, JSON.stringify(keep));
  } catch {
    /* ignore */
  }
}

/** Keeps the habit reminder notifications in step with habits and check-ins (Android only). */
function HabitReminderSync() {
  const today = useToday();
  const resumes = useResumeCount();
  const habits = useLiveQuery(() => db.habits.toArray(), []);
  const logs = useLiveQuery(() => db.habitLogs.where('date').aboveOrEqual(today).toArray(), [today]);
  const sound = useSettings().reminderSound?.uri ?? '';
  useEffect(() => {
    if (!isNative || !habits || !logs) return;
    const t = setTimeout(() => void scheduleHabitReminders(habits, groupLogs(logs)), 800);
    return () => clearTimeout(t);
  }, [habits, logs, resumes, sound]);
  return null;
}

function useResumeCount(): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    const on = () => {
      if (document.visibilityState === 'visible') setN((x) => x + 1);
    };
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);
  return n;
}

function useAndroidBackButton() {
  useEffect(() => {
    if (!isNative) return;
    let remove: (() => void) | null = null;
    let cancelled = false;
    void import('@capacitor/app').then(async ({ App: CapApp }) => {
      const h = await CapApp.addListener('backButton', () => {
        if (!runTopBackHandler()) void CapApp.minimizeApp();
      });
      if (cancelled) void h.remove();
      else remove = () => void h.remove();
    });
    return () => {
      cancelled = true;
      remove?.();
    };
  }, []);
}

function useNotificationTaps(
  setTab: (t: 'tasks' | 'focus' | 'habits') => void,
  selectTask: (id: string | null) => void,
  showToast: (m: string) => void,
  openDialog: (d: Dialog) => void,
) {
  useEffect(() => {
    let off: (() => void) | null = null;
    let cancelled = false;
    void onNotificationTap(({ kind, actionId, taskId, habitId, date }) => {
      if (kind === 'focus') {
        setTab('focus');
        if (actionId === CONFIRM_ACTION_ID) confirmFocusPhase();
        else if (actionId === SKIP_BREAK_ACTION_ID) skipFocusBreak();
      } else if (kind === 'habit') {
        setTab('habits');
        if (actionId === HABIT_CHECK_IN_ACTION_ID && habitId && date) void checkInHabit(habitId, date);
      } else if (kind === 'task' && taskId && isEventId(taskId)) {
        // A reminder on a calendar event: Snooze, or a tap that opens the event.
        void (async () => {
          if (actionId === TASK_SNOOZE_ACTION_ID) {
            await snoozeEventReminder(taskId, Date.now() + SNOOZE_MIN * 60_000);
            showToast(`Reminder snoozed ${SNOOZE_MIN} min`);
          } else {
            await openEventFromId(taskId, openDialog);
          }
        })();
      } else if (kind === 'task' && taskId) {
        void (async () => {
          const task = await db.tasks.get(taskId);
          if (!task) return;
          if (actionId === TASK_DONE_ACTION_ID) {
            await setTaskDone(taskId, true);
            showToast(`Done: ${task.title}`);
          } else if (actionId === TASK_SNOOZE_ACTION_ID) {
            await snoozeTask(taskId, SNOOZE_MIN);
            showToast(`Reminder snoozed ${SNOOZE_MIN} min`);
          } else if (actionId === SNOOZE_MORE_ACTION_ID) {
            openDialog({ kind: 'snooze', taskId });
          } else {
            setTab('tasks');
            selectTask(taskId);
          }
        })();
      }
    }).then((f) => {
      if (cancelled) f();
      else off = f;
    });
    return () => {
      cancelled = true;
      off?.();
    };
  }, [setTab, selectTask, showToast, openDialog]);
}

/** Light or dark status-bar icons to match the app theme. */
function useSystemBarStyle(theme: Theme) {
  useEffect(() => {
    if (!isNative) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && mq.matches);
      void SystemBars.setStyle({ style: dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => undefined);
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);
}

const NON_TEXT_INPUTS = new Set(['checkbox', 'radio', 'button', 'submit', 'range', 'color', 'file', 'reset']);

/** True while the on-screen keyboard is up, so the tab bar can step aside. */
function useKeyboardOpen(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const vv = window.visualViewport;
    const height = () => vv?.height ?? window.innerHeight;
    let base = { w: window.innerWidth, h: height() };
    const check = () => {
      const w = window.innerWidth;
      const h = height();
      if (Math.abs(w - base.w) > 40) {
        base = { w, h }; // rotated
        setOpen(false);
        return;
      }
      if (h > base.h) base.h = h;
      const el = document.activeElement as HTMLElement | null;
      const typing =
        !!el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !NON_TEXT_INPUTS.has((el as HTMLInputElement).type)));
      setOpen(typing && base.h - h > 150);
    };
    const target: EventTarget = vv ?? window;
    target.addEventListener('resize', check);
    document.addEventListener('focusout', check);
    return () => {
      target.removeEventListener('resize', check);
      document.removeEventListener('focusout', check);
    };
  }, []);
  return open;
}
