package com.family.tasks;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Build;
import android.service.notification.StatusBarNotification;
import java.util.ArrayList;
import java.util.Iterator;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Notification buttons that work without opening the app, so they can be
 * pressed on a watch (notifications are mirrored to Wear OS) or on the lock
 * screen. The notification plugin's own buttons open the app; a second after
 * a notification appears, FIX re-posts it with buttons that send a broadcast
 * here instead. A button then:
 *  - does what it can natively right away (dismiss, snooze, schedule the next
 *    focus-timer alarm), and
 *  - queues the change for the app (task done, habit checked in, timer phase
 *    confirmed at a given time), which applies it the next time it runs, or
 *    at once if it is running (FocusAlarmPlugin.emitQueued).
 */
public class NotificationActions extends BroadcastReceiver {

    static final String ACTION_FIX = "com.family.tasks.NOTIFICATION_FIX";
    static final String ACTION_BUTTON = "com.family.tasks.NOTIFICATION_BUTTON";
    static final String ACTION_POST = "com.family.tasks.NOTIFICATION_POST";

    private static final String PREFS = "notification_actions";
    private static final String QUEUE = "queue";
    private static final String FOCUS_PLAN = "focusPlan";
    private static final String TASK_POSTS = "taskPosts";
    private static final String TASK_POST_COUNTER = "taskPostCounter";
    private static final String TASK_ALARM_IDS = "taskAlarmIds";

    /** Focus alarm notifications posted from here (src/lib/notifications.ts keeps clear of them). */
    static final int NATIVE_FOCUS_ID = 1976;
    static final int FOCUS_REPEATS = 12;
    static final long REPEAT_MS = 5 * 60_000L;
    static final long RING_GAP_MS = 20_000L;
    static final int RINGS = 3;
    static final int BREAK_MIN = 5;
    /** Reminders, snoozes and follow-ups posted from here (the app's own scheduling uses 10000-19999 and 30000-39999). */
    static final int NATIVE_TASK_ID_BASE = 23000;
    /** Task reminders' channel until the app says otherwise (each reminder sound has its own channel). */
    static final String DEFAULT_TASK_CHANNEL = "task-reminders";
    static final int QUICK_SNOOZE_MIN = 15;
    /** Up to this many "still open, snooze?" follow-ups, this far apart (src/lib/taskReminders.ts). */
    static final int FOLLOW_UPS = 3;
    static final long FOLLOW_UP_MS = 15 * 60_000L;

