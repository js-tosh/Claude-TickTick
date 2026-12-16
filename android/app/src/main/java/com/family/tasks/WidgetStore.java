package com.family.tasks;

import android.content.Context;
import android.content.SharedPreferences;
import java.util.Calendar;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * What the home-screen widgets show. The app pushes a snapshot of its data
 * (tasks per view, habits, the palette) whenever it changes; the widgets read
 * it here, so they work with the app closed. A widget button that completes a
 * task or checks in a habit also edits this snapshot at once, so the widget
 * updates before the app has caught up.
 */
final class WidgetStore {

    private static final String PREFS = "widgets";
    private static final String DATA = "data";
    private static final String CONFIG = "config";

    private WidgetStore() {}

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static void save(Context c, String json) {
        prefs(c).edit().putString(DATA, json).apply();
    }

    /** The latest snapshot; an empty object until the app has run once. */
    static JSONObject data(Context c) {
        try {
            String raw = prefs(c).getString(DATA, null);
            return raw == null ? new JSONObject() : new JSONObject(raw);
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    // ---- Which view a configurable widget shows --------------------------------

    static JSONObject config(Context c, int widgetId) {
        try {
            JSONObject all = new JSONObject(prefs(c).getString(CONFIG, "{}"));
            JSONObject mine = all.optJSONObject(String.valueOf(widgetId));
            return mine == null ? new JSONObject() : mine;
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    static void saveConfig(Context c, int widgetId, String key, String title) {
        try {
            JSONObject all = new JSONObject(prefs(c).getString(CONFIG, "{}"));
            all.put(String.valueOf(widgetId), new JSONObject().put("key", key).put("title", title));
            prefs(c).edit().putString(CONFIG, all.toString()).apply();
        } catch (Exception ignored) {}
    }

    static void deleteConfig(Context c, int widgetId) {
        prefs(c).edit().remove("offset:" + widgetId).apply();
        try {
            JSONObject all = new JSONObject(prefs(c).getString(CONFIG, "{}"));
            all.remove(String.valueOf(widgetId));
            prefs(c).edit().putString(CONFIG, all.toString()).apply();
        } catch (Exception ignored) {}
    }

    // ---- Which month / week / days a calendar widget is showing (‹ ›) ------------------

    static int offset(Context c, int widgetId) {
        return prefs(c).getInt("offset:" + widgetId, 0);
    }

    static void setOffset(Context c, int widgetId, int offset) {
        prefs(c).edit().putInt("offset:" + widgetId, offset).apply();
    }

    // ---- Quick local edits, until the app has caught up ---------------------------

    /** A task was completed from a widget: take it out of every view. */
    static void removeTask(Context c, String taskId) {
        try {
            JSONObject d = data(c);
            JSONObject views = d.optJSONObject("views");
            if (views != null) {
                JSONArray names = views.names();
                for (int i = 0; names != null && i < names.length(); i++) {
                    String key = names.getString(i);
                    views.put(key, without(views.optJSONArray(key), taskId));
                }
            }
            JSONArray week = d.optJSONArray("week");
            if (week != null) {
                JSONArray kept = new JSONArray();
                for (int i = 0; i < week.length(); i++) {
                    JSONObject g = week.getJSONObject(i);
                    g.put("tasks", without(g.optJSONArray("tasks"), taskId));
                    if (g.getJSONArray("tasks").length() > 0) kept.put(g);
                }
                d.put("week", kept);
            }
            save(c, d.toString());
        } catch (Exception ignored) {}
    }

    private static JSONArray without(JSONArray tasks, String taskId) throws Exception {
        JSONArray out = new JSONArray();
        if (tasks == null) return out;
        for (int i = 0; i < tasks.length(); i++) {
            JSONObject t = tasks.getJSONObject(i);
            if (!taskId.equals(t.optString("id"))) out.put(t);
        }
        return out;
    }

    // ---- A task added from a widget -------------------------------------------------------

    private static String str(JSONObject o, String key) {
        return o.isNull(key) ? "" : o.optString(key, "");
    }

    /**
     * A task was typed into a widget's quick-add window: put it in the views it
     * belongs to (its list, its folder, Inbox, Today, the next 7 days, All, and its
     * priority quadrant), under the right day heading, so it shows before the app
     * has run. The app's own snapshot replaces this once it has added the task.
     */
    static void addTask(Context c, JSONObject task) {
        try {
            JSONObject d = data(c);
            JSONObject views = d.optJSONObject("views");
            if (views == null) return;
            Calendar now = Calendar.getInstance();
            String today = TaskDates.key(now);
            String due = str(task, "dueDate");
            String time = str(task, "dueTime");
            String listId = str(task, "listId");
            int priority = task.optInt("priority", 0);
            JSONObject row = new JSONObject()
                .put("id", task.getString("id"))
                .put("t", task.getString("title"))
                .put("m", due.isEmpty() ? "" : TaskDates.label(due, time, now, false))
                .put("p", priority)
                .put("n", 0);

            java.util.List<String> keys = new java.util.ArrayList<String>();
            keys.add("all");
            keys.add("list:" + listId);
            JSONArray lists = d.optJSONArray("lists");
            String listName = "";
            for (int i = 0; lists != null && i < lists.length(); i++) {
                JSONObject l = lists.getJSONObject(i);
                if (!listId.equals(l.optString("id"))) continue;
                listName = l.optString("name");
                if (l.optBoolean("isInbox")) keys.add("inbox");
                String folder = str(l, "folderId");
                if (!folder.isEmpty() && !"null".equals(folder)) keys.add("folder:" + folder);
            }
            // "Tasks by list": first in its list (where the app puts new tasks), under that list's heading.
            for (String key : keys) {
                JSONArray tree = views.optJSONArray("tree:" + key);
                if (tree == null) continue;
                boolean plain = key.startsWith("list:") || "inbox".equals(key);
                views.put("tree:" + key, insertUnderList(tree, row, listId, listName, plain));
            }
            if (!due.isEmpty() && due.compareTo(today) <= 0) {
                JSONArray tree = views.optJSONArray("tree:today");
                if (tree != null) views.put("tree:today", insertUnderList(tree, row, listId, listName, false));
            }
            if (!due.isEmpty() && due.compareTo(TaskDates.addDays(today, 6)) <= 0) {
                JSONArray tree = views.optJSONArray("tree:week");
                if (tree != null) views.put("tree:week", insertUnderList(tree, row, listId, listName, false));
            }
            if (!due.isEmpty() && due.compareTo(today) <= 0) keys.add("today");
            if (!due.isEmpty() && due.compareTo(TaskDates.addDays(today, 6)) <= 0) keys.add("week");
            for (String key : keys) {
                JSONArray rows = views.optJSONArray(key);
                if (rows != null) views.put(key, insertGrouped(rows, row, due, today, now));
            }

            // The matrix quadrant: new tasks go first.
            String quad = "prio:" + priority;
            JSONArray q = views.optJSONArray(quad);
            JSONArray withNew = new JSONArray().put(row);
            for (int i = 0; q != null && i < q.length(); i++) withNew.put(q.get(i));
            views.put(quad, withNew);

            // The calendar and timeline widgets.
            JSONArray dated = d.optJSONArray("dated");
            if (dated != null && !due.isEmpty() && due.compareTo(TaskDates.addDays(today, -40)) >= 0 && due.compareTo(TaskDates.addDays(today, 140)) <= 0) {
                dated.put(new JSONObject().put("id", task.getString("id")).put("t", task.getString("title")).put("d", due).put("tm", time).put("p", priority).put("c", ""));
            }
            save(c, d.toString());
        } catch (Exception ignored) {}
    }

    /**
     * Put `row` first under its list's heading in a "Tasks by list" view (adding the heading at
     * the end if the list had no open tasks); `plain` views (one list) have no headings.
     */
    private static JSONArray insertUnderList(JSONArray rows, JSONObject row, String listId, String listName, boolean plain) throws Exception {
        JSONArray out = new JSONArray();
        if (plain) {
            out.put(row);
            for (int i = 0; i < rows.length(); i++) out.put(rows.get(i));
            return out;
        }
        boolean placed = false;
        for (int i = 0; i < rows.length(); i++) {
            JSONObject r = rows.getJSONObject(i);
            out.put(r);
            if (!placed && r.has("h") && ("list:" + listId).equals(r.optString("k"))) {
                out.put(row);
                placed = true;
            }
        }
        if (!placed) {
            out.put(new JSONObject().put("h", listName.isEmpty() ? "New" : listName).put("k", "list:" + listId));
            out.put(row);
        }
        return out;
    }

    /** A heading's day key: 'overdue', 'none' or 'YYYY-MM-DD'; falls back to its text for snapshots from before headings had one. */
    private static String headingKey(JSONObject h) {
        String k = h.optString("k", "");
        if (!k.isEmpty()) return k;
        String text = h.optString("h");
        return "Overdue".equals(text) ? "overdue" : "No date".equals(text) ? "none" : "";
    }

    /** Sort order of day keys: overdue, then the days, then no date. */
    private static String order(String key) {
        return "overdue".equals(key) ? "0" : "none".equals(key) ? "~" : key;
    }

    /** Put `row` under its day's heading (adding the heading in order if there isn't one yet). */
    private static JSONArray insertGrouped(JSONArray rows, JSONObject row, String due, String today, Calendar now) throws Exception {
        String key = due.isEmpty() ? "none" : due.compareTo(today) < 0 ? "overdue" : due;
        String text = "none".equals(key) ? "No date" : "overdue".equals(key) ? "Overdue" : TaskDates.heading(key, now);
        int n = rows.length();
        int groupStart = -1;   // first row after the matching heading
        int groupEnd = n;      // first row after the group
        int before = n;        // where a new heading goes: before the first group that sorts later
        int none = -1;         // the "No date" heading, if any
        boolean inGroup = false;
        for (int i = 0; i < n; i++) {
            JSONObject r = rows.getJSONObject(i);
            if (!r.has("h")) continue;
            String hk = headingKey(r);
            if (inGroup) {
                groupEnd = i;
                inGroup = false;
            }
            if (hk.equals(key) || text.equals(r.optString("h"))) {
                groupStart = i + 1;
                inGroup = true;
            } else if (groupStart < 0 && before == n && !hk.isEmpty() && order(hk).compareTo(order(key)) > 0) {
                before = i;
            }
            if ("none".equals(hk)) none = i;
        }
        JSONArray out = new JSONArray();
        if (groupStart >= 0) {
            // A new task goes first among the undated ones (as in the app), and last under a day.
            int at = "none".equals(key) ? groupStart : groupEnd;
            for (int i = 0; i < n; i++) {
                if (i == at) out.put(row);
                out.put(rows.get(i));
            }
            if (at >= n) out.put(row);
            return out;
        }
        int at = before < n ? before : none >= 0 ? none : n;
        for (int i = 0; i < n; i++) {
            if (i == at) {
                out.put(new JSONObject().put("h", text).put("k", key));
                out.put(row);
            }
            out.put(rows.get(i));
        }
        if (at >= n) {
            out.put(new JSONObject().put("h", text).put("k", key));
            out.put(row);
        }
        return out;
    }

    /** A habit was checked in from a widget: show it done and count it. */
    static void markHabitDone(Context c, String habitId) {
        try {
            JSONObject d = data(c);
            JSONArray habits = d.optJSONArray("habits");
            if (habits == null) return;
            for (int i = 0; i < habits.length(); i++) {
                JSONObject h = habits.getJSONObject(i);
                if (!habitId.equals(h.optString("id")) || h.optBoolean("done")) continue;
                h.put("done", true).put("value", h.optInt("goal", 1)).put("streak", h.optInt("streak") + 1);
                JSONObject s = d.optJSONObject("habitSummary");
                if (s != null) s.put("done", s.optInt("done") + 1);
            }
            save(c, d.toString());
        } catch (Exception ignored) {}
    }
}
