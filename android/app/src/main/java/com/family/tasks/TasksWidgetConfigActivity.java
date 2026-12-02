package com.family.tasks;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.graphics.Typeface;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Asks which view a task widget shows when it is added (and when it is
 * reconfigured): the built-in views, or any folder or list, grouped as Local,
 * Cloud and Shared with me like the app's side panel.
 */
public class TasksWidgetConfigActivity extends Activity {

    private int widgetId = AppWidgetManager.INVALID_APPWIDGET_ID;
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
        setTitle("What should this widget show?");

        ScrollView scroll = new ScrollView(this);
        column = new LinearLayout(this);
        column.setOrientation(LinearLayout.VERTICAL);
        int pad = dp(16);
        column.setPadding(pad, pad, pad, pad);
        scroll.addView(column);
        setContentView(scroll);

        JSONObject data = WidgetStore.data(this);
        heading("Views", null);
        choice("Inbox", "inbox", 0);
        choice("Today", "today", 0);
        choice("Next 7 days", "week", 0);
        choice("All tasks", "all", 0);

        JSONArray lists = data.optJSONArray("lists");
        JSONArray folders = data.optJSONArray("folders");
        if (lists == null) {
            note("Open the app once, so its lists show up here.");
            return;
        }
        place(data, "local", "Local", "On this phone", false);
        place(data, "cloud", "Cloud", "Synced to your account", true);
        place(data, "shared", "Shared with me", "Lists others share with you", true);
    }

    /** One of the app's three places, with its folders and lists. */
    private void place(JSONObject data, String location, String title, String subtitle, boolean needsSignIn) {
        heading(title, subtitle);
        boolean any = false;
        JSONArray folders = data.optJSONArray("folders");
        JSONArray lists = data.optJSONArray("lists");
        try {
            for (int f = 0; folders != null && f < folders.length(); f++) {
                JSONObject folder = folders.getJSONObject(f);
                if (!location.equals(folder.optString("location", "local"))) continue;
                any = true;
                choice("📁 " + folder.optString("name") + "  (whole folder)", "folder:" + folder.optString("id"), 0, folder.optString("name"));
                for (int l = 0; lists != null && l < lists.length(); l++) {
                    JSONObject list = lists.getJSONObject(l);
                    if (folder.optString("id").equals(list.optString("folderId", ""))) {
                        choice(list.optString("name"), "list:" + list.optString("id"), 1);
                    }
                }
            }
            for (int l = 0; lists != null && l < lists.length(); l++) {
                JSONObject list = lists.getJSONObject(l);
                if (list.optBoolean("isInbox") || !location.equals(list.optString("location", "local"))) continue;
                if (!list.optString("folderId", "").isEmpty()) continue;
                any = true;
                choice(list.optString("name"), "list:" + list.optString("id"), 0);
            }
        } catch (Exception ignored) {}
        if (!any) note(needsSignIn ? "Nothing here yet. Cloud and shared lists arrive with sign-in." : "No lists yet.");
    }

    private void heading(String text, String subtitle) {
        TextView h = new TextView(this);
        h.setText(text.toUpperCase());
        h.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        h.setTypeface(Typeface.DEFAULT_BOLD);
        h.setAlpha(0.65f);
        h.setPadding(0, dp(18), 0, dp(2));
        column.addView(h);
        if (subtitle != null) {
            TextView s = new TextView(this);
            s.setText(subtitle);
            s.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
            s.setAlpha(0.55f);
            column.addView(s);
        }
    }

    private void note(String text) {
        TextView n = new TextView(this);
        n.setText(text);
        n.setAlpha(0.6f);
        n.setPadding(0, dp(8), 0, dp(8));
        column.addView(n);
    }

    private void choice(String label, final String key, int indent) {
        choice(label, key, indent, label);
    }

    private void choice(String label, final String key, int indent, final String title) {
        TextView row = new TextView(this);
        row.setText(label);
        row.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setMinHeight(dp(48));
        row.setPadding(dp(indent * 20), 0, 0, 0);
        row.setClickable(true);
        row.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                pick(key, title);
            }
        });
        column.addView(row);
    }

    private void pick(String key, String title) {
        String shownTitle = title;
        switch (key) {
            case "inbox":
            case "today":
            case "week":
            case "all":
                shownTitle = Widgets.builtinTitle(key);
                break;
            default:
                break;
        }
        WidgetStore.saveConfig(this, widgetId, key, shownTitle);
        AppWidgetManager manager = AppWidgetManager.getInstance(this);
        Widgets.update(this, manager, widgetId, Widgets.TYPE_TASKS);
        setResult(RESULT_OK, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId));
        finish();
    }

    private int dp(int v) {
        return (int) (v * getResources().getDisplayMetrics().density + 0.5f);
    }
}
