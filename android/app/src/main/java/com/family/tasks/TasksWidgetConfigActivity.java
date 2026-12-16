package com.family.tasks;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * "Choose List": a sheet from the bottom with the built-in views, then Local,
 * Cloud (which has the lists shared with me too), each with its folders (tap the arrow to open one)
 * and lists. Shown when a Tasks widget is added, when it is reconfigured, and
 * when its title is tapped. The current choice has a check.
 */
public class TasksWidgetConfigActivity extends Activity {

    private int widgetId = AppWidgetManager.INVALID_APPWIDGET_ID;
    private Widgets.Colors colors;
    private String current = "inbox";
    private LinearLayout column;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setResult(RESULT_CANCELED);
        Bundle extras = getIntent().getExtras();
        if (extras != null) widgetId = extras.getInt(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        if (widgetId == AppWidgetManager.INVALID_APPWIDGET_ID) {
            finish();
            return;
        }
        JSONObject data = WidgetStore.data(this);
        colors = Widgets.Colors.of(this, data);
        current = WidgetStore.config(this, widgetId).optString("key", "inbox");

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(0x99000000);
        root.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                finish();
            }
        });

        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(colors.bg);
        float r = dp(26);
        bg.setCornerRadii(new float[] { r, r, r, r, 0, 0, 0, 0 });
        card.setBackground(bg);
        card.setPadding(dp(22), dp(20), dp(22), dp(12));
        card.setClickable(true);
        // As tall as its contents, up to a little over half the screen (it scrolls beyond that).
        root.addView(card, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM));
        final int maxList = (int) (getResources().getDisplayMetrics().heightPixels * 0.55f);

        TextView title = new TextView(this);
        title.setText("Choose List");
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setTextColor(colors.text);
        title.setPadding(0, 0, 0, dp(10));
        card.addView(title);

        ScrollView scroll = new ScrollView(this) {
            @Override
            protected void onMeasure(int widthSpec, int heightSpec) {
                super.onMeasure(widthSpec, MeasureSpec.makeMeasureSpec(maxList, MeasureSpec.AT_MOST));
            }
        };
        column = new LinearLayout(this);
        column.setOrientation(LinearLayout.VERTICAL);
        scroll.addView(column);
        card.addView(scroll, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        TextView cancel = new TextView(this);
        cancel.setText("Cancel");
        cancel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        cancel.setTypeface(Typeface.DEFAULT_BOLD);
        cancel.setTextColor(colors.accent);
        cancel.setGravity(Gravity.CENTER_VERTICAL | Gravity.END);
        cancel.setPadding(dp(8), dp(12), dp(8), dp(12));
        cancel.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                finish();
            }
        });
        card.addView(cancel, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        setContentView(root);

        choice("📥", "Inbox", "inbox", 0);
        choice("☀️", "Today", "today", 0);
        choice("📅", "Next 7 days", "week", 0);
        choice("☰", "All tasks", "all", 0);
        if (data.optJSONArray("lists") == null) {
            note("Open the app once, so its lists show up here.");
            return;
        }
        place(data, "local", "Local", "On this phone", false);
        place(data, "cloud", "Cloud", "Your account, and lists shared with you", true);
    }

    /** One of the app's two places, with its folders and lists. */
    private void place(JSONObject data, String location, String title, String subtitle, boolean needsSignIn) {
        heading(title, subtitle);
        boolean any = false;
        JSONArray folders = data.optJSONArray("folders");
        JSONArray lists = data.optJSONArray("lists");
        java.util.Set<String> folderIds = new java.util.HashSet<>();
        for (int f = 0; folders != null && f < folders.length(); f++) {
            JSONObject folder = folders.optJSONObject(f);
            if (folder != null && Widgets.inPlace(folder, location)) folderIds.add(folder.optString("id"));
        }
        try {
            for (int f = 0; folders != null && f < folders.length(); f++) {
                JSONObject folder = folders.getJSONObject(f);
                if (!Widgets.inPlace(folder, location)) continue;
                any = true;
                String folderId = folder.optString("id");
                LinearLayout inside = new LinearLayout(this);
                inside.setOrientation(LinearLayout.VERTICAL);
                boolean hasCurrent = ("folder:" + folderId).equals(current);
                for (int l = 0; lists != null && l < lists.length(); l++) {
                    JSONObject list = lists.getJSONObject(l);
                    if (Widgets.inPlace(list, location) && folderId.equals(Widgets.shownFolder(list, folderIds))) {
                        String key = "list:" + list.optString("id");
                        if (key.equals(current)) hasCurrent = true;
                        inside.addView(row("☰", list.optString("name"), key, 1, null));
                    }
                }
                inside.setVisibility(hasCurrent ? View.VISIBLE : View.GONE);
                column.addView(row("📁", folder.optString("name"), "folder:" + folderId, 0, inside));
                column.addView(inside);
            }
            for (int l = 0; lists != null && l < lists.length(); l++) {
                JSONObject list = lists.getJSONObject(l);
                if (list.optBoolean("isInbox") || !Widgets.inPlace(list, location)) continue;
                if (!Widgets.shownFolder(list, folderIds).isEmpty()) continue;
                any = true;
                choice("☰", list.optString("name"), "list:" + list.optString("id"), 0);
            }
        } catch (Exception ignored) {}
        if (!any) note(needsSignIn ? "Nothing here yet. Cloud and shared lists arrive with sign-in." : "No lists yet.");
    }

    private void heading(String text, String subtitle) {
        TextView h = new TextView(this);
        h.setText(text.toUpperCase());
        h.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        h.setTypeface(Typeface.DEFAULT_BOLD);
        h.setTextColor(colors.muted);
        h.setPadding(0, dp(18), 0, dp(2));
        column.addView(h);
        if (subtitle != null) {
            TextView s = new TextView(this);
            s.setText(subtitle);
            s.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
            s.setTextColor(colors.muted);
            column.addView(s);
        }
    }

    private void note(String text) {
        TextView n = new TextView(this);
        n.setText(text);
        n.setTextColor(colors.muted);
        n.setPadding(0, dp(8), 0, dp(8));
        column.addView(n);
    }

    private void choice(String icon, String label, String key, int indent) {
        column.addView(row(icon, label, key, indent, null));
    }

    /**
     * A row: icon, name, and a check when it is the current choice. A folder
     * (children != null) also has an arrow that shows or hides its lists.
     */
    private View row(String icon, final String label, final String key, int indent, final LinearLayout children) {
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setMinimumHeight(dp(46));
        row.setPadding(dp(indent * 22), 0, 0, 0);

        TextView ic = new TextView(this);
        ic.setText(icon);
        ic.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        ic.setTextColor(colors.muted);
        ic.setGravity(Gravity.CENTER);
        row.addView(ic, new LinearLayout.LayoutParams(dp(36), LinearLayout.LayoutParams.WRAP_CONTENT));

        TextView name = new TextView(this);
        name.setText(label);
        name.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        name.setTextColor(colors.text);
        name.setSingleLine(true);
        name.setEllipsize(android.text.TextUtils.TruncateAt.END);
        name.setPadding(dp(8), 0, 0, 0);
        row.addView(name, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        if (key.equals(current)) {
            TextView check = new TextView(this);
            check.setText("✓");
            check.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
            check.setTextColor(colors.accent);
            check.setGravity(Gravity.CENTER);
            row.addView(check, new LinearLayout.LayoutParams(dp(36), LinearLayout.LayoutParams.WRAP_CONTENT));
        }
        row.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                pick(key, label);
            }
        });
        if (children != null) {
            final TextView arrow = new TextView(this);
            arrow.setText(children.getVisibility() == View.VISIBLE ? "▴" : "▾");
            arrow.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
            arrow.setTextColor(colors.muted);
            arrow.setGravity(Gravity.CENTER);
            arrow.setOnClickListener(new View.OnClickListener() {
                @Override
                public void onClick(View v) {
                    boolean open = children.getVisibility() == View.VISIBLE;
                    children.setVisibility(open ? View.GONE : View.VISIBLE);
                    arrow.setText(open ? "▾" : "▴");
                }
            });
            row.addView(arrow, new LinearLayout.LayoutParams(dp(48), dp(46)));
        }
        return row;
    }

    private void pick(String key, String title) {
        String shown = title;
        switch (key) {
            case "inbox":
            case "today":
            case "week":
            case "all":
                shown = Widgets.builtinTitle(key);
                break;
            default:
                break;
        }
        WidgetStore.saveConfig(this, widgetId, key, shown);
        Widgets.update(this, AppWidgetManager.getInstance(this), widgetId, Widgets.typeOf(this, widgetId));
        setResult(RESULT_OK, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId));
        finish();
    }

    private int dp(int v) {
        return (int) (v * getResources().getDisplayMetrics().density + 0.5f);
    }
}
