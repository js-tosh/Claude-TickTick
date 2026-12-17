import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useBackHandler } from '../lib/backStack';
import { useDraft } from '../hooks/useDraft';
import type { Folder, ItemKind, List, Priority, Repeat, Task } from '../db/types';
import { ALL_DAY_REMINDER_TIME, canEditList, ITEM_KINDS, NEW_TASK_TITLE, PRIORITIES, isNote, placeOf, PRIORITY_LABELS, REMINDER_OPTIONS, REPEAT_LABELS, sharedWith } from '../db/types';
import { notificationPermission } from '../lib/notifications';
import { isNative } from '../lib/platform';
import { createTask, deleteTask, setTaskWontDo, updateTask } from '../db/repo';
import { completeTask } from '../lib/complete';
import { useSubtasks, useTask } from '../hooks/useData';
import { addDaysKey, todayKey } from '../lib/dates';
import { useUI } from '../state/ui';
import { BackgroundNotice } from './BackgroundNotice';
import { PlacePicker } from './PlacePicker';
import { AttachmentsField } from './Attachments';
import { SyncBadge } from './SyncBadge';
import { NotesEditor } from './NotesEditor';
import { NewTaskForm } from './NewTaskForm';
import { useAuth } from '../cloud';
import { assignable, firstName, nameOn } from '../lib/people';
import { discardChanges, takeSnapshot, trackEdits, unsavedChanges, type Snapshot, type Touched } from '../db/editSession';
import { SettleContext, useSettleOnLeave, type Settle } from './editSession';
import { HideOutsideField } from './PrivacyFields';
import { ArrowLeftIcon, BellIcon, CalendarIcon, ChevronIcon, CloseIcon, FlagIcon, MoveIcon, NoteIcon, PlusIcon, RepeatIcon, TagIcon, TrashIcon, UserIcon, WontDoIcon } from './Icons';

interface Props {
  taskId: string;
  lists: List[];
  folders: Folder[];
}

