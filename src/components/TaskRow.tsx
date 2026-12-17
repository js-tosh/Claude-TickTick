import { canEditList, type List, type Task } from '../db/types';
import { formatDueLabel, formatTime, relativeBucket } from '../lib/dates';
import { completeTask } from '../lib/complete';
import { useLongPress } from '../lib/useLongPress';
import { useUI } from '../state/ui';
import { setTaskWontDo } from '../db/repo';
import { BellIcon, CheckIcon, ChevronIcon, EyeOffIcon, NoteIcon, PaperclipIcon, RepeatIcon, WontDoIcon } from './Icons';
import { useHasAttachments } from '../hooks/useAttachments';
import { useAuth } from '../cloud';
import { firstName, nameOn } from '../lib/people';

interface Props {
  task: Task;
  subtasks?: Task[];
  list?: List;
  showList: boolean;
  selected: boolean;
  expanded?: boolean;
  onToggleExpand?: () => void;
  onSelect: (id: string) => void;
  depth?: number;
  /** 'time' shows only the due time (the calendar already shows the day). */
  dueStyle?: 'full' | 'time';
}

export function TaskRow({ task, subtasks = [], list, showList, selected, expanded, onToggleExpand, onSelect, depth = 0, dueStyle = 'full' }: Props) {
  const done = task.status === 'done';
  const wontDo = task.status === 'wontdo';
  const openSubs = subtasks.filter((s) => s.status === 'open').length;
  const bucket = task.dueDate ? relativeBucket(task.dueDate) : null;
  const { selection, startSelection, toggleSelected } = useUI();
  const selecting = selection?.kind === 'tasks';
  const picked = selecting && selection.ids.includes(task.id);
  const press = useLongPress(() => startSelection('tasks', task.id));
  const activate = () => (selecting ? toggleSelected(task.id) : onSelect(task.id));
  const hasAttachments = useHasAttachments(task.id);
  const user = useAuth().user;
  const assignee = task.assigneeId && user ? (task.assigneeId === user.uid ? 'Me' : nameOn(list, task.assigneeId, { uid: user.uid, name: user.name, email: user.email })) : null;

  return (
    <div
      className={`task-row p${task.priority}${done ? ' done' : ''}${wontDo ? ' wontdo' : ''}${selected && !selecting ? ' selected' : ''}${picked ? ' picked' : ''}`}
      style={depth ? { paddingLeft: `${depth * 28 + 12}px` } : undefined}
      onClick={activate}
      role="button"
      tabIndex={0}
      aria-pressed={selecting ? picked : undefined}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          activate();
        }
      }}
      {...press}
    >
      {subtasks.length > 0 ? (
        <button
          type="button"
          className={`expand-btn${expanded ? ' open' : ''}`}
          aria-label={expanded ? 'Hide subtasks' : 'Show subtasks'}
          aria-expanded={expanded}
          onClick={(e) => {
            e.stopPropagation();
            onToggleExpand?.();
          }}
        >
          <ChevronIcon size={14} />
        </button>
      ) : (
        <span className="expand-spacer" />
      )}
      {selecting ? (
        <span className={`sel-check${picked ? ' on' : ''}`} aria-hidden="true">
          {picked && <CheckIcon size={14} />}
        </span>
      ) : task.kind === 'note' ? (
        <span className="note-badge" aria-label="Note">
          <NoteIcon size={16} />
        </span>
      ) : wontDo ? (
        <button
          type="button"
          className="wontdo-btn"
          aria-label={`Put "${task.title}" back on the list`}
          title="Won't do. Tap to put it back."
          onClick={(e) => {
            e.stopPropagation();
            void setTaskWontDo(task.id, false);
          }}
        >
          <WontDoIcon size={20} />
        </button>
      ) : (
        <label className="checkbox-wrap" onClick={(e) => e.stopPropagation()}>
          <input
            type="checkbox"
            checked={done}
            disabled={!canEditList(list)}
            onChange={(e) => completeTask(task.id, e.target.checked)}
            aria-label={done ? `Mark "${task.title}" not done` : `Complete "${task.title}"`}
          />
          <span className="checkbox" />
        </label>
      )}
      <div className="task-main">
        <div className="task-title">{task.title}</div>
        {task.kind === 'note' && task.notes.trim() && <div className="note-snippet">{task.notes.trim().split('\n')[0]}</div>}
        <div className="task-meta">
          {task.dueDate && dueStyle === 'full' && (
            <span className={`meta-chip due ${bucket ?? ''}`}>
              {formatDueLabel(task.dueDate, task.dueTime)}
              {task.repeat !== 'none' && <RepeatIcon size={12} />}
              {task.reminderMinutes != null && task.status === 'open' && <BellIcon size={12} />}
            </span>
          )}
          {task.dueDate && dueStyle === 'time' && (task.dueTime || task.repeat !== 'none') && (
            <span className="meta-chip due">
              {task.dueTime ? formatTime(task.dueTime) : null}
              {task.repeat !== 'none' && <RepeatIcon size={12} />}
            </span>
          )}
          {subtasks.length > 0 && (
            <span className="meta-chip">
              {subtasks.length - openSubs}/{subtasks.length}
            </span>
          )}
          {task.kind !== 'note' && task.notes.trim() && <span className="meta-chip">notes</span>}
          {assignee && (
            <span className={`meta-chip assignee${assignee === 'Me' ? ' me' : ''}`} title={`Assigned to ${assignee}`}>
              @{firstName(assignee)}
            </span>
          )}
          {task.hidden && (
            <span className="meta-chip clip" aria-label="Hidden outside the app" title="Hidden outside the app">
              <EyeOffIcon size={12} />
            </span>
          )}
          {hasAttachments && (
            <span className="meta-chip clip" aria-label="Has attachments" title="Has attachments">
              <PaperclipIcon size={12} />
            </span>
          )}
          {task.tags.map((t) => (
            <span key={t} className="meta-chip tag">
              #{t}
            </span>
          ))}
          {showList && list && (
            <span className="meta-chip list">
              {list.color && <span className="list-dot small" style={{ background: list.color }} />}
              {list.name}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
