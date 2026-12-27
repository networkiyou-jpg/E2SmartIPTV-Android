// Port of core/m3u_parser.py (streaming, fault tolerant).
const ATTR_RE = /([A-Za-z0-9_\-:.]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"',]+))/g;
const SCHEMES = ['http://', 'https://', 'rtmp://', 'rtmps://', 'rtmpe://', 'rtsp://', 'rtp://', 'udp://', 'mms://', 'mmsh://'];
const VOD_EXT = ['mp4', 'mkv', 'avi', 'mov', 'wmv', 'flv', 'mpg', 'mpeg', 'm4v', 'webm', 'vob', 'divx'];
export const UNCAT = 'Uncategorized';
const EP1 = /^(.*?)[\s._\-|:]*\b[Ss](\d{1,2})\s*[\s._\-]?\s*[Ee](\d{1,4})\b(.*)$/;
const EP2 = /^(.*?)[\s._\-]+(\d{1,2})x(\d{1,3})\b(.*)$/;
const TRIM = /^[\s\-_.|:]+|[\s\-_.|:]+$/g;

export function parseEpisodeName(name) {
  if (!name) return null;
  for (const rx of [EP1, EP2]) {
    const m = rx.exec(name.trim());
    if (m) {
      const series = m[1].replace(TRIM, '');
      if (!series) continue;
      return { series, season: parseInt(m[2], 10), episode: parseInt(m[3], 10), title: (m[4] || '').replace(TRIM, '') };
    }
  }
  return null;
}
export function parseAttrs(text) {
  const a = {};
  ATTR_RE.lastIndex = 0;
  let m;
  while ((m = ATTR_RE.exec(text || ''))) a[m[1].toLowerCase()] = (m[2] != null ? m[2] : m[3] != null ? m[3] : m[4] || '').trim();
  return a;
}
export function splitExtinf(line) {
  const i = line.indexOf(':');
  const body = i >= 0 ? line.slice(i + 1) : '';
  let quote = null, cut = -1, prev = '';
  for (let k = 0; k < body.length; k++) {
    const ch = body[k];
    if (quote) { if (ch === quote) quote = null; }
    else if ((ch === '"' || ch === "'") && prev === '=') quote = ch;
    else if (ch === ',') { cut = k; break; }
    if (!/\s/.test(ch)) prev = ch;
  }
  const head = (cut < 0 ? body : body.slice(0, cut)).trim();
  const name = cut < 0 ? '' : body.slice(cut + 1).trim();
  return { duration: head.split(/\s+/)[0] || '-1', attrs: parseAttrs(head), name };
}
export function isValidUrl(url) {
  const low = url.toLowerCase();
  if (!SCHEMES.some((s) => low.startsWith(s))) return false;
  const rest = url.split('://')[1] || '';
  return rest.length > 1 && !rest.startsWith('/') && !/\s/.test(rest.split('/')[0]);
}
export function urlExt(u) { const m = /\.([A-Za-z0-9]{2,5})$/.exec(u.split('?')[0].split('|')[0]); return m ? m[1].toLowerCase() : ''; }
export function classify(url, attrs) {
  const low = url.toLowerCase().split('|')[0].split('?')[0];
  const t = (attrs.type || attrs['tvg-type'] || '').toLowerCase();
  if (t === 'movie' || t === 'vod') return 'movie';
  if (t === 'series') return 'series';
  if (low.includes('/series/')) return 'series';
  if (low.includes('/movie/') || low.includes('/movies/') || low.includes('/vod/')) return 'movie';
  if (!low.includes('/live/') && VOD_EXT.includes(urlExt(low))) return 'movie';
  return 'live';
}

export class M3UParser {
  constructor() { this.header = {}; this.stats = { lines: 0, entries: 0, skipped: 0, invalid: 0, live: 0, movie: 0, series: 0 }; }
  epgUrls() {
    const raw = this.header['url-tvg'] || this.header['x-tvg-url'] || this.header['tvg-url'] || '';
    return raw.split(/[,\s]+/).map((s) => s.trim()).filter((u) => /^https?:\/\//i.test(u));
  }
  /** Calls onEntry(entry) for every channel/movie/episode. */
  parseLine(raw, st, onEntry) {
    this.stats.lines++;
    try {
      const line = raw.replace(/^\uFEFF/, '').trim();
      if (!line) return;
      if (line[0] === '#') {
        const up = line.slice(0, 12).toUpperCase();
        if (up.startsWith('#EXTM3U')) Object.assign(this.header, parseAttrs(line.slice(7)));
        else if (up.startsWith('#EXTINF')) {
          if (st.pending) this.stats.skipped++;
          st.pending = splitExtinf(line);
          st.extra = st.extra.group ? { group: st.extra.group } : {};
        } else if (up.startsWith('#EXTGRP:')) st.extra.group = line.slice(8).trim();
        else if (up.startsWith('#EXTVLCOPT:')) {
          const opt = line.slice(11), i = opt.indexOf('=');
          if (i > 0) {
            const k = opt.slice(0, i).trim().toLowerCase(), v = opt.slice(i + 1).trim();
            if (k === 'http-user-agent') st.extra.ua = v; else if (k === 'http-referrer' || k === 'http-referer') st.extra.referer = v;
          }
        }
        return;
      }
      const e = this.build(st.pending, st.extra, line);
      st.pending = null; st.extra = {};
      if (!e) return;
      this.stats.entries++; this.stats[e.kind]++;
      onEntry(e);
    } catch (err) { this.stats.skipped++; st.pending = null; st.extra = {}; }
  }
  build(pending, extra, urlLine) {
    let url = urlLine.trim(), ua = extra.ua || '', referer = extra.referer || '';
    const bar = url.indexOf('|');
    if (bar >= 0) {
      const hdr = url.slice(bar + 1); url = url.slice(0, bar);
      for (const part of hdr.split('&')) {
        const i = part.indexOf('=');
        if (i > 0) { const k = part.slice(0, i).trim().toLowerCase(), v = part.slice(i + 1).trim(); if (k === 'user-agent') ua = v; else if (k === 'referer' || k === 'referrer') referer = v; }
      }
    }
    if (!isValidUrl(url)) { this.stats.invalid++; return null; }
    const attrs = pending ? pending.attrs : {};
    let name = ((pending && pending.name) || attrs['tvg-name'] || '').trim();
    if (!name) name = url.split('?')[0].replace(/\/+$/, '').split('/').pop() || url;
    const group = (attrs['group-title'] || extra.group || '').trim() || UNCAT;
    const kind = classify(url, attrs);
    const e = {
      kind, name, url, group, tvg_id: attrs['tvg-id'] || '', logo: attrs['tvg-logo'] || attrs.logo || '',
      num: parseInt(attrs['tvg-chno'] || attrs['channel-number'] || '0', 10) || 0,
      catchup: (attrs.catchup || attrs['catchup-type'] || '').toLowerCase(), catchup_source: attrs['catchup-source'] || '',
      catchup_days: attrs['catchup-days'] || attrs.timeshift || attrs['tvg-rec'] || '', ua: ua || attrs['user-agent'] || '', referer,
    };
    const h = this.header;
    if (!e.catchup && h.catchup && kind === 'live' && e.catchup_days) e.catchup = h.catchup.toLowerCase();
    if (!e.catchup_source && e.catchup && h['catchup-source']) e.catchup_source = h['catchup-source'];
    if (kind === 'series') {
      const ep = parseEpisodeName(name);
      if (ep) { e.series_name = ep.series; e.season = ep.season; e.episode = ep.episode; e.ep_title = ep.title; }
      else { e.series_name = name; e.season = 1; e.episode = 0; e.ep_title = ''; }
    }
    return e;
  }
}

/** Parse a whole text (string) or a fetch Response body, line by line. */
export async function parseM3U(source, onEntry, onProgress) {
  const p = new M3UParser();
  const st = { pending: null, extra: {} };
  let carry = '';
  const feed = (chunk) => {
    const parts = (carry + chunk).split('\n');
    carry = parts.pop();
    for (const l of parts) p.parseLine(l, st, onEntry);
  };
  if (typeof source === 'string') feed(source);
  else {
    const reader = source.body.getReader();
    const dec = new TextDecoder('utf-8');
    let n = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      feed(dec.decode(value, { stream: true }));
      if ((++n % 8) === 0) { if (onProgress) onProgress(p.stats.entries); await new Promise((r) => setTimeout(r)); }
    }
    feed(dec.decode());
  }
  if (carry) p.parseLine(carry, st, onEntry);
  if (st.pending) p.stats.skipped++;
  return p;
}
