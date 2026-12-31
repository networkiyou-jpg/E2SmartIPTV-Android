import { Screen, nav, toast, confirm, focusKey, setFocus } from '../ui.js';
import { esc } from '../util.js';
import { _ } from '../i18n.js';
import { app } from '../app.js';
import { subs, settings } from '../store.js';
import { db } from '../db.js';
import { exitApp } from '../native.js';
import { displayState } from '../license.js';
import { PROTECTED, licenseAllows, ActivationScreen } from './activation.js';
import { headerHome } from './common.js';

const S = (inner, extra) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" ${extra || ''}>${inner}</svg>`;
const IC = {
  live: S('<rect x="3" y="7" width="18" height="12.5" rx="2.2"/><path d="M8 2.8l4 4 4-4M8 22h8"/>'),
  movies: S('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="7" r="1.7"/><circle cx="12" cy="17" r="1.7"/><circle cx="7" cy="12" r="1.7"/><circle cx="17" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/>'),
  series: S('<rect x="3" y="9" width="18" height="11.5" rx="2"/><path d="M3 9l3-5.5h4L7 9M10 9l3-5.5h4L14 9M17 9l3-5.5"/><path d="M10 12.5l5 2.7-5 2.7z" fill="currentColor"/>'),
  favorites: S('<path d="M12 2.8l2.8 5.9 6.4.9-4.7 4.5 1.2 6.4L12 17.4 6.3 20.5l1.2-6.4L2.8 9.6l6.4-.9z" fill="var(--accent2)" stroke="var(--accent)"/>'),
  matches: S('<circle cx="12" cy="12" r="9"/><path d="M12 7.2l3.6 2.6-1.4 4.2H9.8L8.4 9.8z" fill="currentColor"/><path d="M12 3v4.2M3.4 9.6l5 .2M20.6 9.6l-5 .2M6 19l3.8-5M18 19l-3.8-5"/>'),
  catchup: S('<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1"/><path d="M3 4v5h5M12 7.5V12l3 2"/>'),
  recordings: S('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.6" fill="#ff4d4d" stroke="#ff4d4d"/>'),
  settings: S('<circle cx="12" cy="12" r="7.6" stroke-width="3.6" stroke-dasharray="2.9 2.9"/><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1.8"/>'),
  about: S('<circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><circle cx="12" cy="7.6" r=".6" fill="currentColor"/>'),
  exit: S('<path d="M12 3v8M6.3 6.3a8 8 0 1 0 11.4 0"/>'),
  search: S('<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/>'),
  history: S('<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1"/><path d="M3 4v5h5M12 7.5V12l3 2"/>'),
  subs: S('<circle cx="9" cy="8" r="3.6"/><path d="M2.5 20c0-3.6 3-5.6 6.5-5.6s6.5 2 6.5 5.6"/><path d="M16 4.6a3.6 3.6 0 0 1 0 6.8M18 14.6c2 .7 3.5 2.3 3.5 5.4"/>'),
  key: S('<circle cx="8" cy="15" r="4.5"/><path d="M11.2 11.8L20 3M16 7l3 3M13.5 9.5l2 2"/>'),
  tv: S('<rect x="3" y="5.5" width="18" height="12" rx="2"/><path d="M8 21h8M12 17.5V21"/>'),
  film: S('<rect x="3" y="3" width="18" height="18" rx="2.5"/><path d="M7 3v18M17 3v18M3 8h4M3 12h4M3 16h4M17 8h4M17 12h4M17 16h4"/>'),
  layers: S('<rect x="3" y="8" width="18" height="12" rx="2"/><path d="M7 4.5h10M5 6.2h14"/>'),
  shield: S('<path d="M12 3l8 3v6c0 4.8-3.2 8.2-8 9.5C7.2 20.2 4 16.8 4 12V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>'),
  server: S('<rect x="3" y="4" width="18" height="6" rx="1.6"/><rect x="3" y="14" width="18" height="6" rx="1.6"/><path d="M7 7h.1M7 17h.1"/>'),
  cal: S('<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>'),
};
const MENU = [['live', 'Live TV'], ['movies', 'Movies'], ['series', 'Series'], ['favorites', 'Favorites'], ['matches', 'Matches'], ['catchup', 'Catch-up'], ['recordings', 'Recordings'], ['settings', 'Settings'], ['about', 'About'], ['exit', 'Exit']];
const QUICK = [['search', 'Search'], ['history', 'Recently watched'], ['subs', 'Subscriptions'], ['activation', 'License & Activation']];
const fmtD = (ts) => (ts ? new Date(ts * 1000).toLocaleDateString(undefined, { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—');

export class HomeScreen extends Screen {
  constructor(open) { super(); this.open = open; }
  mount() { this.setFooter([['RED', 'Refresh'], ['GREEN', 'Subscriptions'], ['YELLOW', 'Settings'], ['BLUE', 'Exit']]); this.draw(); }
  show() { this.draw(); }
  draw() {
    const sub = subs.active(), allowed = licenseAllows(), L = app.license, st = L.state();
    const lock = (id) => (PROTECTED.includes(id) && !allowed ? 'locked' : '');
    const menu = MENU.map(([id, label]) => `<div class="mp f ${lock(id)}" data-id="${id}"><span class="mi2">${IC[id]}</span><span class="ml">${esc(_(label))}</span><span class="mc">›</span></div>`).join('');
    const quick = QUICK.map(([id, label]) => `<div class="qb f ${lock(id)}" data-id="${id}" title="${esc(_(label))}">${IC[id === 'activation' ? 'key' : id]}</div>`).join('');
    const stats = [['live', 'tv', 'Channels', 'st-purple'], ['movies', 'film', 'Movies', 'st-green'], ['series', 'layers', 'Series', 'st-gold'], ['activation', 'shield', 'License', 'st-violet']]
      .map(([id, ic, label, cls]) => `<div class="st f ${cls} ${lock(id)}" data-id="${id}"><span class="si">${IC[ic]}</span><b data-n="${id}">…</b><small>${esc(_(label))}</small></div>`).join('');
    const exp = (sub && sub.account && sub.account.exp) ? fmtD(+sub.account.exp) : (st.expires_at ? fmtD(st.expires_at) : (st.trial_end ? fmtD(st.trial_end) : '—'));
    const userTxt = L.configured ? _(displayState(st)) : _('Premium');
    this.el.innerHTML = `<div class="art"></div>` + headerHome(`<div class="quick">${quick}</div>`)
      + `<div class="stage"><nav class="menu2">${menu}</nav>
        <section class="hero"><div class="hero-main"><div class="htxt"><div class="logo-iptv"><svg class="swoosh" viewBox="0 0 400 90" preserveAspectRatio="none"><defs><linearGradient id="sw" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="var(--accent)" stop-opacity="0"/><stop offset=".5" stop-color="var(--accent2)"/><stop offset="1" stop-color="var(--accent)"/></linearGradient></defs><path d="M10 80C90 20 250 -10 380 30C300 18 170 30 70 84z" fill="url(#sw)"/></svg><span class="iptv">IPTV</span><i class="tri"></i></div>
          <div class="tag">Enjoy Your Entertainment</div></div>
          <div class="tv"><div class="screen3d" id="posters"></div></div></div>
          <div class="stats">${stats}</div></section></div>
      <div class="status2"><span class="dot ${allowed ? 'on' : ''}"></span><span class="sx">${IC.server}<span>${_('Server')} : ${esc(sub ? sub.name : _('No subscription'))}</span></span><i class="sep"></i><span class="sx">${IC.subs}<span>${_('User')} : ${esc(userTxt)}</span></span><i class="sep"></i><span class="sx">${IC.cal}<span>${_('Expires')} : ${exp}</span></span><span class="pw">Powered by Mouad</span></div>`;
    this.el.classList.add('home2');
    this.el.querySelectorAll('[data-id]').forEach((n) => { n.onclick = () => this.go(n.dataset.id); });
    if (!this.el.querySelector('.focus')) setFocus(this.el, this.el.querySelector('.mp'));
    this.fill();
  }
  async fill() {
    const sub = subs.active(), L = app.license, st = L.state(); const set = (id, v) => { const e = this.el.querySelector(`[data-n="${id}"]`); if (e) e.textContent = v; };
    set('activation', !L.configured ? '∞' : (st.days_left != null ? st.days_left + ' ' + _('days') : (st.allowed ? '∞' : '—')));
    if (!sub) { set('live', '0'); set('movies', '0'); set('series', '0'); return; }
    for (const [id, kind] of [['live', 'live'], ['movies', 'movie'], ['series', 'series']]) {
      try { const c = await db.counts(sub.id, kind); set(id, Object.values(c).reduce((a, b) => a + b, 0).toLocaleString()); } catch (e) { set(id, '0'); }
    }
    try {
      const items = await db.sample(sub.id, ['movie', 'series'], 6); const box = this.el.querySelector('#posters'); if (!box) return;
      const n = Math.max(6, items.length); let html = '';
      for (let i = 0; i < 6; i++) { const it = items[i]; html += `<div class="pt ${i > 2 ? 's' : ''}" style="${it ? `background-image:url('${esc(it.logo)}')` : ''}"></div>`; }
      box.innerHTML = html;
    } catch (e) { /* */ }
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
