package com.querocura.agram;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.os.Build;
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
import com.google.androidbrowserhelper.trusted.SharedPreferencesTokenStore;

/** The verified Custom Tabs session authorizes Chrome to show Agram’s native notifications. */
public final class LaunchActivity extends Activity {
    private static final Uri AGRAM = Uri.parse("https://agram.work/app");
    private static final String CHROME = "com.android.chrome";
    private Uri launchUrl;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable fallback = this::openBrowser;
    private CustomTabsServiceConnection connection;
    private boolean bound;
    private boolean opened;

    @Override
    public void onCreate(Bundle state) {
        super.onCreate(state);
        launchUrl = safeAppUrl(getIntent().getData());
        if (BuildConfig.NATIVE_SHELL) {
            startActivity(new Intent(this, NativeActivity.class).setData(launchUrl));
            finish();
            return;
        }
        String provider = isTrustedChrome() ? CHROME : CustomTabsClient.getPackageName(this, null);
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
                    // Only the system/Play-distributed Chrome package gets a delegation token.
                    // DelegationService additionally verifies the caller's current signature.
                    if (CHROME.equals(name.getPackageName()) && isTrustedChrome()) {
                        new SharedPreferencesTokenStore(LaunchActivity.this)
                            .setVerifiedProvider(CHROME, getPackageManager());
                    }
                    // Browser verifies Agram's origin and the app signer before running as a TWA.
                    new TrustedWebActivityIntentBuilder(launchUrl)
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
            Intent target = new Intent(Intent.ACTION_VIEW, AGRAM).addCategory(Intent.CATEGORY_BROWSABLE);
            PackageManager pm = getPackageManager();
            ResolveInfo choice = pm.resolveActivity(target, PackageManager.MATCH_DEFAULT_ONLY);
            if (choice == null || getPackageName().equals(choice.activityInfo.packageName)
                    || "android".equals(choice.activityInfo.packageName)) {
                choice = pm.queryIntentActivities(target, PackageManager.MATCH_DEFAULT_ONLY).stream()
                    .filter(app -> !getPackageName().equals(app.activityInfo.packageName))
                    .findFirst().orElse(null);
            }
            if (choice == null) throw new ActivityNotFoundException();
            startActivity(target.setPackage(choice.activityInfo.packageName));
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

    private Uri safeAppUrl(Uri inbound) {
        Uri.Builder url = AGRAM.buildUpon().appendQueryParameter("source", "android-app");
        if (inbound != null && inbound.isHierarchical() && "https".equals(inbound.getScheme())
                && ("agram.work".equals(inbound.getEncodedAuthority()) || "agram.querocura.com".equals(inbound.getEncodedAuthority()))
                && "/app".equals(inbound.getPath())) {
            for (String key : new String[]{"team", "chat", "task", "page", "event", "call", "view"}) {
                String val = inbound.getQueryParameter(key);
                if (val != null && val.matches("[a-zA-Z0-9_-]{1,80}")) url.appendQueryParameter(key, val);
            }
            // The screen a copied link points to, for example #/3/project/12
            String place = inbound.getEncodedFragment();
            if (place != null && place.matches("/[0-9]{1,15}/[a-z]{1,20}(/[a-z0-9-]{1,40}){0,3}")) url.encodedFragment(place);
        }
        return url.build();
    }

    @SuppressWarnings("deprecation")
    private boolean isTrustedChrome() {
        PackageManager pm = getPackageManager();
        try {
            ApplicationInfo app = pm.getApplicationInfo(CHROME, 0);
            if ((app.flags & (ApplicationInfo.FLAG_SYSTEM | ApplicationInfo.FLAG_UPDATED_SYSTEM_APP)) != 0) {
                return true;
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                return "com.android.vending".equals(pm.getInstallSourceInfo(CHROME).getInstallingPackageName());
            }
            return "com.android.vending".equals(pm.getInstallerPackageName(CHROME));
        } catch (PackageManager.NameNotFoundException | SecurityException ignored) {
            return false;
        }
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacks(fallback);
        if (bound) unbindService(connection);
        super.onDestroy();
    }
}
