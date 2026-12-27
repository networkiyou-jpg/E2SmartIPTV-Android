import { kv } from './native.js';
let table = {};
let lang = 'en';
export async function loadLang(l) {
  lang = l || 'en';
  table = {};
  if (lang !== 'en') {
    try { table = await (await fetch('locale/' + lang + '.json')).json(); } catch (e) { table = {}; }
  }
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
}
export const getLang = () => lang;
export const isRtl = () => lang === 'ar';
/** _('English text', {n: 3}) with {n} placeholders; unknown strings fall back to English. */
export function _(s, params) {
  let t = (table && table[s]) || s;
  if (params) t = t.replace(/\{(\w+)\}/g, (m, k) => (params[k] != null ? params[k] : m));
  return t;
}
