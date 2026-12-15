import { useState } from 'react';
import { canEditList, PLACES, placeOf, shownFolderId, type Folder, type List, type Place } from '../db/types';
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
 * Location (Local / Cloud) → Folder → List. Choosing the list is the decision;
 * location and folder only narrow what is offered. Cloud has my lists and the
 * ones shared with me (those I may only look at are left out).
 */
export function PlacePicker({ lists, folders, value, onChange, compact }: Props) {
  const signedIn = useAuth().status === 'signedIn';
  const current = lists.find((l) => l.id === value);
  const [place, setPlace] = useState<Place>(current ? placeOf(current) : 'local');
  const placeFolders = folders.filter((f) => placeOf(f) === place);
  const folderIds = new Set(placeFolders.map((f) => f.id));
  const [folderId, setFolderId] = useState<string>((current && shownFolderId(current, folderIds)) ?? '');

  const offered = (l: List) => placeOf(l) === place && (l.id === value || canEditList(l));
  const placeLists = lists.filter((l) => offered(l) && (shownFolderId(l, folderIds) ?? '') === folderId);
  // Folders with something to add to (a shared folder may hold only lists I can look at).
  const usefulFolders = placeFolders.filter((f) => lists.some((l) => offered(l) && l.folderId === f.id) || !f.access);
  const inChoice = placeLists.some((l) => l.id === value);

  return (
    <div className={`place-grid${compact ? ' compact' : ''}`}>
      <label className="place-cell">
        <span className="place-label">Location</span>
        <select
          value={place}
          onChange={(e) => {
            setPlace(e.target.value as Place);
            setFolderId('');
          }}
        >
          {PLACES.map((p) => (
            <option key={p.id} value={p.id} disabled={p.id === 'cloud' && !signedIn && !lists.some((l) => placeOf(l) === 'cloud')}>
              {p.label}
              {p.id === 'cloud' && !signedIn ? ' (sign in first)' : ''}
            </option>
          ))}
        </select>
      </label>
      <label className="place-cell">
        <span className="place-label">Folder</span>
        <select value={folderId} onChange={(e) => setFolderId(e.target.value)}>
          <option value="">No folder</option>
          {usefulFolders.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
              {f.access ? ' (shared with me)' : ''}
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
              {l.access ? ` (${l.ownerName ?? 'shared'})` : ''}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
