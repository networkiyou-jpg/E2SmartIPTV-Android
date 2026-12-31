package com.mouad.e2smartiptv;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import androidx.webkit.WebViewAssetLoader;

import org.json.JSONObject;

import java.io.File;

public class MainActivity extends Activity {
    private static final String HOME = "https://appassets.androidplatform.net/assets/www/index.html";

    private WebView web;
    private PlayerHost player;
    private Bridge bridge;
    private boolean pageReady;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
        if (Build.VERSION.SDK_INT >= 33) {
            try { requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 7); } catch (Exception ignored) { }
        }

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        setContentView(root);

        web = new WebView(this);
        web.setBackgroundColor(Color.TRANSPARENT);
        root.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));

        player = new PlayerHost(this, root, new PlayerHost.Sink() {
            @Override
            public void event(String json) {
                if (bridge != null) bridge.js("window.onPlayer && window.onPlayer(" + JSONObject.quote(json) + ")");
            }
        });

        File webCache = new File(getCacheDir(), "web");
        bridge = new Bridge(this, web, player, webCache);

        final WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .setDomain("appassets.androidplatform.net")
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .addPathHandler("/cache/", new WebViewAssetLoader.InternalStoragePathHandler(this, webCache))
                .build();

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);   // channel logos are often plain http
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setUserAgentString(s.getUserAgentString() + " E2SmartIPTV/1");
        if (Build.VERSION.SDK_INT >= 26) s.setSafeBrowsingEnabled(false);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return loader.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                pageReady = true;
            }
        });
        web.addJavascriptInterface(bridge, "Android");
        web.setFocusable(true);
        web.setFocusableInTouchMode(true);
        web.requestFocus();
        web.loadUrl(HOME);
        hideSystemUi();
    }

    private void hideSystemUi() {
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_FULLSCREEN
                | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemUi();
    }

    /** Remote keys the WebView does not turn into DOM keys are forwarded by name. */
    private static String nameOf(int code) {
        switch (code) {
            case KeyEvent.KEYCODE_CHANNEL_UP: return "CHUP";
            case KeyEvent.KEYCODE_CHANNEL_DOWN: return "CHDN";
            case KeyEvent.KEYCODE_PAGE_UP: return "PGUP";
            case KeyEvent.KEYCODE_PAGE_DOWN: return "PGDN";
            case KeyEvent.KEYCODE_PROG_RED: return "RED";
            case KeyEvent.KEYCODE_PROG_GREEN: return "GREEN";
            case KeyEvent.KEYCODE_PROG_YELLOW: return "YELLOW";
            case KeyEvent.KEYCODE_PROG_BLUE: return "BLUE";
            case KeyEvent.KEYCODE_MENU: return "MENU";
            case KeyEvent.KEYCODE_INFO: return "INFO";
            case KeyEvent.KEYCODE_GUIDE: return "EPG";
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
            case KeyEvent.KEYCODE_HEADSETHOOK: return "PLAYPAUSE";
            case KeyEvent.KEYCODE_MEDIA_PLAY: return "PLAY";
            case KeyEvent.KEYCODE_MEDIA_PAUSE: return "PAUSE";
            case KeyEvent.KEYCODE_MEDIA_STOP: return "STOP";
            case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD: return "FF";
            case KeyEvent.KEYCODE_MEDIA_REWIND: return "REW";
            case KeyEvent.KEYCODE_MEDIA_NEXT: return "NEXT";
            case KeyEvent.KEYCODE_MEDIA_PREVIOUS: return "PREV";
            case KeyEvent.KEYCODE_MEDIA_RECORD:
            case KeyEvent.KEYCODE_DVR: return "RECORD";
            case KeyEvent.KEYCODE_CAPTIONS: return "SUBTITLE";
            case KeyEvent.KEYCODE_MEDIA_AUDIO_TRACK: return "AUDIO";
            case KeyEvent.KEYCODE_LAST_CHANNEL: return "LAST";
            case KeyEvent.KEYCODE_TV_DATA_SERVICE: return "TEXT";
            default: return null;
        }
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        int code = e.getKeyCode();
        if (code == KeyEvent.KEYCODE_BACK) {
            if (e.getAction() == KeyEvent.ACTION_UP && pageReady) {
                bridge.js("window.nativeKey && window.nativeKey('BACK')");
            }
            return true;                        // the UI decides what BACK does (never closes by accident)
        }
        if (code == KeyEvent.KEYCODE_VOLUME_UP || code == KeyEvent.KEYCODE_VOLUME_DOWN || code == KeyEvent.KEYCODE_VOLUME_MUTE) {
            if (e.getAction() == KeyEvent.ACTION_DOWN) {
                android.media.AudioManager am = (android.media.AudioManager) getSystemService(AUDIO_SERVICE);
                int dir = code == KeyEvent.KEYCODE_VOLUME_UP ? android.media.AudioManager.ADJUST_RAISE
                        : code == KeyEvent.KEYCODE_VOLUME_DOWN ? android.media.AudioManager.ADJUST_LOWER : android.media.AudioManager.ADJUST_TOGGLE_MUTE;
                am.adjustStreamVolume(android.media.AudioManager.STREAM_MUSIC, dir, android.media.AudioManager.FLAG_SHOW_UI);
            }
            return true;
        }
        String name = nameOf(code);
        if (name != null) {
            if (e.getAction() == KeyEvent.ACTION_DOWN && pageReady) {
                bridge.js("window.nativeKey && window.nativeKey('" + name + "', " + (e.getRepeatCount() > 0) + ")");
            }
            return true;
        }
        return super.dispatchKeyEvent(e);
    }

    @Override
    protected void onPause() {
        super.onPause();
        bridge.js("window.onAppPause && window.onAppPause()");
    }

    @Override
    protected void onDestroy() {
        if (player != null) player.release();
        super.onDestroy();
    }
}