export function TaskDetail({ taskId, lists, folders }: Props) {
  const task = useTask(taskId);
  const subtasks = useSubtasks(taskId);
  const { selectTask, openDialog, newTaskId, showToast } = useUI();
  const parent = useTask(task?.parentId ?? null);
  // Just made with "open the full editor": the short form first (it handles Back itself).
  const simple = !!task && newTaskId === task.id && canEditList(lists.find((l) => l.id === task.listId));
  const session = useEditSession(taskId);
  /** Leaving with changes: what to do once the person has answered "Save your changes?". */
  const [asking, setAsking] = useState<{ then: () => void } | null>(null);
  useEffect(() => setAsking(null), [taskId]);
  const checking = useRef(false);
  const leave = (then: () => void) => {
    if (checking.current) return;
    checking.current = true;
    session
      .hasChanges()
      .then(
        (changed) => (changed ? setAsking({ then }) : then()),
        () => then(),
      )
      .finally(() => {
        checking.current = false;
      });
  };
  const close = () => leave(() => selectTask(null));
  useBackHandler(!simple && !asking, close);
  useBackHandler(!!asking, () => setAsking(null));

  if (!task) {
    return (
      <aside className="detail">
        <div className="detail-empty">
          <p>This task no longer exists.</p>
          <button type="button" className="btn" onClick={() => selectTask(null)}>
            Close
          </button>
        </div>
      </aside>
    );
  }

  const note = isNote(task);
  const list = lists.find((l) => l.id === task.listId);
  const readOnly = !canEditList(list);
  if (simple) return <NewTaskForm task={task} lists={lists} folders={folders} />;

  const confirmDelete = () =>
    openDialog({
      kind: 'confirm',
      title: 'Delete this task?',
      message: subtasks.length ? `Its ${subtasks.length} subtask${subtasks.length === 1 ? '' : 's'} will be deleted too.` : 'This cannot be undone.',
      confirmLabel: 'Delete',
      danger: true,
      onConfirm: async () => {
        await deleteTask(task.id);
        selectTask(null);
      },
    });

  return (
    <SettleContext.Provider value={session.settles}>
    <aside className="detail" aria-label="Task details">
      <header className="detail-header">
        <button type="button" className="icon-btn detail-back" onClick={close} aria-label="Back to list">
          <ArrowLeftIcon />
        </button>
        {parent ? (
          <button type="button" className="crumb" onClick={() => selectTask(parent.id)}>
            ← {parent.title}
          </button>
        ) : (
          <span className="crumb-static">{lists.find((l) => l.id === task.listId)?.name ?? ''}</span>
        )}
        <div className="detail-actions">
          <SyncBadge list={list} taskId={task.id} />
          {!readOnly && !note && (
            <button
              type="button"
              className="icon-btn"
              onClick={() => void setTaskWontDo(task.id, task.status !== 'wontdo')}
              aria-label={task.status === 'wontdo' ? 'Put back on the list' : "Won't do"}
              title={task.status === 'wontdo' ? 'Put back on the list' : "Won't do"}
            >
              <WontDoIcon />
            </button>
          )}
          {!readOnly && (
            <button type="button" className="icon-btn danger" onClick={confirmDelete} aria-label="Delete task">
              <TrashIcon />
            </button>
          )}
          <button type="button" className="icon-btn detail-close" onClick={close} aria-label="Close details">
            <CloseIcon />
          </button>
        </div>
      </header>

      <div className="detail-scroll">
        {readOnly && (
          <p className="readonly-note" role="note">
            {list?.ownerName ?? 'Someone'} shared this list with you to view only, so it cannot be changed.
          </p>
        )}
        <fieldset className="detail-fieldset" disabled={readOnly}>
        {task.status === 'wontdo' && (
          <div className="wontdo-banner" role="note">
            <WontDoIcon size={16} /> Marked as won't do
            {!readOnly && (
              <button type="button" className="btn small" onClick={() => void setTaskWontDo(task.id, false)}>
                Put back
              </button>
            )}
          </div>
        )}
        <div className={`detail-title-row p${task.priority}${task.status === 'done' || task.status === 'wontdo' ? ' done' : ''}`}>
          {note ? (
            <span className="note-badge large" aria-label="Note">
              <NoteIcon size={20} />
            </span>
          ) : task.status === 'wontdo' ? (
            <span className="wontdo-btn" aria-label="Won't do">
              <WontDoIcon size={22} />
            </span>
          ) : (
            <label className="checkbox-wrap large">
              <input
                type="checkbox"
                checked={task.status === 'done'}
                onChange={(e) => completeTask(task.id, e.target.checked)}
                aria-label={task.status === 'done' ? 'Mark not done' : 'Mark done'}
              />
              <span className="checkbox" />
            </label>
          )}
          <TitleEditor key={task.id} task={task} />
        </div>

        {/* What you use most comes first: when, the notes, the steps, the files. */}
        {!note && (
          <div className="field-grid">
            <DueEditor task={task} />
            <ReminderEditor task={task} />
          </div>
        )}

        {note ? (
          <div className="field note-body">
            <NotesEditor key={task.id} task={task} placeholder="Write anything: plans, ideas, what you liked…" minHeight={220} />
          </div>
        ) : (
          <div className="field">
            <span className="field-label">Notes</span>
            <NotesEditor key={task.id} task={task} />
          </div>
        )}

        {task.parentId === null && !note && (
          <div className="field">
            <span className="field-label">
              Subtasks{' '}
              {subtasks.length > 0 && (
                <span className="muted">
                  {subtasks.filter((s) => s.status === 'done').length}/{subtasks.length}
                </span>
              )}
            </span>
            <SubtaskEditor task={task} subtasks={subtasks} />
          </div>
        )}

        <AttachmentsField taskId={task.id} list={list} readOnly={readOnly} />

        <MoreOptions task={task} list={list}>
          <ExtraFields task={task} list={list} lists={lists} folders={folders} />
        </MoreOptions>

        <TaskFooter task={task} list={list} />
        </fieldset>
      </div>
      {asking && (
        <SavePrompt
          onSave={() => {
            setAsking(null);
            asking.then();
          }}
          onDiscard={async () => {
            setAsking(null);
            try {
              await session.discard();
            } catch {
              showToast("Couldn't undo all of the changes.");
            }
            asking.then();
          }}
          onKeep={() => setAsking(null)}
        />
      )}
    </aside>
    </SettleContext.Provider>
  );
}

