import { useState } from 'react';
import { createList, setExcludeFromAll, setListLocation, updateList } from '../../db/repo';
import { ExcludeFromAllField } from '../PrivacyFields';
import { LIST_COLORS, locationOf, type Folder, type List, type Location } from '../../db/types';
import { useUI } from '../../state/ui';
import { LocationField } from '../LocationField';
import { Modal } from '../Modal';

interface Props {
  list?: List;
  folders: Folder[];
  defaultFolderId?: string | null;
  /** Where a new list goes (an existing list keeps its own). */
  location?: Location;
}

export function ListDialog({ list, folders: allFolders, defaultFolderId, location: newLocation = 'local' }: Props) {
  const original = list ? locationOf(list) : newLocation;
  const [location, setLocation] = useState<Location>(original);
  // Only folders in the same place: a local list can't sit in a cloud folder.
  const folders = allFolders.filter((f) => locationOf(f) === location);
  const { closeDialog, setView } = useUI();
  const [name, setName] = useState(list?.name ?? '');
  const [folderId, setFolderId] = useState<string>(list?.folderId ?? defaultFolderId ?? '');
  const [color, setColor] = useState<string | null>(list?.color ?? null);
  const [exclude, setExclude] = useState(!!list?.excludeFromAll);
  const excludedFolder = folders.find((f) => f.id === folderId && f.excludeFromAll);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      if (list) {
        await updateList(list.id, { name: name.trim(), folderId: folderId || null, color });
        if (location !== original) await setListLocation(list.id, location, folderId || null);
        await setExcludeFromAll('list', list.id, exclude);
      } else {
        const created = await createList(name, folderId || null, color, location);
        if (exclude) await setExcludeFromAll('list', created.id, true);
        setView({ kind: 'list', listId: created.id });
      }
      closeDialog();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={list ? 'Edit list' : 'New list'}
      onClose={closeDialog}
      footer={
        <>
          <button type="button" className="btn" onClick={closeDialog}>
            Cancel
          </button>
          <button type="button" className="btn primary" onClick={save} disabled={!name.trim() || busy}>
            {list ? 'Save' : 'Create'}
          </button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <label className="field">
          <span className="field-label">List name</span>
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} autoFocus placeholder="e.g. Groceries" />
        </label>
        {!list?.isInbox && (
          <LocationField
            what="list"
            value={location}
            original={list ? original : undefined}
            onChange={(l) => {
              setLocation(l);
              // The chosen folder only stays if it lives in the new place.
              if (!allFolders.some((f) => f.id === folderId && locationOf(f) === l)) setFolderId('');
            }}
          />
        )}
        <label className="field">
          <span className="field-label">Folder</span>
          <select value={folderId} onChange={(e) => setFolderId(e.target.value)}>
            <option value="">None (top level)</option>
            {folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </label>
        <ExcludeFromAllField what="list" checked={exclude} onChange={setExclude} byFolder={excludedFolder?.name} />
        <div className="field">
          <span className="field-label">Color</span>
          <div className="color-row" role="radiogroup" aria-label="List color">
            <button
              type="button"
              role="radio"
              aria-checked={color === null}
              className={`color-swatch none${color === null ? ' on' : ''}`}
              onClick={() => setColor(null)}
              title="No color"
            />
            {LIST_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={color === c}
                className={`color-swatch${color === c ? ' on' : ''}`}
                style={{ background: c }}
                onClick={() => setColor(c)}
                title={c}
              />
            ))}
          </div>
        </div>
      </form>
    </Modal>
  );
}
