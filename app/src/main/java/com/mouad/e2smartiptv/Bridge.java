package com.mouad.e2smartiptv;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.res.Configuration;
import android.os.Build;
import android.os.Environment;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.text.SimpleDateFormat;
import java.util.ConcurrentModificationException;
import java.util.Date;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Everything the web UI may ask the device for. All answers to long jobs come back through window.__cb(). */
final class Bridge {
    private final Activity act;
    private final WebView web;
    private final PlayerHost player;
    private final SharedPreferences prefs;
    private final ExecutorService pool = Executors.newFixedThreadPool(4);
    private final File webCache;
    private final Map<Integer, Http.CancelFlag> flags = new ConcurrentHashMap<Integer, Http.CancelFlag>();
    private final Map<String, Recorder> recorders = new ConcurrentHashMap<String, Recorder>();

    Bridge(Activity act, WebView web, PlayerHost player, File webCache) {
        this.act = act;
        this.web = web;
        this.player = player;
        this.webCache = webCache;
        this.prefs = act.getSharedPreferences("e2smart", Context.MODE_PRIVATE);
        if (!webCache.exists()) webCache.mkdirs();
    }

    // ---- helpers -----------------------------------------------------------------
    void js(final String code) {
        web.post(new Runnable() {
            public void run() { web.evaluateJavascript(code, null); }
        });
    }

    private void reply(int id, String json) {
        js("window.__cb(" + id + "," + JSONObject.quote(json) + ")");
    }

    private void onMain(Runnable r) {
        act.runOnUiThread(r);
    }

    // ---- device ------------------------------------------------------------------
    @JavascriptInterface
    public String deviceInfo() {
        JSONObject o = new JSONObject();
        try {
            String aid = Settings.Secure.getString(act.getContentResolver(), Settings.Secure.ANDROID_ID);
            o.put("androidId", aid == null ? "" : aid);
            o.put("model", Build.MODEL);
            o.put("brand", Build.MANUFACTURER);
            o.put("sdk", Build.VERSION.SDK_INT);
            o.put("tv", (act.getResources().getConfiguration().uiMode & Configuration.UI_MODE_TYPE_MASK)
                    == Configuration.UI_MODE_TYPE_TELEVISION);
            PackageInfo pi = act.getPackageManager().getPackageInfo(act.getPackageName(), 0);
            o.put("version", pi.versionName);
            o.put("recDir", recDir().getAbsolutePath());
        } catch (Exception ignored) { }
        return o.toString();
    }

    @JavascriptInterface
    public void toast(final String msg) {
        onMain(new Runnable() {
            public void run() { Toast.makeText(act, msg, Toast.LENGTH_SHORT).show(); }
        });
    }

    @JavascriptInterface
    public void keepAwake(final boolean on) {
        onMain(new Runnable() {
            public void run() {
                if (on) act.getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else act.getWindow().clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            }
        });
    }

    @JavascriptInterface
    public void exit() {
        onMain(new Runnable() {
            public void run() { act.finish(); }
        });
    }

    // ---- key / value storage (SharedPreferences) -------------------------------
    @JavascriptInterface
    public String kvGet(String key) {
        return prefs.getString(key, null);
    }

    @JavascriptInterface
    public void kvSet(String key, String value) {
        prefs.edit().putString(key, value).apply();
    }

    @JavascriptInterface
    public void kvRemove(String key) {
        prefs.edit().remove(key).apply();
    }

    // ---- HTTP ---------------------------------------------------------------------
    @JavascriptInterface
    public void http(final int id, final String reqJson) {
        final Http.CancelFlag flag = new Http.CancelFlag();
        flags.put(id, flag);
        pool.execute(new Runnable() {
            public void run() {
                JSONObject out = new JSONObject();
                try {
                    JSONObject req = new JSONObject(reqJson);
                    Http.Result r = Http.execute(req, webCache, flag);
                    out.put("ok", true);
                    out.put("status", r.status);
                    out.put("url", r.finalUrl);
                    out.put("size", r.size);
                    out.put("type", r.contentType == null ? "" : r.contentType);
                    if (r.file != null) out.put("file", r.file);
                    else out.put("text", r.text == null ? "" : r.text);
                } catch (Exception e) {
                    try {
                        out.put("ok", false);
                        out.put("error", e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage());
                        out.put("kind", e.getClass().getSimpleName());
                    } catch (Exception ignored) { }
                } finally {
                    flags.remove(id);
                }
                reply(id, out.toString());
            }
        });
    }

    @JavascriptInterface
    public void cancel(int id) {
        Http.CancelFlag f = flags.get(id);
        if (f != null) f.cancelled = true;
    }

    @JavascriptInterface
    public void deleteCacheFile(String name) {
        if (name == null || name.contains("/") || name.contains("..")) return;
        new File(webCache, name).delete();
    }

