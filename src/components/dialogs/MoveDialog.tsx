import { useState } from 'react';
import { moveLists, moveTasks } from '../../db/repo';
import { placeOf, type Folder, type List } from '../../db/types';
import { useUI } from '../../state/ui';
import { Modal } from '../Modal';
import { PlacePicker } from '../PlacePicker';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** "Move to…" for the tasks picked by long press: Location → Folder → List. */
export function MoveTasksDialog({ ids, lists, folders }: { ids: string[]; lists: List[]; folders: Folder[] }) {
  const { closeDialog, clearSelection, showToast } = useUI();
  const [listId, setListId] = useState('');
  const [busy, setBusy] = useState(false);

  const move = async () => {
    if (!listId || busy) return;
    setBusy(true);
    try {
      await moveTasks(ids, listId);
      showToast(`Moved ${plural(ids.length, 'task')} to ${lists.find((l) => l.id === listId)?.name ?? 'the list'}`);
      clearSelection();
      closeDialog();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`Move ${plural(ids.length, 'task')} to…`}
      onClose={closeDialog}
      footer={
        <>
          <button type="button" className="btn" onClick={closeDialog}>
            Cancel
          </button>
          <button type="button" className="btn primary" onClick={move} disabled={!listId || busy}>
            Move
          </button>
        </>
      }
    >
      <PlacePicker lists={lists} folders={folders} value={listId} onChange={setListId} />
    </Modal>
  );
}

/** "Move to…" for lists picked by long press: into a folder of the same place, or out of folders. */
export function MoveListsDialog({ ids, lists, folders }: { ids: string[]; lists: List[]; folders: Folder[] }) {
  const { closeDialog, clearSelection, showToast } = useUI();
  const picked = lists.filter((l) => ids.includes(l.id));
  const places = new Set(picked.map((l) => placeOf(l)));
  const place = picked[0] ? placeOf(picked[0]) : 'local';
  // My lists go into my folders. A list shared with me can also go into a folder shared with me.
  const onlyTheirs = picked.every((l) => !!l.access);
  const options = folders.filter((f) => placeOf(f) === place && (onlyTheirs || !f.access));
  const [folderId, setFolderId] = useState('');
  const [busy, setBusy] = useState(false);
  const mixed = places.size > 1;

  const move = async () => {
    if (busy || mixed) return;
    setBusy(true);
    try {
      await moveLists(ids, folderId || null);
      const where = folderId ? (folders.find((f) => f.id === folderId)?.name ?? 'the folder') : 'the top level';
      showToast(`Moved ${plural(ids.length, 'list')} to ${where}`);
      clearSelection();
      closeDialog();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`Move ${plural(ids.length, 'list')} to…`}
      onClose={closeDialog}
      footer={
        <>
          <button type="button" className="btn" onClick={closeDialog}>
            Cancel
          </button>
          <button type="button" className="btn primary" onClick={move} disabled={busy || mixed}>
            Move
          </button>
        </>
      }
    >
      {mixed ? (
        <p className="muted">These lists are in different places (Local and Cloud). Pick lists from one place at a time to move them into a folder.</p>
      ) : (
        <>
        {onlyTheirs && <p className="muted small">Lists shared with you stay where their owner keeps them on their phone; this only changes where they sit on yours.</p>}
        <label className="field">
          <span className="field-label">Folder</span>
          <select value={folderId} onChange={(e) => setFolderId(e.target.value)}>
            <option value="">No folder (top level)</option>
            {options.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </label>
        </>
      )}
    </Modal>
  );
}

