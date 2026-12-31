import { Screen, nav, menu, prompt, toast, VList, focusKey, setFocus, setFocus as sf } from '../ui.js';
import { esc, fmtDur } from '../util.js';
import { _ } from '../i18n.js';
import { app } from '../app.js';
import { db } from '../db.js';
import { settings, favs, hist, hidden } from '../store.js';
import { xtClient } from '../provider.js';
import { busyOn, loadingNotice, clearLoadingNotice, header, wireBack, initials } from './common.js';
import { openPlayer } from './player.js';
import { CategoriesScreen } from './categories.js';

const poster = (it) => `<div class="card"><div class="poster" style="${it.logo ? `background-image:url('${esc(it.logo)}')` : ''}">${it.logo ? '' : initials(it.name)}</div>${it.rating && +it.rating ? `<span class="rt">★ ${esc(String(it.rating).slice(0, 3))}</span>` : ''}<div class="cap">${esc(it.name)}</div></div>`;

const total0 = (l) => (l[0] && l[0].count) || 0;

export class VodScreen extends Screen {
  constructor(kind) { super(); this.kind = kind; this.pane = 1; }
  mount() {
    this.setFooter([['RED', 'Favorite'], ['GREEN', 'Categories'], ['YELLOW', 'Search'], ['BLUE', 'Sort']]);
    this.el.innerHTML = header(this.kind === 'movie' ? _('Movies') : _('Series'), app.sub.name) + `<div class="split"><div class="pane p1" style="width:26%"><div class="vl c1"></div></div><div class="pane p2" style="flex:1"><div class="ph"><b class="cn"></b><span class="cc"></span></div><div class="vl c2"></div></div></div>`;
    wireBack(this, nav);
    this.cats = new VList({ host: this.el.querySelector('.c1'), rowH: 48, render: (c) => `<span class="nm">${esc(c.name)}</span><span class="cnt">${c.count != null ? c.count : ''}</span>`, onActivate: (c) => { this.openCat(c); this.focus(2); }, onTap: (c) => { this.openCat(c); this.focus(2); } });
    this.grid = new VList({ host: this.el.querySelector('.c2'), rowH: 250, cellW: 150, render: poster, onActivate: (it) => this.open(it), onTap: (it) => this.open(it) });
    this.cats.setActive(true); this.load();
    this.onResize = () => { document.body.classList.toggle('single', window.innerWidth < 700); this.applyLayout(); }; window.addEventListener('resize', this.onResize);
  }
  destroy() { clearLoadingNotice(this); window.removeEventListener('resize', this.onResize); this.cats.destroy(); this.grid.destroy(); }
  show() { this.applyLayout(); if (this.grid) this.grid.refresh(); }
  applyLayout() {
    const n = window.innerWidth < 700, p1 = this.el.querySelector('.p1'), p2 = this.el.querySelector('.p2');
    if (n) { p1.style.width = '100%'; p1.style.display = this.pane === 1 ? '' : 'none'; p2.style.display = this.pane === 2 ? '' : 'none'; } else { p1.style.width = '26%'; p1.style.display = p2.style.display = ''; }
    this.cats.layout(); this.grid.layout();
  }
  async load() {
    const off = busyOn(this);
    try { await this.load0(); } finally { off(); }
  }
  async load0() {
    const pid = app.sub.id, kind = this.kind; const hid = new Set(hidden.get(pid, kind));
    let cats = (await db.cats(pid, kind)).filter((c) => !hid.has(c.cat_id)); const counts = await db.counts(pid, kind); cats.forEach((c) => { c.count = counts[c.cat_id] || 0; });
    if (settings.get('hide_empty_categories')) cats = cats.filter((c) => c.count > 0);
    this.catList = [{ cat_id: '__all', name: _('All'), count: cats.reduce((a, c) => a + c.count, 0) }, { cat_id: '__fav', name: '★ ' + _('Favorites') }, { cat_id: '__recent', name: '🕘 ' + _('Recently watched') }, ...cats];
    this.cats.setItems(this.catList); this.applyLayout();
    if (!total0(this.catList) && loadingNotice(this, () => this.load())) return;
    await this.openCat(this.catList[Math.min(3, this.catList.length - 1)]);
  }
  async openCat(c) {
    if (!c) return; const pid = app.sub.id; let items;
    if ((c.cat_id === '__all' || (c.count || 0) > 1500) && this.sort === 'default' || ((c.cat_id === '__all' || (c.count || 0) > 1500) && !this.sort)) {
      const hid0 = new Set(hidden.get(pid, this.kind)); const cid = c.cat_id === '__all' ? null : c.cat_id;
      const first = (await db.itemsFirst(pid, this.kind, cid, 120)).filter((x) => !hid0.has(x.cat_id));
      this.items = first; this.cur = c; this.grid.setItems(first);
      this.el.querySelector('.cn').textContent = c.name; this.el.querySelector('.cc').textContent = c.count != null ? c.count : first.length;
      const full = (await db.items(pid, this.kind, cid)).filter((x) => !hid0.has(x.cat_id) && x.kind === this.kind);
      if (this.cur !== c) return;
      this.items = full; this.grid.setItems(full, true); this.el.querySelector('.cc').textContent = full.length; return;
    }
    if (c.cat_id === '__all') { const hid = new Set(hidden.get(pid, this.kind)); items = (await db.items(pid, this.kind)).filter((x) => !hid.has(x.cat_id)); }
    else if (c.cat_id === '__fav') items = await db.getMany(favs.keys('default'));
    else if (c.cat_id === '__recent') items = await db.getMany(hist.list(this.kind).map((h) => h.key));
    else items = await db.items(pid, this.kind, c.cat_id);
    items = items.filter((x) => x.kind === this.kind);
    const s = this.sort; if (s === 'name') items.sort((a, b) => a.name.localeCompare(b.name)); else if (s === 'added') items.sort((a, b) => (+b.added || 0) - (+a.added || 0)); else if (s === 'rating') items.sort((a, b) => (+b.rating || 0) - (+a.rating || 0));
    this.items = items; this.cur = c; this.grid.setItems(items);
    this.el.querySelector('.cn').textContent = c.name; this.el.querySelector('.cc').textContent = items.length;
  }
  focus(n) { this.pane = n; this.cats.setActive(n === 1); this.grid.setActive(n === 2); this.applyLayout(); }
  open(it) { nav.push(new DetailScreen(it)); }
  key(k) {
    const rtl = document.documentElement.dir === 'rtl';
    if (k === 'BACK') { if (window.innerWidth < 700 && this.pane === 2) { this.focus(1); return true; } nav.pop(); return true; }
    if (this.pane === 1) {
      if (k === 'OK') { this.openCat(this.cats.current()); this.focus(2); return true; }
      if ((k === 'LEFT') === rtl && (k === 'LEFT' || k === 'RIGHT')) { this.openCat(this.cats.current()); this.focus(2); return true; }
      if (k === 'UP' || k === 'DOWN' || k === 'PGUP' || k === 'PGDN') { this.cats.key(k); clearTimeout(this._t); this._t = setTimeout(() => this.openCat(this.cats.current()), 250); return true; }
    } else {
      if (this.grid.key(k)) return true;
      if ((k === 'LEFT' || k === 'RIGHT') && (k === 'RIGHT') === rtl) { this.focus(1); return true; }
      if (k === 'CHUP') { this.grid.key('PGUP'); return true; } if (k === 'CHDN') { this.grid.key('PGDN'); return true; }
    }
    if (k === 'RED') { const it = this.grid.current(); if (it) { toast(favs.toggle('default', it.key) ? '★ ' + _('Added') : _('Removed')); } return true; }
    if (k === 'GREEN') { nav.push(new CategoriesScreen(this.kind, () => this.load())); return true; }
    if (k === 'YELLOW') { this.search(); return true; }
    if (k === 'BLUE') { this.sortMenu(); return true; }
    return false;
  }
  async search() {
    const q = await prompt(_('Search'), ''); if (!q) return; const res = await db.search(app.sub.id, [this.kind], q, 600);
    if (!res.length) return toast(_('No results')); this.items = res; this.grid.setItems(res); this.el.querySelector('.cn').textContent = _('Search') + ': ' + q; this.el.querySelector('.cc').textContent = res.length; this.focus(2);
  }
  async sortMenu() {
    const s = await menu(_('Sort'), [['', 'Provider order'], ['name', 'Name'], ['added', 'Recently added'], ['rating', 'Rating']].map(([k, l]) => ({ label: _(l), value: k })), this.sort || ''); if (s == null) return;
    this.sort = s; this.openCat(this.cur);
  }
}

