import { useState } from 'react';
import { FocusAlarm } from '../../lib/focusAlarmPlugin';
import { isNative } from '../../lib/platform';
import {
  chooseCalendars,
  disableCalendars,
  effectiveCalendarIds,
  enableCalendars,
  refreshEvents,
  useCalendarState,
} from '../../state/calendarEvents';
import { useSettings } from '../../state/settings';

/**
 * Show events from the calendars on the phone (Google calendars, subscribed ones such as holidays,
 * and any other account) in the Calendar tab, Today and Next 7 Days. Read-only; never uploaded.
 */
export function CalendarsScreen() {
  const settings = useSettings();
  const state = useCalendarState();
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState(false);

  if (!isNative) {
    return <p className="muted">Events from your phone's calendars can be shown in the Android app. This version doesn't have access to them.</p>;
  }

  const denied = refused || (settings.calendarEnabled && state.permission === 'denied');
  const on = settings.calendarEnabled && !denied;
  const chosen = new Set(effectiveCalendarIds(settings, state.calendars));

  const toggleAll = async (checked: boolean) => {
    setBusy(true);
    try {
      if (checked) setRefused(!(await enableCalendars()));
      else {
        disableCalendars();
        setRefused(false);
      }
    } finally {
      setBusy(false);
    }
  };

  const toggleOne = (id: number, checked: boolean) => {
    const next = new Set(chosen);
    if (checked) next.add(id);
    else next.delete(id);
    chooseCalendars([...next]);
  };

  const accounts = [...new Set(state.calendars.map((c) => c.account))];

  return (
    <>
      <label className="switch-row">
        <span>
          Show events from my calendars
          <span className="muted small"> In the Calendar tab, Today and Next 7 Days</span>
        </span>
        <span className="switch">
          <input type="checkbox" role="switch" checked={on} disabled={busy} onChange={(e) => void toggleAll(e.target.checked)} aria-label="Show events from my calendars" />
          <span className="switch-track" aria-hidden="true" />
        </span>
      </label>

      {denied && (
        <div className="settings-group">
          <p className="auth-error" role="alert">
            Calendar access is off for this app. Allow “Calendar” under Android’s app permissions, then switch this on again.
          </p>
          <div className="btn-row">
            <button type="button" className="btn" onClick={() => void FocusAlarm.openAppSettings()}>
              Open app settings
            </button>
          </div>
        </div>
      )}

      {on && (
        <>
          <div className="settings-group">
            <h3>Calendars to show</h3>
            {state.calendars.length === 0 && <p className="muted small">{state.loading ? 'Looking…' : 'No calendars found on this phone.'}</p>}
            {accounts.map((account) => (
              <div key={account} className="calendar-account">
                <div className="field-label">{account || 'This phone'}</div>
                {state.calendars
                  .filter((c) => c.account === account)
                  .map((c) => (
                    <label key={c.id} className="calendar-choice">
                      <input type="checkbox" checked={chosen.has(c.id)} disabled={!c.sync} onChange={(e) => toggleOne(c.id, e.target.checked)} />
                      <span className="list-dot" style={{ background: c.color }} aria-hidden="true" />
                      <span className="calendar-choice-name">
                        {c.name}
                        {!c.sync && <span className="muted small"> Not synced to this phone</span>}
                        {c.sync && c.primary && <span className="muted small"> Main calendar</span>}
                      </span>
                    </label>
                  ))}
              </div>
            ))}
          </div>

          <div className="btn-row">
            <button type="button" className="btn" onClick={() => void refreshEvents()} disabled={state.loading}>
              {state.loading ? 'Refreshing…' : 'Refresh now'}
            </button>
            {settings.calendarIds !== null && (
              <button type="button" className="btn" onClick={() => chooseCalendars(null)}>
                Use the calendars my phone shows
              </button>
            )}
          </div>
          {state.error && <p className="auth-error">{state.error}</p>}
          <p className="muted small">
            A calendar you subscribe to (holidays, a partner’s or team’s calendar) appears here once it is synced to the phone: in the Google Calendar app, open
            Settings, pick the calendar and turn on Sync.
          </p>
        </>
      )}

      <p className="muted small">Events are only read from your phone and shown here. They are not saved to your account, shared with anyone, or changed.</p>
    </>
  );
}
