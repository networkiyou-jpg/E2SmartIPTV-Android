import { Screen, nav, menu, toast, waitBox, setFocus } from '../ui.js';
import { esc } from '../util.js';
import { _ } from '../i18n.js';
import { header, wireBack } from './common.js';
import { board, summary, isFav, toggleFav, fb, startWatch } from '../football.js';

const FILTERS = ['all', 'live', 'fav'];
const FNAME = { all: 'All matches', live: 'Live now', fav: 'My teams' };
const ANAME = { off: 'Goal alerts: off', fav: 'Goal alerts: my teams', all: 'Goal alerts: all live matches' };
const hhmm = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const logo = (t) => (t.logo ? `<img src="${esc(t.logo)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">` : '<i></i>');

export class MatchesScreen extends Screen {
  constructor() { super(); this.date = new Date(); this.filter = 'all'; this.list = []; this.err = ''; }
  mount() {
    this.setFooter([['RED', 'Refresh'], ['GREEN', 'Alerts'], ['YELLOW', 'Filter'], ['BLUE', 'Today'], ['BACK', 'Back']]);
    this.load(true);
    this.iv = setInterval(() => this.load(true, true), 45000);
  }
  destroy() { clearInterval(this.iv); }
  async load(fresh, silent) {
    if (!silent) { this.list = []; this.err = ''; this.draw(true); }
    try { this.list = await board(this.date, fresh); this.err = ''; } catch (e) { this.err = _('Could not load matches') + ' (' + (e.message || e) + ')'; }
    const f = this.el.querySelector('.f.focus'); const idx = f && f.dataset.mid;
    this.draw(false, idx);
  }
  draw(loading, keep) {
    const day = this.date.toLocaleDateString(undefined, { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });
    let items = this.list;
    if (this.filter === 'live') items = items.filter((m) => m.state === 'in');
    if (this.filter === 'fav') items = items.filter((m) => isFav(m.home) || isFav(m.away));
    items = items.slice().sort((a, b) => (a.state === 'in' ? 0 : 1) - (b.state === 'in' ? 0 : 1) || a.date - b.date);
    const groups = {}; items.forEach((m) => { (groups[m.league] = groups[m.league] || []).push(m); });
    let body = '';
    for (const lg of Object.keys(groups)) {
      body += `<div class="mlg">${esc(lg)}</div>` + groups[lg].map((m) => {
        const mid = m.state === 'pre' ? `<b>${hhmm(m.date)}</b>` : `<b class="sc">${m.home.score ?? 0} - ${m.away.score ?? 0}</b>`;
        const st = m.state === 'in' ? `<small class="lv">● ${esc(m.clock || m.detail)}</small>` : `<small>${esc(m.state === 'post' ? (m.detail || _('Full time')) : '')}</small>`;
        const fav = (isFav(m.home) || isFav(m.away)) ? '<span class="mfav">★</span>' : '';
        return `<div class="mrow f ${m.state}" data-mid="${m.id}"><span class="mt h">${esc(m.home.name)}${logo(m.home)}</span><span class="mm">${mid}${st}</span><span class="mt a">${logo(m.away)}${esc(m.away.name)}</span>${fav}</div>`;
      }).join('');
    }
    if (!body) body = `<div class="mempty">${esc(loading ? _('Loading') + '…' : (this.err || (this.filter === 'fav' ? _('No matches for your teams today. Open a match and choose Follow team.') : _('No matches'))))}</div>`;
    this.el.innerHTML = header(_('Matches'), '', '') + `<div class="mbar"><span class="mb f" data-act="prev">‹</span><b class="mday">${esc(day)}</b><span class="mb f" data-act="next">›</span><span class="mb f" data-act="filter">${esc(_(FNAME[this.filter]))}</span><span class="mb f" data-act="alerts">🔔 ${esc(_(ANAME[fb.data.alerts]))}</span></div><div class="mlist2">${body}</div>`;
    wireBack(this, nav);
    this.el.querySelectorAll('[data-act]').forEach((n) => { n.onclick = () => this.act(n.dataset.act); });
    this.el.querySelectorAll('[data-mid]').forEach((n) => { n.onclick = () => this.open(n.dataset.mid); });
    setFocus(this.el, (keep && this.el.querySelector(`[data-mid="${keep}"]`)) || this.el.querySelector('.mrow') || this.el.querySelector('.mb'));
  }
  act(a) {
    if (a === 'prev' || a === 'next') { this.date = new Date(this.date.getTime() + (a === 'next' ? 1 : -1) * 86400000); this.load(false); }
    else if (a === 'filter') { this.filter = FILTERS[(FILTERS.indexOf(this.filter) + 1) % 3]; this.draw(); }
    else if (a === 'alerts') { const o = ['fav', 'all', 'off']; fb.data.alerts = o[(o.indexOf(fb.data.alerts) + 1) % 3]; fb.save(); startWatch(); toast(_(ANAME[fb.data.alerts])); this.draw(false); }
    else if (a === 'today') { this.date = new Date(); this.load(false); }
  }
  async open(id) {
    const m = this.list.find((x) => x.id === id); if (!m) return;
    const v = await menu(`${m.home.name} - ${m.away.name}`, [
      { label: _('Match details'), value: 'd' },
      { label: (isFav(m.home) ? '★ ' : '') + _('Follow / unfollow') + ' ' + m.home.name, value: 'h' },
      { label: (isFav(m.away) ? '★ ' : '') + _('Follow / unfollow') + ' ' + m.away.name, value: 'a' }]);
    if (v === 'h' || v === 'a') { const t = v === 'h' ? m.home : m.away; toast(toggleFav(t) ? _('Following') + ' ' + t.name : _('Unfollowed') + ' ' + t.name); return this.draw(false, id); }
    if (v !== 'd') return;
    let html;
    try {
      const s = await summary(id);
      html = `<div class="mdh">${esc(m.home.name)} <b>${m.home.score ?? ''} - ${m.away.score ?? ''}</b> ${esc(m.away.name)}</div>`
        + (s.events.length ? '<div class="mdev">' + s.events.map((e) => `<div>${esc(e.min)} · ${esc(e.type)} · ${esc(e.text || e.team)}</div>`).join('') + '</div>' : `<p>${esc(_('No events yet'))}</p>`)
        + (s.stats.length ? '<table class="mdst">' + s.stats.map((r) => `<tr><td>${esc(r[1])}</td><td>${esc(_(r[0]))}</td><td>${esc(r[2])}</td></tr>`).join('') + '</table>' : '');
    } catch (e) { html = `<p>${esc(_('Could not load matches'))}</p>`; }
    waitBox(_('Match details'), html, null);
  }
  key(k) {
    if (k === 'RED') { this.load(true); return true; }
    if (k === 'GREEN') { this.act('alerts'); return true; }
    if (k === 'YELLOW') { this.act('filter'); return true; }
    if (k === 'BLUE') { this.act('today'); return true; }
    if (k === 'BACK') { nav.pop(); return true; }
    return super.key(k);
  }
}
