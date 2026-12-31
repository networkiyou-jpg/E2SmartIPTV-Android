// Bridge to the Android shell (Java). In a normal browser (tests / development) a small mock is used instead.
const A = window.Android || null;
export const isAndroid = !!A;

let nextId = 1;
const callbacks = {};
window.__cb = (id, json) => {
  const f = callbacks[id];
  if (f) { delete callbacks[id]; try { f(JSON.parse(json)); } catch (e) { f({ ok: false, error: String(e) }); } }
};

function call(method, ...args) {
  const id = nextId++;
  const p = new Promise((res) => { callbacks[id] = res; });
  A[method](id, ...args);
  p.cancel = () => { try { A.cancel(id); } catch (e) { /* ignore */ } };
  return p;
}

// ---- storage -----------------------------------------------------------------
const mockKv = {};
export const kv = {
  get(k) {
    if (A) return A.kvGet(k);
    try { return localStorage.getItem('kv:' + k); } catch (e) { return mockKv[k] || null; }
  },
  set(k, v) {
    if (A) return A.kvSet(k, v);
    try { localStorage.setItem('kv:' + k, v); } catch (e) { mockKv[k] = v; }
  },
  remove(k) {
    if (A) return A.kvRemove(k);
    try { localStorage.removeItem('kv:' + k); } catch (e) { delete mockKv[k]; }
  },
};

// ---- device -------------------------------------------------------------------
export function deviceInfo() {
  if (A) { try { return JSON.parse(A.deviceInfo()); } catch (e) { /* fall through */ } }
  return { androidId: 'browser-' + (localStorage.getItem('kv:_bid') || (localStorage.setItem('kv:_bid', Math.random().toString(16).slice(2)), localStorage.getItem('kv:_bid'))),
    model: 'Browser', brand: 'Test', sdk: 0, tv: false, version: 'dev', recDir: '/tmp' };
}
export const toast = (m) => { if (A) A.toast(m); };
export const keepAwake = (on) => { if (A) A.keepAwake(on); };
export const phone = {
  start(lang) {
    if (A) { try { return JSON.parse(A.phoneStart(lang)); } catch (e) { return { ok: false, error: String(e) }; } }
    return { ok: true, url: 'http://192.168.1.10:8088', pin: '1234' };
  },
  stop() { if (A) A.phoneStop(); },
};
export const notify = (title, text) => { if (A) A.notify(title, text); };
export const exitApp = () => { if (A) A.exit(); };

// ---- HTTP ---------------------------------------------------------------------
const mockFiles = {};
/** req: {url, method, headers, body, ua, timeout, insecure, toFile, maxBytes}. Resolves {ok, status, text|file, error}. */
export function http(req) {
  if (A) return call('http', JSON.stringify(req));
  // browser mock
  const ctl = new AbortController();
  const p = (async () => {
    try {
      const headers = Object.assign({}, req.headers || {});
      const r = await fetch(req.url, { method: req.method || 'GET', headers, body: req.body || undefined, signal: ctl.signal });
      const text = await r.text();
      if (req.toFile && r.status < 400) { mockFiles[req.toFile] = text; return { ok: true, status: r.status, file: req.toFile, size: text.length }; }
      return { ok: true, status: r.status, text, size: text.length, url: r.url };
    } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  })();
  p.cancel = () => ctl.abort();
  return p;
}
export function epgBuild(req) {
  if (A) return call('epgBuild', JSON.stringify(req));
  return Promise.resolve({ ok: false, error: 'not_available' });
}
/** Response for a file saved by http({toFile}) / epgBuild. */
export async function readFile(name) {
  if (A) return fetch('/cache/' + encodeURIComponent(name));
  return new Response(mockFiles[name] || '');
}
export function deleteFile(name) { if (A) A.deleteCacheFile(name); else delete mockFiles[name]; }

// ---- player ---------------------------------------------------------------------
const listeners = new Set();
window.onPlayer = (json) => { let o; try { o = JSON.parse(json); } catch (e) { return; } listeners.forEach((f) => f(o)); };
export const onPlayerEvent = (f) => { listeners.add(f); return () => listeners.delete(f); };

