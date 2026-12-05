import { useEffect } from 'react';
import { deleteLists, deleteTasks, setTasksWontDo } from '../db/repo';
import { useBackHandler } from '../lib/backStack';
import { useUI } from '../state/ui';
import { CloseIcon, MoveIcon, TrashIcon, WontDoIcon } from './Icons';

/** The bar at the bottom while tasks or lists are picked by long press. */
export function SelectionBar() {
  const { selection, clearSelection, openDialog } = useUI();
  useBackHandler(!!selection, clearSelection);
  // Escape ends selecting too (keyboards), unless a dialog is open and handles it first.
  useEffect(() => {
    if (!selection) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) clearSelection();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selection, clearSelection]);
  if (!selection) return null;

  const n = selection.ids.length;
  const noun = selection.kind === 'tasks' ? 'task' : 'list';
  const label = `${n} ${noun}${n === 1 ? '' : 's'} selected`;

  const confirmDelete = () =>
    openDialog({
      kind: 'confirm',
      title: `Delete ${n} ${noun}${n === 1 ? '' : 's'}?`,
      message:
        selection.kind === 'tasks'
          ? 'Their subtasks are deleted too. This cannot be undone.'
          : `The ${n === 1 ? 'list' : 'lists'} and every task in ${n === 1 ? 'it' : 'them'} will be deleted. This cannot be undone.`,
      confirmLabel: 'Delete',
      danger: true,
      onConfirm: async () => {
        if (selection.kind === 'tasks') await deleteTasks(selection.ids);
        else await deleteLists(selection.ids);
        clearSelection();
      },
    });

  return (
    <div className="selection-bar" role="toolbar" aria-label={label}>
      <button type="button" className="icon-btn" onClick={clearSelection} aria-label="Cancel selection">
        <CloseIcon />
      </button>
      {/* The number only: the full wording is on the bar for screen readers, and there is no room for it beside three buttons. */}
      <span className="selection-count" aria-hidden="true">
        {n}
      </span>
      <button type="button" className="btn" onClick={() => openDialog({ kind: selection.kind === 'tasks' ? 'moveTasks' : 'moveLists', ids: selection.ids })}>
        <MoveIcon size={16} /> Move
      </button>
      {selection.kind === 'tasks' && (
        <button
          type="button"
          className="btn"
          onClick={async () => {
            await setTasksWontDo(selection.ids);
            clearSelection();
          }}
        >
          <WontDoIcon size={16} /> Won't do
        </button>
      )}
      <button type="button" className="btn danger" onClick={confirmDelete}>
        <TrashIcon size={16} /> Delete
      </button>
    </div>
  );
}
