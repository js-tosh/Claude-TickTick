/**
 * Edits made on this phone (not ones that arrived from the cloud), so the task editor
 * knows what was changed while it was open, for "Save your changes?".
 */
export interface TaskEdit {
  taskId: string;
  /** The task's own fields that were changed. */
  keys?: string[];
  /** Its subtasks or attachments were changed. */
  part?: 'subtasks' | 'attachments';
  /** Subtasks or attachments added here (by id). */
  added?: string[];
}

type Listener = (e: TaskEdit) => void;
const listeners = new Set<Listener>();

export function onTaskEdit(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function emitTaskEdit(e: TaskEdit): void {
  for (const fn of listeners) fn(e);
}
