// Port of core/xtream_api.py
import { http, readFile, deleteFile } from './native.js';
import { b64decodeUtf8, safeInt } from './util.js';

export class XtreamError extends Error { constructor(kind, detail) { super(kind + (detail ? ' ' + detail : '')); this.kind = kind; } }

export function normalizeServer(url) {
  url = (url || '').trim();
  if (!url) return '';
  if (!url.includes('://')) url = 'http://' + url;
  let u; try { u = new URL(url); } catch (e) { return ''; }
  let path = u.pathname || '';
  for (const s of ['/player_api.php', '/get.php', '/xmltv.php', '/panel_api.php']) if (path.endsWith(s)) path = path.slice(0, -s.length);
  path = path.replace(/\/+$/, '');
  return `${u.protocol}//${u.host}${path}`;
}
const q = (v) => encodeURIComponent(String(v)).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
export const KIND_ACTIONS = { live: ['get_live_categories', 'get_live_streams'], movie: ['get_vod_categories', 'get_vod_streams'], series: ['get_series_categories', 'get_series'] };

function serverOffset(si) {
  try {
    const nowTs = parseInt(si.timestamp_now, 10);
    const m = /^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d):(\d\d)$/.exec(si.time_now);
    const local = Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]) / 1000;
    return Math.round((local - nowTs) / 900) * 900;
  } catch (e) { return 0; }
}

