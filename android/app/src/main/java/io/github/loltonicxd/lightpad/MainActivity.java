package io.github.loltonicxd.lightpad;

import android.app.Activity;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/**
 * Full-screen WebView shell for LightPAD.
 *
 * The control surface itself is served by the LightPAD bridge running on the PC.
 * This app shows a small connection screen (bundled in assets/connect.html),
 * remembers the PC address, and keeps the tablet awake and in immersive mode.
 */
public class MainActivity extends Activity {

    private static final String CONNECT_PAGE = "file:///android_asset/connect.html";
    private static final String PREFS = "lightpad";
    private static final String KEY_URL = "url";

    private WebView web;
    private SharedPreferences prefs;
    private boolean onSurface = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        prefs = getSharedPreferences(PREFS, MODE_PRIVATE);

        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#0D0F12"));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setWebViewClient(new Client());
        setContentView(web);

        String saved = prefs.getString(KEY_URL, null);
        if (saved != null) {
            openSurface(saved);
        } else {
            showConnect(null);
        }
    }

    private void showConnect(String error) {
        onSurface = false;
        String saved = prefs.getString(KEY_URL, "");
        Uri.Builder b = Uri.parse(CONNECT_PAGE).buildUpon().appendQueryParameter("last", saved);
        if (error != null) b.appendQueryParameter("error", error);
        web.loadUrl(b.build().toString());
    }

    private void openSurface(String url) {
        onSurface = true;
        web.loadUrl(url);
    }

    private class Client extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            // The connection page asks to connect with lightpad://connect?url=...
            if ("lightpad".equals(uri.getScheme())) {
                String url = uri.getQueryParameter("url");
                if (url != null && (url.startsWith("http://") || url.startsWith("https://"))) {
                    prefs.edit().putString(KEY_URL, url).apply();
                    openSurface(url);
                }
                return true;
            }
            // Never leave for other sites inside the app.
            String scheme = uri.getScheme();
            return scheme == null || !(scheme.equals("http") || scheme.equals("https") || scheme.equals("file"));
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame() && onSurface) {
                showConnect("Impossible de joindre le PC (" + error.getDescription() + ")");
            }
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        // Back on the control surface returns to the connection screen.
        if (onSurface) {
            showConnect(null);
        } else {
            super.onBackPressed();
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemBars();
    }

    @SuppressWarnings("deprecation")
    private void hideSystemBars() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowInsetsController c = getWindow().getInsetsController();
            if (c != null) {
                c.hide(WindowInsets.Type.systemBars());
                c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        } else {
            getWindow().getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                            | View.SYSTEM_UI_FLAG_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN);
        }
    }

    @Override
    protected void onDestroy() {
        if (web != null) web.destroy();
        super.onDestroy();
    }
}
