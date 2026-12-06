package com.querocura.agram;

import android.app.Instrumentation;
import android.app.Notification;
import android.app.NotificationManager;
import android.content.Context;
import android.os.Bundle;
import android.service.notification.StatusBarNotification;
import java.util.HashMap;
import java.util.Map;

/** Verifies Android sees Agram as the poster, independent of any push provider. */
public final class NativeNotificationSmoke extends Instrumentation {
    @Override public void onCreate(Bundle args) {
        super.onCreate(args);
        start();
    }

    @Override public void onStart() {
        Bundle result = new Bundle();
        Context context = getTargetContext();
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        try {
            manager.cancelAll();
            context.getSharedPreferences("agram-notifications", Context.MODE_PRIVATE)
                .edit().putString("binding", "fixture").commit();
            Map<String, String> data = new HashMap<>();
            data.put("kind", "message");
            data.put("body", "Private text must not appear on the Android card.");
            data.put("team_id", "42");
            data.put("conversation_id", "17");
            data.put("tag", "native-msg");
            data.put("binding", "logged-out-device");
            NativePushService.post(context, data);
            if (manager.getActiveNotifications().length != 0) throw new AssertionError("Stale account was notified");
            data.put("binding", "fixture");
            NativePushService.post(context, data);
            StatusBarNotification alert = null;
            for (int n = 0; n < 20 && alert == null; n++) {
                for (StatusBarNotification s : manager.getActiveNotifications()) {
                    if ("native-msg".equals(s.getTag())) alert = s;
                }
                if (alert == null) Thread.sleep(100);
            }
            if (alert == null || !context.getPackageName().equals(alert.getPackageName()))
                throw new AssertionError("Android did not attribute the notification to Agram");
            Notification show = alert.getNotification();
            if (!"messages".equals(show.getChannelId()) || show.actions.length != 1
                    || !Notification.CATEGORY_MESSAGE.equals(show.category)
                    || show.visibility != Notification.VISIBILITY_PRIVATE
                    || !"A conversation has an update.".contentEquals(show.extras.getCharSequence(Notification.EXTRA_TEXT))
                    || !"Open chat".contentEquals(show.actions[0].title)
                    || !context.getPackageName().equals(show.contentIntent.getCreatorPackage())) {
                throw new AssertionError("Missing native message channel or action");
            }
            Map<String, String> assignment = new HashMap<>();
            assignment.put("kind", "assignment");
            assignment.put("team_id", "42");
            assignment.put("task_id", "98");
            assignment.put("tag", "native-assignment");
            assignment.put("binding", "fixture");
            NativePushService.post(context, assignment);
            StatusBarNotification taskAlert = null;
            for (int n = 0; n < 20 && taskAlert == null; n++) {
                for (StatusBarNotification s : manager.getActiveNotifications()) {
                    if ("native-assignment".equals(s.getTag())) taskAlert = s;
                }
                if (taskAlert == null) Thread.sleep(100);
            }
            if (taskAlert == null || !context.getPackageName().equals(taskAlert.getPackageName())) {
                throw new AssertionError("Android did not attribute the task notification to Agram");
            }
            Notification task = taskAlert.getNotification();
            if (!"tasks".equals(task.getChannelId()) || task.actions.length != 1
                    || task.visibility != Notification.VISIBILITY_PRIVATE
                    || !"Review the assignment and its details in Agram.".contentEquals(task.extras.getCharSequence(Notification.EXTRA_TEXT))
                    || !"Open task".contentEquals(task.actions[0].title)
                    || !context.getPackageName().equals(task.contentIntent.getCreatorPackage())) {
                throw new AssertionError("Missing native assignment channel or action");
            }
            result.putString("stream", "\nAGRAM_NATIVE_NOTIFICATION_OWNER=" + alert.getPackageName()
                + "\nAGRAM_NATIVE_ASSIGNMENT_OWNER=" + taskAlert.getPackageName() + "\n");
            finish(-1, result);
        } catch (Exception | AssertionError e) {
            result.putString("stream", "\n" + e.getMessage() + "\n");
            finish(0, result);
        }
    }
}
