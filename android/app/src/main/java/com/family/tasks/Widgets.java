package com.family.tasks;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;
import android.net.Uri;
import android.os.Build;
import android.os.SystemClock;
import android.view.View;
import android.widget.RemoteViews;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The four home-screen widgets: a list of tasks (any list, folder or view),
 * the next 7 days, the focus timer, and the habit tracker. They draw from the
 * snapshot the app keeps in WidgetStore and from the running timer's state,
 * and their buttons go through WidgetActionActivity.
 */
final class Widgets {

    static final String TYPE_TASKS = "tasks";
    static final String TYPE_WEEK = "week";
    static final String TYPE_FOCUS = "focus";
    static final String TYPE_HABITS = "habits";

    private static final int HABIT_ROWS = 4;

    private Widgets() {}

    // ---- Colours: the app's palette, light or dark --------------------------------

    static final class Colors {
        int bg;
        int text;
        int muted;
        int accent;
        int accentText;
        int track;
        int urgent = Color.parseColor("#E5484D");
        int high = Color.parseColor("#F5A623");
        int medium;
        int low = Color.parseColor("#B9BEC7");

        static Colors of(Context c, JSONObject data) {
            String theme = data.optString("theme", "system");
            boolean dark;
            if ("dark".equals(theme)) dark = true;
            else if ("light".equals(theme)) dark = false;
            else dark = (c.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
            boolean mellow = "mellow".equals(data.optString("palette", "classic"));
            Colors k = new Colors();
            if (mellow && dark) {
                k.bg = Color.parseColor("#17231D"); k.text = Color.parseColor("#E4EDE7"); k.muted = Color.parseColor("#A2B1A8");
                k.accent = Color.parseColor("#66BE92"); k.accentText = Color.parseColor("#0B1A13"); k.track = Color.parseColor("#22322A");
                k.medium = Color.parseColor("#5A9BDB");
            } else if (mellow) {
                k.bg = Color.parseColor("#F3F6F2"); k.text = Color.parseColor("#14211B"); k.muted = Color.parseColor("#5B6B62");
                k.accent = Color.parseColor("#1B5E48"); k.accentText = Color.WHITE; k.track = Color.parseColor("#E3EAE4");
                k.medium = Color.parseColor("#3F7FBF");
            } else if (dark) {
                k.bg = Color.parseColor("#25272B"); k.text = Color.parseColor("#E8EAED"); k.muted = Color.parseColor("#A1A7B0");
                k.accent = Color.parseColor("#5B82FF"); k.accentText = Color.WHITE; k.track = Color.parseColor("#2F3237");
                k.medium = Color.parseColor("#5B82FF");
            } else {
                k.bg = Color.WHITE; k.text = Color.parseColor("#1F2329"); k.muted = Color.parseColor("#6B7280");
                k.accent = Color.parseColor("#4772FA"); k.accentText = Color.WHITE; k.track = Color.parseColor("#F0F2F5");
                k.medium = Color.parseColor("#4772FA");
            }
            return k;
        }

        /** 5 urgent, 3 high, 1 medium, 0 low (the app's stored priorities). */
        int priority(int p) {
            if (p >= 5) return urgent;
            if (p >= 3) return high;
            if (p >= 1) return medium;
            return low;
        }
    }

    // ---- Refreshing ------------------------------------------------------------------

    static void updateAll(Context c) {
        try {
            AppWidgetManager m = AppWidgetManager.getInstance(c);
            refresh(c, m, TasksWidgetProvider.class, TYPE_TASKS);
            refresh(c, m, WeekWidgetProvider.class, TYPE_WEEK);
            refresh(c, m, FocusWidgetProvider.class, TYPE_FOCUS);
            refresh(c, m, HabitsWidgetProvider.class, TYPE_HABITS);
        } catch (Exception ignored) {
            // Widgets are a convenience; never let one crash the app.
        }
    }

    private static void refresh(Context c, AppWidgetManager m, Class<?> provider, String type) {
        int[] ids = m.getAppWidgetIds(new ComponentName(c, provider));
        for (int id : ids) update(c, m, id, type);
    }

    static void update(Context c, AppWidgetManager m, int id, String type) {
        m.updateAppWidget(id, build(c, id, type));
        if (TYPE_TASKS.equals(type) || TYPE_WEEK.equals(type)) m.notifyAppWidgetViewDataChanged(id, R.id.widget_list);
    }

