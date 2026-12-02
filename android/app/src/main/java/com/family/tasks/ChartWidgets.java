package com.family.tasks;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.os.Bundle;
import android.view.View;
import android.widget.RemoteViews;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Widgets drawn in code as a picture: the month and week calendars, the
 * 3-day timeline, the focus-time chart and the habit ring. A picture lets
 * them look like a calendar or a chart, which a widget's ordinary views
 * cannot. Everything is drawn in dp on a canvas scaled to the widget's size.
 */
final class ChartWidgets {

    private static final int PIXEL_BUDGET = 900_000;
    private static final int[] PALETTE = {
        Color.parseColor("#FFB020"), Color.parseColor("#14C9A0"), Color.parseColor("#4772FA"), Color.parseColor("#D946EF"),
        Color.parseColor("#8B5CF6"), Color.parseColor("#22D3EE"), Color.parseColor("#F472B6"), Color.parseColor("#94A3B8"),
    };
    private static final String[] MONTHS = {
        "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December",
    };
    private static final String[] DAYS3 = { "Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat" };

    private ChartWidgets() {}

    // ---- Entry point -------------------------------------------------------------------------

    static RemoteViews build(Context c, int id, String type, JSONObject data, Widgets.Colors k) {
        RemoteViews rv = new RemoteViews(c.getPackageName(), R.layout.widget_canvas);
        boolean nav = Widgets.TYPE_CAL_MONTH.equals(type) || Widgets.TYPE_CAL_WEEK.equals(type) || Widgets.TYPE_TIMELINE.equals(type);
        float[] size = sizeDp(c, id);
        float w = Math.max(60, size[0] - 16);
        float h = Math.max(40, size[1] - 16 - (nav ? 40 : 0));
        float density = c.getResources().getDisplayMetrics().density;
        float scale = (float) Math.min(1.0, Math.sqrt(PIXEL_BUDGET / (double) (w * density * h * density)));
        Bitmap bitmap = Bitmap.createBitmap(Math.max(1, Math.round(w * density * scale)), Math.max(1, Math.round(h * density * scale)), Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bitmap);
        canvas.scale(density * scale, density * scale);

        String title = "";
        int offset = WidgetStore.offset(c, id);
        PendingIntent onTap = Widgets.act(c, id * 1000 + 5, "open", "launchAction", "openCalendar");
        try {
            switch (type) {
                case Widgets.TYPE_CAL_MONTH:
                    title = drawCalendar(canvas, w, h, data, k, offset, false);
                    break;
                case Widgets.TYPE_CAL_WEEK:
                    title = drawCalendar(canvas, w, h, data, k, offset, true);
                    break;
                case Widgets.TYPE_TIMELINE:
                    title = drawTimeline(canvas, w, h, data, k, offset);
                    break;
                case Widgets.TYPE_FOCUS_STATS:
                    drawFocusStats(canvas, w, h, data, k);
                    onTap = Widgets.act(c, id * 1000 + 5, "open", "launchAction", "openFocus");
                    break;
                default: {
                    String habitId = WidgetStore.config(c, id).optString("key", "");
                    JSONObject habit = findHabit(data, habitId);
                    drawHabitRing(canvas, w, h, data, k, habit);
                    if (habit != null && !habit.optBoolean("done")) onTap = Widgets.act(c, id * 1000 + 5, "habitCheck", "habitId", habitId);
                    else onTap = Widgets.act(c, id * 1000 + 5, "open", "launchAction", "openHabits");
                    break;
                }
            }
        } catch (Exception e) {
            Paint p = text(k.muted, 12, false);
            canvas.drawText("Couldn't draw this widget", 8, 20, p);
        }

        rv.setInt(R.id.widget_bg, "setColorFilter", k.bg);
        rv.setImageViewBitmap(R.id.canvas_image, bitmap);
        rv.setOnClickPendingIntent(R.id.canvas_image, onTap);
        rv.setViewVisibility(R.id.canvas_header, nav ? View.VISIBLE : View.GONE);
        if (nav) {
            rv.setTextViewText(R.id.canvas_title, title);
            rv.setTextColor(R.id.canvas_title, k.text);
            rv.setTextColor(R.id.canvas_prev, k.text);
            rv.setTextColor(R.id.canvas_next, k.text);
            rv.setTextColor(R.id.canvas_icon_text, k.text);
            rv.setTextColor(R.id.canvas_add_text, k.text);
            rv.setOnClickPendingIntent(R.id.canvas_prev, Widgets.act(c, id * 1000 + 11, "calNav", "widgetId", String.valueOf(id), "delta", "-1"));
            rv.setOnClickPendingIntent(R.id.canvas_next, Widgets.act(c, id * 1000 + 12, "calNav", "widgetId", String.valueOf(id), "delta", "1"));
            rv.setOnClickPendingIntent(R.id.canvas_icon, Widgets.act(c, id * 1000 + 13, "calNav", "widgetId", String.valueOf(id), "delta", "0"));
            rv.setOnClickPendingIntent(R.id.canvas_add, Widgets.act(c, id * 1000 + 14, "open", "launchAction", "quickAdd"));
        }
        return rv;
    }

