import { kv } from './native.js';
import { _ } from './i18n.js';

export const SPEC = {
  language: 'ar', theme: 'royal', font_size: 'normal', transparency: 'on', show_logos: true, confirm_exit: true,
  live_format: 'ts', user_agent: 'VLC/3.0.20 LibVLC/3.0.20', restore_previous: true, auto_fallback: true,
  audio_lang: 'ara', subtitle_lang: 'ara', translate_to: 'ar', os_apikey: '', os_user: '', os_pass: '',
  infobar_style: 'glass', infobar_timeout: 5, record_path: '', play_timeout: 20, auto_update: true,
  cache_hours: 12, epg_auto: true, epg_days: 3, download_images: true, channel_sort: 'provider',
  hide_empty_categories: true, strict_ssl: false, resume_vod: true,
};
export const THEMES = {
  royal: ['#f5b301', '#ffd36a', '#c9bb94', '#05070f'], ocean: ['#2f8cff', '#3fd2ff', '#9fb7d8', '#040b1c'],
  dark: ['#18a0fb', '#26d0ce', '#9fb2c8', '#0b1424'], blue: ['#3b82f6', '#60a5fa', '#a5b4d0', '#0a1530'],
  purple: ['#a855f7', '#d946ef', '#c4b0e0', '#150b26'], colorful: ['#f97316', '#22c55e', '#c0b0a0', '#10141f'],
  emerald: ['#10b981', '#34d399', '#a0c8b8', '#08201a'], crimson: ['#ef4444', '#f97316', '#d0a8a8', '#1c0a0e'],
  gold: ['#eab308', '#fbbf24', '#d0c090', '#1a1507'], amoled: ['#18a0fb', '#26d0ce', '#9aa8b8', '#000000'],
};

function load(key, def) { try { const v = kv.get(key); return v ? JSON.parse(v) : def; } catch (e) { return def; } }
function save(key, v) { kv.set(key, JSON.stringify(v)); }

export const settings = {
  data: Object.assign({}, SPEC, load('settings', {})),
  get(k) { return this.data[k] !== undefined ? this.data[k] : SPEC[k]; },
  set(k, v) { this.data[k] = v; save('settings', this.data); },
};

/** Generic small JSON store. */
export function jsonStore(key, def) {
  const o = { data: load(key, def), save() { save(key, this.data); } };
  return o;
}
export const subsStore = jsonStore('subs', { list: [], active: '' });
export const favStore = jsonStore('favs', { lists: { default: { name: 'Favorites', keys: [] } }, order: ['default'] });
export const histStore = jsonStore('hist', { recent: [], resume: {} });
export const hiddenStore = jsonStore('hidden', {});   // pid|kind -> [cat_id,...]

export const subs = {
  list: () => subsStore.data.list,
  active() { const l = subsStore.data.list; return l.find((s) => s.id === subsStore.data.active) || l[0] || null; },
  add(s) { s.id = s.id || ('p' + Date.now().toString(36)); subsStore.data.list.push(s); if (!subsStore.data.active) subsStore.data.active = s.id; subsStore.save(); return s; },
  setActive(id) { subsStore.data.active = id; subsStore.save(); },
  remove(id) { const d = subsStore.data; d.list = d.list.filter((s) => s.id !== id); if (d.active === id) d.active = d.list[0] ? d.list[0].id : ''; subsStore.save(); },
  update(s) { subsStore.save(); },
};

// ---- favourites (named lists) ----
export const favs = {
  lists() { return favStore.data.order.map((id) => ({ id, name: favStore.data.lists[id].name, count: favStore.data.lists[id].keys.length })); },
  has(listId, key) { const l = favStore.data.lists[listId]; return !!l && l.keys.includes(key); },
  inAny(key) { return Object.values(favStore.data.lists).some((l) => l.keys.includes(key)); },
  toggle(listId, key) {
    const l = favStore.data.lists[listId]; if (!l) return false;
    const i = l.keys.indexOf(key);
    if (i >= 0) l.keys.splice(i, 1); else l.keys.push(key);
    favStore.save(); return i < 0;
  },
  create(name) { const id = 'l' + Date.now().toString(36); favStore.data.lists[id] = { name, keys: [] }; favStore.data.order.push(id); favStore.save(); return id; },
  rename(id, name) { if (favStore.data.lists[id]) { favStore.data.lists[id].name = name; favStore.save(); } },
  remove(id) { if (id === 'default') return; delete favStore.data.lists[id]; favStore.data.order = favStore.data.order.filter((x) => x !== id); favStore.save(); },
  keys(id) { const l = favStore.data.lists[id]; return l ? l.keys.slice() : []; },
};

// ---- history & resume ----
export const hist = {
  add(item) {
    const r = histStore.data.recent.filter((x) => x.key !== item.key);
    r.unshift({ key: item.key, pid: item.pid, kind: item.kind, name: item.name, logo: item.logo, t: Date.now() });
    histStore.data.recent = r.slice(0, 100); histStore.save();
  },
  list(kind) { return histStore.data.recent.filter((x) => !kind || x.kind === kind); },
  clear() { histStore.data.recent = []; histStore.save(); },
  setResume(key, pos, dur) {
    if (dur > 0 && (pos < 30000 || pos > dur - 60000)) delete histStore.data.resume[key];
    else histStore.data.resume[key] = { pos, dur, t: Date.now() };
    histStore.save();
  },
  getResume(key) { return histStore.data.resume[key] || null; },
};

// ---- hidden categories ----
export const hidden = {
  get(pid, kind) { return hiddenStore.data[pid + '|' + kind] || []; },
  set(pid, kind, ids) { hiddenStore.data[pid + '|' + kind] = ids; hiddenStore.save(); },
};
