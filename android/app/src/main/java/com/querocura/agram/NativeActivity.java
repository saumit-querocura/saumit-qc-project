package com.querocura.agram;

import android.Manifest;
import android.app.AlertDialog;
import android.app.NotificationManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.content.ContentValues;
import android.graphics.Color;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.WebResourceError;
import android.widget.Toast;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import androidx.activity.ComponentActivity;
import androidx.activity.OnBackPressedCallback;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import com.google.firebase.messaging.FirebaseMessaging;
import java.util.ArrayList;
import java.util.Collections;
import org.json.JSONObject;

/** First-party UI in Agram's own process with an origin- and main-frame-bound bridge. */
public final class NativeActivity extends ComponentActivity {
    static final String ORIGIN = "https://agram.work";
    /** The earlier address keeps working, so links and pages from it are still Agram's own. */
    static final String OLD_HOST = "agram.querocura.com";
    static final String APP = ORIGIN + "/app";
    /** Agram is on screen: it shows its own alerts, so pushes (other than calls) don't pop up on top of it. */
    static volatile boolean visible;
    private static final int ASK = 110;
    private static final int MEDIA = 111;
    private static final int PICK = 112;
    private PermissionRequest media;
    private ValueCallback<Uri[]> picker;
    private WebView web;
    private JavaScriptReplyProxy permissionReply;
    private int requestEpoch;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            new AlertDialog.Builder(this).setMessage("Update Android System WebView to open Agram.")
                .setPositiveButton(android.R.string.ok, (d, w) -> finish())
                .setOnCancelListener(d -> finish()).show();
            return;
        }
        web = new WebView(this);
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override public void handleOnBackPressed() {
                if (web.canGoBack()) web.goBack(); else finish();
            }
        });
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        // Never plain http inside Agram's secure page, and warn about known dangerous addresses
        web.getSettings().setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.getSettings().setSafeBrowsingEnabled(true);
        web.getSettings().setGeolocationEnabled(false);
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER); // no stretchy glow past the ends of a page
        // Draw our own backdrop behind the transparent system bars on edge-to-edge Android.
        // Inset the container, not the web document, so the keyboard resizes the actual viewport.
        FrameLayout shell = new FrameLayout(this);
        shell.setBackgroundColor(getColor(R.color.agram_system_bar));
        web.setBackgroundColor(getColor(R.color.agram_system_bar));
        shell.addView(web, new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        shell.setOnApplyWindowInsetsListener((v, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets safe = insets.getInsets(WindowInsets.Type.systemBars()
                    | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(safe.left, safe.top, safe.right, safe.bottom);
                return WindowInsets.CONSUMED;
            }
            return v.onApplyWindowInsets(insets);
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                    FileChooserParams params) {
                if (picker != null) picker.onReceiveValue(null);
                picker = callback;
                try { startActivityForResult(params.createIntent(), PICK); }
                catch (RuntimeException ex) { picker.onReceiveValue(null); picker = null; }
                return true;
            }

            @Override public void onPermissionRequest(PermissionRequest request) {
                if (!firstParty(request.getOrigin()) || media != null) { request.deny(); return; }
                ArrayList<String> needed = new ArrayList<>();
                for (String r : request.getResources()) {
                    String permission = mediaPermission(r);
                    if (permission != null && checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED)
                        needed.add(permission);
                }
                if (needed.isEmpty()) finishMedia(request);
                else {
                    media = request;
                    requestPermissions(needed.toArray(new String[0]), MEDIA);
                }
            }

            @Override public void onPermissionRequestCanceled(PermissionRequest request) {
                if (media == request) media = null;
            }
        });
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (!request.isForMainFrame()) return false;
                Uri target = request.getUrl();
                if (firstParty(target)) return false;
                String scheme = target.getScheme();
                if ("https".equals(scheme) || "mailto".equals(scheme) || "tel".equals(scheme)) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, target)); } catch (RuntimeException ignored) {}
                }
                return true;
            }

            // No connection or the server can't be reached: a calm Agram page that retries by itself
            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (!request.isForMainFrame() || !firstParty(request.getUrl())) return;
                view.loadDataWithBaseURL(null, offlinePage(), "text/html", "utf-8", null);
            }
        });
        WebViewCompat.addWebMessageListener(web, "AgramAndroid", Collections.singleton(ORIGIN),
            (view, message, origin, mainFrame, reply) -> {
                if (!mainFrame || !firstParty(origin) || view.getUrl() == null
                    || !"/app".equals(Uri.parse(view.getUrl()).getPath())) return;
                try {
                    JSONObject data = new JSONObject(message.getData());
                    String id = data.optString("id");
                    if (!id.matches("[A-Za-z0-9_-]{1,80}")) return;
                    switch (data.optString("action")) {
                        case "status": send(reply, id, enabled() ? "granted" : "default", ""); break;
                        case "request":
                            if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
                                    && !getPreferences(MODE_PRIVATE).getBoolean("permissionAsked", false)) {
                                getPreferences(MODE_PRIVATE).edit().putBoolean("permissionAsked", true).apply();
                                permissionReply = reply;
                                permissionId = id;
                                requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, ASK);
                            } else {
                                if (!enabled()) startActivity(new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                                    .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, getPackageName()));
                                send(reply, id, enabled() ? "granted" : "default", "");
                            }
                            break;
                        case "token":
                            if (!enabled()) { send(reply, id, "default", ""); break; }
                            if (!BuildConfig.NATIVE_PUSH) { send(reply, id, "unavailable", ""); break; }
                            int epoch = requestEpoch;
                            FirebaseMessaging.getInstance().getToken().addOnCompleteListener(this, result ->
                                send(reply, id, epoch == requestEpoch && result.isSuccessful() ? "granted" : "unavailable",
                                    epoch == requestEpoch && result.isSuccessful() ? result.getResult() : ""));
                            break;
                        case "bind":
                            String binding = data.optString("value");
                            if (binding.matches("[A-Za-z0-9_-]{32}") && enabled()) {
                                getSharedPreferences("agram-notifications", MODE_PRIVATE).edit().putString("binding", binding).apply();
                                send(reply, id, "granted", "");
                            } else send(reply, id, "default", "");
                            break;
                        case "key":
                            // The private key the phone uses to fetch a notification's words from Agram.
                            String key = data.optString("value");
                            if (key.matches("[A-Za-z0-9_-]{32}")) {
                                getSharedPreferences("agram-notifications", MODE_PRIVATE).edit().putString("key", key).apply();
                                send(reply, id, "granted", "");
                            } else send(reply, id, "default", "");
                            break;
                        case "haptic":
                            web.performHapticFeedback(Build.VERSION.SDK_INT >= 30 && "success".equals(data.optString("value"))
                                ? HapticFeedbackConstants.CONFIRM : HapticFeedbackConstants.CLOCK_TICK);
                            break;
                        case "bars":
                            String color = data.optString("value");
                            if (color.matches("#[0-9a-fA-F]{6}")) tintBars(Color.parseColor(color));
                            break;
                        case "save":
                            saveDownload(data.optString("name"), data.optString("mime"), data.optString("value"));
                            break;
                        case "clear":
                            requestEpoch++;
                            getSharedPreferences("agram-notifications", MODE_PRIVATE).edit().remove("binding").remove("key").apply();
                            getSystemService(NotificationManager.class).cancelAll();
                            send(reply, id, "cleared", "");
                            break;
                    }
                } catch (Exception ignored) { /* malformed or unrelated messages are not commands */ }
            });
        setContentView(shell);
        shell.requestApplyInsets();
        open(getIntent());
    }

    /** Status and navigation bars take the app's own background, with icons that stay readable on it. */
    private void tintBars(int color) {
        getWindow().setStatusBarColor(color);
        getWindow().setNavigationBarColor(color);
        boolean light = (Color.red(color) * 299 + Color.green(color) * 587 + Color.blue(color) * 114) / 1000 > 150;
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController bars = getWindow().getInsetsController();
            if (bars != null) {
                int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                bars.setSystemBarsAppearance(light ? mask : 0, mask);
            }
        }
        if (web != null && web.getParent() instanceof View) ((View) web.getParent()).setBackgroundColor(color);
    }

    /** Save a file the app hands over (attachments, exports) to the phone's Downloads folder. */
    private void saveDownload(String name, String mime, String base64) {
        if (name == null || name.isEmpty() || base64 == null || base64.length() > 28_000_000) return;
        String safe = name.replaceAll("[\\\\/:*?\"<>|]+", "_");
        if (safe.length() > 120) safe = safe.substring(0, 120);
        String type = mime != null && mime.matches("[\\w.+-]+/[\\w.+-]+") ? mime : "application/octet-stream";
        try {
            byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
            if (Build.VERSION.SDK_INT >= 29) {
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, safe);
                values.put(MediaStore.Downloads.MIME_TYPE, type);
                Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (uri == null) throw new IllegalStateException("no uri");
                try (OutputStream out = getContentResolver().openOutputStream(uri)) { out.write(bytes); }
            } else {
                File dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                if (dir == null) throw new IllegalStateException("no storage");
                try (FileOutputStream out = new FileOutputStream(new File(dir, safe))) { out.write(bytes); }
            }
            Toast.makeText(this, "Saved to Downloads: " + safe, Toast.LENGTH_SHORT).show();
            web.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);
        } catch (Exception ex) {
            Toast.makeText(this, "Couldn't save " + safe, Toast.LENGTH_SHORT).show();
        }
    }

    private static String offlinePage() {
        return "<!doctype html><html><head><meta name=viewport content='width=device-width,initial-scale=1'><style>"
            + "html,body{margin:0;height:100%;background:#07060a;color:#f7f3ec;font-family:system-ui,sans-serif}"
            + "body{display:grid;place-items:center;text-align:center;padding:24px;box-sizing:border-box;"
            + "background:radial-gradient(60% 40% at 20% 10%,rgba(255,61,61,.35),transparent 70%),radial-gradient(60% 40% at 80% 10%,rgba(56,210,122,.3),transparent 70%),radial-gradient(70% 40% at 50% 0%,rgba(255,138,31,.35),transparent 70%),#07060a}"
            + "h1{font-size:26px;margin:0 0 8px}p{margin:0 0 22px;color:#cfc6b8;line-height:1.5}"
            + "a{display:inline-block;padding:13px 22px;border-radius:10px;background:#f7f3ec;color:#0b0a0f;font-weight:700;text-decoration:none}"
            + "</style></head><body><div><h1>You're offline</h1><p>Agram will open again as soon as you're back online.</p>"
            + "<a href='" + APP + "'>Try again</a></div><script>addEventListener('online',function(){location.href='" + APP + "'})</script></body></html>";
    }

    @Override protected void onResume() { super.onResume(); visible = true; }
    @Override protected void onPause() { visible = false; super.onPause(); }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code == PICK && picker != null) {
            picker.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
            picker = null;
        }
    }

    private static String mediaPermission(String resource) {
        if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) return Manifest.permission.RECORD_AUDIO;
        if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)) return Manifest.permission.CAMERA;
        return null;
    }

    private void finishMedia(PermissionRequest request) {
        ArrayList<String> allowed = new ArrayList<>();
        for (String r : request.getResources()) {
            String permission = mediaPermission(r);
            if (permission != null && checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED)
                allowed.add(r);
        }
        if (allowed.isEmpty()) request.deny(); else request.grant(allowed.toArray(new String[0]));
    }

    private String permissionId;
    @Override public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        super.onRequestPermissionsResult(code, perms, results);
        if (code == MEDIA && media != null) {
            finishMedia(media);
            media = null;
        }
        if (code == ASK && permissionReply != null) {
            send(permissionReply, permissionId, enabled() ? "granted" : "default", "");
            permissionReply = null;
        }
    }
    private boolean enabled() { return getSystemService(NotificationManager.class).areNotificationsEnabled(); }
    private static boolean firstParty(Uri uri) {
        return uri != null && "https".equals(uri.getScheme()) && ("agram.work".equals(uri.getEncodedAuthority()) || OLD_HOST.equals(uri.getEncodedAuthority()));
    }
    private static void send(JavaScriptReplyProxy reply, String id, String status, String value) {
        try { reply.postMessage(new JSONObject().put("id", id).put("status", status).put("value", value).toString()); }
        catch (Exception ignored) {}
    }
    private void open(Intent intent) {
        Uri url = intent.getData();
        if (web != null) web.loadUrl(firstParty(url) && "/app".equals(url.getPath()) ? url.toString() : APP);
    }
    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        open(intent);
    }
    @Override protected void onDestroy() {
        if (web != null) web.destroy();
        super.onDestroy();
    }
}
