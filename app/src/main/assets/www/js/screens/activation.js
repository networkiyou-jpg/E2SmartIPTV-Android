import { Screen, nav, prompt, toast, message, focusKey, setFocus } from '../ui.js';
import { el, esc } from '../util.js';
import { _ } from '../i18n.js';
import { app } from '../app.js';
import { displayState, STATE_TEXT, ERROR_TEXT, LicenseFailure } from '../license.js';
import { header, wireBack } from './common.js';

export const PROTECTED = ['live', 'movies', 'series', 'vod', 'catchup', 'search', 'favorites', 'history'];
export const licenseAllows = () => !app.license || app.license.allowed();
const fmtDate = (ts) => (ts ? new Date(ts * 1000).toLocaleString() : '-');

export class ActivationScreen extends Screen {
  constructor(gate) { super(); this.gate = gate; this.code = ''; }
  mount() {
    this.setFooter([['GREEN', 'Activate'], ['YELLOW', 'Check License'], ['BACK', 'Back']]);
    this.draw();
  }
  show() { this.draw(); }
  draw() {
    const L = app.license, st = L.state(), disp = displayState(st);
    const bad = !st.allowed && st.kind !== 'unconfigured';
    const rows = [[_('Device ID'), L.deviceIdDisplay()], [_('MAC address'), L.mac], [_('Model'), L.model]];
    if (L.doc) rows.push([_('License'), st.license || '-'], [_('Trial start'), fmtDate(st.trial_start)], [_('Trial end'), fmtDate(st.trial_end)], [_('Activated'), fmtDate(st.activated_at)], [_('Expires'), st.expires_at ? fmtDate(st.expires_at) : _('Lifetime')], [_('Last check'), fmtDate(st.last_check)]);
    if (st.days_left != null) rows.push([_('Days left'), String(st.days_left)]);
    this.el.innerHTML = header(_('License & Activation'), '', `<span class="badge ${bad ? 'bad' : ''}">${esc(_(disp))}</span>`)
      + `<div class="form"><div class="srow" style="cursor:default">${esc(_(STATE_TEXT[disp] || ''))}${st.error ? '<br>' + esc(_(ERROR_TEXT[st.error] || st.error)) : ''}</div>
      <div class="kv">${rows.map(([k, v]) => `<b>${esc(k)}</b><span>${esc(v)}</span>`).join('')}</div>
      <div class="srow f" data-a="code"><span class="k">${_('Activation code')}</span><span class="v">${esc(this.code || '—')}</span></div>
      <div class="srow f" data-a="activate"><span class="k">${_('Activate')}</span></div>
      <div class="srow f" data-a="check"><span class="k">${_('Check License')}</span></div></div>`;
    wireBack(this, nav);
    this.el.querySelectorAll('[data-a]').forEach((n) => { n.onclick = () => this.act(n.dataset.a); });
    setFocus(this.el, this.el.querySelector('[data-a="code"]'));
  }
  async act(a) {
    const L = app.license;
    if (a === 'code') { const v = await prompt(_('Activation code'), this.code); if (v != null) { this.code = v.trim(); this.draw(); } return; }
    if (a === 'check') { toast(_('Checking…')); await L.check(); this.draw(); this.gateCheck(); return; }
    if (a === 'activate') {
      if (!this.code) return this.act('code');
      toast(_('Activating…'));
      try { await L.activate(this.code); toast(_('Activated')); this.draw(); this.gateCheck(); }
      catch (e) { const c = e instanceof LicenseFailure ? e.code : 'network'; message(_(ERROR_TEXT[c] || c)); }
    }
  }
  gateCheck() { if (this.gate && app.license.allowed()) this.gate(); }
  key(k) {
    if (k === 'GREEN') { this.act('activate'); return true; }
    if (k === 'YELLOW') { this.act('check'); return true; }
    if (k === 'BACK') { if (this.gate && !app.license.allowed()) return true; nav.pop(); return true; }
    return focusKey(this.el, k);
  }
}
