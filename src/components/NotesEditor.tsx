import { useEffect, useRef } from 'react';
import { useDraft } from '../hooks/useDraft';
import { updateTask } from '../db/repo';
import { isNote, type Task } from '../db/types';

/** A task's notes, or a note's text: grows with what is typed and saves itself. */
export function NotesEditor({ task, placeholder = 'Add notes…', minHeight = 72 }: { task: Task; placeholder?: string; minHeight?: number }) {
  const { value, setValue, flush } = useDraft(task.notes, (v) => void updateTask(task.id, { notes: v }), 600, { follow: true });
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(el.scrollHeight, minHeight)}px`;
  }, [value, minHeight]);
  return (
    <textarea
      ref={ref}
      className="notes"
      value={value}
      placeholder={placeholder}
      onChange={(e) => setValue(e.target.value)}
      onBlur={flush}
      aria-label={isNote(task) ? 'Note text' : 'Notes'}
    />
  );
}
