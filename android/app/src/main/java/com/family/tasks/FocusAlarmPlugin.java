package com.family.tasks;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.media.AudioAttributes;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import java.io.File;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import org.json.JSONArray;
import org.json.JSONObject;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Small native helper for the focus timer's alarm:
 *  - lists the phone's ringtones, alarm and notification sounds,
 *  - previews one,
 *  - creates the alarm notification channel with a chosen sound
 *    (on Android 8+ the sound belongs to the channel, not the notification),
 *  - opens the channel's page in Android settings,
 *  - rings a showing alarm again a few seconds later (FocusRingReceiver),
 *  - checks and asks for permission to run in the background, which some
 *    phones need before reminders can ring while the app is closed.
 */
@CapacitorPlugin(name = "FocusAlarm")
public class FocusAlarmPlugin extends Plugin {

    private Ringtone preview;

    /** The running app's plugin, so a notification button can tell the app straight away. */
    private static FocusAlarmPlugin instance;

    @Override
    public void load() {
        instance = this;
    }

    /** What the app was opened to do (from a widget or a notification), until the app has read it. */
    private static JSObject pendingLaunch;

    /** Called by MainActivity for every intent that opens the app. */
    static void onLaunchIntent(android.content.Intent intent) {
        if (intent == null) return;
        String action = intent.getStringExtra("launchAction");
        if (action == null || action.isEmpty()) return;
        JSObject launch = new JSObject();
        launch.put("action", action);
        String taskId = intent.getStringExtra("taskId");
        String habitId = intent.getStringExtra("habitId");
        if (taskId != null) launch.put("taskId", taskId);
        if (habitId != null) launch.put("habitId", habitId);
        String viewKey = intent.getStringExtra("viewKey");
        if (viewKey != null) launch.put("viewKey", viewKey);
        // Read once: opening the app again (or rotating it) must not repeat it.
        intent.removeExtra("launchAction");
        intent.removeExtra("taskId");
        intent.removeExtra("habitId");
        intent.removeExtra("viewKey");
        pendingLaunch = launch;
        FocusAlarmPlugin p = instance;
        if (p != null) p.notifyListeners("launchAction", launch, true);
    }

    /** Tell the app (if it is running) that notification buttons queued changes for it. */
    static void emitQueued() {
        FocusAlarmPlugin p = instance;
        if (p != null) p.notifyListeners("queuedActions", new JSObject(), true);
    }

