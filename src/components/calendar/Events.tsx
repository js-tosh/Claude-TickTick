import { addDaysKey, formatDayHeading, todayKey } from '../../lib/dates';
import { eventTimeLabel, type DeviceEvent } from '../../lib/deviceCalendar';
import { reminderFor } from '../../lib/eventReminders';
import { useEventReminders } from '../../state/eventReminders';
import { BellIcon } from '../Icons';
import { useCalendarState, useDeviceEvents } from '../../state/calendarEvents';
import { useUI } from '../../state/ui';
import { useToday } from '../../hooks/useToday';

/** One event from the phone's calendar: a coloured bar, the title, and when / where. Tap for details. */
export function EventRow({ event, dayKey }: { event: DeviceEvent; dayKey: string }) {
  const { openDialog } = useUI();
  const reminded = !!reminderFor(useEventReminders(), event);
  const meta = [eventTimeLabel(event, dayKey), event.location].filter(Boolean).join(' · ');
  return (
    <button type="button" className="event-row" onClick={() => openDialog({ kind: 'event', event, dayKey })} aria-label={`Event: ${event.title || 'Untitled'}, ${meta}${reminded ? ', reminder set' : ''}`}>
      <span className="event-bar" style={{ background: event.color }} aria-hidden="true" />
      <span className="event-main">
        <span className="event-title">{event.title || 'Untitled event'}</span>
        <span className="event-meta">
          {meta}
          {reminded && <BellIcon size={12} className="event-bell" />}
        </span>
      </span>
    </button>
  );
}

export function EventRows({ events, dayKey }: { events: DeviceEvent[]; dayKey: string }) {
  return (
    <>
      {events.map((e) => (
        <EventRow key={`${e.eventId}:${e.start}`} event={e} dayKey={dayKey} />
      ))}
    </>
  );
}

/**
 * "Events" above the tasks of Today (just today) or Next 7 Days (day by day). Shows nothing unless
 * the phone's calendars are switched on and there is something in them.
 */
export function EventsBlock({ days }: { days: 1 | 7 }) {
  const today = useToday();
  const from = today;
  const to = addDaysKey(today, days - 1);
  const byDay = useDeviceEvents(from, to);
  const state = useCalendarState();
  if (!byDay.size) return null;
  const keys = [...byDay.keys()].sort();
  return (
    <section className="events-block" aria-label="Events from your calendars">
      <h3 className="section-title">Events</h3>
      {keys.map((k) => (
        <div key={k}>
          {days > 1 && <div className="events-day">{k === todayKey() ? `Today · ${formatDayHeading(k).split(' · ')[1] ?? ''}` : formatDayHeading(k)}</div>}
          <EventRows events={byDay.get(k) ?? []} dayKey={k} />
        </div>
      ))}
      {state.error && <div className="muted small">{state.error}</div>}
    </section>
  );
}