const mockPlayer = { url: '', pos: 0, dur: 0, playing: false, timer: null, tracks: [], started: 0 };
function mockEmit(o) { window.onPlayer(JSON.stringify(o)); }
export const player = {
  load(o) {
    if (A) return A.playerLoad(JSON.stringify(o));
    clearInterval(mockPlayer.timer);
    Object.assign(mockPlayer, { url: o.url, pos: o.startMs || 0, dur: /movie|series/.test(o.url) ? 5400000 : 0, playing: true });
    setTimeout(() => { mockEmit({ ev: 'state', state: 'ready' }); mockEmit({ ev: 'playing', playing: true }); mockEmit({ ev: 'video', w: 1920, h: 1080 }); mockEmit({ ev: 'tracks' }); }, 30);
    mockPlayer.timer = setInterval(() => {
      if (mockPlayer.playing) mockPlayer.pos += 500;
      mockEmit({ ev: 'pos', pos: mockPlayer.pos, dur: mockPlayer.dur, buf: mockPlayer.pos + 3000, playing: mockPlayer.playing, live: !mockPlayer.dur });
    }, 500);
  },
  rect(x, y, w, h) { if (A) A.playerRect(x, y, w, h); },
  pause() { if (A) return A.playerPause(); mockPlayer.playing = false; mockEmit({ ev: 'playing', playing: false }); },
  resume() { if (A) return A.playerResume(); mockPlayer.playing = true; mockEmit({ ev: 'playing', playing: true }); },
  stop() { if (A) return A.playerStop(); clearInterval(mockPlayer.timer); mockPlayer.playing = false; },
  seek(ms) { if (A) return A.playerSeek(ms); mockPlayer.pos = Math.max(0, ms); },
  seekRel(ms) { if (A) return A.playerSeekRel(ms); mockPlayer.pos = Math.max(0, mockPlayer.pos + ms); },
  speed(s) { if (A) A.playerSpeed(s); },
  aspect(m) { if (A) A.playerAspect(m); },
  volume(v) { if (A) A.playerVolume(v); },
  selectTrack(type, g, t) { if (A) A.playerSelectTrack(type, g, t); },
  async tracks() {
    if (A) return call('playerTracks');
    return [{ type: 'audio', g: 0, t: 0, lang: 'ar', label: 'Arabic', mime: 'audio/ac3', channels: 6, selected: true, supported: true },
      { type: 'audio', g: 1, t: 0, lang: 'en', label: 'English', mime: 'audio/mp4a-latm', channels: 2, selected: false, supported: true },
      { type: 'text', g: 2, t: 0, lang: 'fr', label: '', mime: 'text/vtt', selected: false, supported: true }];
  },
  async info() {
    if (A) return call('playerInfo');
    return { w: 1920, h: 1080, fps: 25, vcodec: 'video/avc', vbitrate: 6200000, acodec: 'audio/ac3', channels: 6 };
  },
};

// ---- recording --------------------------------------------------------------------
const mockRec = { running: {}, files: [] };
export const rec = {
  start(o) {
    if (A) return JSON.parse(A.recStart(JSON.stringify(o)));
    mockRec.running[o.id] = { id: o.id, bytes: 1024, running: true, path: '/tmp/E2S_' + o.name + '.ts', error: '', elapsed: 1 };
    return { ok: true, path: mockRec.running[o.id].path };
  },
  stop(id) { if (A) return A.recStop(id); if (mockRec.running[id]) { mockRec.running[id].running = false; mockRec.files.unshift({ path: mockRec.running[id].path, name: mockRec.running[id].path.split('/').pop(), size: 5e6, time: Date.now() / 1000 }); } },
  status() { if (A) return JSON.parse(A.recStatus()); return Object.values(mockRec.running); },
  list() { if (A) return JSON.parse(A.recList()); return mockRec.files; },
  remove(path) { if (A) return A.recDelete(path); mockRec.files = mockRec.files.filter((f) => f.path !== path); return true; },
  free() { if (A) return A.freeBytes(); return 8e9; },
};
