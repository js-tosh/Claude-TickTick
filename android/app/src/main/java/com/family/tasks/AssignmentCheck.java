package com.family.tasks;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Build;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Iterator;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * "Jose assigned you a task" while the app is closed.
 *
 * Firebase's free plan has no server to push notifications, and the app's own code
 * only runs while it is open. So Android runs this check about every 15 minutes
 * (less often when the phone is idle): it asks Firestore directly for open tasks
 * assigned to the signed-in person, and posts a notification for each new one.
 * The app tells it who is signed in, which shared lists to look in and people's
 * names (setAssignmentWatch), and the two share what was already announced, so
 * nothing is announced twice.
 *
 * It signs in with the account's refresh token (kept in this app's private
 * storage, as Firebase itself keeps it) and reads only what the security rules
 * let that account read.
 */
public class AssignmentCheck extends JobService {
    static final int JOB_ID = 7301;
    private static final String PREFS = "assignment-watch";
    private static final long INTERVAL_MS = 15 * 60_000L;
    /** Older assignments are not news (src/lib/people.ts, ANNOUNCE_WITHIN_MS). */
    static final long ANNOUNCE_WITHIN_MS = 3L * 86_400_000L;
    /** Notification ids for assignments (src/lib/notifications.ts, ASSIGN_IDS). */
    private static final int ASSIGN_ID_FIRST = 22000;
    private static final int ASSIGN_ID_LAST = 22999;

    // ---- set up by the app ----------------------------------------------------------------

    /** Start (or update) watching for this account; an empty uid stops it and forgets everything. */
    static void configure(Context c, JSONObject cfg) {
        String uid = cfg.optString("uid", "");
        if (uid.isEmpty()) {
            prefs(c).edit().clear().apply();
            JobScheduler js = c.getSystemService(JobScheduler.class);
            if (js != null) js.cancel(JOB_ID);
            return;
        }
        SharedPreferences p = prefs(c);
        SharedPreferences.Editor e = p.edit();
        // Another account signed in: start afresh.
        if (!uid.equals(p.getString("uid", ""))) e.remove("seen");
        e.putString("uid", uid)
            .putString("apiKey", cfg.optString("apiKey", ""))
            .putString("projectId", cfg.optString("projectId", ""))
            .putString("lists", String.valueOf(cfg.optJSONArray("lists") == null ? new JSONArray() : cfg.optJSONArray("lists")))
            .putString("names", String.valueOf(cfg.optJSONObject("names") == null ? new JSONObject() : cfg.optJSONObject("names")));
        String refresh = cfg.optString("refreshToken", "");
        if (!refresh.isEmpty()) e.putString("refresh", refresh);
        e.apply();
        schedule(c);
    }

    /** What has been announced already, here or by the app: task id → when it was assigned. */
    static synchronized JSONObject seen(Context c) {
        return json(prefs(c), "seen");
    }

    /** The app announced these itself: don't announce them again. */
    static synchronized void markSeen(Context c, JSONObject more) {
        try {
            JSONObject seen = json(prefs(c), "seen");
            Iterator<String> keys = more.keys();
            while (keys.hasNext()) {
                String id = keys.next();
                seen.put(id, Math.max(seen.optLong(id, 0), more.optLong(id, 0)));
            }
            prefs(c).edit().putString("seen", seen.toString()).apply();
        } catch (Exception ignored) {
            // keep the old list
        }
    }

    private static void schedule(Context c) {
        JobScheduler js = c.getSystemService(JobScheduler.class);
        if (js == null) return;
        for (JobInfo j : js.getAllPendingJobs()) if (j.getId() == JOB_ID) return;
        JobInfo.Builder b = new JobInfo.Builder(JOB_ID, new ComponentName(c, AssignmentCheck.class))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            .setPeriodic(INTERVAL_MS)
            .setPersisted(true);
        try {
            js.schedule(b.build());
        } catch (Exception ignored) {
            // e.g. too many jobs: the app still announces assignments when it is opened
        }
    }

    // ---- the check ------------------------------------------------------------------------

