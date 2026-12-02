package com.family.tasks;

import android.content.Context;
import android.content.SharedPreferences;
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
