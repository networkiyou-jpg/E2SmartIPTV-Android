package com.mouad.e2smartiptv;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/** Records a live stream to a .ts file: plain streams are copied, HLS playlists are followed segment by segment. */
final class Recorder implements Runnable {
    final String id;
    final String url;
    final String ua;
    final File file;
    final long untilMs;          // 0 = until stopped
    volatile boolean stop;
    volatile long bytes;
    volatile String error = "";
    volatile boolean running = true;
    final long startedMs = System.currentTimeMillis();

    Recorder(String id, String url, String ua, File file, int minutes) {
        this.id = id;
        this.url = url;
        this.ua = ua;
        this.file = file;
        this.untilMs = minutes > 0 ? startedMs + minutes * 60000L : 0;
    }

    private HttpURLConnection open(String u) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(u).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(20000);
        if (ua != null && !ua.isEmpty()) c.setRequestProperty("User-Agent", ua);
        c.setInstanceFollowRedirects(true);
        return c;
    }

    private boolean done() {
        return stop || (untilMs > 0 && System.currentTimeMillis() >= untilMs);
    }

    @Override
    public void run() {
        OutputStream out = null;
        try {
            out = new FileOutputStream(file);
            if (url.toLowerCase().contains(".m3u8")) {
                hls(out);
            } else {
                copy(out);
            }
        } catch (Exception e) {
            error = String.valueOf(e.getMessage());
        } finally {
            running = false;
            try { if (out != null) out.close(); } catch (IOException ignored) { }
        }
    }

    private void copy(OutputStream out) throws IOException {
        HttpURLConnection c = open(url);
        int code = c.getResponseCode();
        if (code >= 400) throw new IOException("http_" + code);
        InputStream in = c.getInputStream();
        byte[] buf = new byte[32768];
        int n;
        try {
            while (!done() && (n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
                bytes += n;
            }
        } finally {
            in.close();
            c.disconnect();
        }
    }

    private String readText(String u) throws IOException {
        HttpURLConnection c = open(u);
        try {
            if (c.getResponseCode() >= 400) throw new IOException("http_" + c.getResponseCode());
            InputStream in = c.getInputStream();
            java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
            in.close();
            return bo.toString("UTF-8");
        } finally {
            c.disconnect();
        }
    }

    private void hls(OutputStream out) throws Exception {
        Set<String> seen = new HashSet<String>();
        String playlist = url;
        int failures = 0;
        while (!done()) {
            try {
                String text = readText(playlist);
                List<String> lines = new ArrayList<String>();
                for (String l : text.split("\n")) {
                    l = l.trim();
                    if (!l.isEmpty()) lines.add(l);
                }
                // master playlist: take the first variant
                boolean master = false;
                for (String l : lines) if (l.startsWith("#EXT-X-STREAM-INF")) master = true;
                if (master) {
                    for (int i = 0; i < lines.size(); i++) {
                        if (lines.get(i).startsWith("#EXT-X-STREAM-INF") && i + 1 < lines.size()) {
                            playlist = new URL(new URL(playlist), lines.get(i + 1)).toString();
                            break;
                        }
                    }
                    continue;
                }
                double targetDur = 4;
                for (String l : lines) {
                    if (l.startsWith("#EXT-X-TARGETDURATION:")) {
                        try { targetDur = Double.parseDouble(l.substring(22).trim()); } catch (Exception ignored) { }
                    }
                }
                for (String l : lines) {
                    if (l.startsWith("#")) continue;
                    String seg = new URL(new URL(playlist), l).toString();
                    if (!seen.add(seg)) continue;
                    HttpURLConnection c = open(seg);
                    try {
                        if (c.getResponseCode() >= 400) continue;
                        InputStream in = c.getInputStream();
                        byte[] buf = new byte[32768];
                        int n;
                        while (!stop && (n = in.read(buf)) > 0) {
                            out.write(buf, 0, n);
                            bytes += n;
                        }
                        in.close();
                    } finally {
                        c.disconnect();
                    }
                    if (done()) break;
                }
                failures = 0;
                if (seen.size() > 2000) seen.clear();
                long wait = (long) (Math.max(1.0, targetDur / 2) * 1000);
                long end = System.currentTimeMillis() + wait;
                while (!done() && System.currentTimeMillis() < end) Thread.sleep(200);
            } catch (IOException e) {
                if (++failures > 10) throw e;
                Thread.sleep(1500);
            }
        }
    }
}