// ---------------------------------------------------------------------------

/**
 * The editor saves as you go; this remembers the task as it was when it opened,
 * and what was changed here since, so leaving can ask "Save your changes?".
 */
function useEditSession(taskId: string) {
  const settles = useMemo(() => new Set<Settle>(), []);
  const state = useRef<{ snap: Snapshot | null; touched: Touched } | null>(null);
  useEffect(() => {
    let live = true;
    const tracker = trackEdits(taskId);
    const current: { snap: Snapshot | null; touched: Touched } = { snap: null, touched: tracker.touched };
    state.current = current;
    void takeSnapshot(taskId).then((snap) => {
      if (live) current.snap = snap;
    });
    return () => {
      live = false;
      tracker.stop();
    };
  }, [taskId]);
  return {
    settles,
    /** Save what is still being typed, then compare. */
    async hasChanges(): Promise<boolean> {
      await Promise.all([...settles].map((settle) => Promise.resolve(settle()).catch(() => undefined)));
      const s = state.current;
      return !!s?.snap && (await unsavedChanges(s.snap, s.touched));
    },
    async discard(): Promise<void> {
      const s = state.current;
      if (s?.snap) await discardChanges(s.snap, s.touched);
    },
  };
}

function SavePrompt({ onSave, onDiscard, onKeep }: { onSave: () => void; onDiscard: () => void; onKeep: () => void }) {
  const save = useRef<HTMLButtonElement>(null);
  useEffect(() => save.current?.focus(), []);
  return (
    <div className="save-prompt-backdrop" onClick={(e) => e.target === e.currentTarget && onKeep()}>
      <div className="save-prompt" role="alertdialog" aria-modal="true" aria-labelledby="save-prompt-title" aria-describedby="save-prompt-text">
        <h2 id="save-prompt-title">Save your changes?</h2>
        <p id="save-prompt-text" className="muted">
          You changed this task. Discard puts it back the way it was when you opened it.
        </p>
        <div className="save-prompt-actions">
          <button type="button" className="btn danger-text" onClick={onDiscard}>
            Discard
          </button>
          <button type="button" className="btn" onClick={onKeep}>
            Keep editing
          </button>
          <button ref={save} type="button" className="btn primary" onClick={onSave}>
            Save
          </button>
        </div>
      </div>
    </div>
  );
}

const when = (ms: number) =>
  new Date(ms).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    ...(new Date(ms).getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}),
    hour: 'numeric',
    minute: '2-digit',
  });

/** Created (by whom, in a shared list), last edited (by whom), and completed. */
function TaskFooter({ task, list }: { task: Task; list: List | undefined }) {
  const user = useAuth().user;
  const me = user ? { uid: user.uid, name: user.name, email: user.email } : null;
  const shared = !!list && sharedWith(list) > 0;
  const who = (uid: string | null | undefined) => {
    if (!shared || !uid) return null;
    if (uid === me?.uid) return 'you';
    return firstName(nameOn(list, uid, me) ?? 'someone');
  };
  const creator = who(task.createdBy);
  const editor = who(task.updatedBy);
  // A minute's grace: setting things up right after creating it isn't "editing" it.
  const edited = task.updatedAt - task.createdAt > 60_000;
  return (
    <div className="detail-footer muted">
      <span>
        Created {creator ? `by ${creator}, ` : ''}
        {when(task.createdAt)}
      </span>
      {edited && (
        <span>
          {' '}
          · Edited {editor ? `by ${editor}, ` : ''}
          {when(task.updatedAt)}
        </span>
      )}
      {task.completedAt && <span> · Completed {when(task.completedAt)}</span>}
    </div>
  );
}

// ---------------------------------------------------------------------------

/**
 * What "More options" holds: priority, who it's assigned to, repeat, type, where it lives
 * (unless the form shows that already) and tags. A note's date is here too.
 */