export class DetailScreen extends Screen {
  constructor(item) { super(); this.item = item; this.season = null; }
  async mount() {
    const it = this.item; this.setFooter([['RED', 'Favorite'], ['BACK', 'Back']]);
    this.el.innerHTML = header(it.name) + `<div class="detail"><div class="pst" style="${it.logo ? `background-image:url('${esc(it.logo)}')` : ''}"></div><div class="inf"><h2>${esc(it.name)}</h2><div class="meta"></div><p class="plot">${esc(it.plot || '')}</p><div class="chips act"></div><div class="chips seas"></div><div class="eps"></div></div></div>`;
    wireBack(this, nav); this.info = {}; this.data = null;
    try {
      if (app.sub.type === 'xtream' && it.sid) {
        const xt = xtClient(app.sub);
        if (it.kind === 'movie') { this.info = await xt.vodInfo(it.sid); }
        else { this.data = await xt.seriesInfo(it.sid); this.info = this.data; }
      } else if (it.m3u) {
        const by = {}; it.eps.forEach((e) => { (by[e.season] = by[e.season] || []).push({ id: e.id, episode: e.episode, season: e.season, title: e.title, url: e.url, ua: e.ua, referer: e.referer }); });
        Object.values(by).forEach((a) => a.sort((x, y) => x.episode - y.episode));
        this.data = { episodes: by, seasons: Object.keys(by).map(Number).sort((a, b) => a - b).map((n) => ({ season: n, count: by[n].length })) };
      }
    } catch (e) { toast(_('Could not load details')); }
    this.draw();
  }
  draw() {
    const it = this.item, i = this.info;
    if (i.poster && !it.logo) this.el.querySelector('.pst').style.backgroundImage = `url('${i.poster}')`;
    this.el.querySelector('.meta').innerHTML = [i.year, i.genre, i.duration, i.rating && +i.rating ? '★ ' + i.rating : ''].filter(Boolean).map((x) => `<span class="chip" style="cursor:default">${esc(String(x))}</span>`).join('');
    if (i.plot) this.el.querySelector('.plot').textContent = i.plot;
    const act = this.el.querySelector('.act');
    if (it.kind === 'movie') {
      const r = hist.getResume(it.key);
      act.innerHTML = (r ? `<span class="chip f" data-a="resume">▶ ${_('Resume')} ${fmtDur(r.pos / 1000)}</span>` : '') + `<span class="chip f" data-a="play">▶ ${_('Play')}</span><span class="chip f" data-a="fav">${favs.has('default', it.key) ? '★' : '☆'} ${_('Favorite')}</span>`;
    } else act.innerHTML = `<span class="chip f" data-a="fav">${favs.has('default', it.key) ? '★' : '☆'} ${_('Favorite')}</span>`;
    act.querySelectorAll('[data-a]').forEach((n) => { n.onclick = () => this.act(n.dataset.a); });
    if (this.data && this.data.seasons.length) {
      if (this.season == null) this.season = this.data.seasons[0].season;
      this.el.querySelector('.seas').innerHTML = this.data.seasons.map((s) => `<span class="chip f ${s.season === this.season ? 'on' : ''}" data-s="${s.season}">${_('Season')} ${s.season}</span>`).join('');
      this.el.querySelectorAll('[data-s]').forEach((n) => { n.onclick = () => { this.season = +n.dataset.s; this.draw(); }; });
      const eps = this.data.episodes[this.season] || [];
      this.el.querySelector('.eps').innerHTML = eps.map((e, k) => { const key = this.epKey(e); const r = hist.getResume(key); return `<div class="srow f" data-e="${k}"><span class="k">${e.episode}. ${esc(e.title || '')}</span><span class="v">${r ? '↻ ' + fmtDur(r.pos / 1000) : esc(String(e.duration || ''))}</span></div>`; }).join('');
      this.el.querySelectorAll('[data-e]').forEach((n) => { n.onclick = () => this.playEp(eps, +n.dataset.e); });
    }
    if (!this.el.querySelector('.focus')) setFocus(this.el, this.el.querySelector('.f'));
  }
  epKey(e) { return `${this.item.key}|${e.id || e.season + 'x' + e.episode}`; }
  epUrl(e) { return e.url || xtClient(app.sub).episodeUrl(e.id, e.ext); }
  act(a) {
    const it = this.item;
    if (a === 'fav') { toast(favs.toggle('default', it.key) ? '★ ' + _('Added') : _('Removed')); return this.draw(); }
    const url = it.url || (this.info.ext ? xtClient(app.sub).movieUrl(it.sid, this.info.ext) : '');
    openPlayer({ kind: 'vod', title: it.name, item: it, url, resumeKey: it.key, startMs: a === 'play' ? 1 : 0, sub: app.sub });
  }
  playEp(eps, k) {
    const flat = []; (this.data.seasons || []).forEach((s) => (this.data.episodes[s.season] || []).forEach((e) => flat.push(e)));
    const list = flat.map((e) => ({ url: this.epUrl(e), label: `${this.item.name} S${e.season}E${e.episode} ${e.title || ''}`, key: this.epKey(e), item: Object.assign({}, this.item, { key: this.item.key, ua: e.ua, referer: e.referer }) }));
    const idx = flat.indexOf(eps[k]);
    openPlayer({ kind: 'vod', title: list[idx].label, url: list[idx].url, item: list[idx].item, episodes: list, epIdx: idx, resumeKey: list[idx].key, sub: app.sub });
  }
  key(k) {
    if (k === 'RED') { this.act('fav'); return true; } if (k === 'BACK') { nav.pop(); return true; }
    return focusKey(this.el, k);
  }
}
