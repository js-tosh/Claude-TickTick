package com.family.tasks;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.DialogInterface;
import android.os.Bundle;

/**
 * "Snooze this reminder?" with 15 minutes, 30 minutes, 1 hour and 1 day.
 * Opened by the "Snooze…" button of a task's "still open" notification, and
 * shown over whatever is on screen (including the lock screen's unlock prompt).
 */
public class SnoozeActivity extends Activity {

    private static final String[] LABELS = { "15 minutes", "30 minutes", "1 hour", "1 day" };
    private static final int[] MINUTES = { 15, 30, 60, 1440 };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        final int notifId = getIntent().getIntExtra("notifId", -1);
        final String taskId = String.valueOf(getIntent().getStringExtra("taskId"));
        final String title = getIntent().getStringExtra("title") == null ? "Task" : getIntent().getStringExtra("title");
        final String followIds = getIntent().getStringExtra("followIds") == null ? "[]" : getIntent().getStringExtra("followIds");
        final boolean note = getIntent().getBooleanExtra("note", false);

        new AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert)
            .setTitle("Snooze \"" + title + "\"?")
            .setItems(LABELS, new DialogInterface.OnClickListener() {
                @Override
                public void onClick(DialogInterface dialog, int which) {
                    NotificationActions.snoozeFromDialog(getApplicationContext(), notifId, taskId, title, followIds, note, MINUTES[which]);
                    finish();
                }
            })
            .setNegativeButton("Not now", new DialogInterface.OnClickListener() {
                @Override
                public void onClick(DialogInterface dialog, int which) {
                    finish();
                }
            })
            .setOnCancelListener(new DialogInterface.OnCancelListener() {
                @Override
                public void onCancel(DialogInterface dialog) {
                    finish();
                }
            })
            .show();
    }
}
