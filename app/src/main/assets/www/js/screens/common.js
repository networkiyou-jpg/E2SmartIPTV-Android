import { loading } from '../provider.js';
import { esc } from '../util.js';
import { _ } from '../i18n.js';
export const BRAND = 'E2Smart iptv';
let _lg = 0;
/** Brand mark: rounded play triangle with an orbit swoosh (crown on the royal theme). */
export function logoSvg(h) {
  const id = 'lg' + (_lg++), royal = document.documentElement.dataset.theme === 'royal';
  return `<svg class="mark" viewBox="0 0 64 64" height="${h}" width="${h}"><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="var(--accent2)"/><stop offset="1" stop-color="var(--accent)"/></linearGradient></defs>
    <path d="M8 18c0-6 5-9 10-6l30 17c5 3 5 9 0 12L18 58c-5 3-10 0-10-6z" fill="url(#${id})"/><path d="M26 25v20l17-10z" fill="#fff" opacity=".95"/>
    <path d="M3 46C10 60 38 66 58 38" stroke="url(#${id})" stroke-width="3" fill="none" stroke-linecap="round" opacity=".9"/>${royal ? '<path d="M36 12l3-8 5 5 5-5 3 8z" fill="var(--accent2)"/>' : ''}</svg>`;
}
const pad2 = (n) => String(n).padStart(2, '0');
const ICON_CAL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/><path d="M8 14h2M12 14h2M16 14h.1M8 17h2M12 17h2" stroke-width="2"/></svg>';
const ICON_CLK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/></svg>';
const ICON_WIFI = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M2.5 9a14 14 0 0 1 19 0M5.5 12.5a9.5 9.5 0 0 1 13 0M8.6 16a5 5 0 0 1 6.8 0"/><circle cx="12" cy="19.2" r="1.2" fill="currentColor"/></svg>';
const pillHtml = () => { const d = new Date(), on = navigator.onLine !== false; return `<span class="pi">${ICON_CAL}<span><b>${d.toLocaleDateString(undefined, { day: '2-digit', month: '2-digit', year: 'numeric' })}</b><small>${d.toLocaleDateString(undefined, { weekday: 'long' })}</small></span></span><i class="sep"></i><span class="pi">${ICON_CLK}<b class="tm">${pad2(d.getHours())}:${pad2(d.getMinutes())}</b></span><i class="sep wide"></i><span class="pi net ${on ? 'on' : 'off'} wide">${ICON_WIFI}<b>${on ? _('Connected') : _('Offline')}</b></span>`; };
export const header = (title, sub, extra) => `<div class="hdr"><button class="back" data-back>‹</button><div class="brand">${logoSvg(34)}<span class="bn">${esc(title === BRAND ? BRAND : '')}</span></div><h1>${title === BRAND ? '' : esc(title)}</h1>${extra || ''}<div class="pill clk">${pillHtml()}</div></div>`;
export const headerHome = (extra) => `<div class="hdr home-hdr"><div class="brand big">${logoSvg(64)}<div class="bt"><b>E2Smart <em>iptv</em></b><small>by Mouad • Smart TV • Smart Entertainment</small></div></div>${extra || ''}<div class="pill clk">${pillHtml()}</div></div>`;
setInterval(() => { document.querySelectorAll('.pill.clk').forEach((n) => { n.innerHTML = pillHtml(); }); }, 15000);
window.addEventListener('online', () => document.querySelectorAll('.pill.clk').forEach((n) => { n.innerHTML = pillHtml(); }));
window.addEventListener('offline', () => document.querySelectorAll('.pill.clk').forEach((n) => { n.innerHTML = pillHtml(); }));
export function wireBack(screen, nav) { const b = screen.el.querySelector('[data-back]'); if (b) b.onclick = () => nav.pop(); }
export const initials = (n) => esc(String(n || '?').trim().slice(0, 2).toUpperCase());
export const logoHtml = (it, cls) => (it.logo ? `<img class="lg" src="${esc(it.logo)}" loading="lazy" onerror="this.outerHTML='<div class=lg>${initials(it.name)}</div>'">` : `<div class="lg">${initials(it.name)}</div>`);

export const DISCLAIMER = "This application is a media player only. We do not provide, sell or distribute any subscriptions, channels or content. You are solely responsible for the content you play and for the legality of your subscriptions; any unlawful use is entirely the user's responsibility.";

/** Polite notice while the catalogue is still downloading; reloads the screen by itself when it is done. */
export function loadingNotice(screen, reload) {
  if (!loading.active || screen._wait) return !!screen._wait;
  const n = document.createElement('div');
  n.className = 'waitn';
  n.innerHTML = `<div class="wcard"><div class="spin"></div><h3>${esc(_('Please wait…'))}</h3><p>${esc(_('Your content is being loaded in the background. Don\'t worry — it will appear automatically in a few moments.'))}</p></div>`;
  screen.el.appendChild(n);
  screen._wait = setInterval(() => {
    if (loading.active) return;
    clearInterval(screen._wait); screen._wait = 0; n.remove(); reload();
  }, 1200);
  return true;
}
export function clearLoadingNotice(screen) { if (screen._wait) { clearInterval(screen._wait); screen._wait = 0; } }

/** Shows the polite waiting card while a screen prepares its lists (only if it takes longer than a moment). */
export function busyOn(screen) {
  const t = setTimeout(() => {
    if (screen._busy || !screen.el) return;
    const n = document.createElement('div'); n.className = 'waitn';
    n.innerHTML = `<div class="wcard"><div class="spin"></div><h3>${esc(_('Please wait…'))}</h3><p>${esc(_('Your content is being loaded in the background. Don\'t worry — it will appear automatically in a few moments.'))}</p></div>`;
    screen.el.appendChild(n); screen._busy = n;
  }, 250);
  return () => { clearTimeout(t); if (screen._busy) { screen._busy.remove(); screen._busy = null; } };
}
