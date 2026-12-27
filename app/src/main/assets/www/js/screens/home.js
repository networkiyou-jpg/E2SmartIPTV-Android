import { Screen, nav, toast, confirm, message, focusKey, setFocus } from '../ui.js';
import { esc } from '../util.js';
import { _ } from '../i18n.js';
import { app } from '../app.js';
import { subs } from '../store.js';
import { exitApp } from '../native.js';
import { settings } from '../store.js';
import { displayState } from '../license.js';
import { PROTECTED, licenseAllows, ActivationScreen } from './activation.js';
import { header } from './common.js';
import { db } from '../db.js';

const IC = {
  live: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 2.5l4 4 4-4"/><path d="M10 10.5l5 3-5 3z" fill="currentColor"/>',
  movies: '<rect x="3" y="9" width="18" height="11" rx="2"/><path d="M3 9l2.2-5 4 1.2L7 9M9.2 5.2l4 1.2L11 10M13.4 6.4l4 1.2L15.2 11"/><path d="M10 12.5l4.5 2.2-4.5 2.2z" fill="currentColor"/>',
  series: '<rect x="3" y="8" width="18" height="12" rx="2"/><path d="M7 4h10M5 6h14"/><path d="M10 11.5l5 2.7-5 2.7z" fill="currentColor"/>',
  catchup: '<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1"/><path d="M3 4v5h5"/><path d="M12 7.5V12l3 2"/>',
  history: '<circle cx="12" cy="12" r="9"/><path d="M10 8l6 4-6 4z" fill="currentColor"/>',
  subs: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6.5 8-6.5s8 2.5 8 6.5"/>',
};
// [action, label, sub-label, colour class]
const CARDS = [['live', 'Live TV', 'Watch live channels', 'c-live', 'live'], ['movies', 'Movies', 'Movie library', 'c-movies', 'movies'], ['series', 'Series', 'TV series & episodes', 'c-series', 'series'],
  ['catchup', 'Catch-up', 'Replay past shows', 'c-catchup', 'catchup'], ['history', 'Recently watched', 'New & continue', 'c-vod', 'history'], ['subs', 'Subscriptions', 'Your playlists', 'c-subs', 'subs']];
const MENU = [['favorites', 'Favorites', 'm_fav'], ['recordings', 'Recordings', 'm_history'], ['search', 'Search', 'm_search'], ['subs', 'Subscriptions', 'm_subs'], ['settings', 'Settings', 'm_settings'], ['activation', 'License & Activation', 'm_license'], ['about', 'About', 'm_about'], ['refresh', 'Refresh content', 'm_playlists'], ['exit', 'Exit', 'm_home']];
const MENU_TOP = [['live', 'Live channels', 'm_live'], ['movies', 'Movies', 'm_movies'], ['series', 'Series', 'm_series']];

export class HomeScreen extends Screen {
  constructor(open) { super(); this.open = open; }
  mount() { this.setFooter([['RED', 'Refresh'], ['GREEN', 'Subscriptions'], ['YELLOW', 'Settings'], ['BLUE', 'Exit']]); this.draw(); }
  show() { this.draw(); }
  draw() {
    const sub = subs.active(), allowed = licenseAllows(), L = app.license, st = L.state();
    const badge = L.configured ? `<span class="badge ${allowed ? '' : 'bad'}">${esc(_(displayState(st)))}${st.days_left != null ? ' · ' + st.days_left + 'd' : ''}</span>` : '';
    const lockCls = (id) => (PROTECTED.includes(id) && !allowed ? 'locked' : '');
    const menu = [...MENU_TOP, ...MENU.slice(0, 1), ['history', 'Recently watched', 'm_history'], ...MENU.slice(1)].map(([id, label, ic]) => `<div class="mi f ${lockCls(id)}" data-id="${id}"><img src="img/${ic}.png" alt=""><span>${esc(_(label))}</span></div>`).join('');
    const cards = CARDS.map(([id, label, sublabel, cls, ic], i) => `<div class="hc f ${cls} hc${i} ${lockCls(id)}" data-id="${id}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${IC[ic]}</svg><div class="hl">${esc(_(label))}</div><div class="hs" data-cnt="${id}">${esc(_(sublabel))}</div></div>`).join('');
    this.el.innerHTML = header('E2Smart iptv', '', '') + `<div class="home"><div class="hmenu">${menu}</div><div class="hcards">${cards}</div></div>
      <div class="statusbar"><span class="dot ${allowed ? 'on' : ''}"></span><span>${esc(sub ? sub.name : _('No subscription'))}</span>${badge}</div>`;
    this.el.querySelectorAll('[data-id]').forEach((n) => { n.onclick = () => this.go(n.dataset.id); });
    if (!this.el.querySelector('.focus')) setFocus(this.el, this.el.querySelector('.hc'));
    this.counts();
  }
  async counts() {
    const sub = subs.active(); if (!sub) return;
    for (const [id, kind] of [['live', 'live'], ['movies', 'movie'], ['series', 'series']]) {
      try { const c = await db.counts(sub.id, kind); const n = Object.values(c).reduce((a, b) => a + b, 0); const el = this.el.querySelector(`[data-cnt="${id}"]`); if (el && n) el.textContent = n.toLocaleString() + ' ' + _(id === 'live' ? 'channels' : 'titles'); } catch (e) { /* */ }
    }
  }
  go(id) {
    if (id === 'exit') return this.exit();
    if (PROTECTED.includes(id) && !licenseAllows()) { toast(_('Activation required')); return nav.push(new ActivationScreen()); }
    if (['live', 'movies', 'series', 'favorites', 'history', 'catchup', 'search'].includes(id) && !subs.active()) { toast(_('Add a subscription first')); return this.open('subs'); }
    this.open(id);
  }
  key(k) {
    if (k === 'RED') { this.open('refresh'); return true; } if (k === 'GREEN') { this.open('subs'); return true; } if (k === 'YELLOW') { this.open('settings'); return true; }
    if (k === 'BLUE' || k === 'BACK') { this.exit(); return true; }
    return focusKey(this.el, k);
  }
  async exit() { if (!settings.get('confirm_exit') || (await confirm(_('Exit the application?')))) exitApp(); }
}
