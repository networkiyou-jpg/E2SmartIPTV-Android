import { esc } from '../util.js';
import { _ } from '../i18n.js';
export const header = (title, sub, extra) => `<div class="hdr"><button class="back" data-back>‹</button><h1>${esc(title)}</h1>${sub ? `<span class="sub">${esc(sub)}</span>` : ''}${extra || ''}</div>`;
export function wireBack(screen, nav) { const b = screen.el.querySelector('[data-back]'); if (b) b.onclick = () => nav.pop(); }
export const initials = (n) => esc(String(n || '?').trim().slice(0, 2).toUpperCase());
export const logoHtml = (it, cls) => (it.logo ? `<img class="lg" src="${esc(it.logo)}" loading="lazy" onerror="this.outerHTML='<div class=lg>${initials(it.name)}</div>'">` : `<div class="lg">${initials(it.name)}</div>`);
