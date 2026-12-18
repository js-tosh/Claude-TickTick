package com.family.tasks;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;

/**
 * Every widget button lands here. It has no screen: it does what the button
 * says (complete a task, check in a habit, pause the timer, or open the app
 * to something) and closes. Going through an activity, not a receiver, is
 * what lets a button open the app from a widget on current Android versions.
 */
public class WidgetActionActivity extends Activity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        try {
            handle(getIntent());
        } catch (Exception ignored) {
            // A widget button that fails does nothing rather than crash.
        }
        finish();
        overridePendingTransition(0, 0);
    }

    private void handle(Intent in) {
        String op = in.getStringExtra("op");
        if (op == null) return;
        switch (op) {
            case "open":
                open(in);
                break;
            case "taskDone": {
                String taskId = in.getStringExtra("taskId");
                if (taskId != null) NotificationActions.completeFromWidget(this, taskId);
                break;
            }
            case "calNav": {
                // ‹ › on a calendar or timeline widget (delta 0: back to today).
                int widgetId = Integer.parseInt(String.valueOf(in.getStringExtra("widgetId")));
                int delta = Integer.parseInt(String.valueOf(in.getStringExtra("delta")));
                WidgetStore.setOffset(this, widgetId, delta == 0 ? 0 : WidgetStore.offset(this, widgetId) + delta);
                Widgets.refreshOne(this, widgetId);
                break;
            }
            case "habitCheck": {
                String habitId = in.getStringExtra("habitId");
                if (habitId != null) NotificationActions.checkInFromWidget(this, habitId);
                break;
            }
            case "focus": {
                String actionId = in.getStringExtra("actionId");
                if (actionId != null) NotificationActions.focusButton(this, actionId);
                break;
            }
            default:
                break;
        }
    }

    /** Open the app, and tell it what to do (a task, quick add, start focus, ...). */
    private void open(Intent in) {
        Intent launch = getPackageManager().getLaunchIntentForPackage(getPackageName());
        if (launch == null) launch = new Intent(this, MainActivity.class);
        for (String key : new String[] { "launchAction", "taskId", "habitId", "viewKey" }) {
            String value = in.getStringExtra(key);
            if (value != null) launch.putExtra(key, value);
        }
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        startActivity(launch);
    }
}
