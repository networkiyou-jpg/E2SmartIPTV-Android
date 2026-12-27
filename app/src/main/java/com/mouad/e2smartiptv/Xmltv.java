package com.mouad.e2smartiptv;

import android.util.JsonWriter;

import org.xmlpull.v1.XmlPullParser;
import org.xmlpull.v1.XmlPullParserFactory;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStreamWriter;
import java.util.Calendar;
import java.util.GregorianCalendar;
import java.util.TimeZone;
import java.util.zip.GZIPInputStream;

/** Reads an XMLTV file and writes {channelId: [[start, stop, title, desc], ...]} (seconds, UTC) for a time window. */
final class Xmltv {
    static int convert(File in, File out, long fromSec, long toSec) throws Exception {
        InputStream raw = new BufferedInputStream(new FileInputStream(in), 65536);
        raw.mark(4);
        int b1 = raw.read(), b2 = raw.read();
        raw.reset();
        InputStream src = (b1 == 0x1f && b2 == 0x8b) ? new GZIPInputStream(raw, 65536) : raw;

        XmlPullParser p = XmlPullParserFactory.newInstance().newPullParser();
        p.setInput(src, null);
        JsonWriter w = new JsonWriter(new OutputStreamWriter(new FileOutputStream(out), "UTF-8"));
        w.beginObject();
        // programmes are not grouped by channel in XMLTV: collect per channel into one pass using a flat list
        // and write them grouped afterwards (window keeps this small).
        java.util.HashMap<String, java.util.ArrayList<Object[]>> map = new java.util.HashMap<String, java.util.ArrayList<Object[]>>();
        int count = 0;
        int ev = p.getEventType();
        String channel = null, title = null, desc = null;
        long start = 0, stop = 0;
        String tag = null;
        boolean inProg = false;
        while (ev != XmlPullParser.END_DOCUMENT) {
            if (ev == XmlPullParser.START_TAG) {
                tag = p.getName();
                if ("programme".equals(tag)) {
                    inProg = true;
                    channel = p.getAttributeValue(null, "channel");
                    start = parseTime(p.getAttributeValue(null, "start"));
                    stop = parseTime(p.getAttributeValue(null, "stop"));
                    title = null;
                    desc = null;
                }
            } else if (ev == XmlPullParser.TEXT) {
                if (inProg && tag != null) {
                    String t = p.getText();
                    if ("title".equals(tag) && title == null) title = t;
                    else if ("desc".equals(tag) && desc == null) desc = t;
                }
            } else if (ev == XmlPullParser.END_TAG) {
                if ("programme".equals(p.getName())) {
                    inProg = false;
                    if (channel != null && start > 0 && stop > start && stop >= fromSec && start <= toSec) {
                        java.util.ArrayList<Object[]> l = map.get(channel);
                        if (l == null) { l = new java.util.ArrayList<Object[]>(); map.put(channel, l); }
                        String d = desc == null ? "" : desc.trim();
                        if (d.length() > 400) d = d.substring(0, 400);
                        l.add(new Object[]{Long.valueOf(start), Long.valueOf(stop), title == null ? "" : title.trim(), d});
                        count++;
                    }
                }
                tag = null;
            }
            ev = p.next();
        }
        for (java.util.Map.Entry<String, java.util.ArrayList<Object[]>> e : map.entrySet()) {
            w.name(e.getKey());
            w.beginArray();
            for (Object[] o : e.getValue()) {
                w.beginArray();
                w.value(((Long) o[0]).longValue());
                w.value(((Long) o[1]).longValue());
                w.value((String) o[2]);
                w.value((String) o[3]);
                w.endArray();
            }
            w.endArray();
        }
        w.endObject();
        w.close();
        src.close();
        return count;
    }

    /** 20260101120000 +0100  ->  epoch seconds */
    static long parseTime(String s) {
        if (s == null || s.length() < 12) return 0;
        try {
            s = s.trim();
            int y = Integer.parseInt(s.substring(0, 4)), mo = Integer.parseInt(s.substring(4, 6)),
                    d = Integer.parseInt(s.substring(6, 8)), h = Integer.parseInt(s.substring(8, 10)),
                    mi = Integer.parseInt(s.substring(10, 12));
            int sec = s.length() >= 14 ? Integer.parseInt(s.substring(12, 14)) : 0;
            int offMin = 0;
            int sp = s.indexOf(' ');
            String tz = sp > 0 ? s.substring(sp + 1).trim() : (s.length() > 14 ? s.substring(14) : "");
            if (tz.length() >= 5 && (tz.charAt(0) == '+' || tz.charAt(0) == '-')) {
                int sign = tz.charAt(0) == '-' ? -1 : 1;
                offMin = sign * (Integer.parseInt(tz.substring(1, 3)) * 60 + Integer.parseInt(tz.substring(3, 5)));
            }
            Calendar c = new GregorianCalendar(TimeZone.getTimeZone("UTC"));
            c.clear();
            c.set(y, mo - 1, d, h, mi, sec);
            return c.getTimeInMillis() / 1000 - offMin * 60L;
        } catch (Exception e) {
            return 0;
        }
    }
}