    @Override
    public boolean onStartJob(JobParameters params) {
        final Context c = getApplicationContext();
        new Thread(() -> {
            try {
                check(c);
            } catch (Exception ignored) {
                // offline, or signed out elsewhere: try again next time
            }
            jobFinished(params, false);
        }).start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return true;
    }

    static void check(Context c) throws Exception {
        SharedPreferences p = prefs(c);
        String uid = p.getString("uid", "");
        String refresh = p.getString("refresh", "");
        String apiKey = p.getString("apiKey", "");
        String projectId = p.getString("projectId", "");
        if (uid.isEmpty() || refresh.isEmpty() || apiKey.isEmpty() || projectId.isEmpty()) return;

        JSONObject tok = new JSONObject(http(
            "https://securetoken.googleapis.com/v1/token?key=" + enc(apiKey),
            "application/x-www-form-urlencoded",
            "grant_type=refresh_token&refresh_token=" + enc(refresh),
            null));
        String idToken = tok.optString("id_token", "");
        if (idToken.isEmpty()) return;
        String next = tok.optString("refresh_token", refresh);
        if (!next.equals(refresh)) p.edit().putString("refresh", next).apply();

        // My own lists in one go; each list someone shared with me on its own (that is what the rules allow).
        List<JSONObject> found = new ArrayList<>(query(projectId, idToken, "ownerId", uid, uid));
        JSONArray lists = new JSONArray(p.getString("lists", "[]"));
        for (int i = 0; i < lists.length(); i++) {
            String listId = lists.optString(i, "");
            if (listId.isEmpty()) continue;
            try {
                found.addAll(query(projectId, idToken, "listId", listId, uid));
            } catch (Exception ignored) {
                // that list may have stopped being shared: the others still count
            }
        }
        announce(c, uid, found, System.currentTimeMillis());
    }

    /** Open tasks assigned to `uid` where `field` == `value`, as {id, title, assignedBy, assignedAt}. */
    private static List<JSONObject> query(String projectId, String idToken, String field, String value, String uid) throws Exception {
        JSONArray filters = new JSONArray()
            .put(eq(field, value))
            .put(eq("assigneeId", uid))
            .put(eq("status", "open"));
        JSONObject q = new JSONObject().put("structuredQuery", new JSONObject()
            .put("from", new JSONArray().put(new JSONObject().put("collectionId", "tasks")))
            .put("where", new JSONObject().put("compositeFilter", new JSONObject().put("op", "AND").put("filters", filters)))
            .put("limit", 200));
        String url = "https://firestore.googleapis.com/v1/projects/" + enc(projectId) + "/databases/(default)/documents:runQuery";
        JSONArray rows = new JSONArray(http(url, "application/json", q.toString(), idToken));
        List<JSONObject> out = new ArrayList<>();
        for (int i = 0; i < rows.length(); i++) {
            JSONObject doc = rows.optJSONObject(i) == null ? null : rows.optJSONObject(i).optJSONObject("document");
            if (doc == null) continue;
            JSONObject f = doc.optJSONObject("fields");
            if (f == null) continue;
            String name = doc.optString("name", "");
            String id = name.substring(name.lastIndexOf('/') + 1);
            out.add(new JSONObject()
                .put("id", id)
                .put("title", str(f, "title"))
                .put("assignedBy", str(f, "assignedBy"))
                .put("assignedAt", num(f, "assignedAt")));
        }
        return out;
    }

    /** A push message from the server: announce it, if it is for the account signed in here. */
    static void announcePush(Context c, String assigneeId, JSONObject task) throws Exception {
        String uid = prefs(c).getString("uid", "");
        if (uid.isEmpty() || !uid.equals(assigneeId)) return; // signed out, or someone else signed in since
        announce(c, uid, Collections.singletonList(task), System.currentTimeMillis());
    }

