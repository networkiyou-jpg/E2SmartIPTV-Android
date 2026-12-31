import { Screen, nav, menu, prompt, toast, confirm, message, focusKey, setFocus } from '../ui.js';
import { esc } from '../util.js';
import { _, loadLang } from '../i18n.js';
import { settings, SPEC, THEMES } from '../store.js';
import { kv } from '../native.js';
import { app } from '../app.js';
import { header, wireBack, DISCLAIMER } from './common.js';
import { CategoriesScreen } from './categories.js';
import { ActivationScreen } from './activation.js';

export function applyTheme() {
  const t = THEMES[settings.get('theme')] || THEMES.dark; const r = document.documentElement.style;
  r.setProperty('--accent', t[0]); r.setProperty('--accent2', t[1]); r.setProperty('--sub', t[2]); r.setProperty('--base', t[3]);
  r.setProperty('--fs', { small: 0.88, normal: 1, large: 1.18, xlarge: 1.35 }[settings.get('font_size')] || 1);
  document.documentElement.dataset.theme = settings.get('theme');
  r.setProperty('--bg', `url(../img/bg_${settings.get('theme') in THEMES ? settings.get('theme') : 'dark'}.jpg)`);
  r.setProperty('--panel', settings.get('transparency') === 'on' ? 'rgba(255,255,255,.06)' : 'rgba(40,52,72,1)');
}
const B = [[true, 'On'], [false, 'Off']];
const ROWS = [
  ['sec', 'Appearance'],
  ['language', 'Language', [['ar', 'العربية'], ['en', 'English']]],
  ['theme', 'Theme', Object.keys(THEMES).map((k) => [k, k[0].toUpperCase() + k.slice(1)])],
  ['font_size', 'Font size', [['small', 'Small'], ['normal', 'Normal'], ['large', 'Large'], ['xlarge', 'Extra large']]],
  ['transparency', 'Transparency', [['on', 'On'], ['off', 'Off']]],
  ['show_logos', 'Channel logos', B],
  ['infobar_style', 'Infobar style', [['glass', 'Glass'], ['cinema', 'Cinema'], ['slim', 'Slim'], ['e2smart', 'E2Smart']]],
  ['infobar_timeout', 'Infobar timeout', [[3, '3 s'], [5, '5 s'], [8, '8 s'], [10, '10 s'], [15, '15 s'], [20, '20 s'], [0, 'Always']]],
  ['sec', 'Playback'],
  ['live_format', 'Live stream format', [['ts', 'MPEG-TS'], ['m3u8', 'HLS (m3u8)']]],
  ['auto_fallback', 'Auto fallback format', B], ['play_timeout', 'Start timeout', [[10, '10 s'], [20, '20 s'], [30, '30 s'], [45, '45 s']]],
  ['user_agent', 'User-Agent', 'text'], ['restore_previous', 'Resume last channel', B], ['resume_vod', 'Resume movies/episodes', B],
  ['strict_ssl', 'Strict SSL certificates', B],
  ['sec', 'Content'],
  ['channel_sort', 'Channel order', [['provider', 'Provider'], ['name', 'Name'], ['number', 'Number']]], ['hide_empty_categories', 'Hide empty categories', B],
  ['epg_auto', 'Load XMLTV guide', B], ['epg_days', 'Guide days', [[1, '1'], [2, '2'], [3, '3'], [5, '5'], [7, '7']]],
  ['sec', 'Subtitles'],
  ['subtitle_lang', 'Subtitle language', [['ara', 'العربية'], ['eng', 'English'], ['fre', 'Français'], ['spa', 'Español']]], ['audio_lang', 'Audio language', [['ara', 'العربية'], ['eng', 'English'], ['fre', 'Français']]],
  ['translate_to', 'Translate subtitles to', [['ar', 'العربية'], ['en', 'English'], ['fr', 'Français'], ['es', 'Español']]],
  ['os_apikey', 'OpenSubtitles API key', 'text'], ['os_user', 'OpenSubtitles user', 'text'], ['os_pass', 'OpenSubtitles password', 'secret'],
  ['sec', 'Tools'],
  ['@cats', 'Show / hide Live categories'], ['@license', 'License & Activation'], ['@reset', 'Reset settings'],
];
export class SettingsScreen extends Screen {
  mount() { this.setFooter([['BACK', 'Back']]); this.draw(); }
  show() { this.draw(); }
  val(k, opts) {
    const v = settings.get(k);
    if (opts === 'text') return String(v || '—').slice(0, 28);
    if (opts === 'secret') return v ? '••••' : '—';
    const o = (opts || []).find((x) => x[0] === v); return o ? _(o[1]) : String(v);
  }
  draw() {
    const keep = this.el.querySelector('.focus'); const ki = keep ? keep.dataset.i : null; const st = this.el.querySelector('.form') ? this.el.querySelector('.form').scrollTop : 0;
    this.el.innerHTML = header(_('Settings')) + `<div class="form">${ROWS.map((r, i) => r[0] === 'sec' ? `<div class="srow sec">${esc(_(r[1]))}</div>` : `<div class="srow f" data-i="${i}"><span class="k">${esc(_(r[1]))}</span><span class="v">${r[0][0] === '@' ? '›' : esc(this.val(r[0], r[2]))}</span></div>`).join('')}</div>`;
    wireBack(this, nav);
    this.el.querySelectorAll('.srow.f').forEach((n) => { n.onclick = () => this.edit(+n.dataset.i); });
    this.el.querySelector('.form').scrollTop = st;
    setFocus(this.el, (ki && this.el.querySelector(`[data-i="${ki}"]`)) || this.el.querySelector('.srow.f'));
  }
  async edit(i) {
    const [k, label, opts] = ROWS[i];
    if (k === '@cats') { if (!app.sub) return toast(_('Add a subscription first')); return nav.push(new CategoriesScreen('live')); }
    if (k === '@license') return nav.push(new ActivationScreen());
    if (k === '@reset') { if (await confirm(_('Reset all settings to defaults?'))) { kv.remove('settings'); Object.keys(SPEC).forEach((x) => settings.set(x, SPEC[x])); await loadLang(settings.get('language')); applyTheme(); this.draw(); } return; }
    if (opts === 'text' || opts === 'secret') { const v = await prompt(_(label), opts === 'secret' ? '' : String(settings.get(k) || '')); if (v != null) { settings.set(k, v.trim()); this.draw(); } return; }
    const v = await menu(_(label), opts.map(([val, l]) => ({ label: _(l), value: val })), settings.get(k));
    if (v === undefined) return;
    settings.set(k, v);
    if (k === 'language') { await loadLang(v); }
    if (['theme', 'font_size', 'transparency', 'language'].includes(k)) applyTheme();
    this.draw();
  }
  key(k) { if (k === 'BACK') { nav.pop(); return true; } return focusKey(this.el, k); }
}
export class AboutScreen extends Screen {
  mount() {
    this.setFooter([['BACK', 'Back']]);
    this.el.innerHTML = header(_('About')) + `<div class="form"><div class="big">Mouad IPTV Player</div><div class="kv"><b>${_('Version')}</b><span>${esc(app.version || '')}</span><b>${_('Developer')}</b><span>Mouad</span><b>Telegram</b><span>@Kingsharing1</span><b>${_('Platform')}</b><span>Android</span></div>
      <p style="color:var(--sub);padding:10px 16px;line-height:1.6">${_('IPTV player for Xtream Codes and M3U subscriptions: live TV with EPG, catch-up, movies, series, favorites, recording and subtitles.')}</p><div class="legal"><b>${_('Legal notice')}</b><p>${esc(_(DISCLAIMER))}</p></div></div>`;
    wireBack(this, nav);
  }
  key(k) { if (k === 'BACK') { nav.pop(); return true; } return false; }
}
