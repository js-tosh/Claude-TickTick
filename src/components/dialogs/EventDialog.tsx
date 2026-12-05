import { format, parseISO } from 'date-fns';
import { useState } from 'react';
import { DeviceCalendarNative, eventDayKeys, eventTimeLabel, type DeviceEvent } from '../../lib/deviceCalendar';
import { eventReminderTasks, leadLabel, leadOptions, reminderFor, type EventReminder } from '../../lib/eventReminders';
import { notificationPermission } from '../../lib/notifications';
import { isNative } from '../../lib/platform';
import { reminderFireTime } from '../../lib/taskReminders';
import { calendarOf } from '../../state/calendarEvents';
import { setEventReminder, useEventReminders } from '../../state/eventReminders';
import { useUI } from '../../state/ui';
import { Modal } from '../Modal';

/**
 * One event from the phone's calendar: its details, a reminder you can switch on (the app rings it like a
 * task reminder), and a button to open it in the calendar app.
 */
export function EventDialog({ event, dayKey }: { event: DeviceEvent; dayKey: string }) {
  const { closeDialog, showToast } = useUI();
  const calendar = calendarOf(event.calendarId);
  const reminders = useEventReminders();
  const current = reminderFor(reminders, event);
  // Which of a repeating event the reminder is for; a new one starts as "just this one".
  const [scope, setScope] = useState<'one' | 'all'>(current ? (current.start !== null ? 'one' : 'all') : 'one');
  const [busy, setBusy] = useState(false);
  const days = eventDayKeys(event);
  const dateText =
    days.length > 1
      ? `${format(parseISO(days[0]), 'EEE, MMM d')} – ${format(parseISO(days[days.length - 1]), 'EEE, MMM d')}`
      : format(parseISO(days[0] ?? dayKey), 'EEEE, MMMM d');
  const over = event.end <= Date.now();
  const recurring = !!event.recurring;

  /** Save the choice (null: no reminder). Says so if that moment has already passed. */
  const choose = async (minutes: number | null, forScope: 'one' | 'all' = scope) => {
    setBusy(true);
    try {
      if (minutes === null) {
        if (current) await setEventReminder(event, null, current.start !== null ? 'one' : 'all');
        showToast('Reminder removed');
        return;
      }
      const candidate: EventReminder = {
        key: 'x',
        eventId: event.eventId,
        start: null,
        minutes,
        recurring,
        snapshot: event,
        snoozedUntil: null,
        createdAt: Date.now(),
      };
      const fires = reminderFireTime(eventReminderTasks([candidate], [event])[0]);
      if (!fires || fires.getTime() <= Date.now()) {
        showToast('That time has already passed, so it would not ring. Pick a shorter lead time.');
        return;
      }
      if (isNative && (await notificationPermission(true)) !== 'granted') {
        showToast('Allow notifications for this app to get reminders');
        return;
      }
      // Moving it between "just this one" and "every one" replaces the old one.
      if (current && (current.start !== null) !== (forScope === 'one') && recurring) {
        await setEventReminder(event, null, current.start !== null ? 'one' : 'all');
      }
      await setEventReminder(event, minutes, forScope);
      showToast(`Reminder set: ${leadLabel(minutes, event.allDay).toLowerCase()}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Event"
      onClose={closeDialog}
      footer={
        <>
          <button type="button" className="btn" onClick={closeDialog}>
            Close
          </button>
          <button
            type="button"
            className="btn primary"
            onClick={() =>
              void DeviceCalendarNative.openEvent({ eventId: event.eventId, start: event.start, end: event.end }).catch(() =>
                showToast('No calendar app could open this event'),
              )
            }
          >
            Open in Calendar
          </button>
        </>
      }
    >
      <h3 className="event-dialog-title">{event.title || 'Untitled event'}</h3>
      <p className="event-dialog-when">
        {dateText}
        <br />
        <span className="muted">{eventTimeLabel(event, dayKey)}</span>
      </p>
      {event.location && <p>📍 {event.location}</p>}
      {calendar && (
        <p className="muted small">
          <span className="list-dot small" style={{ background: calendar.color }} /> {calendar.name}
          {calendar.account && calendar.account !== calendar.name ? ` · ${calendar.account}` : ''}
        </p>
      )}

      {isNative && (
        <div className="field event-reminder">
          <label className="field-label" htmlFor="event-reminder">
            Remind me
          </label>
          {over ? (
            <span className="muted small">This event has already ended.</span>
          ) : (
            <>
              <select
                id="event-reminder"
                value={current ? String(current.minutes) : 'none'}
                disabled={busy}
                onChange={(e) => void choose(e.target.value === 'none' ? null : Number(e.target.value))}
              >
                <option value="none">No reminder</option>
                {leadOptions(event.allDay).map((o) => (
                  <option key={o.minutes} value={o.minutes}>
                    {o.label}
                  </option>
                ))}
              </select>
              {recurring && (
                <div className="segmented small" role="radiogroup" aria-label="Which events">
                  {(['one', 'all'] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      role="radio"
                      aria-checked={scope === s}
                      className={scope === s ? 'on' : ''}
                      disabled={busy}
                      onClick={() => {
                        setScope(s);
                        if (current) void choose(current.minutes, s);
                      }}
                    >
                      {s === 'one' ? 'Just this one' : 'Every one'}
                    </button>
                  ))}
                </div>
              )}
              <span className="muted small">
                {current
                  ? recurring
                    ? scope === 'one'
                      ? 'You will be reminded about this one only.'
                      : 'You will be reminded about each one in the coming week.'
                    : 'The app will notify you, even when it is closed.'
                  : 'Your calendar app may remind you too; this one is the app’s own.'}
              </span>
            </>
          )}
        </div>
      )}

      <p className="muted small">Events come from your phone's calendar and are only shown here: they are not saved to your account or shared.</p>
    </Modal>
  );
}
