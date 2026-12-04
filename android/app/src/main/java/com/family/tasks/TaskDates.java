package com.family.tasks;

import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.Locale;

/**
 * Dates the way the app writes them: a day is 'YYYY-MM-DD', a time 'HH:mm',
 * both in the phone's local time. Used by the widget's quick-add popup, and to
 * word a task that was just added from a widget the way the app would
 * (see formatDueLabel and formatDayHeading in src/lib/dates.ts).
 */
final class TaskDates {

    /** The time an all-day task's reminder rings (ALL_DAY_REMINDER_TIME in src/db/types.ts). */
    static final String ALL_DAY_REMINDER_TIME = "09:00";

    private TaskDates() {}

    static String key(Calendar c) {
        return String.format(Locale.US, "%04d-%02d-%02d", c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH));
    }

    /** Local midnight of a day key, or null if it isn't one. */
    static Calendar parse(String key) {
        try {
            String[] p = key.split("-");
            Calendar c = Calendar.getInstance();
            c.clear();
            c.set(Integer.parseInt(p[0]), Integer.parseInt(p[1]) - 1, Integer.parseInt(p[2]), 0, 0, 0);
            return c;
        } catch (Exception e) {
            return null;
        }
    }

    static Calendar startOfDay(Calendar c) {
        Calendar d = (Calendar) c.clone();
        d.set(Calendar.HOUR_OF_DAY, 0);
        d.set(Calendar.MINUTE, 0);
        d.set(Calendar.SECOND, 0);
        d.set(Calendar.MILLISECOND, 0);
        return d;
    }

    static String addDays(String key, int days) {
        Calendar c = parse(key);
        if (c == null) return key;
        c.add(Calendar.DAY_OF_MONTH, days);
        return key(c);
    }

    /** Whole days from `now`'s day to the day `key` (negative: in the past). */
    static int daysFrom(Calendar now, String key) {
        Calendar d = parse(key);
        if (d == null) return 0;
        // Rounded, so a daylight-saving change (a 23 or 25 hour day) cannot shift the count.
        return (int) Math.round((d.getTimeInMillis() - startOfDay(now).getTimeInMillis()) / 86_400_000.0);
    }

    /** The next Monday after today (a week from now if today is Monday). */
    static String nextMonday(Calendar now) {
        int until = (Calendar.MONDAY - now.get(Calendar.DAY_OF_WEEK) + 7) % 7;
        return addDays(key(now), until == 0 ? 7 : until);
    }

    private static String fmt(String pattern, Calendar c) {
        return new SimpleDateFormat(pattern, Locale.ENGLISH).format(new Date(c.getTimeInMillis()));
    }

    /** '3:30 PM' (12-hour) or '15:30'. */
    static String timeLabel(String hhmm, boolean is24) {
        try {
            String[] p = hhmm.split(":");
            Calendar c = Calendar.getInstance();
            c.set(2000, Calendar.JANUARY, 1, Integer.parseInt(p[0]), Integer.parseInt(p[1]), 0);
            return fmt(is24 ? "HH:mm" : "h:mm a", c);
        } catch (Exception e) {
            return hhmm;
        }
    }

    /** 'Today', 'Tomorrow', 'Friday', 'Mon, Sep 21' ... plus the time. */
    static String label(String dueDate, String dueTime, Calendar now, boolean is24) {
        Calendar d = parse(dueDate);
        if (d == null) return "";
        int diff = daysFrom(now, dueDate);
        String label;
        if (diff == 0) label = "Today";
        else if (diff == 1) label = "Tomorrow";
        else if (diff == -1) label = "Yesterday";
        else if (diff > 1 && diff < 7) label = fmt("EEEE", d);
        else if (d.get(Calendar.YEAR) == now.get(Calendar.YEAR)) label = fmt("EEE, MMM d", d);
        else label = fmt("MMM d, yyyy", d);
        if (dueTime != null && !dueTime.isEmpty()) label += " " + timeLabel(dueTime, is24);
        return label;
    }

    /** 'Today · Wednesday, Dec 2', 'Tomorrow · ...', or just 'Friday, Dec 4'. */
    static String heading(String dueDate, Calendar now) {
        Calendar d = parse(dueDate);
        if (d == null) return dueDate;
        String base = fmt("EEEE, MMM d", d);
        int diff = daysFrom(now, dueDate);
        if (diff == 0) return "Today · " + base;
        if (diff == 1) return "Tomorrow · " + base;
        return base;
    }

    /**
     * When a reminder set `minutesBefore` the due time rings, in ms, or -1 for no
     * date. A task with no time is due at its reminder time (09:00 if none).
     */
    static long reminderAt(String dueDate, String dueTime, String reminderTime, int minutesBefore) {
        Calendar d = parse(dueDate);
        if (d == null) return -1;
        String at = dueTime != null && !dueTime.isEmpty() ? dueTime : reminderTime != null && !reminderTime.isEmpty() ? reminderTime : ALL_DAY_REMINDER_TIME;
        try {
            String[] p = at.split(":");
            d.set(Calendar.HOUR_OF_DAY, Integer.parseInt(p[0]));
            d.set(Calendar.MINUTE, Integer.parseInt(p[1]));
        } catch (Exception e) {
            return -1;
        }
        return d.getTimeInMillis() - minutesBefore * 60_000L;
    }
}