export function ExtraFields({
  task,
  list,
  lists,
  folders,
  showPlace = true,
  showHide = true,
}: {
  task: Task;
  list: List | undefined;
  lists: List[];
  folders: Folder[];
  showPlace?: boolean;
  /** "Hide outside the app" (the new task form shows it outside More options). */
  showHide?: boolean;
}) {
  const note = isNote(task);
  return (
    <>
      <div className="field-grid">
        {note && <DueEditor task={task} />}
        {note && <ReminderEditor task={task} />}

        <label className="field">
          <span className="field-label">
            <FlagIcon size={16} /> Priority
          </span>
          <select value={task.priority} onChange={(e) => updateTask(task.id, { priority: Number(e.target.value) as Priority })}>
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {PRIORITY_LABELS[p]}
              </option>
            ))}
          </select>
        </label>

        <AssigneeField task={task} list={list} />

        {task.parentId === null && !note && (
          <label className="field">
            <span className="field-label">
              <RepeatIcon size={16} /> Repeat
            </span>
            <select
              value={task.repeat}
              disabled={!task.dueDate}
              title={task.dueDate ? undefined : 'Set a due date first'}
              onChange={(e) => updateTask(task.id, { repeat: e.target.value as Repeat })}
            >
              {(Object.keys(REPEAT_LABELS) as Repeat[]).map((r) => (
                <option key={r} value={r}>
                  {REPEAT_LABELS[r]}
                </option>
              ))}
            </select>
          </label>
        )}

        {task.parentId === null && (
          <label className="field">
            <span className="field-label">
              {note ? <NoteIcon size={16} /> : <MoveIcon size={16} />} Type
            </span>
            <select value={task.kind ?? 'task'} onChange={(e) => updateTask(task.id, { kind: e.target.value as ItemKind })}>
              {ITEM_KINDS.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.label}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {showPlace && task.parentId === null && <PlaceEditor key={task.id} task={task} lists={lists} folders={folders} />}

      <div className="field">
        <span className="field-label">
          <TagIcon size={16} /> Tags
        </span>
        <TagEditor key={task.id} task={task} />
      </div>

      {showHide && <HideOutsideField checked={!!task.hidden} onChange={(v) => void updateTask(task.id, { hidden: v })} note={note} />}
    </>
  );
}

