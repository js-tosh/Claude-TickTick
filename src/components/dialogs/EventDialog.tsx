import { format, parseISO } from 'date-fns';
import { DeviceCalendarNative, eventDayKeys, eventTimeLabel, type DeviceEvent } from '../../lib/deviceCalendar';
import { calendarOf } from '../../state/calendarEvents';
import { useUI } from '../../state/ui';
import { Modal } from '../Modal';

/** The details of one event from the phone's calendar, with a button to open it in the calendar app. */
export function EventDialog({ event, dayKey }: { event: DeviceEvent; dayKey: string }) {
  const { closeDialog, showToast } = useUI();
  const calendar = calendarOf(event.calendarId);
  const days = eventDayKeys(event);
  const dateText =
    days.length > 1
      ? `${format(parseISO(days[0]), 'EEE, MMM d')} – ${format(parseISO(days[days.length - 1]), 'EEE, MMM d')}`
      : format(parseISO(days[0] ?? dayKey), 'EEEE, MMMM d');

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
      <p className="muted small">Events come from your phone's calendar and are only shown here: they are not saved to your account or shared.</p>
    </Modal>
  );
}