    /** Download an XMLTV file and convert it to a compact JSON file for the window [now-hoursBack, now+days]. */
    @JavascriptInterface
    public void epgBuild(final int id, final String reqJson) {
        final Http.CancelFlag flag = new Http.CancelFlag();
        flags.put(id, flag);
        pool.execute(new Runnable() {
            public void run() {
                JSONObject out = new JSONObject();
                try {
                    JSONObject req = new JSONObject(reqJson);
                    String raw = req.optString("name", "epg") + ".xml";
                    req.put("toFile", raw);
                    req.put("maxBytes", 400L * 1024 * 1024);
                    req.put("timeout", 60000);
                    Http.Result r = Http.execute(req, webCache, flag);
                    if (r.status >= 400) throw new Exception("http_" + r.status);
                    long now = System.currentTimeMillis() / 1000;
                    int days = req.optInt("days", 3);
                    String outName = req.optString("name", "epg") + ".json";
                    int n = Xmltv.convert(new File(webCache, raw), new File(webCache, outName), now - 6 * 3600,
                            now + days * 86400L);
                    new File(webCache, raw).delete();
                    out.put("ok", true);
                    out.put("file", outName);
                    out.put("count", n);
                } catch (Exception e) {
                    try {
                        out.put("ok", false);
                        out.put("error", String.valueOf(e.getMessage()));
                    } catch (Exception ignored) { }
                } finally {
                    flags.remove(id);
                }
                reply(id, out.toString());
            }
        });
    }

    // ---- player ----------------------------------------------------------------
    @JavascriptInterface
    public void playerLoad(final String reqJson) {
        onMain(new Runnable() {
            public void run() {
                try { player.load(new JSONObject(reqJson)); } catch (Exception e) {
                    js("window.onPlayer(" + JSONObject.quote("{\"ev\":\"error\",\"msg\":\"" + e + "\"}") + ")");
                }
            }
        });
    }

    @JavascriptInterface
    public void playerRect(final double x, final double y, final double w, final double h) {
        onMain(new Runnable() { public void run() { player.setRect((float) x, (float) y, (float) w, (float) h); } });
    }

    @JavascriptInterface
    public void playerPause() { onMain(new Runnable() { public void run() { player.pause(); } }); }

    @JavascriptInterface
    public void playerResume() { onMain(new Runnable() { public void run() { player.resume(); } }); }

    @JavascriptInterface
    public void playerStop() { onMain(new Runnable() { public void run() { player.stop(); } }); }

    @JavascriptInterface
    public void playerSeek(final double ms) { onMain(new Runnable() { public void run() { player.seekTo((long) ms); } }); }

    @JavascriptInterface
    public void playerSeekRel(final double ms) { onMain(new Runnable() { public void run() { player.seekRel((long) ms); } }); }

    @JavascriptInterface
    public void playerSpeed(final double s) { onMain(new Runnable() { public void run() { player.setSpeed((float) s); } }); }

    @JavascriptInterface
    public void playerAspect(final String m) { onMain(new Runnable() { public void run() { player.setAspect(m); } }); }

    @JavascriptInterface
    public void playerVolume(final double v) { onMain(new Runnable() { public void run() { player.setVolume((float) v); } }); }

    @JavascriptInterface
    public void playerSelectTrack(final String type, final int g, final int t) {
        onMain(new Runnable() { public void run() { player.selectTrack(type, g, t); } });
    }

    @JavascriptInterface
    public void playerTracks(final int id) {
        onMain(new Runnable() { public void run() { reply(id, player.tracks()); } });
    }

    @JavascriptInterface
    public void playerInfo(final int id) {
        onMain(new Runnable() { public void run() { reply(id, player.info()); } });
    }

    // ---- recording ---------------------------------------------------------------
    private File recDir() {
        File d = act.getExternalFilesDir(Environment.DIRECTORY_MOVIES);
        if (d == null) d = new File(act.getFilesDir(), "recordings");
        File sub = new File(d, "E2SmartIPTV");
        if (!sub.exists()) sub.mkdirs();
        return sub;
    }

