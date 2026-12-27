package com.mouad.e2smartiptv;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.SecureRandom;
import java.security.cert.X509Certificate;
import java.util.Iterator;
import java.util.zip.GZIPInputStream;

import javax.net.ssl.HostnameVerifier;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSession;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

import org.json.JSONObject;

/** Small HTTP client: follows redirects (also http -> https), optional "insecure" TLS, text or file output. */
final class Http {
    static final class Result {
        int status;
        String finalUrl;
        String text;        // when not saved to a file
        String file;        // file name inside the web cache directory
        long size;
        String contentType;
    }

    private static SSLContext trustAll;

    private static synchronized SSLContext trustAllContext() throws Exception {
        if (trustAll == null) {
            TrustManager[] tm = new TrustManager[]{new X509TrustManager() {
                public void checkClientTrusted(X509Certificate[] c, String a) { }
                public void checkServerTrusted(X509Certificate[] c, String a) { }
                public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
            }};
            SSLContext ctx = SSLContext.getInstance("TLS");
            ctx.init(null, tm, new SecureRandom());
            trustAll = ctx;
        }
        return trustAll;
    }

    /**
     * req: {url, method, headers{}, body, ua, timeout(ms), insecure, toFile(name), maxBytes, binary}
     */
    static Result execute(JSONObject req, File cacheDir, CancelFlag cancel) throws Exception {
        String url = req.getString("url");
        String method = req.optString("method", "GET");
        String body = req.optString("body", null);
        int timeout = req.optInt("timeout", 25000);
        boolean insecure = req.optBoolean("insecure", false);
        String toFile = req.optString("toFile", "");
        long maxBytes = req.optLong("maxBytes", 256L * 1024 * 1024);
        JSONObject headers = req.optJSONObject("headers");
        String ua = req.optString("ua", "");

        HttpURLConnection c = null;
        int redirects = 0;
        while (true) {
            if (cancel != null && cancel.cancelled) throw new IOException("cancelled");
            URL u = new URL(url);
            c = (HttpURLConnection) u.openConnection();
            if (c instanceof HttpsURLConnection && insecure) {
                HttpsURLConnection hc = (HttpsURLConnection) c;
                hc.setSSLSocketFactory(trustAllContext().getSocketFactory());
                hc.setHostnameVerifier(new HostnameVerifier() {
                    public boolean verify(String h, SSLSession s) { return true; }
                });
            }
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(timeout);
            c.setReadTimeout(timeout);
            c.setRequestMethod(method);
            if (!ua.isEmpty()) c.setRequestProperty("User-Agent", ua);
            if (headers != null) {
                Iterator<String> it = headers.keys();
                while (it.hasNext()) {
                    String k = it.next();
                    c.setRequestProperty(k, headers.optString(k));
                }
            }
            if (body != null && redirects == 0) {
                c.setDoOutput(true);
                byte[] b = body.getBytes("UTF-8");
                c.setFixedLengthStreamingMode(b.length);
                OutputStream os = c.getOutputStream();
                os.write(b);
                os.close();
            }
            int code = c.getResponseCode();
            if (code >= 300 && code < 400 && c.getHeaderField("Location") != null && redirects < 8) {
                String loc = c.getHeaderField("Location");
                url = new URL(u, loc).toString();
                c.disconnect();
                redirects++;
                if (code == 301 || code == 302 || code == 303) { method = "GET"; body = null; }
                continue;
            }
            Result r = new Result();
            r.status = code;
            r.finalUrl = url;
            r.contentType = c.getContentType();
            InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
            if (in == null) { r.text = ""; c.disconnect(); return r; }
            String enc = c.getContentEncoding();
            if (enc != null && enc.equalsIgnoreCase("gzip") && !(in instanceof GZIPInputStream)) {
                // HttpURLConnection already inflates gzip when it asked for it itself; this covers manual headers.
                try { in = new GZIPInputStream(in); } catch (IOException ignored) { }
            }
            try {
                if (!toFile.isEmpty() && code < 400) {
                    File out = new File(cacheDir, toFile);
                    File tmp = new File(cacheDir, toFile + ".part");
                    OutputStream os = new FileOutputStream(tmp);
                    byte[] buf = new byte[65536];
                    long total = 0;
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        if (cancel != null && cancel.cancelled) { os.close(); tmp.delete(); throw new IOException("cancelled"); }
                        os.write(buf, 0, n);
                        total += n;
                        if (total > maxBytes) { os.close(); tmp.delete(); throw new IOException("too_big"); }
                    }
                    os.close();
                    if (out.exists()) out.delete();
                    if (!tmp.renameTo(out)) throw new IOException("rename_failed");
                    r.file = toFile;
                    r.size = total;
                } else {
                    ByteArrayOutputStream bo = new ByteArrayOutputStream();
                    byte[] buf = new byte[16384];
                    long total = 0;
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        bo.write(buf, 0, n);
                        total += n;
                        if (total > Math.min(maxBytes, 32L * 1024 * 1024)) throw new IOException("too_big");
                    }
                    r.size = total;
                    r.text = new String(bo.toByteArray(), "UTF-8");
                }
            } finally {
                try { in.close(); } catch (IOException ignored) { }
                c.disconnect();
            }
            return r;
        }
    }

    static final class CancelFlag {
        volatile boolean cancelled;
    }
}
