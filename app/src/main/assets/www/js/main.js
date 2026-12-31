import { nav, setDispatcher, topLayer, layerKey, hasLayer, toast, confirm } from './ui.js';
import { $ } from './util.js';
import { loadLang, _ } from './i18n.js';
import { settings, subs } from './store.js';
import { refreshSub } from './provider.js';
import { deviceInfo } from './native.js';
import { app } from './app.js';
import { loadLicense } from './license.js';
import { HomeScreen } from './screens/home.js';
import { ActivationScreen, licenseAllows } from './screens/activation.js';
import { SubsScreen, addSubscription, loadWithProgress } from './screens/subs.js';
import { LiveScreen } from './screens/live.js';
import { VodScreen } from './screens/vod.js';
import { favoritesScreen, historyScreen, searchScreen, CatchupScreen, RecordingsScreen } from './screens/lists.js';
import { SettingsScreen, AboutScreen, applyTheme } from './screens/settings.js';
import { openPlayer } from './screens/player.js';
import { DISCLAIMER } from './screens/common.js';
import { MatchesScreen } from './screens/matches.js';
import { startWatch } from './football.js';
import { kv, exitApp } from './native.js';

function open(id) {
  app.sub = subs.active();
  switch (id) {
    case 'live': return nav.push(new LiveScreen());
    case 'movies': return nav.push(new VodScreen('movie'));
    case 'series': return nav.push(new VodScreen('series'));
    case 'favorites': return nav.push(favoritesScreen());
    case 'history': return nav.push(historyScreen());
    case 'search': return searchScreen().then((s) => s && nav.push(s));
    case 'catchup': return nav.push(new CatchupScreen());
    case 'recordings': return nav.push(new RecordingsScreen());
    case 'subs': return nav.push(new SubsScreen());
    case 'settings': return nav.push(new SettingsScreen());
    case 'activation': return nav.push(new ActivationScreen());
    case 'matches': return nav.push(new MatchesScreen());
    case 'about': return nav.push(new AboutScreen());
    case 'refresh': if (app.sub) loadWithProgress(app.sub); else toast(_('Add a subscription first')); return null;
  }
  return null;
}

async function boot() {
  const di = deviceInfo(); app.version = di.version;
  document.body.classList.toggle('tv', !!di.tv);
  await loadLang(settings.get('language')); applyTheme();
  app.sub = subs.active();
  app.license = await loadLicense();
  startWatch();
  // daily silent refresh of an Xtream subscription: the old content stays visible meanwhile
  try {
    const sub = subs.active();
    if (sub && sub.type === 'xtream' && sub.updated && Date.now() - sub.updated > 24 * 3600 * 1000 && navigator.onLine) {
      setTimeout(() => { refreshSub(sub, null, { soft: true }).catch(() => {}); }, 15000);
    }
  } catch (e) { /* ignore */ }
  setDispatcher((k, rep) => {
    if (hasLayer()) return layerKey(k);
    const s = nav.top(); if (!s) return false;
    if (s.key(k, rep)) return true;
    if (k === 'BACK') return nav.pop() || true;
    return false;
  });
  window.addEventListener('contextmenu', (e) => e.preventDefault());
  if (kv.get('terms_ok') !== '1') {
    for (;;) {
      if (await confirm(_('Legal notice') + '\n\n' + _(DISCLAIMER), _('I understand and agree'), _('Exit'), true)) { kv.set('terms_ok', '1'); break; }
      exitApp(); await new Promise((r) => setTimeout(r, 1500));
    }
  }
  const gate = () => { if (nav.top() instanceof ActivationScreen) { nav.reset(new HomeScreen(open)); } };
  const home = new HomeScreen(open);
  if (app.license.configured && !app.license.allowed()) { nav.push(home); nav.push(new ActivationScreen(gate)); } else nav.push(home);
  // license check in the background (registers the trial on first run)
  if (app.license.needsCheck()) app.license.check().then(() => { const t = nav.top(); if (t && t.draw && (t instanceof HomeScreen)) t.draw(); if (!app.license.allowed() && app.license.configured && !(nav.top() instanceof ActivationScreen)) nav.push(new ActivationScreen(gate)); else if (nav.top() instanceof ActivationScreen && app.license.allowed()) gate(); });
  if (!app.sub && (!app.license.configured || app.license.allowed())) setTimeout(() => { toast(_('Add your first subscription')); open('subs'); }, 400);
}
boot();
window.__app = { app, nav, open };
