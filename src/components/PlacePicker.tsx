import { useState } from 'react';
import { canEditList, LOCATIONS, locationOf, type Folder, type List, type Location } from '../db/types';
import { useAuth } from '../cloud';

interface Props {
  lists: List[];
  folders: Folder[];
  /** The chosen list ('' = none yet). */
  value: string;
  onChange: (listId: string) => void;
  /** One row of small menus without captions (the new-task form's top bar). */
  compact?: boolean;
}

/**
 * Location (Local / Cloud / Shared with me) → Folder → List. Choosing the
 * list is the decision; location and folder only narrow what is offered.
 */
export function PlacePicker({ lists, folders, value, onChange, compact }: Props) {
  const signedIn = useAuth().status === 'signedIn';
  const current = lists.find((l) => l.id === value);
  const [location, setLocation] = useState<Location>(current ? locationOf(current) : 'local');
  const [folderId, setFolderId] = useState<string>(current?.folderId ?? '');

  // Lists shared with view-only rights cannot be added to or moved into.
  const hasEditableShared = lists.some((l) => locationOf(l) === 'shared' && canEditList(l));
  const placeFolders = folders.filter((f) => locationOf(f) === location && (location !== 'shared' || lists.some((l) => l.folderId === f.id && canEditList(l))));
  const placeLists = lists.filter((l) => locationOf(l) === location && (l.folderId ?? '') === folderId && (l.id === value || canEditList(l)));
  const inChoice = placeLists.some((l) => l.id === value);

  return (
    <div className={`place-grid${compact ? ' compact' : ''}`}>
      <label className="place-cell">
        <span className="place-label">Location</span>
        <select
          value={location}
          onChange={(e) => {
            setLocation(e.target.value as Location);
            setFolderId('');
          }}
        >
          {LOCATIONS.map((l) => (
            <option key={l.id} value={l.id} disabled={(l.id === 'shared' && !hasEditableShared) || (l.id === 'cloud' && !signedIn)}>
              {l.label}
              {l.id === 'cloud' && !signedIn ? ' (sign in first)' : ''}
              {l.id === 'shared' && !hasEditableShared ? ' (nothing to edit yet)' : ''}
            </option>
          ))}
        </select>
      </label>
      <label className="place-cell">
        <span className="place-label">Folder</span>
        <select value={folderId} onChange={(e) => setFolderId(e.target.value)}>
          <option value="">No folder</option>
          {placeFolders.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
      </label>
      <label className="place-cell wide">
        <span className="place-label">List</span>
        <select value={inChoice ? value : ''} onChange={(e) => e.target.value && onChange(e.target.value)}>
          {!inChoice && <option value="">{placeLists.length ? 'Choose a list…' : 'No lists here yet'}</option>}
          {placeLists.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
