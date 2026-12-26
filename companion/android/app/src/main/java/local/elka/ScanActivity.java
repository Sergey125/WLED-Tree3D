package local.elka;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.JsResult;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.TextView;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Map;

public final class ScanActivity extends Activity {
    private static final int CAMERA = 31;
    private WebView web;
    private ScanServer server;
    private PermissionRequest pendingCamera;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        try {
            server = new ScanServer(this);
        } catch (IOException error) {
            TextView message = new TextView(this);
            message.setText("Не удалось запустить сканер: " + error.getMessage());
            setContentView(message);
            return;
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(16, 25, 20));
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.getSettings().setMediaPlaybackRequiresUserGesture(false);
        web.setOnApplyWindowInsetsListener((view, insets) -> {
            android.graphics.Insets edges = Build.VERSION.SDK_INT >= 30 ? insets.getInsets(WindowInsets.Type.systemBars())
                    : android.graphics.Insets.of(0, insets.getSystemWindowInsetTop(), 0, insets.getSystemWindowInsetBottom());
            view.setPadding(edges.left, edges.top, edges.right, edges.bottom);
            return Build.VERSION.SDK_INT >= 30 ? WindowInsets.CONSUMED : insets.consumeSystemWindowInsets();
        });
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String url = request.getUrl().toString();
                if (url.equals(server.address() + "map")) {
                    startActivity(new Intent(ScanActivity.this, MapActivity.class));
                    return true;
                }
                return !url.startsWith(server.address());
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                String url = request.getUrl().toString();
                if (url.startsWith(server.address()) || url.startsWith("data:image/jpeg;base64,")) return null;
                return new WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden", Map.of(), new ByteArrayInputStream(new byte[0]));
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onPermissionRequest(PermissionRequest request) {
                String[] resources = request.getResources();
                android.net.Uri origin = request.getOrigin();
                if (!"http".equals(origin.getScheme()) || !"127.0.0.1".equals(origin.getHost())
                        || origin.getPort() != android.net.Uri.parse(server.origin()).getPort()
                        || web.getUrl() == null || !web.getUrl().startsWith(server.address())
                        || resources.length != 1 || !PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resources[0])) {
                    request.deny();
                    return;
                }
                if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                    request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                } else if (pendingCamera == null) {
                    pendingCamera = request;
                    requestPermissions(new String[]{Manifest.permission.CAMERA}, CAMERA);
                } else request.deny();
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest request) {
                if (pendingCamera == request) pendingCamera = null;
            }
            @Override public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
                new AlertDialog.Builder(ScanActivity.this).setTitle("3D-калибровка").setMessage(message)
                        .setNegativeButton("Отмена", (dialog, button) -> result.cancel())
                        .setPositiveButton("Продолжить", (dialog, button) -> result.confirm())
                        .setOnCancelListener(dialog -> result.cancel()).show();
                return true;
            }
        });
        setContentView(web);
        web.loadUrl(server.address());
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] grants) {
        super.onRequestPermissionsResult(code, permissions, grants);
        if (code != CAMERA || pendingCamera == null) return;
        PermissionRequest request = pendingCamera;
        pendingCamera = null;
        if (grants.length > 0 && grants[0] == PackageManager.PERMISSION_GRANTED) {
            request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
        } else request.deny();
    }

    @Override protected void onPause() {
        if (web != null) web.evaluateJavascript("window.dispatchEvent(new Event('elka-camera-pause'))", null);
        super.onPause();
    }

    @Override protected void onDestroy() {
        if (pendingCamera != null) pendingCamera.deny();
        if (web != null) web.destroy();
        if (server != null) new Thread(server::close, "elka-scan-close").start();
        super.onDestroy();
    }
}