    // -------------------------------------------------------------------------

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        if (action == null) return;
        try {
            if (action.startsWith(ACTION_FIX)) fix(context, intent);
            else if (action.startsWith(ACTION_BUTTON)) button(context, intent);
            else if (action.startsWith(ACTION_POST)) post(context, intent);
        } catch (Exception ignored) {
            // A failed extra step must never crash the app in the background.
        }
    }

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static NotificationManager nm(Context c) {
        return (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
    }

    private static int immutable() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0;
    }

    private static StatusBarNotification active(Context c, int id) {
        for (StatusBarNotification sbn : nm(c).getActiveNotifications()) if (sbn.getId() == id) return sbn;
        return null;
    }

    // ---- Re-posting with background buttons -------------------------------

    /** Ask for FIX at `at` (just after the plugin shows notification `id`). */
    static void scheduleFix(Context c, String group, int id, long at, JSONArray actions, JSONObject extra) {
        Intent i = new Intent(c, NotificationActions.class).setAction(ACTION_FIX + ":" + id);
        i.putExtra("id", id);
        i.putExtra("actions", actions.toString());
        i.putExtra("extra", extra.toString());
        PendingIntent pi = PendingIntent.getBroadcast(c, id, i, PendingIntent.FLAG_UPDATE_CURRENT | immutable());
        setAlarm(c, at, pi);
        SharedPreferences p = prefs(c);
        String key = "fix:" + group;
        String ids = p.getString(key, "");
        p.edit().putString(key, ids.isEmpty() ? String.valueOf(id) : ids + "," + id).apply();
    }

    static void cancelFixes(Context c, String group) {
        SharedPreferences p = prefs(c);
        String key = "fix:" + group;
        for (String s : p.getString(key, "").split(",")) {
            if (s.isEmpty()) continue;
            int id = Integer.parseInt(s);
            Intent i = new Intent(c, NotificationActions.class).setAction(ACTION_FIX + ":" + id);
            cancelAlarm(c, PendingIntent.getBroadcast(c, id, i, PendingIntent.FLAG_NO_CREATE | immutable()));
        }
        p.edit().remove(key).apply();
    }

    private void fix(Context c, Intent intent) throws Exception {
        int id = intent.getIntExtra("id", -1);
        JSONObject extra = new JSONObject(intent.getStringExtra("extra"));
        if ("focus".equals(extra.optString("kind"))) markWaiting(c);
        StatusBarNotification sbn = active(c, id);
        if (sbn == null) return;
        JSONArray actions = new JSONArray(intent.getStringExtra("actions"));
        Notification.Builder b = Notification.Builder.recoverBuilder(c, sbn.getNotification());
        b.setActions(buttons(c, id, actions, extra));
        b.setOnlyAlertOnce(true); // a quiet update: it already rang
        nm(c).notify(sbn.getTag(), id, b.build());
    }

    private static Notification.Action[] buttons(Context c, int id, JSONArray actions, JSONObject extra) {
        Notification.Action[] out = new Notification.Action[actions.length()];
        for (int k = 0; k < actions.length(); k++) {
            JSONObject a = actions.optJSONObject(k);
            String actionId = a.optString("id");
            PendingIntent pi;
            if (a.optBoolean("open", false)) {
                pi = openApp(c, id * 10 + k, extra.optString("kind"), extra.optString("taskId"));
            } else if (a.optBoolean("dialog", false)) {
                // The "Snooze…" list is an activity: Android 12+ doesn't let a button start one from a receiver.
                Intent d = new Intent(c, SnoozeActivity.class).setAction(ACTION_BUTTON + ":dialog:" + id);
                d.putExtra("notifId", id);
                d.putExtra("taskId", extra.optString("taskId"));
                d.putExtra("title", extra.optString("title"));
                d.putExtra("note", extra.optBoolean("note", false));
                JSONArray later = extra.optJSONArray("followIds");
                d.putExtra("followIds", later == null ? "[]" : later.toString());
                d.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_HISTORY);
                pi = PendingIntent.getActivity(c, id * 10 + 7, d, PendingIntent.FLAG_UPDATE_CURRENT | immutable());
            } else {
                Intent i = new Intent(c, NotificationActions.class).setAction(ACTION_BUTTON + ":" + id + ":" + actionId);
                i.putExtra("id", id);
                i.putExtra("actionId", actionId);
                i.putExtra("extra", extra.toString());
                pi = PendingIntent.getBroadcast(c, id, i, PendingIntent.FLAG_UPDATE_CURRENT | immutable());
            }
            out[k] = new Notification.Action.Builder(null, a.optString("title"), pi).build();
        }
        return out;
    }

    private static PendingIntent openApp(Context c, int requestCode) {
        return openApp(c, requestCode, null, null);
    }

    /** Launch the app; for a task reminder, straight to that task (the app reads "launchAction"). */
    static PendingIntent openApp(Context c, int requestCode, String kind, String taskId) {
        Intent launch = c.getPackageManager().getLaunchIntentForPackage(c.getPackageName());
        if (launch == null) launch = new Intent(c, MainActivity.class);
        if ("task".equals(kind) && taskId != null && !taskId.isEmpty()) {
            launch.putExtra("launchAction", "openTask").putExtra("taskId", taskId);
        }
        launch.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(c, requestCode, launch, PendingIntent.FLAG_UPDATE_CURRENT | immutable());
    }

    // ---- Buttons ------------------------------------------------------------

    private void button(Context c, Intent intent) throws Exception {
        int id = intent.getIntExtra("id", -1);
        String actionId = intent.getStringExtra("actionId");
        JSONObject extra = new JSONObject(intent.getStringExtra("extra"));
        String kind = extra.optString("kind");
        long now = System.currentTimeMillis();
        JSONObject item = new JSONObject().put("at", now).put("actionId", actionId).put("kind", kind);

        if ("focusStatus".equals(kind)) {
            statusButton(c, actionId, now);
            return;
        }
        if ("task".equals(kind)) {
            taskButton(c, id, actionId, extra, item, now);
            return;
        }
        nm(c).cancel(id);
        if ("habit".equals(kind)) {
            item.put("habitId", extra.optString("habitId")).put("date", extra.optString("date"));
        } else if ("focus".equals(kind)) {
            item.put("timerId", extra.optString("timerId"));
            startNextFocusPhase(c, "skipBreak".equals(actionId), now);
        }
        enqueue(c, item);
        FocusAlarmPlugin.emitQueued();
    }

    private static synchronized void enqueue(Context c, JSONObject item) throws Exception {
        SharedPreferences p = prefs(c);
        JSONArray q = new JSONArray(p.getString(QUEUE, "[]"));
        q.put(item);
        p.edit().putString(QUEUE, q.toString()).apply();
    }

    /** Everything queued since the app last looked, oldest first; the queue is emptied. */
    static synchronized JSONArray takeQueue(Context c) {
        SharedPreferences p = prefs(c);
        JSONArray q;
        try {
            q = new JSONArray(p.getString(QUEUE, "[]"));
        } catch (Exception e) {
            q = new JSONArray();
        }
        p.edit().remove(QUEUE).apply();
        return q;
    }

    // ---- Task reminders: Mark done, Snooze, and the "still open?" follow-ups ----

    /** Mark done or a quick snooze, pressed on a reminder or follow-up notification. */
    private void taskButton(Context c, int id, String actionId, JSONObject extra, JSONObject item, long now) throws Exception {
        String taskId = extra.optString("taskId");
        // Whatever was still to come for this reminder (follow-ups) is over: it was dealt with.
        cancelAnyPosts(c, extra.optJSONArray("followIds"));
        cancelTaskAlarms(c, taskId);
        nm(c).cancel(id);
        cancelSnooze(c, taskId);
        item.put("taskId", taskId);
        if ("snooze".equals(actionId)) {
            item.put("until", snoozeTask(c, taskId, extra.optString("title", "Task"), QUICK_SNOOZE_MIN, extra.optBoolean("note", false), now));
        }
        enqueue(c, item);
        FocusAlarmPlugin.emitQueued();
    }

    /** "Snooze…" list: 15 min, 30 min, 1 hour or 1 day (see SnoozeActivity). */
    static void snoozeFromDialog(Context c, int notifId, String taskId, String title, String followIdsJson, boolean note, int minutes) {
        try {
            long now = System.currentTimeMillis();
            cancelAnyPosts(c, new JSONArray(followIdsJson));
            cancelTaskAlarms(c, taskId);
            nm(c).cancel(notifId);
            cancelSnooze(c, taskId);
            long until = snoozeTask(c, taskId, title, minutes, note, now);
            enqueue(c, new JSONObject().put("at", now).put("kind", "task").put("actionId", "snooze").put("taskId", taskId).put("until", until));
            FocusAlarmPlugin.emitQueued();
        } catch (Exception ignored) {}
    }

    /**
     * Ring the task again in `minutes`, then ask "still open, snooze?" up to
     * three times, 15 minutes apart (notes: the reminder only). Posted here so
     * it works with the app closed; the app plans the same itself when it runs
     * and then removes these (FocusAlarmPlugin.cancelNativeTaskPosts).
     */
    private static long snoozeTask(Context c, String taskId, String title, int minutes, boolean note, long now) throws Exception {
        long until = now + minutes * 60_000L;
        postReminderChain(c, taskId, title, until, note, "Snoozed reminder");
        return until;
    }

    /** The reminder at `at`, then (for tasks) the "still open, snooze?" follow-ups every 15 minutes. */
    private static void postReminderChain(Context c, String taskId, String title, long at, boolean note, String firstText) throws Exception {
        int count = note ? 1 : 1 + FOLLOW_UPS;
        int[] ids = nextTaskPostIds(c, count);
        for (int k = 0; k < count; k++) {
            JSONArray later = new JSONArray();
            for (int j = k + 1; j < count; j++) later.put(ids[j]);
            schedulePost(c, ids[k], at + k * FOLLOW_UP_MS, taskNotification(c, ids[k], taskId, title, k, later, note, firstText));
        }
        rememberTaskPosts(c, taskId, ids);
    }

    private static Notification taskNotification(Context c, int id, String taskId, String title, int followUp, JSONArray later, boolean note, String firstText) throws Exception {
        JSONObject extra = new JSONObject().put("kind", "task").put("taskId", taskId).put("title", title).put("note", note).put("followIds", later);
        JSONArray actions = new JSONArray();
        if (!note) actions.put(new JSONObject().put("id", "done").put("title", "Mark done"));
        actions.put(new JSONObject().put("id", "snooze").put("title", "Snooze " + QUICK_SNOOZE_MIN + " min"));
        if (followUp > 0) actions.put(new JSONObject().put("id", "snoozeMore").put("title", "Snooze…").put("dialog", true));
        Notification.Builder b = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(c, channel(c, "task", DEFAULT_TASK_CHANNEL))
            : new Notification.Builder(c);
        b.setSmallIcon(R.drawable.ic_stat_tasks)
            .setColor(Color.parseColor("#4772fa"))
            .setContentTitle(followUp > 0 ? "Still to do: " + title : title)
            .setContentText(followUp > 0 ? "Not marked done yet. Snooze it? Choose 15 minutes, 30 minutes, 1 hour or 1 day." : firstText)
            .setStyle(new Notification.BigTextStyle().bigText(followUp > 0 ? "Not marked done yet. Snooze it? Choose 15 minutes, 30 minutes, 1 hour or 1 day." : firstText))
            .setAutoCancel(true)
            .setPriority(Notification.PRIORITY_HIGH)
            .setContentIntent(openApp(c, id, "task", taskId))
            .setActions(buttons(c, id, actions, extra));
        return b.build();
    }

    private static synchronized int[] nextTaskPostIds(Context c, int n) {
        SharedPreferences p = prefs(c);
        int counter = p.getInt(TASK_POST_COUNTER, 0);
        int[] ids = new int[n];
        for (int i = 0; i < n; i++) ids[i] = NATIVE_TASK_ID_BASE + ((counter + i) % 1000);
        p.edit().putInt(TASK_POST_COUNTER, (counter + n) % 1000).apply();
        return ids;
    }

    private static synchronized void rememberTaskPosts(Context c, String taskId, int[] ids) throws Exception {
        JSONObject map = new JSONObject(prefs(c).getString(TASK_POSTS, "{}"));
        JSONArray list = map.optJSONArray(taskId);
        if (list == null) list = new JSONArray();
        for (int id : ids) list.put(id);
        map.put(taskId, list);
        prefs(c).edit().putString(TASK_POSTS, map.toString()).apply();
    }

    /** The task was completed, deleted or snoozed again: drop what was posted natively for it. */
    static synchronized void cancelSnooze(Context c, String taskId) {
        try {
            JSONObject map = new JSONObject(prefs(c).getString(TASK_POSTS, "{}"));
            cancelAnyPosts(c, map.optJSONArray(taskId));
            map.remove(taskId);
            prefs(c).edit().putString(TASK_POSTS, map.toString()).apply();
        } catch (Exception ignored) {}
    }

    /**
     * From the app: every notification id it scheduled for each task (the
     * reminder and its follow-ups), {taskId: [ids]}. Lets a button or widget
     * that completes a task cancel everything still to come for it.
     */
    static void setTaskAlarmIds(Context c, String json) {
        prefs(c).edit().putString(TASK_ALARM_IDS, json == null ? "{}" : json).apply();
    }

    static void cancelTaskAlarms(Context c, String taskId) {
        try {
            JSONObject map = new JSONObject(prefs(c).getString(TASK_ALARM_IDS, "{}"));
            cancelAnyPosts(c, map.optJSONArray(taskId));
        } catch (Exception ignored) {}
    }

    /** Mark done, pressed on a home-screen widget (nothing opens). */
    static void completeFromWidget(Context c, String taskId) {
        try {
            cancelTaskAlarms(c, taskId);
            cancelSnooze(c, taskId);
            long now = System.currentTimeMillis();
            enqueue(c, new JSONObject().put("at", now).put("kind", "task").put("actionId", "done").put("taskId", taskId));
            WidgetStore.removeTask(c, taskId);
            FocusAlarmPlugin.emitQueued();
            Widgets.updateAll(c);
        } catch (Exception ignored) {}
    }

    /**
     * A task typed into a widget's quick-add window (QuickAddActivity). The app
     * may not be running, so: queue it for the app to add, show it in the
     * widgets right away, and set its reminder here. The app replaces that
     * reminder with its own when it next runs (the same way it does for snoozes).
     */
    static void createFromWidget(Context c, JSONObject task) {
        try {
            long now = System.currentTimeMillis();
            enqueue(c, new JSONObject().put("at", now).put("kind", "task").put("actionId", "create").put("task", task));
            WidgetStore.addTask(c, task);
            remindFromWidget(c, task, now);
            FocusAlarmPlugin.emitQueued();
            Widgets.updateAll(c);
        } catch (Exception ignored) {}
    }

    /** The new task's reminder, if it has one still to come (and the follow-ups after it). */
    private static void remindFromWidget(Context c, JSONObject task, long now) throws Exception {
        if (task.isNull("reminderMinutes") || task.isNull("dueDate")) return;
        long at = TaskDates.reminderAt(
            task.getString("dueDate"),
            task.isNull("dueTime") ? null : task.getString("dueTime"),
            task.isNull("reminderTime") ? null : task.getString("reminderTime"),
            task.getInt("reminderMinutes"));
        if (at <= now + 1000) return;
        boolean timed = !task.isNull("dueTime");
        String due = TaskDates.label(task.getString("dueDate"), timed ? task.getString("dueTime") : null, java.util.Calendar.getInstance(), false);
        postReminderChain(c, task.getString("id"), task.getString("title"), at, false, timed ? "Due " + due : "Due today");
    }

    /** Check in, pressed on the habits widget. */
    static void checkInFromWidget(Context c, String habitId) {
        try {
            String date = WidgetStore.data(c).optString("today", "");
            if (date.isEmpty()) return;
            long now = System.currentTimeMillis();
            enqueue(c, new JSONObject().put("at", now).put("kind", "habit").put("actionId", "checkIn").put("habitId", habitId).put("date", date));
            WidgetStore.markHabitDone(c, habitId);
            FocusAlarmPlugin.emitQueued();
            Widgets.updateAll(c);
        } catch (Exception ignored) {}
    }

    /**
     * Pause, Resume, End, Start break, Skip break or Start focus, pressed on the
     * focus widget. The same as the buttons on the timer notification.
     */
    static void focusButton(Context c, String actionId) {
        try {
            long now = System.currentTimeMillis();
            if ("pause".equals(actionId) || "resume".equals(actionId) || "end".equals(actionId)) {
                statusButton(c, actionId, now);
            } else if ("next".equals(actionId)) {
                // "Start break" during focus (or "Start focus" during a break): end this phase now.
                JSONObject st = json(c, FOCUS_STATUS);
                if (st == null || !"running".equals(st.optString("state")) || json(c, FOCUS_PLAN) == null) return;
                startNextFocusPhase(c, false, now);
                enqueue(c, new JSONObject().put("at", now).put("kind", "focus").put("actionId", "next").put("timerId", st.optString("timerId")));
                FocusAlarmPlugin.emitQueued();
            } else if ("confirm".equals(actionId) || "skipBreak".equals(actionId)) {
                JSONObject st = json(c, FOCUS_STATUS);
                String timerId = st == null ? "" : st.optString("timerId");
                startNextFocusPhase(c, "skipBreak".equals(actionId), now);
                enqueue(c, new JSONObject().put("at", now).put("kind", "focus").put("actionId", actionId).put("timerId", timerId));
                FocusAlarmPlugin.emitQueued();
            }
        } catch (Exception ignored) {}
        Widgets.updateAll(c);
    }

    /**
     * Start a focus session from a widget, with the app closed: the same endless session the
     * app starts (focus blocks of `focusMin` minutes with 5-minute breaks between), its alarms
     * and "timer running" notification. The app takes the session over when it next runs.
     */
    static void startFocusFromWidget(Context c, String activity, int focusMin, String habitId) {
        try {
            if (json(c, FOCUS_STATUS) != null) return; // one is already running
            long now = System.currentTimeMillis();
            String timerId = java.util.UUID.randomUUID().toString();
            int min = Math.max(1, focusMin);
            String name = activity == null || activity.trim().isEmpty() ? "Focus" : activity.trim();
            // The phases after the first focus block (as the app's upcomingPhases: up to 16).
            JSONArray phases = new JSONArray();
            for (int k = 1; k <= 16; k++) {
                boolean brk = k % 2 == 1;
                phases.put(new JSONObject().put("kind", brk ? "break" : "focus").put("ms", (brk ? BREAK_MIN : min) * 60_000L));
            }
            JSONObject plan = new JSONObject()
                .put("timerId", timerId)
                .put("activity", name)
                .put("channelId", channel(c, "focus", "focus-alarm-chime"))
                .put("phases", phases);
            stopAllFocusAlarms(c);
            setFocusPlan(c, plan.toString());
            long endsAt = now + min * 60_000L;
            scheduleChain(c, plan, endsAt, "break");
            showStatus(c, new JSONObject()
                .put("timerId", timerId)
                .put("activity", name)
                .put("startedAt", now)
                .put("phase", "focus")
                .put("state", "running")
                .put("endsAt", endsAt)
                .put("to", "break"));
            JSONObject start = new JSONObject().put("at", now).put("kind", "focus").put("actionId", "start")
                .put("timerId", timerId).put("activity", name).put("focusMin", min);
            if (habitId != null && !habitId.isEmpty()) start.put("habitId", habitId);
            enqueue(c, start);
            FocusAlarmPlugin.emitQueued();
        } catch (Exception ignored) {}
        Widgets.updateAll(c);
    }

    /** The timer notification's state, for the focus widget; null when no session runs. */
    static JSONObject focusStatus(Context c) {
        return json(c, FOCUS_STATUS);
    }

    /** The channel the app uses for a group ("task", "habit", "focus"), so a notification posted here sounds the same. */
    static void setChannel(Context c, String group, String id) {
        prefs(c).edit().putString("channel:" + group, id).apply();
    }

    static String channel(Context c, String group, String fallback) {
        return prefs(c).getString("channel:" + group, fallback);
    }

    /** The app is about to plan every reminder itself: drop all of those posted from here. */
    static synchronized void cancelAllTaskPosts(Context c) {
        try {
            JSONObject map = new JSONObject(prefs(c).getString(TASK_POSTS, "{}"));
            ArrayList<String> keys = new ArrayList<>();
            Iterator<String> it = map.keys();
            while (it.hasNext()) keys.add(it.next());
            for (String k : keys) cancelAnyPosts(c, map.optJSONArray(k));
        } catch (Exception ignored) {}
        prefs(c).edit().remove(TASK_POSTS).apply();
    }

    /** Cancel notifications by id whoever scheduled them: this class, or the notification plugin. */
    private static void cancelAnyPosts(Context c, JSONArray ids) {
        if (ids == null) return;
        for (int k = 0; k < ids.length(); k++) {
            int id = ids.optInt(k, -1);
            if (id < 0) continue;
            cancelPost(c, id);
            cancelPluginAlarm(c, id);
            nm(c).cancel(id);
        }
    }

    /** The notification plugin's alarm for `id` (its receiver is keyed by the id as request code). */
    private static void cancelPluginAlarm(Context c, int id) {
        int flags = PendingIntent.FLAG_NO_CREATE | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? PendingIntent.FLAG_MUTABLE : 0);
        Intent i = new Intent().setClassName(c, "com.capacitorjs.plugins.localnotifications.TimedNotificationPublisher");
        cancelAlarm(c, PendingIntent.getBroadcast(c, id, i, flags));
    }

    // ---- Posting a prepared notification later -----------------------------

    private static void schedulePost(Context c, int id, long at, Notification n) {
        Intent i = new Intent(c, NotificationActions.class).setAction(ACTION_POST + ":" + id);
        i.putExtra("id", id);
        i.putExtra("notification", n);
        setAlarm(c, at, PendingIntent.getBroadcast(c, id, i, PendingIntent.FLAG_UPDATE_CURRENT | immutable()));
    }

    private static void cancelPost(Context c, int id) {
        Intent i = new Intent(c, NotificationActions.class).setAction(ACTION_POST + ":" + id);
        cancelAlarm(c, PendingIntent.getBroadcast(c, id, i, PendingIntent.FLAG_NO_CREATE | immutable()));
    }

    private void post(Context c, Intent intent) {
        int id = intent.getIntExtra("id", -1);
        Notification n;
        if (Build.VERSION.SDK_INT >= 33) {
            n = intent.getParcelableExtra("notification", Notification.class);
        } else {
            n = intent.getParcelableExtra("notification");
        }
        if (n == null) return;
        n.when = System.currentTimeMillis();
        nm(c).notify(id, n);
        if (id >= NATIVE_FOCUS_ID && id < NATIVE_FOCUS_ID + FOCUS_REPEATS) markWaiting(c);
    }

    // ---- Focus timer ---------------------------------------------------------

    /** The "timer running" notification: start time, countdown, Pause / Resume / End. */
    static final int STATUS_ID = 22000;
    static final String STATUS_CHANNEL = "focus-status";
    private static final String FOCUS_STATUS = "focusStatus";

    /**
     * The app stores the phases that follow the running one, so a button can
     * start the next one and schedule its alarm while the app is closed. The
     * app re-plans everything the next time it runs.
     */
    static void setFocusPlan(Context c, String planJson) {
        prefs(c).edit().putString(FOCUS_PLAN, planJson).apply();
    }

    private static JSONObject json(Context c, String key) {
        try {
            String raw = prefs(c).getString(key, null);
            return raw == null ? null : new JSONObject(raw);
        } catch (Exception e) {
            return null;
        }
    }

    /** Stop alarms started from a button (the app is about to schedule its own). */
    static void clearFocus(Context c) {
        for (int k = 0; k < FOCUS_REPEATS; k++) {
            cancelPost(c, NATIVE_FOCUS_ID + k);
            nm(c).cancel(NATIVE_FOCUS_ID + k);
        }
        cancelFixes(c, "focus");
    }

    private static void stopAllFocusAlarms(Context c) {
        cancelPluginFocusAlarms(c);
        FocusRingReceiver.cancel(c);
        clearFocus(c);
    }

    private static void startNextFocusPhase(Context c, boolean skipBreak, long now) throws Exception {
        JSONObject plan = json(c, FOCUS_PLAN);
        // Stop whatever focus alarms were pending: the plugin's and our own.
        stopAllFocusAlarms(c);
        if (plan == null) return;
        JSONArray phases = plan.getJSONArray("phases");
        int start = skipBreak ? 1 : 0;
        if (skipBreak && (phases.length() == 0 || !"break".equals(phases.getJSONObject(0).optString("kind")))) return;
        if (phases.length() <= start) return;
        JSONObject phase = phases.getJSONObject(start);
        JSONObject after = phases.length() > start + 1 ? phases.getJSONObject(start + 1) : null;
        String to = after == null ? null : after.optString("kind");
        long at = now + phase.getLong("ms");
        scheduleChain(c, plan, at, to);

        // What follows this phase, for the next button press.
        JSONArray rest = new JSONArray();
        for (int k = start + 1; k < phases.length(); k++) rest.put(phases.get(k));
        plan.put("phases", rest);
        setFocusPlan(c, plan.toString());

        JSONObject st = json(c, FOCUS_STATUS);
        if (st != null) {
            st.put("state", "running").put("phase", phase.optString("kind")).put("endsAt", at).put("to", to == null ? JSONObject.NULL : to);
            st.remove("remainingMs");
            showStatus(c, st);
        }
    }

    /** The phase-end alarm at `at`, its repeats every 5 minutes and its 3 rings. */
    private static void scheduleChain(Context c, JSONObject plan, long at, String to) throws Exception {
        String activity = plan.optString("activity", "Focus");
        String channelId = plan.optString("channelId");
        JSONObject extra = new JSONObject().put("kind", "focus").put("timerId", plan.optString("timerId")).put("to", to == null ? JSONObject.NULL : to);
        long[] rings = new long[FOCUS_REPEATS * (RINGS - 1)];
        for (int k = 0; k < FOCUS_REPEATS; k++) {
            int id = NATIVE_FOCUS_ID + k;
            String[] t = focusTexts(to, activity, k);
            Notification.Builder b = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(c, channelId)
                : new Notification.Builder(c);
            b.setSmallIcon(R.drawable.ic_stat_tasks)
                .setColor(Color.parseColor("#4772fa"))
                .setContentTitle(t[0])
                .setContentText(t[1])
                .setStyle(new Notification.BigTextStyle().bigText(t[1]))
                .setAutoCancel(true)
                .setCategory(Notification.CATEGORY_ALARM)
                .setPriority(Notification.PRIORITY_HIGH)
                .setContentIntent(openApp(c, id))
                .setActions(buttons(c, id, focusButtons(to), extra));
            schedulePost(c, id, at + k * REPEAT_MS, b.build());
            for (int r = 1; r < RINGS; r++) rings[k * (RINGS - 1) + r - 1] = at + k * REPEAT_MS + r * RING_GAP_MS;
        }
        FocusRingReceiver.schedule(c, rings);
    }

    /** Pause / Resume / End pressed on the "timer running" notification. */
    private static void statusButton(Context c, String actionId, long now) throws Exception {
        JSONObject st = json(c, FOCUS_STATUS);
        if (st == null) {
            nm(c).cancel(STATUS_ID);
            return;
        }
        if ("pause".equals(actionId)) {
            if (!"running".equals(st.optString("state"))) return;
            stopAllFocusAlarms(c);
            st.put("state", "paused").put("remainingMs", Math.max(0, st.optLong("endsAt") - now));
            showStatus(c, st);
        } else if ("resume".equals(actionId)) {
            if (!"paused".equals(st.optString("state"))) return;
            long endsAt = now + st.optLong("remainingMs");
            JSONObject plan = json(c, FOCUS_PLAN);
            String to = st.isNull("to") ? null : st.optString("to");
            if (plan != null) scheduleChain(c, plan, endsAt, to);
            st.put("state", "running").put("endsAt", endsAt);
            st.remove("remainingMs");
            showStatus(c, st);
        } else if ("end".equals(actionId)) {
            stopAllFocusAlarms(c);
            prefs(c).edit().remove(FOCUS_STATUS).remove(FOCUS_PLAN).apply();
            nm(c).cancel(STATUS_ID);
            Widgets.updateAll(c);
        } else {
            return;
        }
        enqueue(c, new JSONObject().put("at", now).put("kind", "focus").put("actionId", actionId).put("timerId", st.optString("timerId")));
        FocusAlarmPlugin.emitQueued();
    }

    /** From the app: the timer's state (null when no session is running). */
    static void setFocusStatus(Context c, JSONObject st) {
        if (st == null) {
            prefs(c).edit().remove(FOCUS_STATUS).remove(FOCUS_PLAN).apply();
            nm(c).cancel(STATUS_ID);
            Widgets.updateAll(c);
            return;
        }
        showStatus(c, st);
    }

    /** A phase just ended (its alarm appeared): the timer now waits for the user. */
    private static void markWaiting(Context c) {
        JSONObject st = json(c, FOCUS_STATUS);
        if (st == null || !"running".equals(st.optString("state"))) return;
        if (st.optLong("endsAt") > System.currentTimeMillis() + 5_000) return; // not this phase's alarm
        try {
            if (st.isNull("to")) {
                setFocusStatus(c, null); // the session is over; the alarm asks for the rating
                return;
            }
            st.put("state", "waiting").put("waitingFor", st.optString("to"));
            showStatus(c, st);
        } catch (Exception ignored) {}
    }

    private static void showStatus(Context c, JSONObject st) {
        prefs(c).edit().putString(FOCUS_STATUS, st.toString()).apply();
        Widgets.updateAll(c);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && nm(c).getNotificationChannel(STATUS_CHANNEL) == null) {
                android.app.NotificationChannel ch = new android.app.NotificationChannel(
                    STATUS_CHANNEL, "Focus timer running", NotificationManager.IMPORTANCE_DEFAULT);
                ch.setDescription("Shows the running focus session with Pause and End, also on a watch");
                ch.setSound(null, null);
                ch.enableVibration(false);
                ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
                nm(c).createNotificationChannel(ch);
            }
            String activity = st.optString("activity", "Focus");
            String state = st.optString("state");
            boolean isBreak = "break".equals(st.optString("phase"));
            String started = "Started " + time(c, st.optLong("startedAt"));
            JSONObject extra = new JSONObject().put("kind", "focusStatus");
            JSONArray actions = new JSONArray();
            String title;
            String text;
            Notification.Builder b = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(c, STATUS_CHANNEL)
                : new Notification.Builder(c);
            if ("running".equals(state)) {
                long endsAt = st.optLong("endsAt");
                title = (isBreak ? "On a break · " : "Focusing · ") + activity;
                text = started + " · " + (isBreak ? "break" : "block") + " ends " + time(c, endsAt);
                b.setWhen(endsAt).setShowWhen(true).setUsesChronometer(true).setChronometerCountDown(true);
                actions.put(new JSONObject().put("id", "pause").put("title", "Pause"));
            } else if ("paused".equals(state)) {
                long left = st.optLong("remainingMs") / 1000;
                title = "Paused · " + activity;
                text = started + " · " + (left / 60) + ":" + String.format(java.util.Locale.US, "%02d", left % 60) + " left in this " + (isBreak ? "break" : "block");
                b.setShowWhen(false);
                actions.put(new JSONObject().put("id", "resume").put("title", "Resume"));
            } else {
                title = ("break".equals(st.optString("waitingFor")) ? "Focus block done · " : "Break over · ") + activity;
                text = started + " · waiting for you to continue";
                b.setShowWhen(false);
            }
            actions.put(new JSONObject().put("id", "end").put("title", "End"));
            b.setSmallIcon(R.drawable.ic_stat_tasks)
                .setColor(Color.parseColor("#4772fa"))
                .setContentTitle(title)
                .setContentText(text)
                .setOnlyAlertOnce(true)
                .setAutoCancel(false)
                .setContentIntent(openApp(c, STATUS_ID))
                .setActions(buttons(c, STATUS_ID, actions, extra));
            nm(c).notify(STATUS_ID, b.build());
        } catch (Exception ignored) {}
    }

    private static String time(Context c, long ms) {
        return android.text.format.DateFormat.getTimeFormat(c).format(new java.util.Date(ms));
    }

    private static JSONArray focusButtons(String to) throws Exception {
        JSONArray a = new JSONArray();
        if (to == null) {
            a.put(new JSONObject().put("id", "confirm").put("title", "Rate session").put("open", true));
        } else if ("break".equals(to)) {
            a.put(new JSONObject().put("id", "confirm").put("title", "Start break"));
            a.put(new JSONObject().put("id", "skipBreak").put("title", "Skip break"));
        } else {
            a.put(new JSONObject().put("id", "confirm").put("title", "Start focus"));
        }
        return a;
    }

    /** Same wording as focusTexts() in src/lib/notifications.ts. */
    private static String[] focusTexts(String to, String activity, int repeat) {
        if (to == null) {
            return new String[] {
                repeat > 0 ? "Session still waiting for a rating" : "Session complete",
                activity + ": tap Rate session to say how useful it was.",
            };
        }
        if ("break".equals(to)) {
            return new String[] {
                repeat > 0 ? "Your break is waiting" : "Focus block done",
                repeat > 0
                    ? activity + " ended " + repeat * 5 + " min ago. Tap Start break when you're ready."
                    : "Nice work on " + activity + ". Start your " + BREAK_MIN + "-minute break, or skip it and keep going.",
            };
        }
        return new String[] {
            repeat > 0 ? "Ready to focus again?" : "Break is over",
            repeat > 0
                ? "Your break ended " + repeat * 5 + " min ago. Tap Start focus to continue " + activity + "."
                : "Tap Start focus to get back to " + activity + ".",
        };
    }

    /** Cancel the notification plugin's pending focus alarms (ids 1000–1975), as its own cancel() does. */
    private static void cancelPluginFocusAlarms(Context c) {
        for (int id = FocusRingReceiver.FOCUS_ID_MIN; id < NATIVE_FOCUS_ID; id++) cancelPluginAlarm(c, id);
        for (StatusBarNotification sbn : nm(c).getActiveNotifications()) {
            if (sbn.getId() >= FocusRingReceiver.FOCUS_ID_MIN && sbn.getId() <= FocusRingReceiver.FOCUS_ID_MAX) nm(c).cancel(sbn.getTag(), sbn.getId());
        }
    }

    // ---- Alarm helpers ------------------------------------------------------

    static void setAlarm(Context c, long at, PendingIntent pi) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        boolean exact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms();
        if (exact) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
        else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
    }

    static void cancelAlarm(Context c, PendingIntent pi) {
        if (pi == null) return;
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am != null) am.cancel(pi);
        pi.cancel();
    }
}
