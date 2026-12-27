// Online subtitles (OpenSubtitles.com) + SRT/VTT parsing + Google translate (gtx).
import { http } from './native.js';
import { settings } from './store.js';
import { kv } from './native.js';

const API = 'https://api.opensubtitles.com/api/v1';
const UA = 'E2SmartIPTV v1.0';
export function parseSrt(text) {
  const cues = [];
  const blocks = text.replace(/\r/g, '').replace(/^\uFEFF/, '').split(/\n\n+/);
  const tm = (s) => { const m = /(?:(\d+):)?(\d+):(\d+)[,.](\d+)/.exec(s); return m ? ((+m[1] || 0) * 3600 + +m[2] * 60 + +m[3]) * 1000 + +m[4].padEnd(3, '0').slice(0, 3) : 0; };
  for (const b of blocks) {
    const lines = b.split('\n'); const i = lines.findIndex((l) => l.includes('-->'));
    if (i < 0) continue;
    const [a, z] = lines[i].split('-->');
    const t = lines.slice(i + 1).join('\n').replace(/<[^>]+>/g, '').replace(/\{\\[^}]*\}/g, '').trim();
    if (t) cues.push({ s: tm(a), e: tm(z), t });
  }
  return cues;
}
async function os(path, opts) {
  const key = settings.get('os_apikey');
  if (!key) throw new Error('os_apikey');
  const headers = Object.assign({ 'Api-Key': key, 'User-Agent': UA, 'Content-Type': 'application/json', Accept: 'application/json' }, (opts && opts.headers) || {});
  const r = await http({ url: API + path, method: (opts && opts.method) || 'GET', headers, body: opts && opts.body, timeout: 20000 });
  if (!r.ok) throw new Error(r.error || 'network');
  let j = {}; try { j = JSON.parse(r.text); } catch (e) { /* */ }
  if (r.status >= 400) throw new Error(j.message || 'http_' + r.status);
  return j;
}
async function token() {
  const u = settings.get('os_user'), p = settings.get('os_pass');
  if (!u || !p) return '';
  const j = await os('/login', { method: 'POST', body: JSON.stringify({ username: u, password: p }) });
  return j.token || '';
}
export async function searchSubs(title, lang) {
  const q = title.replace(/[._]/g, ' ').replace(/\b(19|20)\d{2}\b.*$/, '').replace(/\bS\d{1,2}\s*E\d{1,3}\b.*$/i, '').trim();
  const j = await os(`/subtitles?query=${encodeURIComponent(q)}&languages=${encodeURIComponent(lang || 'ar')}&order_by=download_count`);
  return (j.data || []).map((d) => ({ id: d.attributes.files && d.attributes.files[0] && d.attributes.files[0].file_id, name: d.attributes.release || d.attributes.feature_details.title, lang: d.attributes.language, dl: d.attributes.download_count })).filter((x) => x.id);
}
export async function downloadSub(fileId) {
  const tk = await token();
  const j = await os('/download', { method: 'POST', body: JSON.stringify({ file_id: fileId, sub_format: 'srt' }), headers: tk ? { Authorization: 'Bearer ' + tk } : {} });
  if (!j.link) throw new Error(j.message || 'no_link');
  const r = await http({ url: j.link, timeout: 30000 });
  if (!r.ok || r.status >= 400) throw new Error('download');
  return parseSrt(r.text);
}
/** Translate cue texts with Google gtx (batched). */
export async function translateCues(cues, target, progress) {
  const out = cues.map((c) => Object.assign({}, c));
  const B = 25;
  for (let i = 0; i < out.length; i += B) {
    const batch = out.slice(i, i + B);
    const joined = batch.map((c) => c.t.replace(/\n/g, ' ')).join('\n§\n');
    const r = await http({ url: 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=' + encodeURIComponent(target) + '&dt=t', method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'q=' + encodeURIComponent(joined), timeout: 20000 });
    if (!r.ok || r.status >= 400) throw new Error('translate');
    let txt = ''; try { txt = JSON.parse(r.text)[0].map((x) => x[0]).join(''); } catch (e) { throw new Error('translate'); }
    const parts = txt.split(/\n?\s*§\s*\n?/);
    batch.forEach((c, k) => { if (parts[k] && parts[k].trim()) c.t = parts[k].trim(); });
    if (progress) progress(Math.min(100, Math.round(((i + B) / out.length) * 100)));
  }
  return out;
}
