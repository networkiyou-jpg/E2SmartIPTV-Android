// EPG: Xtream (get_short_epg on demand) and XMLTV (converted natively to compact JSON).
import { epgBuild, readFile, deleteFile } from './native.js';
import { settings } from './store.js';
import { xtClient } from './provider.js';
import { now } from './util.js';

const cache = new Map();       // key -> {t, list}
let xmltv = null;              // {pid, map: channelId -> [[start,stop,title,desc],...]}

export async function loadXmltv(sub) {
  if (xmltv && xmltv.pid === sub.id) return xmltv;
  const url = sub.type === 'xtream' ? xtClient(sub).xmltvUrl() : (sub.epgUrls && sub.epgUrls[0]) || '';
  xmltv = { pid: sub.id, map: {} };
  if (!url) return xmltv;
  const r = await epgBuild({ url, name: 'epg_' + sub.id, days: settings.get('epg_days'), ua: settings.get('user_agent') });
  if (r && r.ok) {
    try { xmltv.map = await (await readFile(r.file)).json(); } catch (e) { xmltv.map = {}; }
    deleteFile(r.file);
  }
  return xmltv;
}
export function xmltvFor(ch) {
  if (!xmltv || !ch.tvg_id) return null;
  const l = xmltv.map[ch.tvg_id];
  return l ? l.map((a) => ({ start: a[0], stop: a[1], title: a[2], desc: a[3] })) : null;
}
/** Listings for a channel (now first), from cache / XMLTV / Xtream. */
export async function listings(sub, ch, limit) {
  const k = ch.key, c = cache.get(k);
  if (c && Date.now() - c.t < 120000) return c.list;
  let list = xmltvFor(ch);
  if (!list && sub.type === 'xtream' && ch.sid) { try { list = await xtClient(sub).epg(ch.sid, limit || 8); } catch (e) { list = []; } }
  list = list || [];
  cache.set(k, { t: Date.now(), list });
  return list;
}
export function nowNext(list) {
  const t = now(); let cur = null, nxt = null;
  for (const p of list) { if (p.start <= t && p.stop > t) cur = p; else if (p.start > t && !nxt) nxt = p; }
  return { cur, nxt };
}
