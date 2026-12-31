package com.mouad.e2smartiptv;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;
import java.util.Random;

/** Tiny HTTP server on the local network: the phone opens a page, types the subscription, the TV receives it. */
final class PhoneServer {
    interface Listener { void onAdd(JSONObject sub); }

    private final Listener listener;
    private ServerSocket server;
    private volatile boolean running;
    String pin;
    String lang = "en";
    int port;

    PhoneServer(Listener l) { listener = l; }

    static String localIp() {
        try {
            for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!ni.isUp() || ni.isLoopback()) continue;
                for (InetAddress a : Collections.list(ni.getInetAddresses())) {
                    if (a instanceof Inet4Address && a.isSiteLocalAddress()) return a.getHostAddress();
                }
            }
        } catch (Exception ignored) { }
        return null;
    }

    synchronized String start(String language) throws Exception {
        stop();
        lang = "ar".equals(language) ? "ar" : "en";
        pin = String.valueOf(1000 + new Random().nextInt(9000));
        for (int p = 8088; p < 8100; p++) {
            try { server = new ServerSocket(p); port = p; break; } catch (java.io.IOException e) { server = null; }
        }
        if (server == null) throw new Exception("no free port");
        running = true;
        final ServerSocket ss = server;
        Thread t = new Thread(new Runnable() {
            public void run() {
                while (running) {
                    try {
                        final Socket s = ss.accept();
                        new Thread(new Runnable() { public void run() { handle(s); } }).start();
                    } catch (Exception e) { if (!running) break; }
                }
            }
        }, "phone-server");
        t.setDaemon(true);
        t.start();
        String ip = localIp();
        if (ip == null) { stop(); throw new Exception("not connected to a local network"); }
        return "http://" + ip + ":" + port;
    }

    synchronized void stop() {
        running = false;
        if (server != null) { try { server.close(); } catch (Exception ignored) { } server = null; }
    }

    private void handle(Socket s) {
        try {
            s.setSoTimeout(8000);
            InputStream in = s.getInputStream();
            ByteArrayOutputStream head = new ByteArrayOutputStream();
            int state = 0, c;
            while (head.size() < 16384 && (c = in.read()) >= 0) {
                head.write(c);
                if (c == '\r' && (state == 0 || state == 2)) state++;
                else if (c == '\n' && (state == 1 || state == 3)) { state++; if (state == 4) break; }
                else state = 0;
            }
            String[] lines = head.toString("UTF-8").split("\r\n");
            String[] rl = lines[0].split(" ");
            int len = 0;
            for (String l : lines) if (l.toLowerCase().startsWith("content-length:")) len = Integer.parseInt(l.substring(15).trim());
            byte[] body = new byte[Math.min(len, 20000)];
            int off = 0;
            while (off < body.length) { int n = in.read(body, off, body.length - off); if (n < 0) break; off += n; }
            String method = rl[0], path = rl.length > 1 ? rl[1] : "/";
            String out;
            if ("POST".equals(method) && path.startsWith("/add")) out = page(handleAdd(new String(body, 0, off, "UTF-8")));
            else out = page(null);
            byte[] b = out.getBytes("UTF-8");
            OutputStream os = s.getOutputStream();
            os.write(("HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nContent-Length: " + b.length + "\r\nConnection: close\r\n\r\n").getBytes("UTF-8"));
            os.write(b);
            os.flush();
        } catch (Exception ignored) {
        } finally {
            try { s.close(); } catch (Exception ignored) { }
        }
    }

    private String handleAdd(String body) throws Exception {
        Map<String, String> f = new HashMap<String, String>();
        for (String kv : body.split("&")) {
            int i = kv.indexOf('=');
            if (i > 0) f.put(kv.substring(0, i), URLDecoder.decode(kv.substring(i + 1), "UTF-8").trim());
        }
        boolean ar = "ar".equals(lang);
        if (!pin.equals(f.get("pin"))) return ar ? "رمز التأكيد غير صحيح" : "Wrong PIN";
        JSONObject o = new JSONObject();
        String type = f.get("type");
        o.put("type", "m3u".equals(type) ? "m3u" : "xtream");
        o.put("name", f.get("name") == null ? "" : f.get("name"));
        if ("m3u".equals(type)) {
            String u = f.get("url");
            if (u == null || !u.startsWith("http")) return ar ? "الرابط غير صالح" : "Invalid link";
            o.put("url", u);
        } else {
            String sv = f.get("server"), us = f.get("user"), pw = f.get("pass");
            if (sv == null || sv.isEmpty() || us == null || us.isEmpty()) return ar ? "أكمل الحقول" : "Fill in all fields";
            o.put("server", sv); o.put("user", us); o.put("pass", pw == null ? "" : pw);
        }
        listener.onAdd(o);
        return "OK";
    }

    private String page(String result) {
        boolean ar = "ar".equals(lang);
        String t_title = ar ? "إضافة اشتراك" : "Add subscription";
        String css = "body{font-family:system-ui,sans-serif;background:#05070f;color:#eef;margin:0;padding:18px;direction:" + (ar ? "rtl" : "ltr") + "}"
                + "h1{color:#ffd36a;font-size:1.3em}input,select,button{width:100%;box-sizing:border-box;font-size:1.05em;padding:12px;margin:6px 0 12px;border-radius:12px;border:1px solid #556;background:#111827;color:#fff}"
                + "button{background:#f5b301;color:#1a1200;font-weight:700;border:0}label{font-size:.9em;color:#aab}.m{padding:14px;border-radius:12px;background:#10321c;margin-bottom:14px}.e{background:#3a1212}small{color:#889}";
        StringBuilder sb = new StringBuilder("<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><title>E2Smart iptv</title><style>" + css + "</style>");
        sb.append("<h1>E2Smart iptv – ").append(t_title).append("</h1>");
        if (result != null) {
            boolean ok = "OK".equals(result);
            sb.append("<div class='m").append(ok ? "" : " e").append("'>")
              .append(ok ? (ar ? "تمت الإضافة، تابع على التلفاز ✔" : "Added – continue on the TV ✔") : result).append("</div>");
        }
        sb.append("<form method=post action=/add>")
          .append("<label>").append(ar ? "النوع" : "Type").append("</label><select name=type id=t onchange=\"x.style.display=this.value=='xtream'?'':'none';m.style.display=this.value=='m3u'?'':'none'\"><option value=xtream>Xtream Codes</option><option value=m3u>M3U</option></select>")
          .append("<label>").append(ar ? "الاسم" : "Name").append("</label><input name=name placeholder=IPTV>")
          .append("<div id=x><label>Server (http://host:port)</label><input name=server inputmode=url autocapitalize=off><label>").append(ar ? "اسم المستخدم" : "Username").append("</label><input name=user autocapitalize=off><label>").append(ar ? "كلمة السر" : "Password").append("</label><input name=pass autocapitalize=off></div>")
          .append("<div id=m style='display:none'><label>M3U ").append(ar ? "الرابط" : "link").append("</label><input name=url inputmode=url autocapitalize=off></div>")
          .append("<label>").append(ar ? "الرمز الظاهر على التلفاز" : "PIN shown on the TV").append("</label><input name=pin inputmode=numeric maxlength=4>")
          .append("<button>").append(ar ? "إرسال إلى التلفاز" : "Send to TV").append("</button></form>")
          .append("<small>").append(ar ? "هذا التطبيق مشغّل وسائط فقط ولا يوفّر اشتراكات." : "This app is a media player only and provides no subscriptions.").append("</small>");
        return sb.toString();
    }
}