    /** The widget's size in dp, for the current orientation. */
    private static float[] sizeDp(Context c, int id) {
        Bundle o = AppWidgetManager.getInstance(c).getAppWidgetOptions(id);
        boolean land = c.getResources().getConfiguration().orientation == Configuration.ORIENTATION_LANDSCAPE;
        int w = land ? o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, 250) : o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 250);
        int h = land ? o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 250) : o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 250);
        return new float[] { w <= 0 ? 250 : w, h <= 0 ? 250 : h };
    }

    // ---- Drawing helpers --------------------------------------------------------------------------

    private static Paint text(int color, float size, boolean bold) {
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setColor(color);
        p.setTextSize(size);
        p.setTypeface(bold ? Typeface.DEFAULT_BOLD : Typeface.DEFAULT);
        return p;
    }

    private static Paint fill(int color) {
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setColor(color);
        return p;
    }

    private static Paint stroke(int color, float width) {
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setColor(color);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(width);
        return p;
    }

    /** Text cut to fit `maxWidth`. */
    private static void clipped(Canvas cv, String s, float x, float baseline, float maxWidth, Paint p) {
        if (s == null || s.isEmpty() || maxWidth <= 2) return;
        int n = p.breakText(s, true, maxWidth, null);
        if (n > 0) cv.drawText(s, 0, n, x, baseline, p);
    }

    private static void centered(Canvas cv, String s, float cx, float baseline, Paint p) {
        cv.drawText(s, cx - p.measureText(s) / 2f, baseline, p);
    }

    private static int withAlpha(int color, int alpha) {
        return Color.argb(alpha, Color.red(color), Color.green(color), Color.blue(color));
    }

    /** A task's colour: its list's colour, else its priority's. */
    private static int taskColor(JSONObject t, Widgets.Colors k) {
        String c = t.optString("c", "");
        if (c.startsWith("#")) {
            try {
                return Color.parseColor(c);
            } catch (Exception ignored) {}
        }
        return k.priority(t.optInt("p"));
    }

    private static Calendar parse(String key) {
        Calendar c = Calendar.getInstance();
        try {
            String[] p = key.split("-");
            c.clear();
            c.set(Integer.parseInt(p[0]), Integer.parseInt(p[1]) - 1, Integer.parseInt(p[2]), 12, 0, 0);
        } catch (Exception e) {
            c = Calendar.getInstance();
            c.set(Calendar.HOUR_OF_DAY, 12);
        }
        return c;
    }

    private static String key(Calendar c) {
        return String.format(Locale.US, "%04d-%02d-%02d", c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH));
    }

    private static String monthTitle(Calendar c, Calendar today) {
        String name = MONTHS[c.get(Calendar.MONTH)];
        return c.get(Calendar.YEAR) == today.get(Calendar.YEAR) ? name : name + " " + c.get(Calendar.YEAR);
    }

    /** Open tasks with a date, by date (already in date and time order). */
    private static Map<String, List<JSONObject>> byDate(JSONObject data) {
        Map<String, List<JSONObject>> map = new HashMap<>();
        JSONArray dated = data.optJSONArray("dated");
        for (int i = 0; dated != null && i < dated.length(); i++) {
            JSONObject t = dated.optJSONObject(i);
            if (t == null) continue;
            String d = t.optString("d");
            List<JSONObject> list = map.get(d);
            if (list == null) {
                list = new ArrayList<>();
                map.put(d, list);
            }
            list.add(t);
        }
        return map;
    }

    // ---- Month and week calendar ----------------------------------------------------------------------

    private static String drawCalendar(Canvas cv, float w, float h, JSONObject data, Widgets.Colors k, int offset, boolean weekOnly) {
        Calendar today = parse(data.optString("today", ""));
        Map<String, List<JSONObject>> tasks = byDate(data);
        Calendar first;
        int rows;
        int month = -1;
        String title;
        if (weekOnly) {
            first = (Calendar) today.clone();
            first.add(Calendar.DAY_OF_MONTH, -(first.get(Calendar.DAY_OF_WEEK) - 1) + 7 * offset);
            rows = 1;
            Calendar mid = (Calendar) first.clone();
            mid.add(Calendar.DAY_OF_MONTH, 3);
            title = monthTitle(mid, today);
        } else {
            Calendar m = (Calendar) today.clone();
            m.set(Calendar.DAY_OF_MONTH, 1);
            m.add(Calendar.MONTH, offset);
            month = m.get(Calendar.MONTH);
            title = monthTitle(m, today);
            first = (Calendar) m.clone();
            first.add(Calendar.DAY_OF_MONTH, -(first.get(Calendar.DAY_OF_WEEK) - 1));
            rows = 6;
        }

        float colW = w / 7f;
        float head = 18;
        float rowH = (h - head) / rows;
        Paint line = stroke(k.track, 0.8f);
        Paint dayName = text(k.muted, 10, false);
        for (int c = 0; c < 7; c++) {
            String label = colW >= 40 ? DAYS3[c] : DAYS3[c].substring(0, 1);
            centered(cv, label, c * colW + colW / 2f, 13, dayName);
        }
        cv.drawLine(0, head, w, head, line);
        for (int c = 1; c < 7; c++) cv.drawLine(c * colW, head, c * colW, h, line);
        for (int r = 1; r < rows; r++) cv.drawLine(0, head + r * rowH, w, head + r * rowH, line);

        String todayKey = key(today);
        float numSize = weekOnly ? 12 : 10.5f;
        Paint num = text(k.text, numSize, false);
        Paint numDim = text(withAlpha(k.muted, 150), numSize, false);
        Paint numToday = text(k.accentText, numSize, true);
        Paint chipText = text(k.text, 9, false);
        Paint more = text(k.muted, 9, true);
        float chipH = 13;
        float chipGap = 2;

        for (int r = 0; r < rows; r++) {
            for (int c = 0; c < 7; c++) {
                Calendar day = (Calendar) first.clone();
                day.add(Calendar.DAY_OF_MONTH, r * 7 + c);
                String dk = key(day);
                float x0 = c * colW;
                float y0 = head + r * rowH;
                boolean inMonth = month < 0 || day.get(Calendar.MONTH) == month;
                String n = String.valueOf(day.get(Calendar.DAY_OF_MONTH));
                if (dk.equals(todayKey)) {
                    cv.drawCircle(x0 + 12, y0 + 11, 8.5f, fill(k.accent));
                    centered(cv, n, x0 + 12, y0 + 11 + numSize * 0.36f, numToday);
                } else {
                    cv.drawText(n, x0 + 5, y0 + 5 + numSize, inMonth ? num : numDim);
                }
                List<JSONObject> list = tasks.get(dk);
                if (list == null || list.isEmpty()) continue;
                float top = y0 + 23;
                int fit = (int) Math.floor((y0 + rowH - top - 1) / (chipH + chipGap));
                if (fit < 1) continue;
                int shown = list.size() > fit ? Math.max(1, fit - 1) : list.size();
                for (int i = 0; i < shown; i++) {
                    JSONObject t = list.get(i);
                    float y = top + i * (chipH + chipGap);
                    int base = taskColor(t, k);
                    cv.drawRoundRect(new RectF(x0 + 2, y, x0 + colW - 2, y + chipH), 3, 3, fill(withAlpha(base, inMonth ? 100 : 55)));
                    chipText.setColor(inMonth ? k.text : k.muted);
                    clipped(cv, t.optString("t"), x0 + 4, y + 9.8f, colW - 8, chipText);
                }
                if (shown < list.size()) {
                    cv.drawText("+" + (list.size() - shown), x0 + 5, top + shown * (chipH + chipGap) + 9, more);
                }
            }
        }
        return title;
    }

    // ---- Timeline: three days, tasks with a time laid out by the hour ----------------------------------------

    private static String drawTimeline(Canvas cv, float w, float h, JSONObject data, Widgets.Colors k, int offset) {
        Calendar today = parse(data.optString("today", ""));
        Map<String, List<JSONObject>> tasks = byDate(data);
        Calendar first = (Calendar) today.clone();
        first.add(Calendar.DAY_OF_MONTH, offset * 3);
        Calendar mid = (Calendar) first.clone();
        mid.add(Calendar.DAY_OF_MONTH, 1);
        int days = 3;
        float gutter = 26;
        float colW = (w - gutter) / days;
        float headH = 40;

        // All-day chips (tasks without a time) under the day headings.
        int allDayMax = 0;
        for (int d = 0; d < days; d++) {
            Calendar day = (Calendar) first.clone();
            day.add(Calendar.DAY_OF_MONTH, d);
            int n = 0;
            List<JSONObject> list = tasks.get(key(day));
            for (int i = 0; list != null && i < list.size(); i++) if (list.get(i).optString("tm").isEmpty()) n++;
            allDayMax = Math.max(allDayMax, Math.min(n, 3));
        }
        float allDayH = allDayMax == 0 ? 4 : allDayMax * 16 + 4;
        float gridTop = headH + allDayH;
        float gridH = Math.max(40, h - gridTop);
        int visible = (int) Math.max(5, Math.min(14, Math.floor(gridH / 34)));
        float hourH = gridH / visible;
        Calendar now = Calendar.getInstance();
        int startHour = offset == 0 ? Math.max(0, Math.min(24 - visible, now.get(Calendar.HOUR_OF_DAY) - 1)) : Math.max(0, Math.min(24 - visible, 8));

        Paint line = stroke(k.track, 0.8f);
        Paint hourText = text(k.muted, 9.5f, false);
        for (int i = 0; i <= visible; i++) {
            float y = gridTop + i * hourH;
            cv.drawLine(gutter, y, w, y, line);
            if (i < visible) cv.drawText(String.format(Locale.US, "%d", startHour + i), 4, y + 10, hourText);
        }
        for (int d = 0; d <= days; d++) cv.drawLine(gutter + d * colW, headH, gutter + d * colW, h, line);

        String todayKey = key(today);
        Paint dayNum = text(k.text, 20, true);
        Paint dayNumToday = text(k.accent, 20, true);
        Paint dayName = text(k.muted, 11, false);
        Paint chipText = text(k.text, 10, false);
        Paint blockTitle = text(k.text, 10.5f, false);
        Paint blockTime = text(k.muted, 9, false);

        for (int d = 0; d < days; d++) {
            Calendar day = (Calendar) first.clone();
            day.add(Calendar.DAY_OF_MONTH, d);
            String dk = key(day);
            float x0 = gutter + d * colW;
            cv.drawText(String.valueOf(day.get(Calendar.DAY_OF_MONTH)), x0 + 6, 22, dk.equals(todayKey) ? dayNumToday : dayNum);
            cv.drawText(DAYS3[day.get(Calendar.DAY_OF_WEEK) - 1], x0 + 6, 36, dayName);

            List<JSONObject> list = tasks.get(dk);
            if (list == null) continue;
            int chip = 0;
            List<JSONObject> timed = new ArrayList<>();
            for (JSONObject t : list) {
                if (t.optString("tm").isEmpty()) {
                    if (chip < 3) {
                        float y = headH + 2 + chip * 16;
                        cv.drawRoundRect(new RectF(x0 + 3, y, x0 + colW - 3, y + 14), 3, 3, fill(withAlpha(taskColor(t, k), 150)));
                        clipped(cv, t.optString("t"), x0 + 6, y + 10.5f, colW - 12, chipText);
                    }
                    chip++;
                } else {
                    timed.add(t);
                }
            }
            // Lanes, so tasks at the same time sit side by side.
            int[] lane = new int[timed.size()];
            float[] laneEnd = new float[6];
            int lanes = 1;
            for (int i = 0; i < timed.size(); i++) {
                float start = minutes(timed.get(i).optString("tm"));
                int l = 0;
                while (l < laneEnd.length - 1 && laneEnd[l] > start) l++;
                lane[i] = l;
                laneEnd[l] = start + 50;
                lanes = Math.max(lanes, l + 1);
            }
            for (int i = 0; i < timed.size(); i++) {
                JSONObject t = timed.get(i);
                float start = minutes(t.optString("tm")) / 60f;
                float y = gridTop + (start - startHour) * hourH;
                float bh = Math.max(18, hourH * 0.85f);
                if (y + bh < gridTop || y > h) continue;
                float lw = (colW - 6) / lanes;
                float bx = x0 + 3 + lane[i] * lw;
                int base = taskColor(t, k);
                float top = Math.max(gridTop, y);
                cv.drawRoundRect(new RectF(bx, top, bx + lw - 1, Math.min(h, y + bh)), 4, 4, fill(withAlpha(base, 170)));
                clipped(cv, t.optString("t"), bx + 4, top + 11, lw - 8, blockTitle);
                if (bh >= 26) clipped(cv, t.optString("tm"), bx + 4, top + 21, lw - 8, blockTime);
            }
        }
        // The current time, on today's column.
        for (int d = 0; d < days; d++) {
            Calendar day = (Calendar) first.clone();
            day.add(Calendar.DAY_OF_MONTH, d);
            if (!key(day).equals(todayKey)) continue;
            float nowH = now.get(Calendar.HOUR_OF_DAY) + now.get(Calendar.MINUTE) / 60f;
            float y = gridTop + (nowH - startHour) * hourH;
            if (y >= gridTop && y <= h) cv.drawLine(gutter + d * colW, y, gutter + (d + 1) * colW, y, stroke(k.accent, 1.5f));
        }
        return monthTitle(mid, today);
    }

    private static float minutes(String hhmm) {
        try {
            String[] p = hhmm.split(":");
            return Integer.parseInt(p[0]) * 60 + Integer.parseInt(p[1]);
        } catch (Exception e) {
            return 0;
        }
    }

    // ---- Focus time: this week by day and activity ----------------------------------------------------------------

    private static String duration(long ms) {
        long m = Math.round(ms / 60000.0);
        if (m >= 60) return (m / 60) + "h" + String.format(Locale.US, "%02d", m % 60) + "m";
        return m + "m";
    }

    private static String axisLabel(long ms) {
        long m = Math.round(ms / 60000.0);
        if (m == 0) return "0m";
        if (m < 60) return m + "m";
        return (m / 60) + "h";
    }

    private static void drawFocusStats(Canvas cv, float w, float h, JSONObject data, Widgets.Colors k) {
        JSONObject fs = data.optJSONObject("focusStats");
        if (fs == null) fs = new JSONObject();
        long todayMs = fs.optLong("todayMs");
        long weekMs = fs.optLong("weekMs");
        JSONArray days = fs.optJSONArray("days");
        JSONArray acts = fs.optJSONArray("activities");
        float pad = 10;

        cv.drawText("Today", pad, 16, text(k.muted, 12, false));
        cv.drawText(duration(todayMs), pad, 40, text(k.text, 22, true));
        cv.drawText("Week", w / 2f, 16, text(k.muted, 12, false));
        cv.drawText(duration(weekMs), w / 2f, 40, text(k.text, 22, true));

        int shown = acts == null ? 0 : Math.min(6, acts.length());
        float rowH = 30;
        int legendRows = (shown + 1) / 2;
        float legendH = legendRows * rowH;
        float chartTop = 54;
        float chartBottom = h - legendH - 22;
        if (chartBottom - chartTop < 70) {
            // Too small for both: keep the chart.
            legendRows = 0;
            legendH = 0;
            chartBottom = h - 20;
        }
        float axisW = 30;
        float left = pad;
        float right = w - pad - axisW;
        long maxMs = 0;
        for (int i = 0; days != null && i < days.length(); i++) maxMs = Math.max(maxMs, days.optJSONObject(i).optLong("ms"));
        long[] steps = { 1_800_000L, 3_600_000L, 7_200_000L, 14_400_000L, 28_800_000L, 43_200_000L, 57_600_000L, 86_400_000L };
        long axisMax = steps[steps.length - 1];
        for (long s : steps) {
            if (s >= maxMs * 1.05) {
                axisMax = s;
                break;
            }
        }
        Paint grid = stroke(k.track, 0.8f);
        Paint axis = text(k.muted, 10, false);
        for (int i = 0; i <= 2; i++) {
            float y = chartBottom - (chartBottom - chartTop) * i / 2f;
            cv.drawLine(left, y, right + 4, y, grid);
            cv.drawText(axisLabel(axisMax * i / 2), right + 8, y + 3.5f, axis);
        }
        float slot = (right - left) / 7f;
        float barW = slot * 0.56f;
        Paint dayLabel = text(k.muted, 11, false);
        Paint todayLabel = text(k.accent, 11, true);
        for (int d = 0; days != null && d < days.length(); d++) {
            JSONObject day = days.optJSONObject(d);
            float cx = left + slot * d + slot / 2f;
            float y = chartBottom;
            JSONArray parts = day.optJSONArray("parts");
            for (int p = 0; parts != null && p < parts.length(); p++) {
                JSONObject part = parts.optJSONObject(p);
                float ph = (chartBottom - chartTop) * (part.optLong("ms") / (float) axisMax);
                if (ph < 0.8f) continue;
                cv.drawRect(new RectF(cx - barW / 2f, y - ph, cx + barW / 2f, y), fill(PALETTE[part.optInt("a") % PALETTE.length]));
                y -= ph;
            }
            centered(cv, day.optString("label"), cx, chartBottom + 15, d == days.length() - 1 ? todayLabel : dayLabel);
        }
        for (int i = 0; i < shown; i++) {
            JSONObject a = acts.optJSONObject(i);
            float x = pad + (i % 2) * (w / 2f - pad / 2f);
            float y = chartBottom + 26 + (i / 2) * rowH;
            cv.drawCircle(x + 4, y + 9, 4, fill(PALETTE[i % PALETTE.length]));
            clipped(cv, a.optString("name"), x + 14, y + 7, w / 2f - 30, text(k.text, 12, false));
            cv.drawText(duration(a.optLong("ms")), x + 14, y + 20, text(k.muted, 10.5f, false));
        }
        if (days == null || maxMs == 0) {
            centered(cv, "No focus time this week yet", w / 2f, (chartTop + chartBottom) / 2f, text(k.muted, 12, false));
        }
    }

    // ---- One habit as a ring: today's progress, streak and the week ------------------------------------------------------

    private static JSONObject findHabit(JSONObject data, String id) {
        JSONArray habits = data.optJSONArray("habits");
        for (int i = 0; habits != null && i < habits.length(); i++) {
            JSONObject h = habits.optJSONObject(i);
            if (h != null && id.equals(h.optString("id"))) return h;
        }
        return null;
    }

    private static void drawHabitRing(Canvas cv, float w, float h, JSONObject data, Widgets.Colors k, JSONObject habit) {
        if (habit == null) {
            centered(cv, "Choose a habit", w / 2f, h / 2f, text(k.muted, 13, false));
            centered(cv, "(touch and hold, then Reconfigure)", w / 2f, h / 2f + 16, text(k.muted, 10, false));
            return;
        }
        int color;
        try {
            color = Color.parseColor(habit.optString("color", "#4772FA"));
        } catch (Exception e) {
            color = k.accent;
        }
        boolean done = habit.optBoolean("done");
        float goal = Math.max(1, habit.optInt("goal", 1));
        float progress = done ? 1f : Math.min(1f, habit.optInt("value") / goal);

        float cx = w / 2f;
        float radius = Math.min(w * 0.40f, h * 0.36f);
        float cy = radius + 12;
        RectF arc = new RectF(cx - radius, cy - radius, cx + radius, cy + radius);
        Paint track = stroke(k.track, 9);
        track.setStrokeCap(Paint.Cap.ROUND);
        cv.drawArc(arc, 150, 240, false, track);
        if (progress > 0f) {
            Paint p = stroke(color, 9);
            p.setStrokeCap(Paint.Cap.ROUND);
            cv.drawArc(arc, 150, 240 * progress, false, p);
        }
        // The habit's icon in a coloured circle, then its name and streak.
        float ir = radius * 0.34f;
        cv.drawCircle(cx, cy - radius * 0.22f, ir, fill(withAlpha(color, done ? 255 : 90)));
        Paint icon = text(k.text, ir * 1.15f, false);
        centered(cv, habit.optString("icon", "•"), cx, cy - radius * 0.22f + ir * 0.4f, icon);
        Paint name = text(k.text, 13, true);
        String title = habit.optString("name");
        float tw = name.measureText(title);
        if (tw > w - 16) title = title.substring(0, Math.max(1, name.breakText(title, true, w - 16, null)));
        centered(cv, title, cx, cy + radius * 0.42f, name);
        int streak = habit.optInt("streak");
        centered(cv, streak + (streak == 1 ? " Day" : " Days"), cx, cy + radius * 0.42f + 14, text(k.muted, 11, false));

        // The last 7 days: letters, and a dot each (filled when done).
        JSONArray week = habit.optJSONArray("week");
        Calendar day = parse(data.optString("today", ""));
        day.add(Calendar.DAY_OF_MONTH, -6);
        float rowY = h - 24;
        float gap = (w - 24) / 7f;
        Paint letter = text(k.muted, 10, false);
        Paint letterToday = text(color, 10, true);
        for (int i = 0; i < 7; i++) {
            float x = 12 + gap * i + gap / 2f;
            String l = String.valueOf("SMTWTFS".charAt(day.get(Calendar.DAY_OF_WEEK) - 1));
            centered(cv, l, x, rowY, i == 6 ? letterToday : letter);
            String state = week == null ? "off" : week.optString(i, "off");
            cv.drawCircle(x, rowY + 13, 6, fill("done".equals(state) ? color : "missed".equals(state) ? k.track : withAlpha(k.track, 110)));
            day.add(Calendar.DAY_OF_MONTH, 1);
        }
    }
}
