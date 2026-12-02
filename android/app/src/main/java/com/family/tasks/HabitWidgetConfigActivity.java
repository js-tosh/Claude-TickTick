package com.family.tasks;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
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

/** Asks which habit a check-in ring widget shows (when added, and when reconfigured). */
public class HabitWidgetConfigActivity extends Activity {

    private int widgetId = AppWidgetManager.INVALID_APPWIDGET_ID;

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
        Widgets.Colors k = Widgets.Colors.of(this, data);
        String current = WidgetStore.config(this, widgetId).optString("key", "");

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
        bg.setColor(k.bg);
        float r = dp(26);
        bg.setCornerRadii(new float[] { r, r, r, r, 0, 0, 0, 0 });
        card.setBackground(bg);
        card.setPadding(dp(22), dp(20), dp(22), dp(12));
        card.setClickable(true);
        root.addView(card, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM));

        TextView title = new TextView(this);
        title.setText("Choose a habit");
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setTextColor(k.text);
        title.setPadding(0, 0, 0, dp(10));
        card.addView(title);

        ScrollView scroll = new ScrollView(this);
        LinearLayout column = new LinearLayout(this);
        column.setOrientation(LinearLayout.VERTICAL);
        scroll.addView(column);
        card.addView(scroll, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        JSONArray habits = data.optJSONArray("habits");
        if (habits == null || habits.length() == 0) {
            TextView none = new TextView(this);
            none.setText("No habits yet. Add one in the app, then add this widget again.");
            none.setTextColor(k.muted);
            none.setPadding(0, dp(8), 0, dp(16));
            column.addView(none);
        }
        for (int i = 0; habits != null && i < habits.length(); i++) {
            final JSONObject h = habits.optJSONObject(i);
            if (h == null) continue;
            TextView row = new TextView(this);
            boolean on = h.optString("id").equals(current);
            row.setText(h.optString("icon", "•") + "   " + h.optString("name") + (on ? "   ✓" : ""));
            row.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
            row.setTextColor(on ? k.accent : k.text);
            row.setGravity(Gravity.CENTER_VERTICAL);
            row.setMinimumHeight(dp(54));
            row.setOnClickListener(new View.OnClickListener() {
                @Override
                public void onClick(View v) {
                    WidgetStore.saveConfig(HabitWidgetConfigActivity.this, widgetId, h.optString("id"), h.optString("name"));
                    Widgets.update(HabitWidgetConfigActivity.this, AppWidgetManager.getInstance(HabitWidgetConfigActivity.this), widgetId, Widgets.TYPE_HABIT_RING);
                    setResult(RESULT_OK, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId));
                    finish();
                }
            });
            column.addView(row);
        }
        TextView cancel = new TextView(this);
        cancel.setText("Cancel");
        cancel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        cancel.setTypeface(Typeface.DEFAULT_BOLD);
        cancel.setTextColor(k.accent);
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
    }

    private int dp(int v) {
        return (int) (v * getResources().getDisplayMetrics().density + 0.5f);
    }
}
