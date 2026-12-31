// Loads a subscription (Xtream or M3U) into the catalogue.
import { db } from './db.js';
import { XtreamClient } from './xtream.js';
import { parseM3U, UNCAT } from './m3u.js';
import { http, readFile, deleteFile } from './native.js';
import { settings, subs } from './store.js';
import { crc32 } from './util.js';

export function xtClient(sub) { return new XtreamClient(sub.server, sub.user, sub.pass, settings.get('user_agent')); }

/** Shared state so screens can tell the user that content is still being fetched. */
export const loading = { active: 0, step: '' };

/** opts.soft: keep the old content visible while refreshing (used by the daily background refresh). */
export async function refreshSub(sub, progress, opts) {
  loading.active++;
  try { return await refreshSubInner(sub, (st, n) => { loading.step = st; if (progress) progress(st, n); }, opts || {}); } finally { loading.active--; }
}

async function refreshSubInner(sub, progress, opts) {
  const prog = progress || (() => {});
  const pid = sub.id;
  if (sub.type === 'xtream') {
    const xt = xtClient(sub);
    prog('auth'); const auth = await xt.authenticate();
    sub.account = { status: auth.user_info.status, exp: auth.user_info.exp_date, max: auth.user_info.max_connections };
    const soft = !!opts.soft; const seen = new Set();
    if (!soft) await db.clearProvider(pid);
    const fmt = settings.get('live_format');
    // the three catalogues download and are written to the database in parallel
    const doKind = async (kind) => {
      prog(kind);
      let cats = [];
      try { cats = await xt.categories(kind); } catch (e) { if (kind === 'live') throw e; }
      await db.putCats(pid, kind, cats.map((c) => ({ cat_id: String(c.category_id), name: c.category_name || '?' })));
      let arr = [];
      try { arr = await xt.streams(kind); } catch (e) { if (kind === 'live') throw e; }
      const items = [];
      arr.forEach((s, i) => {
        if (!s || typeof s !== 'object') return;
        const catId = String(s.category_id != null ? s.category_id : '0');
        if (kind === 'live') {
          items.push({ key: `${pid}|x:${s.stream_id}`, pid, kind, cat_id: catId, ord: i, name: s.name || '?', logo: s.stream_icon || '', sid: String(s.stream_id), num: s.num || 0,
            tvg_id: s.epg_channel_id || '', url: xt.liveUrl(s.stream_id, fmt === 'm3u8' ? 'm3u8' : 'ts'), catchup: String(s.tv_archive) === '1' ? 'xc' : '', catchup_days: s.tv_archive_duration || '' });
        } else if (kind === 'movie') {
          items.push({ key: `${pid}|m:${s.stream_id}`, pid, kind, cat_id: catId, ord: i, name: s.name || '?', logo: s.stream_icon || '', sid: String(s.stream_id),
            url: xt.movieUrl(s.stream_id, s.container_extension), rating: s.rating || '', added: s.added || '' });
        } else {
          items.push({ key: `${pid}|s:${s.series_id}`, pid, kind, cat_id: catId, ord: i, name: s.name || '?', logo: s.cover || '', sid: String(s.series_id), plot: s.plot || '', rating: s.rating || '', added: s.last_modified || '' });
        }
      });
      if (soft) items.forEach((it) => seen.add(it.key));
      await db.putItems(items);
      { const cm = {}; items.forEach((it) => { cm[it.cat_id] = (cm[it.cat_id] || 0) + 1; }); db.setCounts(pid, kind, cm); }
      prog('done_' + kind, items.length);
    };
    await Promise.all(['live', 'movie', 'series'].map(doKind));
    if (soft) await db.deleteMissing(pid, seen);
  } else {
    prog('download');
    const name = 'pl_' + pid + '.m3u';
    const r = await http({ url: sub.url, ua: settings.get('user_agent'), toFile: name, timeout: 120000, maxBytes: 512 * 1024 * 1024, insecure: !settings.get('strict_ssl') });
    if (!r.ok) throw new Error(r.error || 'network');
    if (r.status >= 400) throw new Error('http_' + r.status);
    await db.clearProvider(pid);
    const resp = await readFile(r.file || name);
    const catIds = { live: new Map(), movie: new Map(), series: new Map() };
    const shows = new Map();
    let buf = [], ord = 0;
    const flush = async () => { if (buf.length) { const b = buf; buf = []; await db.putItems(b); } };
    const pending = [];
    const parser = await parseM3U(resp, (e) => {
      const m = catIds[e.kind];
      if (!m.has(e.group)) m.set(e.group, String(m.size + 1));
      const cat_id = m.get(e.group);
      if (e.kind === 'series') {
        const k = `${pid}|s:${cat_id}:${e.series_name}`;
        let sh = shows.get(k);
        if (!sh) { sh = { key: k, pid, kind: 'series', cat_id, ord: ord++, name: e.series_name, logo: e.logo, m3u: true, eps: [] }; shows.set(k, sh); }
        sh.eps.push({ season: e.season, episode: e.episode, title: e.ep_title || e.name, url: e.url, ua: e.ua, referer: e.referer, id: crc32(e.url) });
        return;
      }
      buf.push(Object.assign({ key: `${pid}|${e.kind[0]}:${crc32(e.url + '|' + e.name)}`, pid, cat_id, ord: ord++, sid: '' }, e));
      if (buf.length >= 3000) pending.push(flush());
    }, (n) => prog('parse', n));
    await Promise.all(pending); await flush();
    await db.putItems(Array.from(shows.values()));
    for (const kind of ['live', 'movie', 'series']) await db.countsSlow(pid, kind).then((m) => db.setCounts(pid, kind, m));
    for (const kind of ['live', 'movie', 'series']) await db.putCats(pid, kind, Array.from(catIds[kind].entries()).map(([name, cat_id]) => ({ cat_id, name })));
    deleteFile(r.file || name);
    sub.epgUrls = parser.epgUrls();
    sub.account = null;
  }
  sub.updated = Date.now();
  subs.update(sub);
}