    /** Post a notification for each assignment that is new here; remember them. */
    static synchronized void announce(Context c, String uid, List<JSONObject> tasks, long now) throws Exception {
        SharedPreferences p = prefs(c);
        JSONObject seen = json(p, "seen");
        JSONObject names = new JSONObject(p.getString("names", "{}"));
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        boolean changed = false;
        for (JSONObject t : tasks) {
            String id = t.optString("id");
            String by = t.optString("assignedBy");
            long at = t.optLong("assignedAt", 0);
            if (id.isEmpty() || by.isEmpty() || by.equals(uid) || at <= 0 || now - at > ANNOUNCE_WITHIN_MS) continue;
            if (seen.optLong(id, 0) >= at) continue;
            seen.put(id, at);
            changed = true;
            String byName = t.optString("byName", "");
            if (byName.isEmpty()) byName = names.optString(by, "Someone");
            if (nm != null) nm.notify(notificationId(id), notification(c, id, t.optString("title"), byName));
        }
        if (changed) p.edit().putString("seen", seen.toString()).apply();
    }

    /** The same id the app uses for this task's assignment, so one replaces the other. */
    static int notificationId(String taskId) {
        long h = Math.abs((long) taskId.hashCode());
        return ASSIGN_ID_FIRST + (int) (h % (ASSIGN_ID_LAST - ASSIGN_ID_FIRST + 1));
    }

    private static Notification notification(Context c, String taskId, String title, String by) {
        int id = notificationId(taskId);
        Notification.Builder b = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(c, NotificationActions.channel(c, "task", NotificationActions.DEFAULT_TASK_CHANNEL))
            : new Notification.Builder(c);
        return b.setSmallIcon(R.drawable.ic_stat_tasks)
            .setColor(Color.parseColor("#4772fa"))
            .setContentTitle(by + " assigned you a task")
            .setContentText(title)
            .setAutoCancel(true)
            .setPriority(Notification.PRIORITY_HIGH)
            .setContentIntent(NotificationActions.openApp(c, id, "task", taskId))
            .build();
    }

    // ---- helpers --------------------------------------------------------------------------

    private static JSONObject eq(String field, String value) throws Exception {
        return new JSONObject().put("fieldFilter", new JSONObject()
            .put("field", new JSONObject().put("fieldPath", field))
            .put("op", "EQUAL")
            .put("value", new JSONObject().put("stringValue", value)));
    }

    private static String str(JSONObject fields, String key) {
        JSONObject v = fields.optJSONObject(key);
        return v == null ? "" : v.optString("stringValue", "");
    }

    private static long num(JSONObject fields, String key) {
        JSONObject v = fields.optJSONObject(key);
        if (v == null) return 0;
        if (v.has("integerValue")) {
            try {
                return Long.parseLong(v.optString("integerValue", "0"));
            } catch (NumberFormatException e) {
                return 0;
            }
        }
        return (long) v.optDouble("doubleValue", 0);
    }

    private static String http(String url, String type, String body, String bearer) throws Exception {
        HttpURLConnection con = (HttpURLConnection) new URL(url).openConnection();
        try {
            con.setConnectTimeout(15_000);
            con.setReadTimeout(20_000);
            con.setRequestMethod("POST");
            con.setDoOutput(true);
            con.setRequestProperty("Content-Type", type);
            if (bearer != null) con.setRequestProperty("Authorization", "Bearer " + bearer);
            try (OutputStream out = con.getOutputStream()) {
                out.write(body.getBytes(StandardCharsets.UTF_8));
            }
            int code = con.getResponseCode();
            InputStream in = code >= 200 && code < 300 ? con.getInputStream() : con.getErrorStream();
            String text = read(in);
            if (code < 200 || code >= 300) throw new Exception("HTTP " + code);
            return text;
        } finally {
            con.disconnect();
        }
    }

    private static String read(InputStream in) throws Exception {
        if (in == null) return "";
        try (InputStream s = in; ByteArrayOutputStream buf = new ByteArrayOutputStream()) {
            byte[] chunk = new byte[8192];
            int n;
            while ((n = s.read(chunk)) > 0) buf.write(chunk, 0, n);
            return buf.toString("UTF-8");
        }
    }

    private static String enc(String s) throws Exception {
        return URLEncoder.encode(s, "UTF-8");
    }

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static JSONObject json(SharedPreferences p, String key) {
        try {
            return new JSONObject(p.getString(key, "{}"));
        } catch (Exception e) {
            return new JSONObject();
        }
    }
}
