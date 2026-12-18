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
    /** Like Tasks, grouped under folder and list headings ("tree:" views). */
    static final String TYPE_TREE = "tree";
    static final String TYPE_FOCUS = "focus";
    static final String TYPE_HABITS = "habits";
    static final String TYPE_MATRIX = "matrix";
    static final String TYPE_CAL_MONTH = "calmonth";
    static final String TYPE_CAL_WEEK = "calweek";
    static final String TYPE_TIMELINE = "timeline";
    static final String TYPE_FOCUS_STATS = "focusstats";
    static final String TYPE_HABIT_RING = "habitring";
    static final String TYPE_INK = "ink";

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
        boolean dark;
        int urgent = Color.parseColor("#E5484D");
        int high = Color.parseColor("#F5A623");
        int medium;
        int low = Color.parseColor("#B9BEC7");
        /** The handwriting widget: a soft tint of the accent, with a dark pen on it. */
        int soft;
        int softText;

        /** How see-through the widget's card is: 255 solid, 0 invisible (only the contents show). */
        int bgAlpha = 255;

        static Colors of(Context c, JSONObject data) {
            return of(c, data, data.optString("theme", "system"));
        }

        /**
         * Colours for a home-screen widget: the widget's own light / dark choice
         * (Settings → Appearance → Home-screen widgets, "app" = follow the app) and
         * its background opacity.
         */
        static Colors forWidget(Context c, JSONObject data) {
            String wtheme = data.optString("wtheme", "app");
            Colors k = of(c, data, "light".equals(wtheme) || "dark".equals(wtheme) ? wtheme : data.optString("theme", "system"));
            int opacity = Math.max(0, Math.min(100, data.optInt("opacity", 100)));
            k.bgAlpha = Math.round(opacity * 255f / 100f);
            return k;
        }

        private static Colors of(Context c, JSONObject data, String theme) {
            boolean dark;
            if ("dark".equals(theme)) dark = true;
            else if ("light".equals(theme)) dark = false;
            else dark = (c.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
            boolean mellow = "mellow".equals(data.optString("palette", "classic"));
            Colors k = new Colors();
            k.dark = dark;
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
            if (mellow) {
                k.soft = Color.parseColor("#DCEFE4");
                k.softText = Color.parseColor("#14211B");
            } else {
                k.soft = Color.parseColor("#DEE6FF");
                k.softText = Color.parseColor("#1C2B5E");
            }
            // The other palettes (Ocean, Lilac, Spring, …): their accent, and a card and track tinted
            // like the app's side panel, light or dark.
            JSONObject a = data.optJSONObject("accent");
            if (a != null && !mellow) {
                try {
                    k.accent = Color.parseColor(a.getString(dark ? "dark" : "light"));
                    k.accentText = readableOn(k.accent);
                    k.soft = Color.parseColor(a.getString(dark ? "softDark" : "soft"));
                    k.softText = readableOn(k.soft);
                    String bg = a.optString(dark ? "bgDark" : "bg", "");
                    if (!bg.isEmpty()) k.bg = Color.parseColor(bg);
                    String track = a.optString(dark ? "trackDark" : "track", "");
                    if (!track.isEmpty()) k.track = Color.parseColor(track);
                } catch (Exception ignored) {
                    // keep the Classic colours
                }
            }
            return k;
        }

        /** White or near-black, whichever reads better on `bg`. */
        static int readableOn(int bg) {
            double l = (0.2126 * lin(Color.red(bg)) + 0.7152 * lin(Color.green(bg)) + 0.0722 * lin(Color.blue(bg)));
            double onWhite = 1.05 / (l + 0.05);
            double onBlack = (l + 0.05) / 0.0574; // #14161A
            return onWhite >= onBlack ? Color.WHITE : Color.parseColor("#14161A");
        }

        private static double lin(int v) {
            double s = v / 255.0;
            return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
        }

        /** 5 urgent, 3 high, 1 medium, 0 low (the app's stored priorities). */
        int priority(int p) {
            if (p >= 5) return urgent;
            if (p >= 3) return high;
            if (p >= 1) return medium;
            return low;
        }
    }

    // ---- Places: Local, and Cloud (mine and shared with me) ------------------------------

    /** Is this folder or list in the place shown as `place` ("local" or "cloud")? Lists shared with me are in Cloud. */
    static boolean inPlace(JSONObject item, String place) {
        String loc = item.optString("location", "local");
        if ("cloud".equals(place)) return "cloud".equals(loc) || "shared".equals(loc);
        return place.equals(loc);
    }

    /**
     * The folder a list shows under: its folder when that folder is among `folderIds`,
     * else "" (the top level). A list shared with me alone can point at its owner's
     * folder, which isn't shared with me.
     */
    static String shownFolder(JSONObject list, java.util.Set<String> folderIds) {
        String f = list.optString("folderId", "");
        return !f.isEmpty() && !"null".equals(f) && folderIds.contains(f) ? f : "";
    }

    // ---- Refreshing ------------------------------------------------------------------

    static void updateAll(Context c) {
        try {
            AppWidgetManager m = AppWidgetManager.getInstance(c);
            refresh(c, m, TasksWidgetProvider.class, TYPE_TASKS);
            refresh(c, m, WeekWidgetProvider.class, TYPE_WEEK);
            refresh(c, m, ListsWidgetProvider.class, TYPE_TREE);
            refresh(c, m, FocusWidgetProvider.class, TYPE_FOCUS);
            refresh(c, m, HabitsWidgetProvider.class, TYPE_HABITS);
            refresh(c, m, MatrixWidgetProvider.class, TYPE_MATRIX);
            refresh(c, m, CalendarMonthWidgetProvider.class, TYPE_CAL_MONTH);
            refresh(c, m, CalendarWeekWidgetProvider.class, TYPE_CAL_WEEK);
            refresh(c, m, TimelineWidgetProvider.class, TYPE_TIMELINE);
            refresh(c, m, FocusStatsWidgetProvider.class, TYPE_FOCUS_STATS);
            refresh(c, m, HabitRingWidgetProvider.class, TYPE_HABIT_RING);
            refresh(c, m, InkWidgetProvider.class, TYPE_INK);
        } catch (Exception ignored) {
            // Widgets are a convenience; never let one crash the app.
        }
    }

    private static void refresh(Context c, AppWidgetManager m, Class<?> provider, String type) {
        int[] ids = m.getAppWidgetIds(new ComponentName(c, provider));
        for (int id : ids) {
            try {
                update(c, m, id, type);
            } catch (Exception ignored) {
                // One widget that fails must not stop the others.
            }
        }
    }

    /** The kind of widget `id` is (for the list picker, which serves Tasks and Tasks by list). */
    static String typeOf(Context c, int id) {
        android.appwidget.AppWidgetProviderInfo info = AppWidgetManager.getInstance(c).getAppWidgetInfo(id);
        if (info != null && info.provider.getClassName().endsWith("ListsWidgetProvider")) return TYPE_TREE;
        return TYPE_TASKS;
    }

    /** Redraw one widget by id (after a ‹ › tap). */
    static void refreshOne(Context c, int id) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        android.appwidget.AppWidgetProviderInfo info = m.getAppWidgetInfo(id);
        if (info == null) return;
        String cls = info.provider.getClassName();
        String type = null;
        if (cls.endsWith("CalendarMonthWidgetProvider")) type = TYPE_CAL_MONTH;
        else if (cls.endsWith("CalendarWeekWidgetProvider")) type = TYPE_CAL_WEEK;
        else if (cls.endsWith("TimelineWidgetProvider")) type = TYPE_TIMELINE;
        if (type != null) update(c, m, id, type);
    }

    static void update(Context c, AppWidgetManager m, int id, String type) {
        m.updateAppWidget(id, build(c, id, type));
        if (TYPE_TASKS.equals(type) || TYPE_WEEK.equals(type) || TYPE_TREE.equals(type)) m.notifyAppWidgetViewDataChanged(id, R.id.widget_list);
        if (TYPE_MATRIX.equals(type)) {
            for (int list : MATRIX_LIST) m.notifyAppWidgetViewDataChanged(id, list);
        }
    }

    static RemoteViews build(Context c, int id, String type) {
        JSONObject data = WidgetStore.data(c);
        Colors k = Colors.forWidget(c, data);
        switch (type) {
            case TYPE_FOCUS:
                return buildFocus(c, id, data, k);
            case TYPE_HABITS:
                return buildHabits(c, id, data, k);
            case TYPE_MATRIX:
                return buildMatrix(c, id, k);
            case TYPE_INK:
                return buildInk(c, id, k);
            case TYPE_CAL_MONTH:
            case TYPE_CAL_WEEK:
            case TYPE_TIMELINE:
            case TYPE_FOCUS_STATS:
            case TYPE_HABIT_RING:
                return ChartWidgets.build(c, id, type, data, k);
            default:
                return buildList(c, id, type, k);
        }
    }

    /** The widget's rounded card in the theme's colour, as see-through as the user chose. */
    static void paintBackground(RemoteViews rv, Colors k) {
        rv.setInt(R.id.widget_bg, "setColorFilter", k.bg);
        rv.setInt(R.id.widget_bg, "setImageAlpha", k.bgAlpha);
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

    /**
     * The + on a widget: the small add-a-task window over the home screen (not the
     * app). It starts in `listId` (the Inbox if null) and, for "Today" style
     * views, with today as the due date.
     */
    static PendingIntent quickAdd(Context c, int requestCode, String listId, boolean dueToday) {
        Intent i = new Intent(c, QuickAddActivity.class).setAction("com.family.tasks.QUICK_ADD:" + requestCode);
        if (listId != null) i.putExtra(QuickAddActivity.EXTRA_LIST, listId);
        i.putExtra(QuickAddActivity.EXTRA_DUE_TODAY, dueToday);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_ANIMATION);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
        return PendingIntent.getActivity(c, requestCode, i, flags);
    }

    /** The handwriting widget: the same small window, with a writing pad instead of the keyboard. */
    static PendingIntent quickAddInk(Context c, int requestCode) {
        Intent i = new Intent(c, QuickAddActivity.class).setAction("com.family.tasks.QUICK_ADD_INK:" + requestCode);
        i.putExtra(QuickAddActivity.EXTRA_INK, true);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_ANIMATION);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
        return PendingIntent.getActivity(c, requestCode, i, flags);
    }

    // ---- Handwriting: one big button --------------------------------------------------------

    private static RemoteViews buildInk(Context c, int id, Colors k) {
        RemoteViews rv = new RemoteViews(c.getPackageName(), R.layout.widget_ink);
        rv.setInt(R.id.widget_bg, "setColorFilter", k.soft);
        rv.setInt(R.id.widget_bg, "setImageAlpha", k.bgAlpha);
        rv.setInt(R.id.ink_icon, "setColorFilter", k.softText);
        rv.setOnClickPendingIntent(R.id.ink_root, quickAddInk(c, id * 1000 + 1));
        return rv;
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

    /**
     * Where the + of a task widget adds: its list, or for a folder the folder's top list
     * (the first in the side panel's order that I can add to); otherwise null (the Inbox).
     */
    static String addTarget(JSONObject data, String key) {
        if (key.startsWith("list:")) return key.substring(5);
        if (!key.startsWith("folder:")) return null;
        String folderId = key.substring(7);
        JSONArray lists = data.optJSONArray("lists");
        for (int i = 0; lists != null && i < lists.length(); i++) {
            JSONObject l = lists.optJSONObject(i);
            if (l != null && folderId.equals(l.optString("folderId")) && !l.optBoolean("ro")) return l.optString("id");
        }
        return null;
    }

    private static RemoteViews buildList(Context c, int id, String type, Colors k) {
        RemoteViews rv = new RemoteViews(c.getPackageName(), R.layout.widget_tasks);
        boolean week = TYPE_WEEK.equals(type);
        JSONObject cfg = WidgetStore.config(c, id);
        String key = week ? "week" : cfg.optString("key", "inbox");
        String title = week ? "Next 7 days" : cfg.optString("title", builtinTitle(key));

        paintBackground(rv, k);
        rv.setTextViewText(R.id.widget_title, week ? title : title + "  \u25BE");
        rv.setTextColor(R.id.widget_title, k.text);
        rv.setInt(R.id.widget_add_bg, "setColorFilter", k.accent);
        rv.setTextColor(R.id.widget_add_glyph, k.accentText);
        // Open this view (folder, list, Today, ...) in the app.
        rv.setInt(R.id.widget_open, "setColorFilter", k.muted);
        rv.setOnClickPendingIntent(R.id.widget_open, act(c, id * 1000 + 4, "open", "launchAction", "openView", "viewKey", key));
        rv.setTextColor(R.id.widget_empty, k.muted);
        rv.setTextViewText(R.id.widget_empty, "Nothing here. Tap + to add a task.");
        // Today and the next 7 days start with today as the due date; a list starts in that list.
        boolean dueToday = week || "today".equals(key);
        rv.setOnClickPendingIntent(R.id.widget_add, quickAdd(c, id * 1000 + 1, addTarget(WidgetStore.data(c), key), dueToday));
        if (week) {
            rv.setOnClickPendingIntent(R.id.widget_title, act(c, id * 1000 + 2, "open", "launchAction", "openTasks"));
        } else {
            // The title is a menu: it opens "Choose List" (see TasksWidgetConfigActivity).
            Intent choose = new Intent(c, TasksWidgetConfigActivity.class).setAction("com.family.tasks.WIDGET_CHOOSE:" + id);
            choose.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
            choose.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_ANIMATION);
            int pf = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
            rv.setOnClickPendingIntent(R.id.widget_title, PendingIntent.getActivity(c, id * 1000 + 2, choose, pf));
        }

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

    // ---- Eisenhower matrix: four lists with checkboxes ------------------------------------------------

    private static final int[] MATRIX_LIST = { R.id.matrix_list_1, R.id.matrix_list_2, R.id.matrix_list_3, R.id.matrix_list_4 };
    private static final int[] MATRIX_TITLE = { R.id.matrix_title_1, R.id.matrix_title_2, R.id.matrix_title_3, R.id.matrix_title_4 };

    private static RemoteViews buildMatrix(Context c, int id, Colors k) {
        RemoteViews rv = new RemoteViews(c.getPackageName(), R.layout.widget_matrix);
        paintBackground(rv, k);
        rv.setTextColor(R.id.widget_title, k.text);
        rv.setInt(R.id.widget_add_bg, "setColorFilter", k.accent);
        rv.setTextColor(R.id.widget_add_glyph, k.accentText);
        rv.setOnClickPendingIntent(R.id.widget_add, quickAdd(c, id * 1000 + 1, null, false));
        rv.setOnClickPendingIntent(R.id.widget_title, act(c, id * 1000 + 2, "open", "launchAction", "openMatrix"));
        // Quadrants in the app's order: I urgent, II high, III medium, IV low.
        int[] priority = { 5, 3, 1, 0 };
        int[] quadrant = { 0, 1, 2, 3 };
        String[] names = { "Urgent & Important", "Not Urgent & Important", "Urgent & Unimportant", "Not Urgent & Unimportant" };
        int[] colors = { k.urgent, k.high, k.medium, Color.parseColor("#22A06B") };
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? PendingIntent.FLAG_MUTABLE : 0);
        for (int q = 0; q < 4; q++) {
            rv.setTextViewText(MATRIX_TITLE[quadrant[q]], names[q]);
            rv.setTextColor(MATRIX_TITLE[quadrant[q]], colors[q]);
            Intent svc = new Intent(c, TasksWidgetService.class);
            svc.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
            svc.putExtra("type", TYPE_TASKS);
            svc.putExtra("view", "prio:" + priority[q]);
            svc.putExtra("compact", true);
            svc.setData(Uri.parse(svc.toUri(Intent.URI_INTENT_SCHEME)));
            rv.setRemoteAdapter(MATRIX_LIST[quadrant[q]], svc);
            Intent template = new Intent(c, WidgetActionActivity.class).setAction("com.family.tasks.WIDGET_ROW:" + id + ":" + q);
            template.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_ANIMATION);
            rv.setPendingIntentTemplate(MATRIX_LIST[quadrant[q]], PendingIntent.getActivity(c, id * 1000 + 100 + q, template, flags));
        }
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

        paintBackground(rv, k);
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
            // Only when something follows (an endless session always has a next phase).
            if (!st.isNull("to")) {
                button(rv, 1, isBreak ? "Start focus" : "Start break", k.track, k.text, act(c, base + 2, "focus", "actionId", "next"));
                button(rv, 2, "End", k.track, k.text, end);
            } else {
                button(rv, 1, "End", k.track, k.text, end);
            }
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
            // Starts the timer here, without opening the app (tapping anywhere on the widget too).
            PendingIntent start = act(c, base + 1, "focusStart");
            button(rv, 0, "Start focus", k.accent, k.accentText, start);
            rv.setOnClickPendingIntent(R.id.focus_root, start);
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

        paintBackground(rv, k);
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
