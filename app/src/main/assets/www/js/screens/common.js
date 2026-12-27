import { esc } from '../util.js';
import { _ } from '../i18n.js';
const clockHtml = () => { const d = new Date(); return `<b>${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}</b><small>${d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</small>`; };
export const header = (title, sub, extra) => `<div class="hdr"><button class="back" data-back>‹</button><img class="hlogo" src="img/logo_small.png" alt=""><h1>${esc(title)}</h1>${sub ? `<span class="sub">${esc(sub)}</span>` : ''}${extra || ''}<div class="clk">${clockHtml()}</div></div>`;
setInterval(() => { document.querySelectorAll('.hdr .clk').forEach((n) => { n.innerHTML = clockHtml(); }); }, 15000);
export function wireBack(screen, nav) { const b = screen.el.querySelector('[data-back]'); if (b) b.onclick = () => nav.pop(); }
export const initials = (n) => esc(String(n || '?').trim().slice(0, 2).toUpperCase());
export const logoHtml = (it, cls) => (it.logo ? `<img class="lg" src="${esc(it.logo)}" loading="lazy" onerror="this.outerHTML='<div class=lg>${initials(it.name)}</div>'">` : `<div class="lg">${initials(it.name)}</div>`);
