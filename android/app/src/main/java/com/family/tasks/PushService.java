package com.family.tasks;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;
import org.json.JSONObject;

/**
 * Push messages from the server (functions/index.js): "Jose assigned you a task", within
 * seconds, even with the app closed. They carry data only, and the notification is the
 * one AssignmentCheck posts (same id, same "already announced" list the app shares), so
 * the same assignment is never shown twice, whoever sees it first.
 */
public class PushService extends FirebaseMessagingService {

    @Override
    public void onMessageReceived(RemoteMessage message) {
        Map<String, String> d = message.getData();
        if (d == null || !"assigned".equals(d.get("kind"))) return;
        try {
            JSONObject t = new JSONObject()
                .put("id", value(d, "taskId"))
                .put("title", value(d, "title"))
                .put("assignedBy", value(d, "assignedBy"))
                .put("byName", value(d, "byName"))
                .put("assignedAt", Long.parseLong(value(d, "assignedAt").isEmpty() ? "0" : value(d, "assignedAt")));
            AssignmentCheck.announcePush(getApplicationContext(), value(d, "assigneeId"), t);
        } catch (Exception ignored) {
            // a malformed message: nothing to show
        }
    }

    @Override
    public void onNewToken(String token) {
        // The app saves the new address in the cloud the next time it runs (src/lib/push.ts).
    }

    private static String value(Map<String, String> d, String key) {
        String v = d.get(key);
        return v == null ? "" : v;
    }
}
