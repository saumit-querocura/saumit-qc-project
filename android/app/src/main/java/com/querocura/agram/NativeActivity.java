package com.querocura.agram;

import android.Manifest;
import android.app.AlertDialog;
import android.app.NotificationManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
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
    static final String ORIGIN = "https://agram.querocura.com";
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
        return uri != null && "https".equals(uri.getScheme()) && "agram.querocura.com".equals(uri.getEncodedAuthority());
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
