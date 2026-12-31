import { Screen, nav, setTransparent, menu, prompt, toast, confirm, VList, focusKey } from '../ui.js';
import { esc, hm, now, debounce, normName } from '../util.js';
import { _ } from '../i18n.js';
import { app } from '../app.js';
import { db } from '../db.js';
import { settings, favs, hidden } from '../store.js';
import { player } from '../native.js';
import { listings, nowNext, loadXmltv } from '../epg.js';
import { supportsCatchup, buildCatchupUrl } from '../catchup.js';
import { xtClient } from '../provider.js';
import { busyOn, loadingNotice, clearLoadingNotice, header, wireBack, logoHtml } from './common.js';
import { openPlayer, PlayerScreen } from './player.js';
import { CategoriesScreen } from './categories.js';

const total0 = (l) => (l[0] && l[0].count) || 0;

export class LiveScreen extends Screen {
  constructor(opts) { super(); this.transparent = true; this.opts = opts || {}; this.pane = 1; this.catIdx = 0; this.chans = []; }
  mount() {
    this.setFooter([['RED', 'Favorite'], ['GREEN', 'Categories'], ['YELLOW', 'Search'], ['BLUE', 'Options']]);
    this.transparentPreview = true;
    this.el.innerHTML = header(_('Live TV'), app.sub.name) + `<div class="split"><div class="pane p1" style="width:28%"><div class="ph"><b>${_('Categories')}</b></div><div class="vl c1"></div></div>
      <div class="pane p2" style="flex:1.3"><div class="ph"><b class="cn">${_('Channels')}</b><span class="cc"></span></div><div class="vl c2"></div></div>
      <div class="pane p3 prev" style="width:34%"><div class="vid"></div><div class="epgbox"></div></div></div>`;
    wireBack(this, nav);
    this.vid = this.el.querySelector('.vid'); this.epgbox = this.el.querySelector('.epgbox');
    this.cats = new VList({ host: this.el.querySelector('.c1'), rowH: 48, render: (c) => `<span class="nm">${esc(c.name)}</span><span class="cnt">${c.count != null ? c.count : ''}</span>`, onActivate: (c) => { this.openCat(c); this.focusPane(2); }, onTap: (c) => { this.openCat(c); this.focusPane(2); } });
    this.list = new VList({ host: this.el.querySelector('.c2'), rowH: 56, render: (ch) => this.chRow(ch), onFocus: (ch) => this.preview(ch), onActivate: (ch, i) => this.play(i), onTap: (ch, i) => { if (this.narrow()) this.play(i); else if (this.previewKey === ch.key) this.play(i); else { this.list.idx = i; this.preview(ch, true); } } });
    this.dbPreview = debounce((ch) => this.startPreview(ch), 350);
    this.load();
    this.onResize = () => { this.applyLayout(); }; window.addEventListener('resize', this.onResize);
  }
  destroy() { clearLoadingNotice(this); window.removeEventListener('resize', this.onResize); this.cats.destroy(); this.list.destroy(); player.stop(); player.rect(0, 0, 0, 0); }
  narrow() { return window.innerWidth < 700; }
  applyLayout() {
    const n = this.narrow(); document.body.classList.toggle('single', n);
    const p1 = this.el.querySelector('.p1'), p2 = this.el.querySelector('.p2'), p3 = this.el.querySelector('.p3');
    if (n) { p1.style.display = this.pane === 1 ? '' : 'none'; p1.style.width = '100%'; p2.style.display = this.pane === 2 ? '' : 'none'; p3.style.display = 'none'; }
    else { p1.style.display = p2.style.display = p3.style.display = ''; p1.style.width = '28%'; }
    this.cats.layout(); this.list.layout(); this.placePreview();
  }
  placePreview() { if (this.narrow() || nav.top() !== this) return; const r = this.vid.getBoundingClientRect(); player.rect(r.left, r.top, r.width, r.height); }
  show() { setTransparent(true); this.el.classList.add('live'); this.applyLayout(); if (this.previewKey) { this.previewKey = null; if (this.list.current()) this.preview(this.list.current(), true); } }
  hide() { document.body.classList.remove('single'); }
  chRow(ch) {
    const fav = favs.inAny(ch.key);
    return `${logoHtml(ch)}<span class="num">${ch.num || ''}</span><span class="nm">${esc(ch.name)}</span>${ch.catchup ? '<span class="cnt">↺</span>' : ''}${fav ? '<span class="star">★</span>' : ''}`;
  }
  async load() {
    const off = busyOn(this);
    try { await this.load0(); } finally { off(); }
  }
  async load0() {
    const pid = app.sub.id; const hid = new Set(hidden.get(pid, 'live'));
    let cats = (await db.cats(pid, 'live')).filter((c) => !hid.has(c.cat_id)); const counts = await db.counts(pid, 'live');
    cats.forEach((c) => { c.count = counts[c.cat_id] || 0; });
    if (settings.get('hide_empty_categories')) cats = cats.filter((c) => c.count > 0);
    const total = cats.reduce((a, c) => a + c.count, 0);
    const fl = favs.lists().map((l) => ({ cat_id: '__fav:' + l.id, name: '★ ' + l.name, count: l.count, fav: l.id }));
    this.catList = [{ cat_id: '__all', name: _('All channels'), count: total }, ...fl, ...cats];
    this.cats.setItems(this.catList);
    this.cats.setActive(true);
    if (!total0(this.catList) && loadingNotice(this, () => this.load())) return;
    await this.openCat(this.catList[this.opts.startFav ? 1 : (this.catList.length > 1 + fl.length ? 1 + fl.length : 0)]);
    loadXmltv(app.sub).catch(() => {});
  }
  async openCat(c) {
    if (!c) return;
    const pid = app.sub.id; let items;
    const hid = new Set(hidden.get(pid, 'live'));
    const big = !c.fav && (c.cat_id === '__all' || (c.count || 0) > 1500) && !['name', 'number'].includes(settings.get('channel_sort'));
    if (big) {   // show the first screenful at once, complete the list right after
      const first = (await db.itemsFirst(pid, 'live', c.cat_id === '__all' ? null : c.cat_id, 200)).filter((x) => !hid.has(x.cat_id));
      this.cur = c; this.chans = first; this.list.setItems(first);
      this.el.querySelector('.cn').textContent = c.name; this.el.querySelector('.cc').textContent = c.count != null ? c.count : first.length;
      const full = (await db.items(pid, 'live', c.cat_id === '__all' ? null : c.cat_id)).filter((x) => !hid.has(x.cat_id));
      if (this.cur !== c) return;
      const at = this.list.idx || 0; this.chans = full; this.list.setItems(full, true); this.list.idx = Math.min(at, full.length - 1); this.list.layout();
      this.el.querySelector('.cc').textContent = full.length; return;
    }
    if (c.cat_id === '__all') { items = (await db.items(pid, 'live')).filter((x) => !hid.has(x.cat_id)); }
    else if (c.fav) items = await db.getMany(favs.keys(c.fav)); else items = await db.items(pid, 'live', c.cat_id);
    const sort = settings.get('channel_sort');
    if (sort === 'name') items.sort((a, b) => a.name.localeCompare(b.name)); else if (sort === 'number') items.sort((a, b) => (a.num || 1e9) - (b.num || 1e9));
    this.cur = c; this.chans = items; this.list.setItems(items);
    this.el.querySelector('.cn').textContent = c.name; this.el.querySelector('.cc').textContent = items.length;
  }
  focusPane(n) {
    this.pane = n; this.cats.setActive(n === 1); this.list.setActive(n === 2); this.applyLayout();
    if (n === 2 && this.list.current()) this.preview(this.list.current());
  }
  // ----- preview + EPG panel -----
  preview(ch, now_) {
    if (!ch) return; this.drawEpg(ch);
    if (this.narrow()) return;
    if (now_) this.startPreview(ch); else this.dbPreview(ch);
  }
  startPreview(ch) {
    if (nav.top() !== this || this.narrow() || this.previewKey === ch.key) return;
    this.previewKey = ch.key; this.placePreview();
    player.load({ url: ch.url, ua: ch.ua || settings.get('user_agent'), headers: ch.referer ? { Referer: ch.referer } : undefined, insecure: !settings.get('strict_ssl') });
  }
  async drawEpg(ch) {
    this.epgFor = ch.key;
    const list = await listings(app.sub, ch, 8); if (this.epgFor !== ch.key) return;
    const { cur } = nowNext(list); const t = now();
    const rows = list.filter((p) => p.stop > t).slice(0, 6);
    this.epgbox.innerHTML = `<div class="t">${esc(ch.name)}</div>` + (rows.length ? rows.map((p, i) => `<div class="row">${i === 0 && p.start <= t ? `<div class="pbar"><i style="width:${Math.round(((t - p.start) / (p.stop - p.start)) * 100)}%"></i></div>` : ''}<small>${hm(p.start)} – ${hm(p.stop)}</small> ${esc(p.title)}${i === 0 && p.desc ? `<br><small>${esc(p.desc.slice(0, 220))}</small>` : ''}</div>`).join('') : `<small>${_('No EPG data')}</small>`);
  }
  play(i) {
    const ch = this.chans[i]; if (!ch) return;
    this.previewKey = ch.key;           // same stream keeps playing under the full-screen player
    openPlayer({ kind: 'live', items: this.chans, idx: i, title: ch.name, sub: app.sub });
  }
  // ----- keys -----
  key(k) {
    const L = this.pane === 1 ? this.cats : this.list;
    if (k === 'BACK') { if (this.narrow() && this.pane === 2) { this.focusPane(1); return true; } nav.pop(); return true; }
    if (k === 'RIGHT' || k === 'LEFT') {
      const rtl = document.documentElement.dir === 'rtl'; const toList = (k === 'RIGHT') !== rtl;   // pane order is visual
      if (this.pane === 1) { if (toList) this.focusPane(2); return true; }
      if (!toList) this.focusPane(1);
      return true;
    }
    if (k === 'OK' && this.pane === 1) { this.openCat(this.cats.current()); this.focusPane(2); return true; }
    if (k === 'UP' || k === 'DOWN' || k === 'PGUP' || k === 'PGDN' || k === 'OK' || k === 'CHUP' || k === 'CHDN') {
      const kk = k === 'CHUP' ? 'PGUP' : k === 'CHDN' ? 'PGDN' : k;
      if (this.pane === 1 && (k === 'UP' || k === 'DOWN') ) { L.key(kk); this.openCatDebounced(); return true; }
      return L.key(kk) || true;
    }
    if (k === 'RED') { this.favMenu(); return true; }
    if (k === 'GREEN') { nav.push(new CategoriesScreen('live', () => this.load())); return true; }
    if (k === 'YELLOW') { this.search(); return true; }
    if (k === 'BLUE' || k === 'MENU') { this.options(); return true; }
    return focusKey(this.el, k);
  }
  openCatDebounced() { clearTimeout(this._ct); this._ct = setTimeout(() => this.openCat(this.cats.current()), 250); }
  async favMenu() {
    const ch = this.list.current(); if (!ch) return;
    const lists = favs.lists(); let id = lists[0].id;
    if (lists.length > 1) { id = await menu(_('Favorite list'), lists.map((l) => ({ label: l.name, value: l.id, check: favs.has(l.id, ch.key) }))); if (!id) return; }
    toast(favs.toggle(id, ch.key) ? '★ ' + _('Added') : _('Removed')); this.list.refresh();
  }
  async search() {
    const q = await prompt(_('Search channels'), ''); if (!q) return;
    const res = await db.search(app.sub.id, ['live'], q, 500);
    if (!res.length) return toast(_('No results'));
    this.cur = { name: _('Search') + ': ' + q }; this.chans = res; this.list.setItems(res); this.el.querySelector('.cn').textContent = this.cur.name; this.el.querySelector('.cc').textContent = res.length; this.focusPane(2);
  }
  async options() {
    const v = await menu(_('Options'), [{ label: _('New favorite list'), value: 'newlist' }, { label: _('Rename / delete favorite list'), value: 'managelist' }, { label: _('Show / hide categories'), value: 'cats' }, { label: _('Sort channels'), value: 'sort' }, { label: _('Record this channel'), value: 'rec' }]);
    if (v === 'newlist') { const n = await prompt(_('List name'), ''); if (n) { favs.create(n); toast(_('List created')); this.load(); } }
    else if (v === 'managelist') {
      const l = await menu(_('Favorite list'), favs.lists().map((x) => ({ label: x.name, value: x.id }))); if (!l) return;
      const a = await menu(_('Action'), [{ label: _('Rename'), value: 'r' }, ...(l !== 'default' ? [{ label: _('Delete'), value: 'd' }] : [])]);
      if (a === 'r') { const n = await prompt(_('List name'), ''); if (n) { favs.rename(l, n); this.load(); } } else if (a === 'd' && (await confirm(_('Delete this list?')))) { favs.remove(l); this.load(); }
    } else if (v === 'cats') nav.push(new CategoriesScreen('live', () => this.load()));
    else if (v === 'sort') { const s = await menu(_('Sort channels'), [['provider', 'Provider order'], ['name', 'Name'], ['number', 'Number']].map(([k, l]) => ({ label: _(l), value: k })), settings.get('channel_sort')); if (s) { settings.set('channel_sort', s); this.openCat(this.cur); } }
    else if (v === 'rec') { const ch = this.list.current(); if (ch) { const { rec } = await import('../native.js'); const r = rec.start({ id: ch.key, name: ch.name, url: ch.url, ua: ch.ua || settings.get('user_agent'), minutes: 0 }); toast(r.ok ? _('Recording started') : _('Cannot record')); } }
  }
}
