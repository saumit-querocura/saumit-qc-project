package com.querocura.agram;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

public final class NativePushService extends FirebaseMessagingService {
    @Override public void onNewToken(String ignored) {
        // The signed-in UI re-registers on resume and periodically. Never hold
        // an Agram bearer session in the background service.
    }

    @Override public void onMessageReceived(RemoteMessage message) {
        if (!BuildConfig.NATIVE_PUSH || !BuildConfig.FCM_SENDER.equals(message.getFrom())) return;
        post(this, message.getData());
    }

    static void post(Context context, Map<String, String> data) {
        String binding = context.getSharedPreferences("agram-notifications", Context.MODE_PRIVATE).getString("binding", "");
        if (binding.isEmpty() || !binding.equals(data.get("binding"))) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (!manager.areNotificationsEnabled()) return;
        String kind = data.getOrDefault("kind", "");
        String title, description, action, channel, category;
        // Only device-local copy is rendered. Private content stays inside Agram.
        switch (kind) {
            case "message":
                title = "New message"; description = "A conversation has an update.";
                action = "Open chat"; channel = "messages"; category = Notification.CATEGORY_MESSAGE; break;
            case "call":
                title = "Incoming call"; description = "Open Agram to see who’s calling.";
                action = "Open call"; channel = "calls"; category = Notification.CATEGORY_CALL; break;
            case "assignment":
                title = "New task for you"; description = "Review the assignment and its details in Agram.";
                action = "Open task"; channel = "tasks"; category = Notification.CATEGORY_STATUS; break;
            case "reminder":
                title = "Agram reminder"; description = "Something you’re tracking is coming up.";
                action = "View reminder"; channel = "reminders"; category = Notification.CATEGORY_REMINDER; break;
            case "test":
                title = "Agram test notification"; description = "This notification was posted by the Agram app.";
                action = "Open Agram"; channel = "activity"; category = Notification.CATEGORY_STATUS; break;
            default:
                title = "New Agram activity"; description = "There’s a new update in your Inbox.";
                action = "View activity"; channel = "activity"; category = Notification.CATEGORY_STATUS;
        }
        String channelName = channel.substring(0, 1).toUpperCase(java.util.Locale.ROOT) + channel.substring(1);
        manager.createNotificationChannel(new NotificationChannel(channel, channelName, "activity".equals(channel)
            ? NotificationManager.IMPORTANCE_DEFAULT : NotificationManager.IMPORTANCE_HIGH));
        Uri.Builder route = Uri.parse(NativeActivity.APP).buildUpon().appendQueryParameter("source", "android-app");
        add(route, "team", data.get("team_id"));
        add(route, "call", data.get("call_id"));
        add(route, "chat", data.get("conversation_id"));
        add(route, "task", data.get("task_id"));
        add(route, "view", data.get("view"));
        String link = data.get("link");
        if (link != null && link.matches("(chat|page|event):[A-Za-z0-9_-]{1,80}")) {
            String[] parts = link.split(":", 2);
            if (!"chat".equals(parts[0]) || !data.containsKey("conversation_id")) add(route, parts[0], parts[1]);
        }
        String tag = data.getOrDefault("tag", kind);
        Intent intent = new Intent(context, NativeActivity.class).setData(route.build())
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent open = PendingIntent.getActivity(context, tag.hashCode(), intent,
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification alert = new Notification.Builder(context, channel).setSmallIcon(R.drawable.ic_status_agram)
            .setContentTitle(title)
            .setContentText(description).setStyle(new Notification.BigTextStyle().bigText(description))
            .setColor(0xff1763a2).setCategory(category)
            .setVisibility(Notification.VISIBILITY_PRIVATE).setContentIntent(open).setAutoCancel(true)
            .setTimeoutAfter("call".equals(kind) ? 45_000 : 0)
            .addAction(new Notification.Action.Builder(null, action, open).build()).build();
        manager.notify(tag, 110, alert);
    }
    private static void add(Uri.Builder route, String key, String value) {
        if (value != null && value.matches("[A-Za-z0-9_-]{1,96}")) route.appendQueryParameter(key, value);
    }
}
