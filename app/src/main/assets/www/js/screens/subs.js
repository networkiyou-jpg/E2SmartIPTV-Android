import { Screen, nav, menu, prompt, toast, confirm, message, progress, focusKey, setFocus, waitBox } from '../ui.js';
import { esc } from '../util.js';
import { _ } from '../i18n.js';
import { subs, settings } from '../store.js';
import { db } from '../db.js';
import { refreshSub, xtClient } from '../provider.js';
import { normalizeServer } from '../xtream.js';
import { app } from '../app.js';
import { phone } from '../native.js';
import { header, wireBack, DISCLAIMER } from './common.js';

export async function loadWithProgress(sub) {
  const p = progress(_('Loading') + ' ' + sub.name); const cnt = {};
  const labels = { auth: 'Signing in…', live: 'Live channels…', movie: 'Movies…', series: 'Series…', download: 'Downloading playlist…', parse: 'Reading playlist…' };
  try {
    await refreshSub(sub, (step, n) => { if (step.startsWith('done_')) cnt[step.slice(5)] = n; const d = Object.keys(cnt).map((k) => _(labels[k]).replace('…', '') + ' ' + cnt[k]).join(' · '); p.set(_(labels[step] || labels[step.slice(5)] || step) + (n && !step.startsWith('done_') ? ' ' + n : '') + (d ? '\n' + d : '')); });
    p.close(); toast(_('Loaded')); return true;
  } catch (e) {
    p.close(); const m = e.kind === 'auth_failed' ? _('Wrong username or password') : (e.message || String(e)); await message(_('Could not load the subscription') + '\n' + m); return false;
  }
}
/** The phone opens a page on the local network and sends the subscription to the TV. */
async function addFromPhone() {
  const r = phone.start(settings.get('language') === 'ar' ? 'ar' : 'en');
  if (!r.ok) { await message(_('Could not start') + '\n' + (r.error || '')); return null; }
  let got = null; let L;
  const prev = window.onPhoneAdd;
  await new Promise((resolve) => {
    window.onPhoneAdd = (x) => { got = x; if (L) L.close(); resolve(); };
    L = waitBox(_('Add from phone'), `<p>${esc(_('Connect your phone to the same Wi‑Fi and open this address:'))}</p><div class="purl">${esc(r.url)}</div><p>${esc(_('PIN'))}: <b class="ppin">${esc(r.pin)}</b></p>`, resolve);
  });
  window.onPhoneAdd = prev; phone.stop();
  if (!got) return null;
  const sub = { type: got.type, name: got.name || (got.type === 'xtream' ? 'IPTV' : 'M3U') };
  if (got.type === 'xtream') { sub.server = normalizeServer(got.server); sub.user = got.user; sub.pass = got.pass; }
  else {
    sub.url = (got.url || '').trim();
    // a get.php link of an Xtream panel is loaded through the much faster Xtream API (same as the manual flow)
    const m = /^(https?:\/\/[^/]+)\/get\.php\?(.*)$/.exec(sub.url);
    if (m) { const q = new URLSearchParams(m[2]); if (q.get('username') && q.get('password')) { sub.type = 'xtream'; sub.server = m[1]; sub.user = q.get('username'); sub.pass = q.get('password'); delete sub.url; } }
  }
  subs.add(sub); subs.setActive(sub.id);
  await loadWithProgress(sub);
  return sub;
}
export async function addSubscription() {
  const t = await menu(_('Add subscription'), [{ label: _('Xtream Codes (server + user + password)'), value: 'xt' }, { label: _('M3U link'), value: 'm3u' }, { label: _('From my phone (same Wi‑Fi)'), value: 'phone' }]);
  if (!t) return null;
  if (t === 'phone') return addFromPhone();
  const name = await prompt(_('Name'), t === 'xt' ? 'IPTV' : 'M3U'); if (name == null) return null;
  let sub;
  if (t === 'xt') {
    const server = await prompt(_('Server (http://host:port)'), ''); if (!server) return null;
    const user = await prompt(_('Username'), ''); if (user == null) return null;
    const pass = await prompt(_('Password'), '', { password: false }); if (pass == null) return null;
    sub = { type: 'xtream', name: name || 'IPTV', server: normalizeServer(server), user, pass };
  } else {
    let url = await prompt(_('M3U link'), ''); if (!url) return null; url = url.trim();
    // a get.php link of an Xtream panel can use the faster Xtream API
    const m = /^(https?:\/\/[^/]+)\/get\.php\?(.*)$/.exec(url);
    if (m) { const q = new URLSearchParams(m[2]); if (q.get('username') && q.get('password') && await confirm(_('This is an Xtream panel link. Use the Xtream API (faster, with movies/series info)?'))) sub = { type: 'xtream', name: name || 'IPTV', server: m[1], user: q.get('username'), pass: q.get('password') }; }
    if (!sub) sub = { type: 'm3u', name: name || 'M3U', url };
  }
  subs.add(sub); subs.setActive(sub.id);
  if (await loadWithProgress(sub)) return sub;
  return sub;
}

