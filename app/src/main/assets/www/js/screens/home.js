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

const TILES = [['live', '📺', 'Live TV'], ['movies', '🎬', 'Movies'], ['series', '🎞️', 'Series'], ['favorites', '⭐', 'Favorites'], ['history', '🕘', 'History'],
  ['catchup', '↺', 'Catch-up'], ['search', '🔍', 'Search'], ['recordings', '🔴', 'Recordings'], ['subs', '👤', 'Subscriptions'], ['settings', '⚙️', 'Settings'], ['activation', '🔑', 'Activation'], ['about', 'ℹ️', 'About']];

export class HomeScreen extends Screen {
  constructor(open) { super(); this.open = open; }
  mount() { this.setFooter([['RED', 'Refresh'], ['GREEN', 'Subscriptions'], ['YELLOW', 'Settings'], ['BLUE', 'Exit']]); this.draw(); }
  show() { this.draw(); }
  draw() {
    const sub = subs.active(), allowed = licenseAllows(), L = app.license, st = L.state();
    const badge = L.configured ? `<span class="badge ${allowed ? '' : 'bad'}">${esc(_(displayState(st)))}${st.days_left != null ? ' · ' + st.days_left + 'd' : ''}</span>` : '';
    this.el.innerHTML = header('E2Smart iptv', sub ? sub.name : _('No subscription'), badge)
      + `<div class="tiles">${TILES.map(([id, ic, label]) => `<div class="tile f ${(PROTECTED.includes(id) && !allowed) ? 'locked' : ''}" data-id="${id}"><div class="ic">${ic}</div><div class="tl">${esc(_(label))}</div></div>`).join('')}</div>`;
    this.el.querySelectorAll('.tile').forEach((n) => { n.onclick = () => this.go(n.dataset.id); });
    if (!this.el.querySelector('.focus')) setFocus(this.el, this.el.querySelector('.tile'));
  }
  go(id) {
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
