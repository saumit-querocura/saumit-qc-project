package com.querocura.agram;

import android.app.Application;
import com.google.firebase.FirebaseApp;
import com.google.firebase.FirebaseOptions;

public final class AgramApplication extends Application {
    @Override public void onCreate() {
        super.onCreate();
        if (BuildConfig.NATIVE_PUSH && FirebaseApp.getApps(this).isEmpty()) {
            FirebaseApp.initializeApp(this, new FirebaseOptions.Builder()
                .setApplicationId(BuildConfig.FCM_APP).setProjectId(BuildConfig.FCM_PROJECT)
                .setGcmSenderId(BuildConfig.FCM_SENDER).setApiKey(BuildConfig.FCM_API_KEY)
                .build());
        }
    }
}