export class SubsScreen extends Screen {
  mount() { this.setFooter([['GREEN', 'Add'], ['YELLOW', 'Refresh'], ['BLUE', 'Delete'], ['BACK', 'Back']]); this.draw(); }
  draw() {
    const act = subs.active(); this.list = subs.list();
    this.el.innerHTML = header(_('Subscriptions')) + `<div class="form">${this.list.map((s) => `<div class="srow f" data-id="${s.id}"><span class="k">${act && act.id === s.id ? '● ' : ''}${esc(s.name)}</span><span class="v">${s.type === 'xtream' ? 'Xtream' : 'M3U'}${s.updated ? ' · ' + new Date(s.updated).toLocaleDateString() : ''}</span></div>`).join('')}
      <div class="srow f" data-id="__add"><span class="k">＋ ${_('Add subscription')}</span></div><div class="legal"><p>${esc(_(DISCLAIMER))}</p></div></div>`;
    wireBack(this, nav);
    this.el.querySelectorAll('[data-id]').forEach((n) => { n.onclick = () => this.pick(n.dataset.id); });
    setFocus(this.el, this.el.querySelector('[data-id]'));
  }
  cur() { const f = this.el.querySelector('.f.focus'); const id = f && f.dataset.id; return this.list.find((s) => s.id === id); }
  async pick(id) {
    if (id === '__add') { await addSubscription(); app.sub = subs.active(); return this.draw(); }
    const s = this.list.find((x) => x.id === id);
    const v = await menu(s.name, [{ label: _('Use this subscription'), value: 'use' }, { label: _('Refresh content'), value: 'ref' }, { label: _('Account info'), value: 'info' }, { label: _('Rename'), value: 'ren' }, { label: _('Delete'), value: 'del' }]);
    if (v === 'use') { subs.setActive(id); app.sub = s; toast(_('Selected')); this.draw(); }
    else if (v === 'ref') { await loadWithProgress(s); this.draw(); }
    else if (v === 'info') {
      if (s.type !== 'xtream') return message(s.url.replace(/(password|pass)=[^&]*/i, '$1=***'));
      try { const d = await xtClient(s).authenticate(); const u = d.user_info; message(`${_('Status')}: ${u.status}\n${_('Expires')}: ${u.exp_date ? new Date(u.exp_date * 1000).toLocaleDateString() : '∞'}\n${_('Connections')}: ${u.active_cons}/${u.max_connections}`); } catch (e) { message(_('Could not reach the server')); }
    } else if (v === 'ren') { const n = await prompt(_('Name'), s.name); if (n) { s.name = n; subs.update(s); this.draw(); } }
    else if (v === 'del') { if (await confirm(_('Delete this subscription?'))) { await db.clearProvider(id); subs.remove(id); app.sub = subs.active(); this.draw(); } }
  }
  key(k) {
    if (k === 'GREEN') { this.pick('__add'); return true; }
    if (k === 'YELLOW') { const s = this.cur(); if (s) loadWithProgress(s); return true; }
    if (k === 'BLUE') { const s = this.cur(); if (s) this.pick(s.id); return true; }
    if (k === 'BACK') { nav.pop(); return true; }
    return focusKey(this.el, k);
  }
}
