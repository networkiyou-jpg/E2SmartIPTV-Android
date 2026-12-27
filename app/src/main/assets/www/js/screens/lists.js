import { Screen, nav, menu, prompt, toast, confirm, VList, focusKey } from '../ui.js';
import { esc, hm, now, humanSize, fmtDur } from '../util.js';
import { _ } from '../i18n.js';
import { app } from '../app.js';
import { db } from '../db.js';
import { favs, hist, settings } from '../store.js';
import { rec } from '../native.js';
import { listings } from '../epg.js';
import { supportsCatchup, buildCatchupUrl, catchupDays } from '../catchup.js';
import { xtClient } from '../provider.js';
import { header, wireBack, logoHtml } from './common.js';
import { openPlayer } from './player.js';
import { DetailScreen } from './vod.js';

const KIND_ICON = { live: '📺', movie: '🎬', series: '🎞️' };
/** Generic list of catalogue items. loader() -> Promise<items>. */
export class ItemsScreen extends Screen {
  constructor(title, loader, opts) { super(); this.title = title; this.loader = loader; this.opts = opts || {}; }
  mount() {
    this.setFooter(this.opts.footer || [['BACK', 'Back']]);
    this.el.innerHTML = header(this.title, app.sub ? app.sub.name : '') + '<div class="vl" style="flex:1"></div>'; wireBack(this, nav);
    this.list = new VList({ host: this.el.querySelector('.vl'), rowH: 58, render: (it) => `${logoHtml(it)}<span class="nm">${KIND_ICON[it.kind] || ''} ${esc(it.name)}</span>${it.extra ? `<span class="cnt">${esc(it.extra)}</span>` : ''}`, onActivate: (it) => this.open(it), onTap: (it) => this.open(it) });
    this.list.setActive(true); this.reload();
  }
  destroy() { this.list.destroy(); }
  async reload() { const items = await this.loader(); this.items = items; this.list.setItems(items); if (!items.length) this.el.querySelector('.vl').insertAdjacentHTML('beforeend', `<div style="padding:30px;text-align:center;color:var(--sub);position:absolute;inset-inline:0">${_('Nothing here yet')}</div>`); }
  open(it) {
    if (this.opts.onOpen) return this.opts.onOpen(it, this);
    if (it.kind === 'live') { const live = this.items.filter((x) => x.kind === 'live'); openPlayer({ kind: 'live', items: live, idx: live.indexOf(it), title: it.name, sub: app.sub }); }
    else nav.push(new DetailScreen(it));
  }
  key(k) {
    if (k === 'BACK') { nav.pop(); return true; }
    if (this.opts.onKey && this.opts.onKey(k, this)) return true;
    return this.list.key(k) || false;
  }
}
export const favoritesScreen = (listId) => {
  let cur = listId || 'default';
  return new ItemsScreen(_('Favorites'), async () => (await db.getMany(favs.keys(cur))), { footer: [['RED', 'Remove'], ['GREEN', 'Next list'], ['BACK', 'Back']], onKey: (k, s) => {
    if (k === 'RED') { const it = s.list.current(); if (it) { favs.toggle(cur, it.key); s.reload(); } return true; }
    if (k === 'GREEN') { const l = favs.lists(); const i = l.findIndex((x) => x.id === cur); cur = l[(i + 1) % l.length].id; s.el.querySelector('h1').textContent = _('Favorites') + ' · ' + l[(i + 1) % l.length].name; s.reload(); return true; }
    return false;
  } });
};
export const historyScreen = () => new ItemsScreen(_('History'), async () => { const h = hist.list(); const items = await db.getMany(h.map((x) => x.key)); const order = new Map(h.map((x, i) => [x.key, i])); return items.sort((a, b) => order.get(a.key) - order.get(b.key)); }, { footer: [['RED', 'Clear'], ['BACK', 'Back']], onKey: (k, s) => { if (k === 'RED') { hist.clear(); s.reload(); return true; } return false; } });
export async function searchScreen() {
  const q = await prompt(_('Search all content'), ''); if (!q) return null;
  return new ItemsScreen(_('Search') + ': ' + q, async () => db.search(app.sub.id, ['live', 'movie', 'series'], q, 800));
}