    private static AudioAttributes alarmAttributes() {
        return new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ALARM)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build();
    }

    /** Reminders play at notification volume; the focus alarm at alarm volume. */
    private static AudioAttributes attributesFor(String usage) {
        if ("notification".equals(usage)) {
            return new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();
        }
        return alarmAttributes();
    }

    @PluginMethod
    public void listRingtones(PluginCall call) {
        JSArray out = new JSArray();
        int[] types = { RingtoneManager.TYPE_ALARM, RingtoneManager.TYPE_NOTIFICATION, RingtoneManager.TYPE_RINGTONE };
        String[] groups = { "alarm", "notification", "ringtone" };
        for (int i = 0; i < types.length; i++) {
            try {
                RingtoneManager manager = new RingtoneManager(getContext());
                manager.setType(types[i]);
                Cursor cursor = manager.getCursor();
                if (cursor == null) continue;
                int position = 0;
                while (cursor.moveToNext()) {
                    Uri uri = manager.getRingtoneUri(position);
                    String title = cursor.getString(RingtoneManager.TITLE_COLUMN_INDEX);
                    if (uri != null && title != null) {
                        JSObject item = new JSObject();
                        item.put("title", title);
                        item.put("uri", uri.toString());
                        item.put("group", groups[i]);
                        out.put(item);
                    }
                    position++;
                }
            } catch (Exception ignored) {
                // A missing provider on some phones just means fewer sounds to pick from.
            }
        }
        JSObject result = new JSObject();
        result.put("ringtones", out);
        call.resolve(result);
    }

    @PluginMethod
    public void preview(PluginCall call) {
        stopPreviewInternal();
        String uri = call.getString("uri");
        if (uri == null || uri.isEmpty()) {
            call.resolve();
            return;
        }
        try {
            preview = RingtoneManager.getRingtone(getContext(), Uri.parse(uri));
            if (preview != null) {
                preview.setAudioAttributes(attributesFor(call.getString("usage", "alarm")));
                preview.play();
            }
        } catch (Exception e) {
            call.reject("Could not play that sound: " + e.getMessage());
            return;
        }
        call.resolve();
    }

    @PluginMethod
    public void stopPreview(PluginCall call) {
        stopPreviewInternal();
        call.resolve();
    }

    private void stopPreviewInternal() {
        if (preview != null) {
            try {
                preview.stop();
            } catch (Exception ignored) {}
            preview = null;
        }
    }

    @Override
    protected void handleOnPause() {
        stopPreviewInternal();
        super.handleOnPause();
    }

    /**
     * Create the channel if it does not exist yet (a channel's sound cannot
     * change afterwards, so each sound has its own channel). usage "alarm"
     * (focus timer: alarm volume, the app's chime by default) or "notification"
     * (reminders: notification volume, the phone's notification sound by
     * default). group "task" / "habit" / "focus" remembers the channel for
     * notifications posted from here.
     */
    @PluginMethod
    public void ensureChannel(PluginCall call) {
        String id = call.getString("id");
        String group = call.getString("group");
        if (id != null && group != null) NotificationActions.setChannel(getContext(), group, id);
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            call.resolve();
            return;
        }
        if (id == null || id.isEmpty()) {
            call.reject("id is required");
            return;
        }
        String usage = call.getString("usage", "alarm");
        NotificationManager manager = (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager.getNotificationChannel(id) == null) {
            NotificationChannel channel = new NotificationChannel(id, call.getString("name", "Focus timer alarm"), NotificationManager.IMPORTANCE_HIGH);
            channel.setDescription(call.getString("description", ""));
            channel.enableVibration(true);
            channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            String sound = call.getString("soundUri");
            Uri soundUri;
            if (sound != null && !sound.isEmpty()) soundUri = Uri.parse(sound);
            else if ("notification".equals(usage)) soundUri = Settings.System.DEFAULT_NOTIFICATION_URI;
            else soundUri = Uri.parse("android.resource://" + getContext().getPackageName() + "/raw/focus_alarm");
            channel.setSound(soundUri, attributesFor(usage));
            manager.createNotificationChannel(channel);
        }
        call.resolve();
    }

    @PluginMethod
    public void deleteChannel(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            String id = call.getString("id");
            if (id != null && !id.isEmpty()) {
                NotificationManager manager = (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
                try {
                    manager.deleteNotificationChannel(id);
                } catch (Exception ignored) {}
            }
        }
        call.resolve();
    }

    /** Open this channel's page in Android settings (sound, vibration, importance). */
    @PluginMethod
    public void openChannelSettings(PluginCall call) {
        Intent intent;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            intent = new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS);
            intent.putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
            intent.putExtra(Settings.EXTRA_CHANNEL_ID, call.getString("id", ""));
        } else {
            intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            intent.setData(Uri.parse("package:" + getContext().getPackageName()));
        }
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not open settings: " + e.getMessage());
        }
    }

    /** Times (ms since epoch) at which to ring the showing focus alarm again. */
    @PluginMethod
    public void scheduleRings(PluginCall call) {
        JSONArray at = call.getArray("at");
        long[] times = new long[at == null ? 0 : at.length()];
        for (int i = 0; i < times.length; i++) times[i] = at.optLong(i, 0);
        FocusRingReceiver.schedule(getContext(), times);
        call.resolve();
    }

    /** Stops the extra rings and any focus alarm started from a notification button. */
    @PluginMethod
    public void cancelRings(PluginCall call) {
        FocusRingReceiver.cancel(getContext());
        NotificationActions.clearFocus(getContext());
        call.resolve();
    }

    /**
     * Re-post each notification just after it appears, with buttons that work
     * without opening the app (see NotificationActions). Replaces the group's
     * earlier ones. items: [{ id, at, actions: [{ id, title, open? }], extra }]
     */
    @PluginMethod
    public void setButtonFixes(PluginCall call) {
        String group = call.getString("group", "");
        NotificationActions.cancelFixes(getContext(), group);
        JSONArray items = call.getArray("items");
        if (items != null) {
            for (int i = 0; i < items.length(); i++) {
                org.json.JSONObject it = items.optJSONObject(i);
                if (it == null) continue;
                JSONArray actions = it.optJSONArray("actions");
                org.json.JSONObject extra = it.optJSONObject("extra");
                NotificationActions.scheduleFix(
                    getContext(),
                    group,
                    it.optInt("id"),
                    it.optLong("at") + 1000,
                    actions == null ? new JSONArray() : actions,
                    extra == null ? new org.json.JSONObject() : extra
                );
            }
        }
        call.resolve();
    }

    /** The focus phases that follow the showing alarm, for a "Start break" pressed on the watch. */
    @PluginMethod
    public void setFocusPlan(PluginCall call) {
        JSObject plan = call.getObject("plan");
        NotificationActions.setFocusPlan(getContext(), plan == null ? null : plan.toString());
        call.resolve();
    }

    /** The running session for the "timer running" notification; status null removes it. */
    @PluginMethod
    public void setFocusStatus(PluginCall call) {
        JSObject status = call.getObject("status");
        JSObject plan = call.getObject("plan");
        if (status != null && plan != null) NotificationActions.setFocusPlan(getContext(), plan.toString());
        NotificationActions.setFocusStatus(getContext(), status);
        call.resolve();
    }

    /** Changes made from notification buttons since the app last looked (and empties the list). */
    @PluginMethod
    public void takeQueuedActions(PluginCall call) {
        JSObject result = new JSObject();
        result.put("actions", NotificationActions.takeQueue(getContext()));
        call.resolve(result);
    }

    /** What the app was opened to do, if anything (a widget button, a task reminder): returned once. */
    @PluginMethod
    public void takeLaunchAction(PluginCall call) {
        JSObject result = new JSObject();
        if (pendingLaunch != null) result.put("launch", pendingLaunch);
        pendingLaunch = null;
        call.resolve(result);
    }

    /** The app's snapshot for the home-screen widgets (tasks per view, habits, palette). */
    @PluginMethod
    public void setWidgetData(PluginCall call) {
        String json = call.getString("json");
        if (json != null) {
            WidgetStore.save(getContext(), json);
            Widgets.updateAll(getContext());
        }
        call.resolve();
    }

    /** Every notification id planned per task, {taskId: [ids]}. */
    @PluginMethod
    public void setTaskAlarmIds(PluginCall call) {
        JSObject ids = call.getObject("ids");
        NotificationActions.setTaskAlarmIds(getContext(), ids == null ? "{}" : ids.toString());
        call.resolve();
    }

    /**
     * Watch for tasks assigned to the signed-in account while the app is closed (AssignmentCheck).
     * { uid, refreshToken, apiKey, projectId, lists: [shared list ids], names: {uid: name} }; an empty uid stops it.
     */
    @PluginMethod
    public void setAssignmentWatch(PluginCall call) {
        try {
            JSONObject cfg = new JSONObject()
                .put("uid", call.getString("uid", ""))
                .put("refreshToken", call.getString("refreshToken", ""))
                .put("apiKey", call.getString("apiKey", ""))
                .put("projectId", call.getString("projectId", ""));
            JSArray lists = call.getArray("lists");
            if (lists != null) cfg.put("lists", lists);
            JSObject names = call.getObject("names");
            if (names != null) cfg.put("names", names);
            AssignmentCheck.configure(getContext(), cfg);
        } catch (Exception e) {
            call.reject("Could not set up the assignment check");
            return;
        }
        call.resolve();
    }

    /** The app announced these assignments itself: { seen: {taskId: assignedAt} }. */
    @PluginMethod
    public void markAssignmentsSeen(PluginCall call) {
        JSObject seen = call.getObject("seen");
        if (seen != null) AssignmentCheck.markSeen(getContext(), seen);
        call.resolve();
    }

    /** Assignments already announced (here or by the background check): task id → when assigned. */
    @PluginMethod
    public void pushToken(PluginCall call) {
        // This phone's push address (PushService.java), for the app to save in the cloud.
        try {
            com.google.firebase.messaging.FirebaseMessaging.getInstance().getToken()
                .addOnSuccessListener(token -> {
                    JSObject out = new JSObject();
                    out.put("token", token == null ? "" : token);
                    call.resolve(out);
                })
                .addOnFailureListener(e -> call.reject("No push address: " + e.getMessage()));
        } catch (Exception e) {
            call.reject("No push address: " + e.getMessage());
        }
    }

    @PluginMethod
    public void assignmentsSeen(PluginCall call) {
        JSObject out = new JSObject();
        try {
            out.put("seen", new JSObject(AssignmentCheck.seen(getContext()).toString()));
        } catch (Exception e) {
            out.put("seen", new JSObject());
        }
        call.resolve(out);
    }

    /** The app is about to plan task reminders itself: drop those posted from a watch or lock screen. */
    @PluginMethod
    public void cancelNativeTaskPosts(PluginCall call) {
        NotificationActions.cancelAllTaskPosts(getContext());
        call.resolve();
    }

    @PluginMethod
    public void cancelTaskSnooze(PluginCall call) {
        NotificationActions.cancelSnooze(getContext(), call.getString("taskId", ""));
        call.resolve();
    }

    /** Whether Android may hold back this app's alarms while it is closed. */
    @PluginMethod
    public void backgroundStatus(PluginCall call) {
        JSObject result = new JSObject();
        boolean unrestricted = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
            unrestricted = pm == null || pm.isIgnoringBatteryOptimizations(getContext().getPackageName());
        }
        boolean exact = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            android.app.AlarmManager alarms = (android.app.AlarmManager) getContext().getSystemService(Context.ALARM_SERVICE);
            exact = alarms == null || alarms.canScheduleExactAlarms();
        }
        result.put("unrestricted", unrestricted);
        result.put("exactAlarms", exact);
        call.resolve(result);
    }

    /**
     * The app's page in Android settings, where Battery → Unrestricted lets reminders ring while
     * the app is closed. (Asking with Android's own prompt needs a permission Google Play only
     * allows for a few kinds of apps.)
     */
    @PluginMethod
    public void requestUnrestricted(PluginCall call) {
        openAppDetails(call);
    }

    /** Android 12+: the "Alarms & reminders" switch for this app, so reminders ring on the minute. */
    @PluginMethod
    public void requestExactAlarms(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            call.resolve();
            return;
        }
        Intent ask = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM);
        ask.setData(Uri.parse("package:" + getContext().getPackageName()));
        ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(ask);
            call.resolve();
        } catch (Exception e) {
            openAppDetails(call);
        }
    }

    /** The app's page in Android settings (battery, notifications, "pause app activity"). */
    @PluginMethod
    public void openAppSettings(PluginCall call) {
        openAppDetails(call);
    }

    private void openAppDetails(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
        intent.setData(Uri.parse("package:" + getContext().getPackageName()));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not open settings: " + e.getMessage());
        }
    }

    /**
     * Open a file the app wrote to its cache (an attachment) in another app: the
     * phone's gallery, PDF viewer, and so on. Rejects with "NO_APP" when nothing
     * on the phone can open that kind of file.
     */
    @PluginMethod
    public void openFile(PluginCall call) {
        String path = call.getString("uri");
        String mime = call.getString("mime");
        if (path == null || path.isEmpty()) {
            call.reject("No file given");
            return;
        }
        try {
            String local = path.startsWith("file:") ? Uri.parse(path).getPath() : path;
            File cache = getContext().getCacheDir().getCanonicalFile();
            File file = new File(local).getCanonicalFile();
            // Only files in the app's own cache, never anything else on the phone.
            if (!file.getPath().startsWith(cache.getPath() + File.separator) || !file.isFile()) {
                call.reject("Not a file the app wrote");
                return;
            }
            Uri content = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
            Intent view = new Intent(Intent.ACTION_VIEW);
            view.setDataAndType(content, mime == null || mime.isEmpty() ? "*/*" : mime);
            view.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(view);
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("No app can open this file", "NO_APP");
        } catch (Exception e) {
            call.reject("Could not open the file: " + e.getMessage());
        }
    }
}