export class XtreamClient {
  constructor(server, username, password, ua) {
    this.server = normalizeServer(server); this.username = username || ''; this.password = password || ''; this.ua = ua || ''; this.offset = 0;
  }
  apiUrl(action, params) {
    const p = new URLSearchParams({ username: this.username, password: this.password });
    if (action) p.set('action', action);
    for (const k in params || {}) p.set(k, params[k]);
    return `${this.server}/player_api.php?${p.toString()}`;
  }
  liveUrl(id, ext) { return `${this.server}/live/${q(this.username)}/${q(this.password)}/${id}.${ext || 'ts'}`; }
  movieUrl(id, ext) { return `${this.server}/movie/${q(this.username)}/${q(this.password)}/${id}.${ext || 'mp4'}`; }
  episodeUrl(id, ext) { return `${this.server}/series/${q(this.username)}/${q(this.password)}/${id}.${ext || 'mp4'}`; }
  xmltvUrl() { return `${this.server}/xmltv.php?username=${encodeURIComponent(this.username)}&password=${encodeURIComponent(this.password)}`; }
  timeshiftUrl(id, startUtc, minutes) {
    const d = new Date((startUtc + this.offset) * 1000), p = (n) => String(n).padStart(2, '0');
    const st = `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}:${p(d.getUTCHours())}-${p(d.getUTCMinutes())}`;
    return `${this.server}/timeshift/${q(this.username)}/${q(this.password)}/${Math.max(1, minutes | 0)}/${st}/${id}.ts`;
  }
  async _req(url, extra) {
    let err;
    for (let attempt = 0; attempt < 3; attempt++) {          // transient network / server errors are retried
      if (attempt) await new Promise((res) => setTimeout(res, 800 * attempt));
      const r = await http(Object.assign({ url, ua: this.ua, timeout: 30000 }, extra || {}));
      if (!r.ok) { err = new XtreamError('network', r.error); continue; }
      if (r.status >= 500 || r.status === 429) { err = new XtreamError('http_' + r.status); continue; }
      if (r.status >= 400) throw new XtreamError('http_' + r.status);
      return r;
    }
    throw err;
  }
  async json(action, params) {
    const r = await this._req(this.apiUrl(action, params));
    const t = (r.text || '').trim().replace(/^\uFEFF/, '');
    if (!t || t === 'null' || t === '""') return null;
    try { return JSON.parse(t); } catch (e) { throw new XtreamError('invalid_response', t.slice(0, 100)); }
  }
  async authenticate() {
    const d = await this.json();
    if (!d || typeof d !== 'object' || !d.user_info) throw new XtreamError('invalid_response', 'no user_info');
    if (String(d.user_info.auth) !== '1') throw new XtreamError('auth_failed');
    this.offset = serverOffset(d.server_info || {});
    return d;
  }
  async categories(kind) {
    let d = await this.json(KIND_ACTIONS[kind][0]);
    if (d && !Array.isArray(d)) d = Object.values(d);
    return (d || []).filter((c) => c && typeof c === 'object');
  }
  /** Downloads a big list into a cache file and returns the parsed array. */
  async streams(kind) {
    const name = 'xt_' + kind + '_' + Date.now() + '.json';
    const r = await this._req(this.apiUrl(KIND_ACTIONS[kind][1]), { toFile: name, timeout: 120000 });
    let arr;
    try { const resp = await readFile(r.file || name); arr = await resp.json(); } catch (e) { throw new XtreamError('invalid_response', 'bad list'); } finally { deleteFile(r.file || name); }
    if (arr && !Array.isArray(arr)) arr = Object.values(arr);
    return arr || [];
  }
  async vodInfo(id) {
    const d = (await this.json('get_vod_info', { vod_id: id })) || {};
    const info = d.info && typeof d.info === 'object' ? d.info : {}, mv = d.movie_data || {};
    return { plot: info.plot || info.description || '', duration: info.duration || '', year: String(info.releasedate || info.release_date || info.year || '').slice(0, 4),
      genre: info.genre || '', cast: info.cast || info.actors || '', director: info.director || '', rating: String(info.rating || ''), poster: info.movie_image || info.cover_big || '', ext: mv.container_extension || '' };
  }
  async seriesInfo(id) {
    let d = (await this.json('get_series_info', { series_id: id })) || {};
    const info = d.info && typeof d.info === 'object' ? d.info : {};
    let raw = d.episodes || {};
    if (Array.isArray(raw)) {
      const g = {};
      for (const it of raw) { if (Array.isArray(it)) it.forEach((e) => (g[String(e.season || 1)] = g[String(e.season || 1)] || []).push(e)); else if (it && typeof it === 'object') (g[String(it.season || 1)] = g[String(it.season || 1)] || []).push(it); }
      raw = g;
    }
    const episodes = {};
    for (const k of Object.keys(raw)) {
      const season = safeInt(k, 1);
      const out = (raw[k] || []).filter((e) => e && typeof e === 'object').map((e, i) => {
        const ei = e.info && typeof e.info === 'object' ? e.info : {};
        return { id: String(e.id || ''), episode: safeInt(e.episode_num, i + 1), season, title: e.title || '', ext: e.container_extension || 'mp4', plot: ei.plot || '', duration: ei.duration || '', poster: ei.movie_image || '' };
      }).sort((a, b) => a.episode - b.episode);
      if (out.length) episodes[season] = out;
    }
    const seasons = Object.keys(episodes).map(Number).sort((a, b) => a - b).map((n) => ({ season: n, count: episodes[n].length }));
    return { plot: info.plot || '', genre: info.genre || '', cast: info.cast || '', year: String(info.releaseDate || info.release_date || '').slice(0, 4), rating: String(info.rating || ''), poster: info.cover || '', seasons, episodes };
  }
  async epg(streamId, limit) {
    const d = (await this.json('get_short_epg', { stream_id: streamId, limit: limit || 6 })) || {};
    return parseListings(d);
  }
  async fullEpg(streamId) { return parseListings((await this.json('get_simple_data_table', { stream_id: streamId })) || {}); }
}
function parseListings(d) {
  const out = [];
  for (const it of (d && d.epg_listings) || []) {
    if (!it || typeof it !== 'object') continue;
    const start = safeInt(it.start_timestamp), stop = safeInt(it.stop_timestamp);
    if (!start || !stop) continue;
    out.push({ start, stop, title: b64decodeUtf8(it.title), desc: b64decodeUtf8(it.description), archive: String(it.has_archive || '0') === '1' });
  }
  return out.sort((a, b) => a.start - b.start);
}
export const accountSummary = (d) => {
  const ui = (d && d.user_info) || {};
  return { status: String(ui.status || ''), expiry: safeInt(ui.exp_date), maxConn: safeInt(ui.max_connections), active: safeInt(ui.active_cons), trial: String(ui.is_trial || '0') === '1' };
};