// ---------- catch-up ----------
export class CatchupScreen extends ItemsScreen {
  constructor() {
    super(_('Catch-up'), async () => (await db.items(app.sub.id, 'live')).filter((c) => supportsCatchup(c)), { onOpen: (ch) => this.guide(ch) });
  }
  async guide(ch) {
    toast(_('Loading guide…'));
    let list = await listings(app.sub, ch, 40);
    if (app.sub.type === 'xtream' && ch.sid) { try { const full = await xtClient(app.sub).fullEpg(ch.sid); if (full.length) list = full; } catch (e) { /* */ } }
    const t = now(), from = t - catchupDays(ch) * 86400;
    const past = list.filter((p) => p.stop < t && p.start > from).reverse();
    if (!past.length) return toast(_('No catch-up programmes'));
    const v = await menu(ch.name, past.map((p) => ({ label: `${new Date(p.start * 1000).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' })} ${hm(p.start)}  ${p.title}`, value: p })));
    if (!v) return;
    const xt = app.sub.type === 'xtream' ? xtClient(app.sub) : null;
    const url = buildCatchupUrl(ch, v.start, v.stop, xt);
    if (!url) return toast(_('Catch-up not available'));
    openPlayer({ kind: 'catchup', title: `${ch.name} · ${v.title}`, url, item: ch, sub: app.sub });
  }
}

// ---------- recordings ----------
export class RecordingsScreen extends Screen {
  mount() {
    this.setFooter([['RED', 'Delete'], ['GREEN', 'Stop recording'], ['BACK', 'Back']]);
    this.el.innerHTML = header(_('Recordings')) + '<div class="kv free" style="padding-bottom:0"></div><div class="vl" style="flex:1"></div>'; wireBack(this, nav);
    this.list = new VList({ host: this.el.querySelector('.vl'), rowH: 62, render: (r) => `<span class="nm">${r.running ? '<span class="rec">⏺</span> ' : ''}${esc(r.name)}</span><span class="cnt">${r.running ? fmtDur(r.elapsed) + ' · ' : ''}${humanSize(r.size)}</span>`, onActivate: (r) => this.play(r), onTap: (r) => this.play(r) });
    this.list.setActive(true); this.reload(); this.timer = setInterval(() => this.reload(true), 3000);
  }
  destroy() { clearInterval(this.timer); this.list.destroy(); }
  reload(keep) {
    const running = rec.status().filter((r) => r.running).map((r) => ({ name: r.path.split('/').pop(), path: r.path, size: r.bytes, running: true, elapsed: r.elapsed, id: r.id }));
    const files = rec.list().filter((f) => !running.some((r) => r.path === f.path)).map((f) => ({ name: f.name, path: f.path, size: f.size }));
    this.list.setItems([...running, ...files], keep);
    this.el.querySelector('.free').innerHTML = `<b>${_('Free space')}</b><span>${humanSize(rec.free())}</span>`;
  }
  play(r) { if (r.running) return toast(_('Still recording')); openPlayer({ kind: 'vod', title: r.name, url: 'file://' + r.path, item: { name: r.name }, resumeKey: 'rec:' + r.path }); }
  async key(k) {
    if (k === 'BACK') { nav.pop(); return true; }
    const r = this.list.current();
    if (k === 'RED' && r) { if (r.running) return toast(_('Stop the recording first')), true; if (await confirm(_('Delete this recording?'))) { rec.remove(r.path); this.reload(); } return true; }
    if (k === 'GREEN' && r && r.running) { rec.stop(r.id); toast(_('Recording stopped')); setTimeout(() => this.reload(), 800); return true; }
    return this.list.key(k) || false;
  }
}
