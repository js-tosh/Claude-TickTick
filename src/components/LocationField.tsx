import { useAuth } from '../cloud';
import type { Location } from '../db/types';

interface Props {
  value: Location;
  /** Where it is now, for the explanation when it is about to change. */
  original?: Location;
  onChange: (l: Location) => void;
  what: 'list' | 'folder';
}

/** Local (this phone only) or Cloud (in the account, on every device). */
export function LocationField({ value, original, onChange, what }: Props) {
  const signedIn = useAuth().status === 'signedIn';
  const moving = original !== undefined && original !== value;
  return (
    <div className="field">
      <label className="field-label" htmlFor="location-field">
        Location
      </label>
      <select id="location-field" value={value} onChange={(e) => onChange(e.target.value as Location)}>
        <option value="local">Local (this phone only)</option>
        <option value="cloud" disabled={!signedIn && value !== 'cloud'}>
          Cloud{!signedIn && value !== 'cloud' ? ' (sign in first)' : ' (your account, every device)'}
        </option>
      </select>
      {moving && value === 'cloud' && <span className="muted small">The {what} and everything in it will be uploaded to your account.</span>}
      {moving && value === 'local' && (
        <span className="muted small">The {what} will be removed from your cloud account and from your other devices. It stays on this phone.</span>
      )}
    </div>
  );
}
