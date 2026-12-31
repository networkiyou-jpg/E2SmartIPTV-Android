// Football scores (ESPN public JSON, no key) + goal watcher.
import { http, notify } from './native.js';
import { jsonStore } from './store.js';
import { _ } from './i18n.js';

const BASE = 'https://site.api.espn.com/apis/site/v2/sports/soccer';
export const fb = jsonStore('football', { teams: {}, alerts: 'fav' });   // alerts: off | fav | all
const cache = {};

export const ymd = (d) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;

async function getJson(url, ttl) {
  const c = cache[url];
  if (c && Date.now() - c.t < ttl) return c.v;
  const r = await http({ url, timeout: 15000, maxBytes: 8 * 1024 * 1024 });
  if (!r || !r.ok || r.status >= 400) throw new Error((r && r.error) || 'HTTP ' + (r && r.status));
  const v = JSON.parse(r.text); cache[url] = { t: Date.now(), v }; return v;
}

function team(c) {
  const t = c.team || {};
  return { id: String(t.id || c.id || ''), name: t.shortDisplayName || t.displayName || t.name || '?', full: t.displayName || t.name || '', logo: t.logo || (t.logos && t.logos[0] && t.logos[0].href) || '', score: c.score != null ? Number(c.score) : null };
}

export function parseBoard(j) {
  const lg = {};
  for (const l of j.leagues || []) lg[String(l.id)] = l.name || l.abbreviation || '';
  const out = [];
  for (const ev of j.events || []) {
    const comp = (ev.competitions || [])[0]; if (!comp) continue;
    const cs = comp.competitors || [];
    const h = cs.find((x) => x.homeAway === 'home') || cs[0], a = cs.find((x) => x.homeAway === 'away') || cs[1];
    if (!h || !a) continue;
    const st = (ev.status || comp.status || {}), ty = st.type || {};
    const lid = (/~l:(\d+)/.exec(ev.uid || '') || [])[1];
    out.push({
      id: String(ev.id), date: new Date(ev.date).getTime(), state: ty.state || 'pre',   // pre | in | post
      clock: st.displayClock || '', detail: ty.shortDetail || ty.detail || '',
      league: (ev.league && ev.league.name) || (lid && lg[lid]) || (comp.league && comp.league.name) || (ev.season && ev.season.slug) || _('Other'),
      home: team(h), away: team(a),
    });
  }
  return out;
}

export async function board(date, fresh) {
  return parseBoard(await getJson(`${BASE}/all/scoreboard?dates=${ymd(date)}`, fresh ? 0 : 30000));
}

export async function summary(id) {
  const j = await getJson(`${BASE}/all/summary?event=${encodeURIComponent(id)}`, 20000);
  const events = [];
  for (const k of j.keyEvents || j.plays || []) {
    const t = ((k.type && (k.type.text || k.type.type)) || '').toString();
    if (!/goal|card|penalty|own/i.test(t)) continue;
    events.push({ min: (k.clock && k.clock.displayValue) || '', type: t, text: k.shortText || k.text || '', team: (k.team && (k.team.displayName || k.team.name)) || '' });
  }
  const stats = [];
  const teams = (j.boxscore && j.boxscore.teams) || [];
  if (teams.length === 2) {
    const m0 = {}; (teams[0].statistics || []).forEach((s) => { m0[s.label || s.name] = s.displayValue; });
    for (const s of teams[1].statistics || []) { const k = s.label || s.name; if (m0[k] != null) stats.push([k, m0[k], s.displayValue]); }
  }
  return { events, stats: stats.slice(0, 12) };
}