const MORE_KEY = 'tt.moreOptions';
function readMoreOpen(): boolean {
  try {
    return localStorage.getItem(MORE_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * "More options": priority, who it's assigned to, repeat, type, where it lives and tags,
 * folded away under one row that says what is set. Open or closed is remembered.
 */
export function MoreOptions({ task, list, children }: { task: Task; list: List | undefined; children: ReactNode }) {
  const [open, setOpen] = useState(readMoreOpen);
  const user = useAuth().user;
  const toggle = () => {
    setOpen((o) => {
      try {
        localStorage.setItem(MORE_KEY, o ? '0' : '1');
      } catch {
        /* not remembered */
      }
      return !o;
    });
  };
  const me = user ? { uid: user.uid, name: user.name, email: user.email } : null;
  const bits: string[] = [];
  if (task.priority > 0) bits.push(PRIORITY_LABELS[task.priority]);
  if (task.assigneeId) bits.push(`@${task.assigneeId === me?.uid ? 'Me' : firstName(nameOn(list, task.assigneeId, me) ?? 'someone')}`);
  if (task.repeat !== 'none' && !isNote(task)) bits.push(REPEAT_LABELS[task.repeat]);
  if (isNote(task) && task.dueDate) bits.push('Has a date');
  bits.push(...task.tags.map((t) => `#${t}`));
  if (task.hidden) bits.push('Hidden outside the app');
  return (
    <div className={`more-options${open ? ' open' : ''}`}>
      <button type="button" className="more-options-toggle" aria-expanded={open} onClick={toggle}>
        <span className="more-options-chevron" aria-hidden="true">
          <ChevronIcon size={14} />
        </span>
        <span className="more-options-title">More options</span>
        {!open && bits.length > 0 && <span className="more-options-summary">{bits.join(' · ')}</span>}
      </button>
      {/* Kept in place while closed, so text being typed there is not lost. */}
      <div className="more-options-body" hidden={!open}>
        {children}
      </div>
    </div>
  );
}

/**
 * Who should do it, in a list shared with others. The person chosen gets a
 * notification on their phone, and only their phone rings for its reminders.
 * In a cloud list of mine that isn't shared yet, a way to share it.
 */
function AssigneeField({ task, list }: { task: Task; list: List | undefined }) {
  const user = useAuth().user;
  const { openDialog, showToast } = useUI();
  if (!user || !list) return null;
  const me = { uid: user.uid, name: user.name, email: user.email };
  const people = assignable(list, me);
  if (!sharedWith(list)) {
    if (list.access || placeOf(list) !== 'cloud' || list.isInbox) return null;
    return (
      <div className="field">
        <span className="field-label">
          <UserIcon size={16} /> Shared with
        </span>
        <button type="button" className="btn small share-list-btn" onClick={() => openDialog({ kind: 'share', target: 'list', id: list.id })}>
          Share “{list.name}”…
        </button>
        <span className="muted small">Everything in a shared list is shared: its tasks, notes and subtasks. Then you can assign tasks.</span>
      </div>
    );
  }
  const set = async (uid: string) => {
    await updateTask(task.id, uid ? { assigneeId: uid, assignedBy: me.uid, assignedAt: Date.now() } : { assigneeId: null, assignedBy: null, assignedAt: null });
    const who = people.find((p) => p.uid === uid);
    if (who && !who.me) showToast(`Assigned to ${firstName(who.name)}. They get a notification and its reminders.`);
  };
  const current = task.assigneeId ?? '';
  const gone = !!current && !people.some((p) => p.uid === current);
  const assigneeName = current ? (current === me.uid ? 'you' : firstName(people.find((p) => p.uid === current)?.name ?? 'them')) : null;
  const byName = task.assignedBy && task.assignedBy !== current ? (task.assignedBy === me.uid ? 'you' : firstName(nameOn(list, task.assignedBy, me) ?? 'someone')) : null;
  const hint = !current
    ? 'Its reminders ring only on the phone of whoever created it.'
    : `${byName ? `Assigned by ${byName}. ` : ''}Only ${assigneeName === 'you' ? 'your' : `${assigneeName}’s`} phone rings for its reminders.`;
  return (
    <label className="field">
      <span className="field-label">
        <UserIcon size={16} /> Assigned to
      </span>
      <select value={current} onChange={(e) => void set(e.target.value)}>
        <option value="">Nobody</option>
        {people.map((p) => (
          <option key={p.uid} value={p.uid}>
            {p.me ? `Me (${firstName(p.name)})` : p.name}
          </option>
        ))}
        {gone && <option value={current}>Someone no longer on this list</option>}
      </select>
      <span className="muted small">{hint}</span>
    </label>
  );
}

function TitleEditor({ task }: { task: Task }) {
  const { value, setValue, flush, reset, settle } = useDraft(task.title, (v) => {
    const t = v.trim();
    if (t) return updateTask(task.id, { title: t });
  });
  useSettleOnLeave(settle);
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);

  const commit = () => {
    if (!value.trim()) {
      reset(task.title);
      return;
    }
    flush();
  };

  // A task just created from the quick-add "open full editor" button: put the cursor
  // on its placeholder title so typing replaces it.
  const fresh = task.title === NEW_TASK_TITLE && Date.now() - task.createdAt < 10_000;
  useEffect(() => {
    if (fresh) ref.current?.select();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <textarea
      ref={ref}
      className="detail-title"
      value={value}
      autoFocus={fresh}
      rows={1}
      onChange={(e) => setValue(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          (e.target as HTMLTextAreaElement).blur();
        }
      }}
      aria-label="Task title"
    />
  );
}

function DueEditor({ task }: { task: Task }) {
  const today = todayKey();
  const set = (dueDate: string | null) => updateTask(task.id, { dueDate });
  return (
    <div className="field">
      <span className="field-label">
        <CalendarIcon size={16} /> Due
      </span>
      <div className="due-inputs">
        <input
          type="date"
          value={task.dueDate ?? ''}
          onChange={(e) => set(e.target.value || null)}
          aria-label="Due date"
        />
        <input
          type="time"
          value={task.dueTime ?? ''}
          disabled={!task.dueDate}
          onChange={(e) => {
            const dueTime = e.target.value || null;
            // Setting a time turns the reminder on (at that time) unless one is already chosen.
            const reminderMinutes = dueTime && task.reminderMinutes == null ? 0 : task.reminderMinutes ?? null;
            void updateTask(task.id, { dueTime, reminderMinutes });
            if (dueTime && task.reminderMinutes == null) void askNotificationPermission();
          }}
          aria-label="Due time"
        />
      </div>
      <div className="chip-row">
        <button type="button" className={`chip${task.dueDate === today ? ' on' : ''}`} onClick={() => set(today)}>
          Today
        </button>
        <button type="button" className={`chip${task.dueDate === addDaysKey(today, 1) ? ' on' : ''}`} onClick={() => set(addDaysKey(today, 1))}>
          Tomorrow
        </button>
        <button type="button" className={`chip${task.dueDate === addDaysKey(today, 7) ? ' on' : ''}`} onClick={() => set(addDaysKey(today, 7))}>
          Next week
        </button>
        {task.dueDate && (
          <button type="button" className="chip" onClick={() => set(null)}>
            Clear
          </button>
        )}
      </div>
    </div>
  );
}

async function askNotificationPermission() {
  if (!isNative) return;
  await notificationPermission(true);
}

function ReminderEditor({ task }: { task: Task }) {
  const { showToast } = useUI();
  const value = task.reminderMinutes ?? null;
  const set = async (minutes: number | null) => {
    await updateTask(task.id, { reminderMinutes: minutes });
    if (minutes !== null && isNative && (await notificationPermission(true)) !== 'granted') {
      showToast('Allow notifications in Android settings to get reminders.');
    }
  };
  return (
    <div className="field">
      <span className="field-label">
        <BellIcon size={16} /> Reminder
      </span>
      {task.dueTime ? (
        <select value={value === null ? '' : value} disabled={!task.dueDate} onChange={(e) => void set(e.target.value === '' ? null : Number(e.target.value))}>
          <option value="">None</option>
          {REMINDER_OPTIONS.map((o) => (
            <option key={o.minutes} value={o.minutes}>
              {o.label}
            </option>
          ))}
        </select>
      ) : (
        <div className="due-inputs">
          <select value={value === null ? '' : 'day'} disabled={!task.dueDate} onChange={(e) => void set(e.target.value === '' ? null : 0)}>
            <option value="">None</option>
            <option value="day">On the day at</option>
          </select>
          <input
            type="time"
            value={task.reminderTime ?? ALL_DAY_REMINDER_TIME}
            disabled={!task.dueDate || value === null}
            onChange={(e) => e.target.value && void updateTask(task.id, { reminderTime: e.target.value })}
            aria-label="Reminder time"
          />
        </div>
      )}
      {!task.dueDate && <span className="muted small">Set a due date first.</span>}
      {task.dueDate && value !== null && !isNative && <span className="muted small">Reminders ring in the Android app.</span>}
      {task.reminderSnoozedUntil && task.reminderSnoozedUntil > Date.now() && task.status === 'open' && (
        <span className="muted small">
          Snoozed until {new Date(task.reminderSnoozedUntil).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}.{' '}
          <button type="button" className="link-btn" onClick={() => void updateTask(task.id, { reminderSnoozedUntil: null })}>
            Cancel snooze
          </button>
        </span>
      )}
      {task.dueDate && value !== null && task.status === 'open' && <BackgroundNotice />}
    </div>
  );
}

function TagEditor({ task }: { task: Task }) {
  const [draft, setDraft] = useState('');
  const pending = useRef({ draft, tags: task.tags });
  pending.current = { draft, tags: task.tags };
  // Before "Save your changes?" looks: a half-typed tag counts.
  useSettleOnLeave(
    useCallback(() => {
      const { draft: typed, tags } = pending.current;
      const parts = typed.split(/[,\s]+/).filter(Boolean);
      if (!parts.length) return;
      pending.current = { draft: '', tags };
      setDraft('');
      return updateTask(task.id, { tags: [...tags, ...parts] });
    }, [task.id]),
  );
  // Keep a half-typed tag if the panel closes before Enter or blur.
  useEffect(
    () => () => {
      const parts = pending.current.draft.split(/[,\s]+/).filter(Boolean);
      if (parts.length) void updateTask(task.id, { tags: [...pending.current.tags, ...parts] });
    },
    [task.id],
  );
  const add = () => {
    const parts = draft.split(/[,\s]+/).filter(Boolean);
    if (parts.length) void updateTask(task.id, { tags: [...task.tags, ...parts] });
    setDraft('');
  };
  const remove = (tag: string) => updateTask(task.id, { tags: task.tags.filter((t) => t !== tag) });
  return (
    <div className="tag-editor">
      {task.tags.map((t) => (
        <span key={t} className="tag-chip">
          #{t}
          <button type="button" onClick={() => remove(t)} aria-label={`Remove tag ${t}`}>
            <CloseIcon size={12} />
          </button>
        </span>
      ))}
      <input
        type="text"
        value={draft}
        placeholder={task.tags.length ? 'Add tag' : 'Add tags, e.g. home errands'}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={add}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault();
            add();
          } else if (e.key === 'Backspace' && !draft && task.tags.length) {
            void remove(task.tags[task.tags.length - 1]);
          }
        }}
        aria-label="Add tag"
        autoComplete="off"
      />
    </div>
  );
}