    @JavascriptInterface
    public String recStart(String reqJson) {
        JSONObject out = new JSONObject();
        try {
            JSONObject req = new JSONObject(reqJson);
            String id = req.getString("id");
            Recorder old = recorders.get(id);
            if (old != null && old.running) { out.put("ok", false); out.put("error", "already"); return out.toString(); }
            File dir = recDir();
            if (dir.getUsableSpace() < 200L * 1024 * 1024) { out.put("ok", false); out.put("error", "no_space"); return out.toString(); }
            String safe = req.optString("name", "channel").replaceAll("[^\\p{L}\\p{N}\\-]+", "_");
            if (safe.length() > 40) safe = safe.substring(0, 40);
            String stamp = new SimpleDateFormat("yyyyMMdd_HHmm", Locale.US).format(new Date());
            File f = new File(dir, "E2S_" + safe + "_" + stamp + ".ts");
            Recorder r = new Recorder(id, req.getString("url"), req.optString("ua", ""), f, req.optInt("minutes", 0));
            recorders.put(id, r);
            Thread t = new Thread(r, "rec-" + id);
            t.setDaemon(true);
            t.start();
            out.put("ok", true);
            out.put("path", f.getAbsolutePath());
        } catch (Exception e) {
            try { out.put("ok", false); out.put("error", String.valueOf(e.getMessage())); } catch (Exception ignored) { }
        }
        return out.toString();
    }

    @JavascriptInterface
    public void recStop(String id) {
        Recorder r = recorders.get(id);
        if (r != null) r.stop = true;
    }

    @JavascriptInterface
    public String recStatus() {
        JSONArray arr = new JSONArray();
        try {
            for (Recorder r : recorders.values()) {
                JSONObject o = new JSONObject();
                o.put("id", r.id);
                o.put("path", r.file.getAbsolutePath());
                o.put("bytes", r.bytes);
                o.put("running", r.running);
                o.put("error", r.error);
                o.put("elapsed", (System.currentTimeMillis() - r.startedMs) / 1000);
                arr.put(o);
            }
        } catch (Exception ignored) { }
        return arr.toString();
    }

    @JavascriptInterface
    public String recList() {
        JSONArray arr = new JSONArray();
        try {
            File[] files = recDir().listFiles();
            if (files != null) {
                java.util.Arrays.sort(files, new java.util.Comparator<File>() {
                    public int compare(File a, File b) { return Long.compare(b.lastModified(), a.lastModified()); }
                });
                for (File f : files) {
                    if (!f.getName().endsWith(".ts")) continue;
                    JSONObject o = new JSONObject();
                    o.put("path", f.getAbsolutePath());
                    o.put("name", f.getName());
                    o.put("size", f.length());
                    o.put("time", f.lastModified() / 1000);
                    arr.put(o);
                }
            }
            JSONObject free = new JSONObject();
            free.put("free", recDir().getUsableSpace());
        } catch (Exception ignored) { }
        return arr.toString();
    }

    @JavascriptInterface
    public boolean recDelete(String path) {
        try {
            File f = new File(path);
            if (!f.getParentFile().equals(recDir())) return false;
            return f.delete();
        } catch (Exception e) {
            return false;
        }
    }

    @JavascriptInterface
    public double freeBytes() {
        return recDir().getUsableSpace();
    }

    // ---- add a subscription from the phone ---------------------------------------
    private PhoneServer phone;

    @JavascriptInterface
    public String phoneStart(String lang) {
        try {
            if (phone == null) {
                phone = new PhoneServer(new PhoneServer.Listener() {
                    public void onAdd(JSONObject sub) { js("window.onPhoneAdd && window.onPhoneAdd(" + sub.toString() + ")"); }
                });
            }
            String url = phone.start(lang);
            return new JSONObject().put("ok", true).put("url", url).put("pin", phone.pin).toString();
        } catch (Exception e) {
            try { return new JSONObject().put("ok", false).put("error", String.valueOf(e.getMessage())).toString(); } catch (Exception x) { return "{}"; }
        }
    }

    @JavascriptInterface
    public void phoneStop() {
        if (phone != null) phone.stop();
    }

    // ---- system notification (goal alerts) ---------------------------------------
    private int notifId = 100;

    @JavascriptInterface
    public void notify(String title, String text) {
        try {
            android.app.NotificationManager nm = (android.app.NotificationManager) act.getSystemService(Context.NOTIFICATION_SERVICE);
            android.app.Notification.Builder b;
            if (Build.VERSION.SDK_INT >= 26) {
                android.app.NotificationChannel ch = new android.app.NotificationChannel("goals", "Goal alerts", android.app.NotificationManager.IMPORTANCE_HIGH);
                nm.createNotificationChannel(ch);
                b = new android.app.Notification.Builder(act, "goals");
            } else {
                b = new android.app.Notification.Builder(act);
            }
            android.app.PendingIntent pi = android.app.PendingIntent.getActivity(act, 0,
                    new android.content.Intent(act, act.getClass()).addFlags(android.content.Intent.FLAG_ACTIVITY_SINGLE_TOP),
                    android.app.PendingIntent.FLAG_IMMUTABLE);
            b.setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle(title).setContentText(text)
                    .setAutoCancel(true).setContentIntent(pi);
            nm.notify(notifId++, b.build());
        } catch (Exception ignored) { }
    }
}