    static RemoteViews build(Context c, int id, String type) {
        JSONObject data = WidgetStore.data(c);
        Colors k = Colors.of(c, data);
        if (TYPE_FOCUS.equals(type)) return buildFocus(c, id, data, k);
        if (TYPE_HABITS.equals(type)) return buildHabits(c, id, data, k);
        return buildList(c, id, type, k);
    }

    // ---- Actions -----------------------------------------------------------------------

    /** A button that does `op` in WidgetActionActivity. Each needs its own request code. */
    static PendingIntent act(Context c, int requestCode, String op, String... extras) {
        Intent i = new Intent(c, WidgetActionActivity.class).setAction("com.family.tasks.WIDGET_ACTION:" + requestCode);
        i.putExtra("op", op);
        for (int k = 0; k + 1 < extras.length; k += 2) i.putExtra(extras[k], extras[k + 1]);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_ANIMATION);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
        return PendingIntent.getActivity(c, requestCode, i, flags);
    }

    // ---- Task list widgets (a chosen view, and the next 7 days) -----------------------------

    static String builtinTitle(String key) {
        switch (key) {
            case "today": return "Today";
            case "week": return "Next 7 days";
            case "all": return "All tasks";
            default: return "Inbox";
        }
    }

    private static RemoteViews buildList(Context c, int id, String type, Colors k) {
        RemoteViews rv = new RemoteViews(c.getPackageName(), R.layout.widget_tasks);
        boolean week = TYPE_WEEK.equals(type);
        JSONObject cfg = WidgetStore.config(c, id);
        String key = week ? "week" : cfg.optString("key", "inbox");
        String title = week ? "Next 7 days" : cfg.optString("title", builtinTitle(key));

        rv.setInt(R.id.widget_bg, "setColorFilter", k.bg);
        rv.setTextViewText(R.id.widget_title, title);
        rv.setTextColor(R.id.widget_title, k.text);
        rv.setInt(R.id.widget_add_bg, "setColorFilter", k.accent);
        rv.setTextColor(R.id.widget_add_glyph, k.accentText);
        rv.setTextColor(R.id.widget_empty, k.muted);
        rv.setTextViewText(R.id.widget_empty, "Nothing here. Tap + to add a task.");
        rv.setOnClickPendingIntent(R.id.widget_add, act(c, id * 1000 + 1, "open", "launchAction", "quickAdd"));
        rv.setOnClickPendingIntent(R.id.widget_title, act(c, id * 1000 + 2, "open", "launchAction", "openTasks"));

        Intent svc = new Intent(c, TasksWidgetService.class);
        svc.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
        svc.putExtra("type", type);
        svc.setData(Uri.parse(svc.toUri(Intent.URI_INTENT_SCHEME)));
        rv.setRemoteAdapter(R.id.widget_list, svc);
        rv.setEmptyView(R.id.widget_list, R.id.widget_empty);
        // Taps on rows: the row opens the task, its circle completes it (fill-in extras, see TasksWidgetService).
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? PendingIntent.FLAG_MUTABLE : 0);
        Intent template = new Intent(c, WidgetActionActivity.class).setAction("com.family.tasks.WIDGET_ROW:" + id);
        template.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_ANIMATION);
        rv.setPendingIntentTemplate(R.id.widget_list, PendingIntent.getActivity(c, id * 1000 + 3, template, flags));
        return rv;
    }

    // ---- Focus timer widget ----------------------------------------------------------------------

    private static final int[] BTN = { R.id.focus_btn1, R.id.focus_btn2, R.id.focus_btn3 };
    private static final int[] BTN_BG = { R.id.focus_btn1_bg, R.id.focus_btn2_bg, R.id.focus_btn3_bg };
    private static final int[] BTN_TEXT = { R.id.focus_btn1_text, R.id.focus_btn2_text, R.id.focus_btn3_text };

    private static void button(RemoteViews rv, int slot, String label, int bg, int fg, PendingIntent pi) {
        rv.setViewVisibility(BTN[slot], View.VISIBLE);
        rv.setTextViewText(BTN_TEXT[slot], label);
        rv.setTextColor(BTN_TEXT[slot], fg);
        rv.setInt(BTN_BG[slot], "setColorFilter", bg);
        rv.setOnClickPendingIntent(BTN[slot], pi);
    }

    private static String clock(long ms) {
        long total = Math.max(0, (ms + 999) / 1000);
        return String.format(Locale.US, "%d:%02d", total / 60, total % 60);
    }

    private static RemoteViews buildFocus(Context c, int id, JSONObject data, Colors k) {
        RemoteViews rv = new RemoteViews(c.getPackageName(), R.layout.widget_focus);
        JSONObject st = NotificationActions.focusStatus(c);
        String state = st == null ? "idle" : st.optString("state", "idle");
        boolean isBreak = st != null && "break".equals(st.optString("phase"));
        int base = id * 1000;

        rv.setInt(R.id.widget_bg, "setColorFilter", k.bg);
        rv.setTextColor(R.id.focus_label, k.muted);
        rv.setTextColor(R.id.focus_activity, k.text);
        rv.setTextColor(R.id.focus_time, k.text);
        rv.setTextColor(R.id.focus_chrono, k.text);
        rv.setViewVisibility(R.id.focus_chrono, View.GONE);
        rv.setViewVisibility(R.id.focus_time, View.VISIBLE);
        for (int b : BTN) rv.setViewVisibility(b, View.GONE);
        rv.setOnClickPendingIntent(R.id.focus_root, act(c, base + 9, "open", "launchAction", "openFocus"));

        PendingIntent end = act(c, base + 3, "focus", "actionId", "end");
        if ("running".equals(state)) {
            long left = Math.max(0, st.optLong("endsAt") - System.currentTimeMillis());
            rv.setTextViewText(R.id.focus_label, isBreak ? "BREAK" : "FOCUS");
            rv.setTextViewText(R.id.focus_activity, st.optString("activity", "Focus"));
            rv.setViewVisibility(R.id.focus_time, View.GONE);
            rv.setViewVisibility(R.id.focus_chrono, View.VISIBLE);
            rv.setChronometerCountDown(R.id.focus_chrono, true);
            rv.setChronometer(R.id.focus_chrono, SystemClock.elapsedRealtime() + left, null, true);
            button(rv, 0, "Pause", k.accent, k.accentText, act(c, base + 1, "focus", "actionId", "pause"));
            button(rv, 1, "End", k.track, k.text, end);
        } else if ("paused".equals(state)) {
            rv.setTextViewText(R.id.focus_label, "PAUSED");
            rv.setTextViewText(R.id.focus_activity, st.optString("activity", "Focus"));
            rv.setTextViewText(R.id.focus_time, clock(st.optLong("remainingMs")));
            button(rv, 0, "Resume", k.accent, k.accentText, act(c, base + 1, "focus", "actionId", "resume"));
            button(rv, 1, "End", k.track, k.text, end);
        } else if ("waiting".equals(state)) {
            boolean toBreak = "break".equals(st.optString("waitingFor"));
            rv.setTextViewText(R.id.focus_label, toBreak ? "BREAK READY" : "FOCUS READY");
            rv.setTextViewText(R.id.focus_activity, st.optString("activity", "Focus"));
            rv.setTextViewText(R.id.focus_time, toBreak ? "Take a break?" : "Back to it?");
            button(rv, 0, toBreak ? "Start break" : "Start focus", k.accent, k.accentText, act(c, base + 1, "focus", "actionId", "confirm"));
            if (toBreak) button(rv, 1, "Skip break", k.track, k.text, act(c, base + 2, "focus", "actionId", "skipBreak"));
            button(rv, toBreak ? 2 : 1, "End", k.track, k.text, end);
        } else {
            int minutes = data.optInt("focusMin", 25);
            String last = data.optString("lastActivity", "");
            rv.setTextViewText(R.id.focus_label, "READY");
            rv.setTextViewText(R.id.focus_activity, last.isEmpty() ? "Focus session" : last);
            rv.setTextViewText(R.id.focus_time, String.format(Locale.US, "%d:00", minutes));
            button(rv, 0, "Start focus", k.accent, k.accentText, act(c, base + 1, "open", "launchAction", "startFocus"));
        }
        return rv;
    }

    // ---- Habit tracker widget --------------------------------------------------------------------------

    private static final int[] ROW = { R.id.habit_row_1, R.id.habit_row_2, R.id.habit_row_3, R.id.habit_row_4 };
    private static final int[] ICON = { R.id.habit_icon_1, R.id.habit_icon_2, R.id.habit_icon_3, R.id.habit_icon_4 };
    private static final int[] NAME = { R.id.habit_name_1, R.id.habit_name_2, R.id.habit_name_3, R.id.habit_name_4 };
    private static final int[] SUB = { R.id.habit_sub_1, R.id.habit_sub_2, R.id.habit_sub_3, R.id.habit_sub_4 };
    private static final int[] CHECK = { R.id.habit_check_1, R.id.habit_check_2, R.id.habit_check_3, R.id.habit_check_4 };
    private static final int[] CHECK_BG = { R.id.habit_check_bg_1, R.id.habit_check_bg_2, R.id.habit_check_bg_3, R.id.habit_check_bg_4 };
    private static final int[] CHECK_TEXT = { R.id.habit_check_text_1, R.id.habit_check_text_2, R.id.habit_check_text_3, R.id.habit_check_text_4 };
    private static final int[] START = { R.id.habit_start_1, R.id.habit_start_2, R.id.habit_start_3, R.id.habit_start_4 };
    private static final int[] START_BG = { R.id.habit_start_bg_1, R.id.habit_start_bg_2, R.id.habit_start_bg_3, R.id.habit_start_bg_4 };
    private static final int[] START_TEXT = { R.id.habit_start_text_1, R.id.habit_start_text_2, R.id.habit_start_text_3, R.id.habit_start_text_4 };

    private static RemoteViews buildHabits(Context c, int id, JSONObject data, Colors k) {
        RemoteViews rv = new RemoteViews(c.getPackageName(), R.layout.widget_habits);
        JSONArray habits = data.optJSONArray("habits");
        JSONObject sum = data.optJSONObject("habitSummary");
        int total = sum == null ? 0 : sum.optInt("total");
        int done = sum == null ? 0 : sum.optInt("done");
        int base = id * 1000;

        rv.setInt(R.id.widget_bg, "setColorFilter", k.bg);
        rv.setTextColor(R.id.habit_title, k.text);
        rv.setTextColor(R.id.habit_summary, k.muted);
        rv.setTextColor(R.id.habit_empty, k.muted);
        rv.setTextViewText(R.id.habit_summary, total == 0 ? "" : done + " of " + total + " today");
        rv.setImageViewBitmap(R.id.habit_progress, bar(320, 14, total == 0 ? 0f : (float) done / total, k.accent, k.track));
        rv.setOnClickPendingIntent(R.id.habit_header, act(c, base + 1, "open", "launchAction", "openHabits"));

        int count = habits == null ? 0 : Math.min(habits.length(), HABIT_ROWS);
        rv.setViewVisibility(R.id.habit_empty, count == 0 ? View.VISIBLE : View.GONE);
        for (int i = 0; i < HABIT_ROWS; i++) {
            if (i >= count) {
                rv.setViewVisibility(ROW[i], View.GONE);
                continue;
            }
            JSONObject h = habits.optJSONObject(i);
            if (h == null) continue;
            String habitId = h.optString("id");
            boolean isDone = h.optBoolean("done");
            boolean off = h.optBoolean("off");
            rv.setViewVisibility(ROW[i], View.VISIBLE);
            rv.setTextViewText(ICON[i], h.optString("icon", "•"));
            rv.setTextViewText(NAME[i], h.optString("name"));
            rv.setTextColor(NAME[i], off ? k.muted : k.text);
            rv.setTextViewText(SUB[i], h.optString("sub"));
            rv.setTextColor(SUB[i], k.muted);
            // Check in (tap again once done: nothing, it is already counted).
            rv.setInt(CHECK_BG[i], "setColorFilter", isDone ? k.accent : k.track);
            rv.setTextColor(CHECK_TEXT[i], isDone ? k.accentText : k.muted);
            if (isDone) rv.setOnClickPendingIntent(CHECK[i], act(c, base + 20 + i, "open", "launchAction", "openHabits"));
            else rv.setOnClickPendingIntent(CHECK[i], act(c, base + 20 + i, "habitCheck", "habitId", habitId));
            // Start a Pomodoro for the habit (it is checked in when the session ends).
            rv.setInt(START_BG[i], "setColorFilter", k.track);
            rv.setTextColor(START_TEXT[i], k.text);
            rv.setOnClickPendingIntent(START[i], act(c, base + 30 + i, "open", "launchAction", "startFocus", "habitId", habitId));
            rv.setOnClickPendingIntent(NAME[i], act(c, base + 40 + i, "open", "launchAction", "openHabits"));
        }
        return rv;
    }

    /** A rounded progress bar as a picture (a widget can't tint a ProgressBar). */
    private static Bitmap bar(int w, int h, float fraction, int fg, int bg) {
        Bitmap b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(b);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        float r = h / 2f;
        p.setColor(bg);
        canvas.drawRoundRect(new RectF(0, 0, w, h), r, r, p);
        if (fraction > 0f) {
            p.setColor(fg);
            canvas.drawRoundRect(new RectF(0, 0, Math.max(h, w * Math.min(1f, fraction)), h), r, r, p);
        }
        return b;
    }
}