export function SubtaskEditor({ task, subtasks }: { task: Task; subtasks: Task[] }) {
  const [draft, setDraft] = useState('');
  const { selectTask } = useUI();
  const add = async () => {
    const title = draft.trim();
    if (!title) return;
    await createTask({ listId: task.listId, parentId: task.id, title });
    setDraft('');
  };
  return (
    <div className="subtasks">
      {subtasks.map((s) => (
        <div key={s.id} className={`subtask${s.status !== 'open' ? ' done' : ''}`}>
          <label className="checkbox-wrap">
            <input
              type="checkbox"
              checked={s.status === 'done'}
              onChange={(e) => completeTask(s.id, e.target.checked)}
              aria-label={`Complete subtask ${s.title}`}
            />
            <span className="checkbox" />
          </label>
          <SubtaskTitle key={s.id} sub={s} />
          <button type="button" className="icon-btn subtle" onClick={() => selectTask(s.id)} aria-label={`Open subtask ${s.title}`}>
            <ArrowLeftIcon size={14} style={{ transform: 'rotate(180deg)' }} />
          </button>
          <button type="button" className="icon-btn subtle" onClick={() => deleteTask(s.id)} aria-label={`Delete subtask ${s.title}`}>
            <CloseIcon size={14} />
          </button>
        </div>
      ))}
      <form
        className="subtask-add"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <PlusIcon size={16} />
        <input
          type="text"
          value={draft}
          placeholder="Add subtask"
          onChange={(e) => setDraft(e.target.value)}
          aria-label="Add subtask"
          autoComplete="off"
          enterKeyHint="done"
        />
      </form>
    </div>
  );
}

function SubtaskTitle({ sub }: { sub: Task }) {
  const { value, setValue, flush, reset, settle } = useDraft(sub.title, (v) => {
    const t = v.trim();
    if (t) return updateTask(sub.id, { title: t });
  });
  useSettleOnLeave(settle);
  return (
    <input
      type="text"
      className="subtask-title"
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => {
        if (!value.trim()) reset(sub.title);
        else flush();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
      }}
      aria-label="Subtask title"
    />
  );
}

/**
 * Where the item lives: Location (Local / Cloud), then a
 * folder in that place, then a list in that folder. Picking the list moves it.
 */
function PlaceEditor({ task, lists, folders }: { task: Task; lists: List[]; folders: Folder[] }) {
  return (
    <div className="field place-editor">
      <span className="field-label">
        <MoveIcon size={16} /> Move to
      </span>
      <PlacePicker lists={lists} folders={folders} value={task.listId} onChange={(listId) => void updateTask(task.id, { listId })} />
    </div>
  );
}
