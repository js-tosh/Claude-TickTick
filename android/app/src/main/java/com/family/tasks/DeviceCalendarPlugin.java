package com.family.tasks;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.provider.CalendarContract;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Read-only view of the phone's own calendars (the ones Android syncs: Google calendars,
 * subscribed ones such as holidays, and any other account). Nothing is copied anywhere:
 * the app asks for events when it wants to show them.
 *
 * Android expands repeating events itself, so an "instance" here is one occurrence.
 * Permission is Android's READ_CALENDAR; checkPermissions() and requestPermissions() come
 * from Capacitor (alias "calendar").
 */
@CapacitorPlugin(name = "DeviceCalendar", permissions = { @Permission(strings = { Manifest.permission.READ_CALENDAR }, alias = "calendar") })
public class DeviceCalendarPlugin extends Plugin {

    /** More than this in one request is a mistake (a window of years), not a calendar. */
    private static final int MAX_EVENTS = 3000;
    /** CalendarContract.EventsColumns: an event the owner cancelled, and Attendees: invitation declined. */
    private static final int EVENT_STATUS_CANCELED = 2;
    private static final int ATTENDEE_DECLINED = 2;

    private boolean granted() {
        return getContext().checkSelfPermission(Manifest.permission.READ_CALENDAR) == PackageManager.PERMISSION_GRANTED;
    }

    private static boolean isEmpty(String s) {
        return s == null || s.isEmpty();
    }

    private static String hex(int color) {
        return String.format("#%06X", 0xFFFFFF & color);
    }

    /** Every calendar on the phone: id, name, account, colour, whether it is shown / synced. */
    @PluginMethod
    public void listCalendars(PluginCall call) {
        if (!granted()) {
            call.reject("permission");
            return;
        }
        Cursor c = null;
        try {
            String[] projection = {
                CalendarContract.Calendars._ID,
                CalendarContract.Calendars.CALENDAR_DISPLAY_NAME,
                CalendarContract.Calendars.ACCOUNT_NAME,
                CalendarContract.Calendars.ACCOUNT_TYPE,
                CalendarContract.Calendars.CALENDAR_COLOR,
                CalendarContract.Calendars.VISIBLE,
                CalendarContract.Calendars.SYNC_EVENTS,
                CalendarContract.Calendars.IS_PRIMARY,
                CalendarContract.Calendars.CALENDAR_ACCESS_LEVEL,
            };
            c = getContext().getContentResolver().query(
                CalendarContract.Calendars.CONTENT_URI,
                projection,
                null,
                null,
                CalendarContract.Calendars.ACCOUNT_NAME + " ASC, " + CalendarContract.Calendars.CALENDAR_DISPLAY_NAME + " ASC");
            JSArray out = new JSArray();
            while (c != null && c.moveToNext()) {
                // Calendars the phone cannot even read events from (access level "none") are no use here.
                if (c.getInt(8) <= CalendarContract.Calendars.CAL_ACCESS_NONE) continue;
                JSObject o = new JSObject();
                o.put("id", c.getLong(0));
                o.put("name", c.getString(1) == null ? "" : c.getString(1));
                o.put("account", c.getString(2) == null ? "" : c.getString(2));
                o.put("accountType", c.getString(3) == null ? "" : c.getString(3));
                o.put("color", hex(c.getInt(4)));
                o.put("visible", c.getInt(5) != 0);
                o.put("sync", c.getInt(6) != 0);
                o.put("primary", c.getInt(7) != 0);
                out.put(o);
            }
            JSObject result = new JSObject();
            result.put("calendars", out);
            call.resolve(result);
        } catch (Exception e) {
            call.reject("Could not read the calendars: " + e.getMessage());
        } finally {
            if (c != null) c.close();
        }
    }