export const LEAGUES = [
  ['eng.1', 'Premier League'], ['esp.1', 'La Liga'], ['ita.1', 'Serie A'], ['ger.1', 'Bundesliga'], ['fra.1', 'Ligue 1'],
  ['uefa.champions', 'UEFA Champions League'], ['uefa.europa', 'UEFA Europa League'], ['uefa.europa.conf', 'UEFA Conference League'],
  ['por.1', 'Liga Portugal'], ['ned.1', 'Eredivisie'], ['bel.1', 'Belgian Pro League'], ['tur.1', 'Süper Lig'], ['sco.1', 'Scottish Premiership'],
  ['eng.2', 'EFL Championship'], ['ksa.1', 'Saudi Pro League'], ['mar.1', 'Botola Pro (Morocco)'], ['egy.1', 'Egyptian Premier League'],
  ['alg.1', 'Ligue 1 (Algeria)'], ['tun.1', 'Ligue 1 (Tunisia)'], ['qat.1', 'Qatar Stars League'], ['uae.1', 'UAE Pro League'],
  ['usa.1', 'MLS'], ['bra.1', 'Brasileirão'], ['arg.1', 'Argentine Primera'], ['caf.champions', 'CAF Champions League'],
  ['fifa.world', 'FIFA World Cup'], ['uefa.euro', 'UEFA Euro'], ['caf.nations', 'Africa Cup of Nations'], ['conmebol.america', 'Copa América'],
];

export async function teamsOf(slug) {
  const j = await getJson(`${BASE}/${slug}/teams`, 3600000);
  const list = [];
  for (const sp of j.sports || []) for (const lg of sp.leagues || []) for (const t of lg.teams || []) {
    const x = t.team || t; list.push({ id: String(x.id), name: x.shortDisplayName || x.displayName || x.name, full: x.displayName || x.name, logo: (x.logos && x.logos[0] && x.logos[0].href) || '' });
  }
  return list.sort((a, b) => a.name.localeCompare(b.name));
}

export async function standings(slug) {
  const j = await getJson(`https://site.api.espn.com/apis/v2/sports/soccer/${slug}/standings`, 300000);
  const groups = [];
  const walk = (node) => {
    if (node.standings && node.standings.entries) {
      const rows = node.standings.entries.map((e) => {
        const st = {}; (e.stats || []).forEach((x) => { st[x.name] = x.displayValue != null ? x.displayValue : x.value; });
        const t = e.team || {};
        return { rank: Number(st.rank || 0), name: t.shortDisplayName || t.displayName || '?', logo: (t.logos && t.logos[0] && t.logos[0].href) || t.logo || '',
          p: st.gamesPlayed, w: st.wins, d: st.ties, l: st.losses, gd: st.pointDifferential, pts: st.points };
      }).sort((a, b) => (a.rank || 99) - (b.rank || 99));
      groups.push({ name: node.name || '', rows });
    }
    (node.children || []).forEach(walk);
  };
  walk(j);
  return groups;
}

export const isFav = (t) => !!fb.data.teams[t.id];
export function toggleFav(t) {
  if (fb.data.teams[t.id]) delete fb.data.teams[t.id]; else fb.data.teams[t.id] = t.name;
  fb.save(); return !!fb.data.teams[t.id];
}

// ---------- goal watcher (runs while the app is open) ----------
let timer = 0, last = null;
function banner(text) {
  let b = document.getElementById('goalbar');
  if (!b) { b = document.createElement('div'); b.id = 'goalbar'; document.body.appendChild(b); }
  b.textContent = text; b.classList.add('on');
  clearTimeout(b._t); b._t = setTimeout(() => b.classList.remove('on'), 7000);
}
async function poll() {
  const mode = fb.data.alerts;
  if (mode === 'off') return;
  let list; try { list = await board(new Date(), true); } catch (e) { return; }
  const now = {};
  for (const m of list) {
    now[m.id] = [m.home.score, m.away.score];
    if (!last || m.state !== 'in' || !last[m.id]) continue;
    const [ph, pa] = last[m.id];
    if ((m.home.score || 0) <= (ph || 0) && (m.away.score || 0) <= (pa || 0)) continue;
    if (mode === 'fav' && !isFav(m.home) && !isFav(m.away)) continue;
    const scorer = (m.home.score || 0) > (ph || 0) ? m.home.name : m.away.name;
    const text = `⚽ ${_('GOAL')} ${scorer}  ${m.home.name} ${m.home.score} - ${m.away.score} ${m.away.name}  ${m.clock}`;
    banner(text); notify(_('Goal!'), text);
  }
  last = now;
}
export function startWatch() { stopWatch(); if (fb.data.alerts === 'off') return; last = null; poll(); timer = setInterval(poll, 45000); }
export function stopWatch() { if (timer) clearInterval(timer); timer = 0; }
