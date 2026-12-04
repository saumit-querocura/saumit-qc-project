package com.querocura.agram;

import android.content.Intent;
import android.net.Uri;

import com.google.androidbrowserhelper.trusted.LauncherActivity;

/** Use the trusted browser session, which authorizes that browser to post as Agram. */
public final class LaunchActivity extends LauncherActivity {
    private static final Uri AGRAM = Uri.parse("https://agram.querocura.com/app");
    private static final String ANDROID_SOURCE = "android-app";

    @Override
    protected Uri getUrlForIntent(Intent intent) {
        Uri url = super.getUrlForIntent(intent);
        // The exported launcher accepts only Agram app links, not a general browser or file URI.
        if (url == null || !url.isHierarchical() || !"https".equals(url.getScheme())
                || !"agram.querocura.com".equals(url.getEncodedAuthority())
                || !"/app".equals(url.getPath())) return null;
        return url;
    }

    @Override
    protected Uri getLaunchingUrl() {
        Uri inbound = getUrlForIntent(getIntent());
        Uri.Builder app = AGRAM.buildUpon().appendQueryParameter("source", ANDROID_SOURCE);
        if (inbound != null) {
            for (String key : new String[]{"team", "chat", "task", "page", "event", "call", "view"}) {
                String val = inbound.getQueryParameter(key);
                if (val != null && val.matches("[a-zA-Z0-9_-]{1,80}")) app.appendQueryParameter(key, val);
            }
        }
        return app.build();
    }
}
