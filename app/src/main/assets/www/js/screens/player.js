import { Screen, nav, setTransparent, menu, prompt, toast, confirm, progress, message } from '../ui.js';
import { el, esc, fmtDur, hm, now, humanSize } from '../util.js';
import { _ } from '../i18n.js';
import { settings, favs, hist } from '../store.js';
import { player, onPlayerEvent, rec, keepAwake } from '../native.js';
import { listings, nowNext } from '../epg.js';
import { app } from '../app.js';
import { supportsCatchup, buildCatchupUrl, catchupDays } from '../catchup.js';
import { xtClient } from '../provider.js';
import * as subtitles from '../subtitles.js';

const STYLES = [['glass', 'Glass'], ['cinema', 'Cinema'], ['slim', 'Slim'], ['e2smart', 'E2Smart']];
const ASPECTS = [['fit', 'Fit'], ['fill', 'Fill / crop'], ['stretch', 'Stretch'], ['zoom', 'Zoom']];

/** ctx: {kind:'live'|'vod'|'catchup', title, items?, idx?, url, ua, referer, startMs, resumeKey, item, episodes?, epIdx?, sub} */
export class PlayerScreen extends Screen {
  constructor(ctx) {
    super(); this.ctx = ctx; this.transparent = true; this.noFooter = true;
    this.pos = 0; this.dur = 0; this.playing = true; this.live = ctx.kind === 'live'; this.digits = ''; this.lastItem = null; this.tried = {}; this.cues = null; this.speed = 1; this.aspect = 0;
  }
  mount() {
    this.el.innerHTML = `<div class="pl"><div class="spin on">${esc(_('Loading…'))}</div><div class="zap"></div><div class="osd"></div>
      <div class="subs" style="position:absolute;left:6%;right:6%;bottom:14%;text-align:center;font-size:1.5em;color:#fff;text-shadow:0 0 6px #000,0 0 3px #000;white-space:pre-line"></div>
      <div class="ib"></div><div class="tc"></div></div>`;
    this.pl = this.el.querySelector('.pl'); this.ib = this.el.querySelector('.ib'); this.spin = this.el.querySelector('.spin'); this.zapEl = this.el.querySelector('.zap'); this.osd = this.el.querySelector('.osd'); this.subEl = this.el.querySelector('.subs');
    this.bindTouch(this.el.querySelector('.tc'));
    this.unsub = onPlayerEvent((e) => this.onEvent(e));
    keepAwake(true);
    player.rect(0, 0, 0, 0);          // full screen (the live preview may have left a small window)
    this.start();
  }
  /** Tap = show/hide the bar; horizontal swipe = seek (movies); double tap left/right = -/+10 s. */
  bindTouch(tc) {
    let d = null, lastTap = 0, lastX = 0;
    tc.addEventListener('pointerdown', (e) => { d = { x: e.clientX, y: e.clientY, t: Date.now(), moved: false }; });
    tc.addEventListener('pointermove', (e) => {
      if (!d) return; const dx = e.clientX - d.x, dy = e.clientY - d.y;
      if (Math.abs(dx) > 25 && Math.abs(dx) > Math.abs(dy) * 1.5 && !this.live && this.dur) { d.moved = true; const t = Math.max(0, Math.min(this.dur, this.pos + (dx / tc.clientWidth) * 180000)); this.osdMsg((dx > 0 ? '⏩ ' : '⏪ ') + fmtDur(t / 1000)); d.target = t; }
    });
    tc.addEventListener('pointerup', (e) => {
      if (!d) return; const dd = d; d = null;
      if (dd.moved && dd.target != null) { player.seek(dd.target); this.showInfo(); return; }
      if (Math.abs(e.clientX - dd.x) > 20 || Math.abs(e.clientY - dd.y) > 20) return;
      const t = Date.now();
      if (t - lastTap < 350 && !this.live) { const fwd = e.clientX > tc.clientWidth / 2; player.seekRel(fwd ? 10000 : -10000); this.osdMsg(fwd ? '⏩ 10s' : '⏪ 10s'); lastTap = 0; return; }
      lastTap = t; clearTimeout(this.tapT); this.tapT = setTimeout(() => { if (lastTap === t) this.toggleInfo(); }, this.live ? 0 : 360);
    });
    tc.addEventListener('pointercancel', () => { d = null; });
  }
  /** Drag on the progress bar to seek (movies / catch-up). */
  bindBar() {
    const bar = this.ib.querySelector('.prg .pbar'); if (!bar) return;
    let drag = false;
    const frac = (e) => { const r = bar.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
    const show = (e) => { const f = frac(e); bar.firstElementChild.style.width = f * 100 + '%'; const pp = this.ib.querySelector('.pp'); if (pp) pp.textContent = fmtDur((f * this.dur) / 1000); return f; };
    bar.addEventListener('pointerdown', (e) => { if (!this.dur) return; drag = true; this.dragging = true; bar.setPointerCapture(e.pointerId); show(e); e.stopPropagation(); clearTimeout(this.hideT); });
    bar.addEventListener('pointermove', (e) => { if (drag) show(e); });
    const end = (e) => { if (!drag) return; drag = false; this.dragging = false; const f = frac(e); player.seek(f * this.dur); this.pos = f * this.dur; this.showInfo(); };
    bar.addEventListener('pointerup', end); bar.addEventListener('pointercancel', () => { drag = false; this.dragging = false; });
  }
  destroy() {
    this.unsub && this.unsub(); keepAwake(false); this.saveResume(true); player.rect(0, 0, 0, 0); player.stop();
    clearTimeout(this.hideT); clearTimeout(this.digT);
  }
  show() { setTransparent(true); }
  // ---------- playback ----------
  curItem() { const c = this.ctx; return c.items ? c.items[c.idx] : c.item; }
  start() {
    const c = this.ctx; const it = this.curItem();
    this.pos = 0; this.dur = 0; this.cues = null; this.subEl.textContent = '';
    if (it && it.key) hist.add(it);
    this.url = c.url || (it && it.url);
    this.cur = it; this.showInfo(); this.spin.classList.add('on');
    let startMs = c.startMs || 0;
    if (!startMs && c.resumeKey && settings.get('resume_vod')) { const r = hist.getResume(c.resumeKey); if (r) startMs = r.pos; }
    player.load({ url: this.url, ua: (it && it.ua) || settings.get('user_agent'), headers: it && it.referer ? { Referer: it.referer } : undefined, startMs, insecure: !settings.get('strict_ssl') });
    this.startedAt = Date.now(); this.errTimer = clearTimeout(this.errTimer);
    this.errTimer = setTimeout(() => { if (this.spin.classList.contains('on') && !this.pos) this.fail('timeout'); }, settings.get('play_timeout') * 1000);
    this.fillInfo();
  }
  fail(why) {
    const it = this.curItem(); const fmt = settings.get('live_format');
    if (settings.get('auto_fallback') && this.live && it && it.sid && it.url && !this.tried[it.key] && /\.(ts|m3u8)$/.test(it.url.split('?')[0])) {
      this.tried[it.key] = 1; const alt = it.url.endsWith('.ts') ? it.url.replace(/\.ts$/, '.m3u8') : it.url.replace(/\.m3u8$/, '.ts');
      toast(_('Trying another format…')); this.ctx.url = alt; player.load({ url: alt, ua: it.ua || settings.get('user_agent'), insecure: !settings.get('strict_ssl') }); return;
    }
    this.spin.classList.remove('on'); toast(_('Playback failed') + (why ? ' (' + why + ')' : ''));
  }
  onEvent(e) {
    if (e.ev === 'state') { if (e.state === 'buffering') this.spin.classList.add('on'); else if (e.state === 'ready') { this.spin.classList.remove('on'); clearTimeout(this.errTimer); } else if (e.state === 'ended') this.ended(); }
    else if (e.ev === 'playing') { this.playing = e.playing; if (e.playing) this.spin.classList.remove('on'); this.updateInfo(); }
    else if (e.ev === 'pos') { this.pos = e.pos; this.dur = e.dur > 0 ? e.dur : 0; this.live = !this.dur && this.ctx.kind !== 'vod'; if (e.pos > 0) { this.spin.classList.remove('on'); clearTimeout(this.errTimer); } this.updateInfo(); this.tickSubs(); if (!this.live && Date.now() - (this.lastSave || 0) > 10000) this.saveResume(); }
    else if (e.ev === 'error') this.fail(e.msg || e.code);
    else if (e.ev === 'video') this.vsize = e;
  }
  saveResume(final) {
    this.lastSave = Date.now();
    if (this.ctx.resumeKey && this.dur) hist.setResume(this.ctx.resumeKey, this.pos, this.dur);
  }
  ended() {
    if (this.ctx.episodes) return this.step(1);
    if (this.ctx.kind === 'vod') { this.saveResume(); nav.pop(); }
  }
  step(d) {
    const c = this.ctx;
    if (c.episodes) { const n = c.epIdx + d; if (n < 0 || n >= c.episodes.length) { toast(d > 0 ? _('No more episodes') : _('First episode')); return; } this.saveResume(); c.epIdx = n; const ep = c.episodes[n]; c.url = ep.url; c.title = ep.label; c.resumeKey = ep.key; c.startMs = 0; c.item = ep.item; this.start(); return; }
    if (c.items) {
      let n = c.idx + d; if (n < 0) n = c.items.length - 1; if (n >= c.items.length) n = 0;
      this.prevIdx = c.idx; c.idx = n; c.url = null; c.kind = 'live'; this.live = true; this.start(); this.flashZap(c.items[n].num || n + 1);
    }
  }
  flashZap(txt) { this.zapEl.textContent = txt; clearTimeout(this.zapT); this.zapT = setTimeout(() => { this.zapEl.textContent = ''; }, 1800); }
  // ---------- infobar ----------
  showInfo(sticky) {
    this.ib.className = 'ib on ' + settings.get('infobar_style'); this.fillInfo();
    clearTimeout(this.hideT);
    const t = settings.get('infobar_timeout');
    if (t > 0 && !sticky) this.hideT = setTimeout(() => this.hideInfo(), t * 1000);
  }
  hideInfo() { this.ib.classList.remove('on'); }
  toggleInfo() { this.ib.classList.contains('on') ? this.hideInfo() : this.showInfo(); }
  async fillInfo() {
    const it = this.cur || {}; const c = this.ctx;
    const flags = (it.key && favs.inAny(it.key) ? '★ ' : '') + (it.catchup ? '↺ ' : '') + (this.recording ? '⏺ ' : '');
    const src = [c.kind === 'live' ? _('Live') : c.kind === 'catchup' ? _('Catch-up') : _('Video'), settings.get('player_engine') || 'ExoPlayer', this.vsize ? `${this.vsize.w}×${this.vsize.h}` : ''].filter(Boolean).join(' · ');
    const logo = it.logo && settings.get('show_logos') ? `<img src="${esc(it.logo)}" style="max-width:100%;max-height:100%" onerror="this.remove()">` : esc((c.title || '?').trim().slice(0, 2).toUpperCase());
    this.ib.innerHTML = `<div class="row1"><div class="lg">${logo}</div><div style="flex:1;min-width:0"><div class="ttl">${(it.num ? it.num + '. ' : '')}${esc(c.title || it.name || '')}</div><div class="src">${esc(flags + src)}</div></div><div class="ib-clock">${hm(now())}</div></div>
      <div class="prg"><span class="pp">0:00</span><div class="pbar"><i style="width:0"></i></div><span class="pd"></span></div>
      <div class="nn"><span class="nw"></span><span class="nx"></span></div><div class="tiles7"></div><div class="ctl"><button data-k="PREV">⏮</button><button data-k="REW">⏪</button><button data-k="PLAYPAUSE">${this.playing ? '⏸' : '▶'}</button><button data-k="FF">⏩</button><button data-k="NEXT">⏭</button><button data-k="RED">⏺</button><button data-k="GREEN">🔊</button><button data-k="YELLOW">CC</button><button data-k="BLUE">⚙</button></div>`;
    this.ib.querySelectorAll('.ctl button').forEach((b) => { b.onclick = (ev) => { ev.stopPropagation(); this.key(b.dataset.k); this.showInfo(); }; });
    this.bindBar();
    this.updateInfo();
    if (this.live && it.key && app.sub) {
      const list = await listings(app.sub, it, 6); const { cur, nxt } = nowNext(list);
      if (this.cur === it) {
        this.epgCur = cur;
        const nw = this.ib.querySelector('.nw'), nx = this.ib.querySelector('.nx');
        if (nw) nw.textContent = cur ? `${hm(cur.start)} ${cur.title}` : ''; if (nx) nx.textContent = nxt ? `${_('Next')}: ${hm(nxt.start)} ${nxt.title}` : '';
      }
    }
  }
  async updateInfo() {
    const ib = this.ib; if (!ib.classList.contains('on')) return;
    const pp = ib.querySelector('.pp'), pd = ib.querySelector('.pd'), bar = ib.querySelector('.pbar i'); if (!pp) return;
    const pb = ib.querySelector('[data-k="PLAYPAUSE"]'); if (pb) pb.textContent = this.playing ? '⏸' : '▶';
    if (this.dragging) return;
    if (this.dur) { pp.textContent = fmtDur(this.pos / 1000); pd.textContent = fmtDur(this.dur / 1000); bar.style.width = Math.min(100, (this.pos / this.dur) * 100) + '%'; }
    else if (this.live && this.epgCur) { const e = this.epgCur, t = now(); pp.textContent = hm(e.start); pd.textContent = hm(e.stop); bar.style.width = Math.max(0, Math.min(100, ((t - e.start) / (e.stop - e.start)) * 100)) + '%'; }
    else { pp.textContent = this.playing ? '▶' : '⏸'; pd.textContent = ''; bar.style.width = '0'; }
    const t7 = ib.querySelector('.tiles7');
    if (t7 && settings.get('infobar_style') === 'e2smart') {
      if (!this.infoAt || Date.now() - this.infoAt > 2500) { this.infoAt = Date.now(); this.info = await player.info(); }
      const i = this.info || {};
      const mb = (n) => (n ? (n / 1e6).toFixed(1) + ' Mb/s' : '–');
      const tile = (k, v) => `<div class="t7"><small>${k}</small><b>${esc(v)}</b></div>`;
      t7.innerHTML = tile(_('Bitrate'), mb(i.vbitrate)) + tile(_('Video'), i.w ? `${i.w}×${i.h}${i.fps ? ' ' + Math.round(i.fps) : ''}` : '–') + tile(_('Codec'), (i.vcodec || '').replace(/^video\//, '') || '–')
        + tile(_('Audio'), ((i.acodec || '').replace(/^audio\//, '') + (i.channels ? ' ' + i.channels + 'ch' : '')) || '–') + tile(_('Engine'), 'ExoPlayer') + tile(_('Speed'), this.speed + '×') + tile(_('Time'), hm(now()));
    }
  }
  tickSubs() {
    if (!this.cues) return; const p = this.pos; let t = '';
    for (const c of this.cues) { if (c.s <= p && c.e > p) { t = c.t; break; } }
    if (this.subEl.textContent !== t) this.subEl.textContent = t;
  }
  osdMsg(t) { this.osd.textContent = t; this.osd.classList.add('on'); clearTimeout(this.osdT); this.osdT = setTimeout(() => this.osd.classList.remove('on'), 1800); }
  // ---------- keys ----------
  key(k, rep) {
    const c = this.ctx; const live = this.live;
    if (/^[0-9]$/.test(k) && live && c.items) { this.digits += k; this.flashZap(this.digits); clearTimeout(this.digT); this.digT = setTimeout(() => this.goNumber(), 1500); return true; }
    switch (k) {
      case 'BACK': if (this.ib.classList.contains('on') && settings.get('infobar_timeout') !== 0) { this.hideInfo(); return true; } nav.pop(); return true;
      case 'OK': if (live) { this.ib.classList.contains('on') ? this.channelPanel() : this.showInfo(); } else this.togglePause(); return true;
      case 'PLAYPAUSE': this.togglePause(); return true;
      case 'PLAY': player.resume(); return true; case 'PAUSE': player.pause(); return true; case 'STOP': nav.pop(); return true;
      case 'UP': case 'CHUP': if (c.items || (!live && c.episodes && k === 'CHUP')) this.step(1); else this.showInfo(); return true;
      case 'DOWN': case 'CHDN': if (c.items || (!live && c.episodes && k === 'CHDN')) this.step(-1); else this.showInfo(); return true;
      case 'NEXT': this.step(1); return true; case 'PREV': this.step(-1); return true;
      case 'LEFT': if (!live) { player.seekRel(rep ? -60000 : -10000); this.showInfo(); this.osdMsg('⏪ 10s'); } else this.showInfo(); return true;
      case 'RIGHT': if (!live) { player.seekRel(rep ? 60000 : 10000); this.showInfo(); this.osdMsg('⏩ 10s'); } else this.showInfo(); return true;
      case 'REW': player.seekRel(-30000); this.showInfo(); return true; case 'FF': player.seekRel(30000); this.showInfo(); return true;
      case 'INFO': this.toggleInfo(); return true;
      case 'LAST': if (this.prevIdx != null && c.items) { const p = this.prevIdx; this.prevIdx = c.idx; c.idx = p; c.url = null; this.start(); } return true;
      case 'RED': case 'RECORD': this.recordMenu(); return true;
      case 'GREEN': this.trackMenu('audio'); return true;
      case 'YELLOW': this.subsMenu(); return true;
      case 'BLUE': case 'MENU': this.optionsMenu(); return true;
      case 'EPG': this.epgMenu(); return true;
    }
    return false;
  }
  togglePause() { if (this.playing) { player.pause(); this.osdMsg('⏸'); } else { player.resume(); this.osdMsg('▶'); } this.showInfo(); }
  goNumber() {
    const n = parseInt(this.digits, 10); this.digits = ''; this.zapEl.textContent = '';
    const items = this.ctx.items; let i = items.findIndex((x) => x.num === n); if (i < 0) i = n - 1;
    if (i >= 0 && i < items.length) { this.prevIdx = this.ctx.idx; this.ctx.idx = i; this.ctx.url = null; this.start(); } else toast(_('No such channel'));
  }
  async channelPanel() {
    const items = this.ctx.items; if (!items) return;
    const opts = items.slice(Math.max(0, this.ctx.idx - 200), this.ctx.idx + 300).map((x) => ({ label: (x.num ? x.num + '  ' : '') + x.name, value: x }));
    const v = await menu(_('Channels'), opts, this.curItem());
    if (v) { this.prevIdx = this.ctx.idx; this.ctx.idx = items.indexOf(v); this.ctx.url = null; this.start(); }
  }
  async trackMenu(type) {
    const tr = (await player.tracks()).filter((t) => t.type === type);
    if (!tr.length) return toast(type === 'audio' ? _('No audio tracks') : _('No subtitle tracks'));
    const opts = tr.map((t) => ({ label: `${t.label || t.lang || '#'} ${t.lang && t.label ? '(' + t.lang + ')' : ''} ${t.mime ? '· ' + t.mime.split('/').pop() : ''}${t.channels ? ' ' + t.channels + 'ch' : ''}${t.supported === false ? ' ✗' : ''}`, value: t, check: t.selected }));
    if (type === 'text') opts.unshift({ label: _('Off'), value: 'off' });
    const v = await menu(type === 'audio' ? _('Audio track') : _('Subtitles'), opts);
    if (v === 'off') player.selectTrack('text', -1, -1); else if (v) player.selectTrack(type, v.g, v.t);
  }
  async subsMenu() {
    const v = await menu(_('Subtitles'), [{ label: _('Embedded subtitle tracks'), value: 'emb' }, { label: _('Search online (OpenSubtitles)'), value: 'os' }, { label: _('Translate current online subtitle'), value: 'tr' }, { label: _('Turn off online subtitle'), value: 'off' }]);
    if (v === 'emb') return this.trackMenu('text');
    if (v === 'off') { this.cues = null; this.subEl.textContent = ''; return; }
    if (v === 'tr') {
      if (!this.cues) return toast(_('Load an online subtitle first'));
      const p = progress(_('Translating…')); try { this.cues = await subtitles.translateCues(this.cues, settings.get('translate_to'), (n) => p.set(n + '%', n)); p.close(); toast(_('Done')); } catch (e) { p.close(); toast(_('Translation failed')); }
      return;
    }
    if (v === 'os') {
      if (!settings.get('os_apikey')) return message(_('Enter your OpenSubtitles API key in Settings first'));
      const q = await prompt(_('Search subtitles'), (this.ctx.title || '').replace(/\[.*?\]/g, '').trim()); if (!q) return;
      const lg = settings.get('subtitle_lang') === 'ara' ? 'ar' : (settings.get('subtitle_lang') || 'ar').slice(0, 2);
      try {
        toast(_('Searching…')); const res = await subtitles.searchSubs(q, lg);
        if (!res.length) return toast(_('No subtitles found'));
        const pick = await menu(_('Results'), res.slice(0, 30).map((r) => ({ label: r.name, hint: r.lang + ' · ' + r.dl, value: r }))); if (!pick) return;
        toast(_('Downloading…')); this.cues = await subtitles.downloadSub(pick.id); toast(_('Subtitle loaded'));
      } catch (e) { toast(_('Subtitle error') + ': ' + e.message); }
    }
  }
  async recordMenu() {
    const it = this.curItem() || {}; const id = it.key || this.url; const st = rec.status().find((r) => r.id === id && r.running);
    if (st) { const ok = await confirm(_('Stop recording?') + '\n' + humanSize(st.bytes)); if (ok) { rec.stop(id); this.recording = false; toast(_('Recording stopped')); this.fillInfo(); } return; }
    if (!this.live && this.ctx.kind !== 'catchup') { /* VOD can be recorded too (raw copy) */ }
    const v = await menu(_('Record'), [{ label: _('Until stopped'), value: 0 }, { label: '30 ' + _('minutes'), value: 30 }, { label: '1 ' + _('hour'), value: 60 }, { label: '2 ' + _('hours'), value: 120 }, { label: '3 ' + _('hours'), value: 180 }]);
    if (v == null) return;
    const r = rec.start({ id, name: this.ctx.title || it.name || 'channel', url: this.url, ua: it.ua || settings.get('user_agent'), minutes: v });
    if (r.ok) { this.recording = true; toast(_('Recording started')); this.fillInfo(); } else toast(_('Cannot record') + ': ' + (r.error === 'no_space' ? _('not enough space') : r.error));
  }
  async epgMenu() {
    const it = this.curItem(); if (!it || !app.sub || !this.live) return;
    const list = (await listings(app.sub, it, 20)).filter((p) => p.stop > now() - 6 * 3600);
    if (!list.length) return toast(_('No EPG data'));
    const cu = supportsCatchup(it); const t = now();
    const v = await menu(_('Programme guide'), list.map((p) => ({ label: `${hm(p.start)}-${hm(p.stop)}  ${p.title}`, hint: p.start < t && cu ? '↺' : '', value: p, check: p.start <= t && p.stop > t })));
    if (!v) return;
    if (v.start < t && cu) this.playCatchup(v); else toast(v.desc || v.title);
  }
  playCatchup(p) {
    const it = this.curItem(); const xt = app.sub && app.sub.type === 'xtream' ? xtClient(app.sub) : null;
    const url = buildCatchupUrl(it, p.start, p.stop, xt);
    if (!url) return toast(_('Catch-up not available'));
    nav.push(new PlayerScreen({ kind: 'catchup', title: `${it.name} · ${p.title}`, url, item: it, sub: app.sub, resumeKey: '' }));
  }
  async optionsMenu() {
    const it = this.curItem() || {};
    const opts = [{ label: _('Aspect ratio'), value: 'aspect' }, { label: _('Playback speed'), value: 'speed' }, { label: _('Infobar style'), value: 'style' }, { label: _('Audio track'), value: 'audio' }, { label: _('Subtitles'), value: 'subs' }, { label: _('Record'), value: 'rec' }];
    if (it.key) opts.splice(2, 0, { label: favs.inAny(it.key) ? _('Remove from favorites') : _('Add to favorites'), value: 'fav' });
    if (this.live && supportsCatchup(it)) opts.push({ label: _('Catch-up / programme guide'), value: 'epg' });
    const v = await menu(_('Options'), opts);
    if (v === 'aspect') { const a = await menu(_('Aspect ratio'), ASPECTS.map(([k, l]) => ({ label: _(l), value: k })), ASPECTS[this.aspect][0]); if (a) { this.aspect = ASPECTS.findIndex((x) => x[0] === a); player.aspect(a); } }
    else if (v === 'speed') { const s = await menu(_('Playback speed'), [0.5, 0.75, 1, 1.25, 1.5, 2].map((x) => ({ label: x + '×', value: x })), this.speed); if (s) { this.speed = s; player.speed(s); } }
    else if (v === 'style') { const s = await menu(_('Infobar style'), STYLES.map(([k, l]) => ({ label: l, value: k })), settings.get('infobar_style')); if (s) { settings.set('infobar_style', s); this.showInfo(); } }
    else if (v === 'fav') { const lists = favs.lists(); let id = 'default'; if (lists.length > 1) { id = await menu(_('Favorite list'), lists.map((l) => ({ label: l.name, value: l.id }))); if (!id) return; } toast(favs.toggle(id, it.key) ? '★ ' + _('Added') : _('Removed')); this.fillInfo(); }
    else if (v === 'audio') this.trackMenu('audio'); else if (v === 'subs') this.subsMenu(); else if (v === 'rec') this.recordMenu(); else if (v === 'epg') this.epgMenu();
  }
}
export function openPlayer(ctx) { nav.push(new PlayerScreen(ctx)); }
