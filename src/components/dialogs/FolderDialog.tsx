import { useState } from 'react';
import { createFolder, setExcludeFromAll, setFolderLocation, updateFolder } from '../../db/repo';
import { ExcludeFromAllField } from '../PrivacyFields';
import { locationOf, type Folder, type Location } from '../../db/types';
import { useUI } from '../../state/ui';
import { LocationField } from '../LocationField';
import { Modal } from '../Modal';

export function FolderDialog({ folder, location: newLocation = 'local' }: { folder?: Folder; location?: Location }) {
  const { closeDialog } = useUI();
  const original = folder ? locationOf(folder) : newLocation;
  const [location, setLocation] = useState<Location>(original);
  const [name, setName] = useState(folder?.name ?? '');
  const [exclude, setExclude] = useState(!!folder?.excludeFromAll);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      if (folder) {
        await updateFolder(folder.id, { name: name.trim() });
        if (location !== original) await setFolderLocation(folder.id, location);
        await setExcludeFromAll('folder', folder.id, exclude);
      } else {
        const created = await createFolder(name, location);
        if (exclude) await setExcludeFromAll('folder', created.id, true);
      }
      closeDialog();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={folder ? 'Edit folder' : 'New folder'}
      onClose={closeDialog}
      footer={
        <>
          <button type="button" className="btn" onClick={closeDialog}>
            Cancel
          </button>
          <button type="button" className="btn primary" onClick={save} disabled={!name.trim() || busy}>
            {folder ? 'Save' : 'Create'}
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
          <span className="field-label">Folder name</span>
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} autoFocus placeholder="e.g. Work" />
        </label>
        <LocationField what="folder" value={location} original={folder ? original : undefined} onChange={setLocation} />
        <ExcludeFromAllField what="folder" checked={exclude} onChange={setExclude} />
      </form>
    </Modal>
  );
}
