import { useEffect, useRef, useState } from 'react';
import type { Folder, List, Task } from '../db/types';
import { isNote, NEW_NOTE_TITLE, NEW_TASK_TITLE } from '../db/types';
import { deleteTask, updateTask } from '../db/repo';
import { useBackHandler } from '../lib/backStack';
import { useDraft } from '../hooks/useDraft';
import { useAttachments } from '../hooks/useAttachments';
import { useSubtasks } from '../hooks/useData';
import { addDaysKey, formatDueLabel, todayKey } from '../lib/dates';
import { duePatch, reminderSummary } from '../lib/dueReminder';
import { notificationPermission } from '../lib/notifications';
import { isNative } from '../lib/platform';
import { useUI } from '../state/ui';
import { AttachmentsField } from './Attachments';
import { ExtraFields, MoreOptions, SubtaskEditor } from './TaskDetail';
import { HideOutsideField } from './PrivacyFields';
import { NotesEditor } from './NotesEditor';
import { PlacePicker } from './PlacePicker';
import { ArrowLeftIcon, BellIcon, CalendarIcon, TrashIcon } from './Icons';

const PLACEHOLDER_TITLES = [NEW_TASK_TITLE, NEW_NOTE_TITLE];

interface Props {
  task: Task;
  lists: List[];
  folders: Folder[];
}

/**
 * The form a new task opens in, in the same order as the task editor: where it goes (top),
 * the title, the due date (which also sets the reminder), notes, subtasks, attachments,
 * and "More options" for the rest.
 */
export function NewTaskForm({ task, lists, folders }: Props) {
  const { selectTask, openDialog } = useUI();
  const attachments = useAttachments(task.id) ?? [];
  const subtasks = useSubtasks(task.id);
  const formRef = useRef<HTMLElement>(null);
  const [dueOpen, setDueOpen] = useState(false);
  const note = isNote(task);
  const list = lists.find((l) => l.id === task.listId);

  // What is typed but maybe not saved yet (drafts save a moment after typing stops).
  const typed = () => {
    const el = formRef.current;
    const title = el?.querySelector<HTMLTextAreaElement>('.new-task-title')?.value.trim() ?? '';
    const notes = el?.querySelector<HTMLTextAreaElement>('textarea.notes')?.value.trim() ?? '';
    return { title, notes };
  };

  const isEmpty = () => {
    const { title, notes } = typed();
    return (
      !title &&
      !notes &&
      PLACEHOLDER_TITLES.includes(task.title) &&
      !task.notes.trim() &&
      !task.dueDate &&
      attachments.length === 0 &&
      subtasks.length === 0
    );
  };

  /** Close; a new task left completely empty is dropped instead of kept as "New task". */
  const close = () => {
    if (isEmpty()) void deleteTask(task.id).catch(() => undefined);
    selectTask(null);
  };
  useBackHandler(!dueOpen, close);

  const discard = () => {
    const go = async () => {
      await deleteTask(task.id);
      selectTask(null);
    };
    if (isEmpty()) {
      void go();
      return;
    }
    openDialog({
      kind: 'confirm',
      title: note ? 'Discard this note?' : 'Discard this task?',
      message: attachments.length ? 'It will be deleted, with its attachments.' : 'It will be deleted.',
      confirmLabel: 'Discard',
      danger: true,
      onConfirm: go,
    });
  };

  return (
    <aside className="detail new-task-form" aria-label={note ? 'New note' : 'New task'} ref={formRef}>
      <header className="new-task-header">
        <div className="new-task-top">
          <button type="button" className="icon-btn" onClick={close} aria-label="Done, back to the list">
            <ArrowLeftIcon />
          </button>
          <span className="new-task-heading">{note ? 'New note' : 'New task'}</span>
          <button type="button" className="icon-btn danger" onClick={discard} aria-label={note ? 'Discard note' : 'Discard task'} title="Discard">
            <TrashIcon />
          </button>
        </div>
        {task.parentId === null && (
          <PlacePicker compact lists={lists} folders={folders} value={task.listId} onChange={(listId) => void updateTask(task.id, { listId })} />
        )}
      </header>

      <div className="detail-scroll new-task-body">
        <TitleField task={task} onEnter={() => formRef.current?.querySelector<HTMLTextAreaElement>('textarea.notes')?.focus()} />

        {!note && (
          <div className="field">
            <span className="field-label">
              <CalendarIcon size={16} /> Due
            </span>
            <button type="button" className={`new-task-due${task.dueDate ? ' set' : ''}`} onClick={() => setDueOpen(true)}>
              <CalendarIcon size={18} />
              <span>{task.dueDate ? formatDueLabel(task.dueDate, task.dueTime) : 'Pick a due date'}</span>
              {task.dueDate && task.reminderMinutes != null && <BellIcon size={14} />}
            </button>
            {task.dueDate && (
              <span className="muted small">
                <BellIcon size={12} /> {reminderSummary(task)}
              </span>
            )}
          </div>
        )}

        <div className="field">
          {!note && <span className="field-label">Notes</span>}
          <NotesEditor key={task.id} task={task} placeholder={note ? 'Write anything…' : 'Add notes…'} minHeight={note ? 220 : 96} />
        </div>

        {!note && task.parentId === null && (
          <div className="field">
            <span className="field-label">Subtasks</span>
            <SubtaskEditor task={task} subtasks={subtasks} />
          </div>
        )}

        <AttachmentsField taskId={task.id} list={list} readOnly={false} />

        <HideOutsideField checked={!!task.hidden} onChange={(v) => void updateTask(task.id, { hidden: v })} note={note} />

        <MoreOptions task={task} list={list}>
          <ExtraFields task={task} list={list} lists={lists} folders={folders} showPlace={false} showHide={false} />
        </MoreOptions>
      </div>

      {dueOpen && <DueSheet task={task} onClose={() => setDueOpen(false)} />}
    </aside>
  );
}

