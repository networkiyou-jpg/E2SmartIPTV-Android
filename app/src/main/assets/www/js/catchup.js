// Port of core/catchup.py
const SUPPORTED = ['xc', 'default', 'append', 'shift', 'flussonic', 'flussonic-hls', 'flussonic-ts', 'fs', 'timeshift'];
const p2 = (n) => String(n).padStart(2, '0');
export function catchupType(ch) { let t = (ch.catchup || '').trim().toLowerCase(); if (t === 'timeshift') t = 'shift'; return t; }
export function supportsCatchup(ch) {
  const t = catchupType(ch);
  if (!SUPPORTED.includes(t)) return false;
  if ((t === 'default' || t === 'append') && !ch.catchup_source) return false;
  return true;
}
export function catchupDays(ch, d = 3) { const n = parseInt(ch.catchup_days, 10); return n > 0 ? n : d; }
function utcLetters(fmt, ts) {
  const d = new Date(ts * 1000);
  const map = { Y: d.getUTCFullYear(), m: p2(d.getUTCMonth() + 1), d: p2(d.getUTCDate()), H: p2(d.getUTCHours()), M: p2(d.getUTCMinutes()), S: p2(d.getUTCSeconds()) };
  return fmt.split('').map((c) => (c in map ? String(map[c]) : c)).join('');
}
export function fillTemplate(tpl, start, end, now) {
  now = now || Math.floor(Date.now() / 1000);
  const dur = Math.max(60, end - start);
  const ld = new Date(start * 1000);
  const simple = { utc: start, start, timestamp: now, now, lutc: now, utcend: end, end, duration: dur, offset: Math.max(0, now - start),
    Y: ld.getFullYear(), m: p2(ld.getMonth() + 1), d: p2(ld.getDate()), H: p2(ld.getHours()), M: p2(ld.getMinutes()), S: p2(ld.getSeconds()) };
  return tpl.replace(/\$?\{([A-Za-z]+)(?::([^}]*))?\}/g, (m0, name, fmt) => {
    if (fmt != null) {
      if (name === 'utc' || name === 'start') return utcLetters(fmt, start);
      if (name === 'utcend' || name === 'end') return utcLetters(fmt, end);
      if (name === 'lutc' || name === 'now' || name === 'timestamp') return utcLetters(fmt, now);
      if (name === 'duration' || name === 'offset') { const div = parseInt(fmt, 10) || 1; return String(Math.floor((name === 'duration' ? dur : simple.offset) / div)); }
      return m0;
    }
    return name in simple ? String(simple[name]) : m0;
  });
}
function flussonic(url, start, dur) {
  let u; try { u = new URL(url); } catch (e) { return null; }
  const path = u.pathname;
  let np;
  const m = /^(.*)\/(index|video|mono)(?:[-.].*)?\.(m3u8|ts)$/.exec(path);
  if (m) np = m[3] === 'm3u8' ? `${m[1]}/${m[2]}-${start}-${dur}.m3u8` : `${m[1]}/timeshift_abs-${start}.ts`;
  else if (path.endsWith('/mpegts')) np = `${path.slice(0, -7)}/timeshift_abs/${start}`;
  else np = `${path.replace(/\/+$/, '')}/timeshift_abs-${start}.ts`;
  u.pathname = np; return u.toString();
}
/** xt = Xtream client (optional) with timeshiftUrl(sid,start,minutes). */
export function buildCatchupUrl(ch, start, end, xt, now) {
  const t = catchupType(ch);
  if (!supportsCatchup(ch)) return null;
  now = now || Math.floor(Date.now() / 1000);
  if (start >= now) return null;
  const url = ch.url || '', source = ch.catchup_source || '';
  const dur = Math.max(60, end - start);
  if (t === 'xc') {
    if (xt && ch.sid) return xt.timeshiftUrl(ch.sid, start, Math.ceil(dur / 60));
    const m = /^(https?:\/\/[^/]+)\/(?:live\/)?([^/]+)\/([^/]+)\/(\d+)(?:\.\w+)?$/.exec(url.split('?')[0]);
    if (!m) return null;
    const d = new Date(start * 1000);
    const st = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}:${p2(d.getHours())}-${p2(d.getMinutes())}`;
    return `${m[1]}/timeshift/${m[2]}/${m[3]}/${Math.ceil(dur / 60)}/${st}/${m[4]}.ts`;
  }
  if (t === 'default') return fillTemplate(source, start, end, now);
  if (t === 'append') return url + fillTemplate(source, start, end, now);
  if (t === 'shift') return `${url}${url.includes('?') ? '&' : '?'}utc=${start}&lutc=${now}`;
  if (['flussonic', 'flussonic-hls', 'flussonic-ts', 'fs'].includes(t)) return flussonic(url, start, dur);
  return null;
}