    /**
     * The occurrences between `start` and `end` (ms), optionally only for the calendars `calendarIds`.
     * All-day events are reported as Android stores them, in UTC (the app reads them as dates).
     */
    @PluginMethod
    public void getEvents(PluginCall call) {
        if (!granted()) {
            call.reject("permission");
            return;
        }
        Long start = call.getLong("start");
        Long end = call.getLong("end");
        if (start == null || end == null || end <= start) {
            call.reject("start and end are needed");
            return;
        }
        StringBuilder only = new StringBuilder();
        JSArray ids = call.getArray("calendarIds");
        try {
            if (ids != null) {
                if (ids.length() == 0) {
                    JSObject empty = new JSObject();
                    empty.put("events", new JSArray());
                    call.resolve(empty);
                    return;
                }
                for (int i = 0; i < ids.length(); i++) {
                    // Numbers only, so nothing can be smuggled into the query.
                    only.append(i == 0 ? "" : ",").append(ids.getLong(i));
                }
            }
        } catch (Exception e) {
            call.reject("calendarIds must be numbers");
            return;
        }

        Cursor c = null;
        try {
            Uri.Builder b = CalendarContract.Instances.CONTENT_URI.buildUpon();
            ContentUris.appendId(b, start);
            ContentUris.appendId(b, end);
            String[] projection = {
                CalendarContract.Instances.EVENT_ID,
                CalendarContract.Instances.TITLE,
                CalendarContract.Instances.BEGIN,
                CalendarContract.Instances.END,
                CalendarContract.Instances.ALL_DAY,
                CalendarContract.Instances.EVENT_LOCATION,
                CalendarContract.Instances.CALENDAR_ID,
                CalendarContract.Instances.DISPLAY_COLOR,
                CalendarContract.Instances.SELF_ATTENDEE_STATUS,
                CalendarContract.Instances.STATUS,
                CalendarContract.Instances.RRULE,
                CalendarContract.Instances.RDATE,
            };
            String selection = only.length() == 0 ? null : CalendarContract.Instances.CALENDAR_ID + " IN (" + only + ")";
            ContentResolver cr = getContext().getContentResolver();
            c = cr.query(b.build(), projection, selection, null, CalendarContract.Instances.BEGIN + " ASC");
            JSArray out = new JSArray();
            while (c != null && c.moveToNext() && out.length() < MAX_EVENTS) {
                if (c.getInt(8) == ATTENDEE_DECLINED) continue; // an invitation I said no to
                if (c.getInt(9) == EVENT_STATUS_CANCELED) continue;
                JSObject o = new JSObject();
                o.put("eventId", c.getLong(0));
                o.put("title", c.getString(1) == null ? "" : c.getString(1));
                o.put("start", c.getLong(2));
                o.put("end", c.getLong(3));
                o.put("allDay", c.getInt(4) != 0);
                o.put("location", c.getString(5) == null ? "" : c.getString(5));
                o.put("calendarId", c.getLong(6));
                o.put("color", hex(c.getInt(7)));
                // One of a series (a repeating event), so a reminder can be for "this one" or "every one".
                o.put("recurring", !isEmpty(c.getString(10)) || !isEmpty(c.getString(11)));
                out.put(o);
            }
            JSObject result = new JSObject();
            result.put("events", out);
            call.resolve(result);
        } catch (Exception e) {
            call.reject("Could not read the events: " + e.getMessage());
        } finally {
            if (c != null) c.close();
        }
    }

    /** Open one event in the phone's calendar app. */
    @PluginMethod
    public void openEvent(PluginCall call) {
        Long eventId = call.getLong("eventId");
        if (eventId == null) {
            call.reject("eventId is needed");
            return;
        }
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, ContentUris.withAppendedId(CalendarContract.Events.CONTENT_URI, eventId));
            Long start = call.getLong("start");
            Long end = call.getLong("end");
            if (start != null) i.putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, (long) start);
            if (end != null) i.putExtra(CalendarContract.EXTRA_EVENT_END_TIME, (long) end);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("No calendar app could open it");
        }
    }
}