/** The title, starting empty instead of "New task" (which stays as the title if nothing is typed). */
function TitleField({ task, onEnter }: { task: Task; onEnter: () => void }) {
  const initial = PLACEHOLDER_TITLES.includes(task.title) ? '' : task.title;
  const { value, setValue, flush } = useDraft(initial, (v) => {
    const t = v.trim();
    if (t) void updateTask(task.id, { title: t });
  });
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return (
    <textarea
      ref={ref}
      className="new-task-title"
      value={value}
      rows={1}
      autoFocus
      placeholder={isNote(task) ? 'Title' : 'What needs doing?'}
      onChange={(e) => setValue(e.target.value)}
      onBlur={flush}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          flush();
          onEnter();
        }
      }}
      aria-label="Title"
      enterKeyHint="next"
    />
  );
}

/** Pick the due date (and time); the reminder is turned on with it. */
function DueSheet({ task, onClose }: { task: Task; onClose: () => void }) {
  const { showToast } = useUI();
  useBackHandler(true, onClose);
  const today = todayKey();
  const set = async (change: { dueDate?: string | null; dueTime?: string | null }) => {
    const patch = duePatch(task, change);
    await updateTask(task.id, patch);
    if (patch.reminderMinutes != null && task.reminderMinutes == null && isNative && (await notificationPermission(true)) !== 'granted') {
      showToast('Allow notifications in Android settings to get reminders.');
    }
  };
  const chip = (label: string, key: string) => (
    <button type="button" className={`chip${task.dueDate === key ? ' on' : ''}`} onClick={() => void set({ dueDate: key })}>
      {label}
    </button>
  );
  return (
    <div className="sheet-scrim" onClick={onClose} role="presentation">
      <div className="sheet due-sheet" role="dialog" aria-label="Due date" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" aria-hidden="true" />
        <h3>Due date</h3>
        <div className="chip-row">
          {chip('Today', today)}
          {chip('Tomorrow', addDaysKey(today, 1))}
          {chip('Next week', addDaysKey(today, 7))}
        </div>
        <div className="due-inputs">
          <input type="date" value={task.dueDate ?? ''} onChange={(e) => void set({ dueDate: e.target.value || null })} aria-label="Due date" />
          <input
            type="time"
            value={task.dueTime ?? ''}
            disabled={!task.dueDate}
            onChange={(e) => void set({ dueTime: e.target.value || null })}
            aria-label="Due time"
          />
        </div>
        <p className={`due-reminder${task.dueDate ? '' : ' muted'}`}>
          <BellIcon size={15} /> {task.dueDate ? reminderSummary(task) : 'Pick a date; the reminder is set with it.'}
        </p>
        <div className="btn-row due-sheet-buttons">
          {task.dueDate && (
            <button type="button" className="btn" onClick={() => void set({ dueDate: null })}>
              Clear
            </button>
          )}
          <button type="button" className="btn primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
