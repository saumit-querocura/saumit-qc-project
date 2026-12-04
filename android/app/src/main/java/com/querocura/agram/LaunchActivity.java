package com.querocura.agram;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;

import androidx.browser.customtabs.CustomTabColorSchemeParams;
import androidx.browser.customtabs.CustomTabsClient;
import androidx.browser.customtabs.CustomTabsServiceConnection;
import androidx.browser.customtabs.CustomTabsSession;
import androidx.browser.trusted.TrustedWebActivityIntentBuilder;

/** Agram runs in the user's browser. It alone owns the web session and permissions. */
public final class LaunchActivity extends Activity {
    private static final Uri AGRAM = Uri.parse("https://agram.querocura.com/app");
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable fallback = this::openBrowser;
    private CustomTabsServiceConnection connection;
    private boolean bound;
    private boolean opened;

    @Override
    public void onCreate(Bundle state) {
        super.onCreate(state);
        String provider = CustomTabsClient.getPackageName(this, null);
        if (provider == null) {
            openBrowser();
            return;
        }
        connection = new CustomTabsServiceConnection() {
            @Override
            public void onCustomTabsServiceConnected(ComponentName name, CustomTabsClient client) {
                if (opened || isDestroyed() || isFinishing()) return;
                try {
                    CustomTabsSession session = client.newSession(null);
                    if (session == null) {
                        openBrowser();
                        return;
                    }
                    // The browser only hides its address bar after verifying Agram's site and signer.
                    new TrustedWebActivityIntentBuilder(AGRAM)
                        .setDefaultColorSchemeParams(new CustomTabColorSchemeParams.Builder()
                            .setToolbarColor(Color.rgb(11, 20, 55))
                            .build())
                        .build(session).launchTrustedWebActivity(LaunchActivity.this);
                    opened = true;
                    finish();
                } catch (ActivityNotFoundException | SecurityException ex) {
                    openBrowser();
                }
            }

            @Override
            public void onServiceDisconnected(ComponentName name) {
                openBrowser();
            }
        };
        try {
            bound = CustomTabsClient.bindCustomTabsService(this, provider, connection);
        } catch (SecurityException ex) {
            bound = false;
        }
        if (bound) handler.postDelayed(fallback, 1600);
        else openBrowser();
    }

    private void openBrowser() {
        if (opened || isDestroyed() || isFinishing()) return;
        opened = true;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, AGRAM).addCategory(Intent.CATEGORY_BROWSABLE));
            finish();
        } catch (ActivityNotFoundException | SecurityException ex) {
            new AlertDialog.Builder(this)
                .setTitle(R.string.browser_title)
                .setMessage(R.string.browser_message)
                .setPositiveButton(android.R.string.ok, (dialog, which) -> finish())
                .setOnCancelListener(dialog -> finish())
                .show();
        }
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacks(fallback);
        if (bound) unbindService(connection);
        super.onDestroy();
    }
}
