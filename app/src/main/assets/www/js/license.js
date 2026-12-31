// Port of core/license.py + utils/rsa_verify.py (same signed protocol, WebCrypto instead of pure-Python RSA).
import { kv, http, deviceInfo } from './native.js';
import { randHex, sha256Hex } from './util.js';

const VERSION = '1.0.31';
export class LicenseFailure extends Error { constructor(code) { super(code); this.code = code; } }

export const DISPLAY = {
  trial: 'TRIAL ACTIVE', active: 'LICENSE ACTIVE', expired: 'TRIAL EXPIRED', license_expired: 'LICENSE EXPIRED', license_disabled: 'INVALID LICENSE',
  invalid: 'INVALID LICENSE', blocked: 'DEVICE BLOCKED', verify_needed: 'SERVER UNAVAILABLE', unregistered: 'ACTIVATION REQUIRED', unconfigured: 'NOT CONFIGURED',
};
export const STATE_TEXT = {
  'TRIAL ACTIVE': 'The free trial is active', 'LICENSE ACTIVE': 'The license is active (lifetime)', 'TRIAL EXPIRED': 'The free trial has ended: enter an activation code',
  'LICENSE EXPIRED': 'The license has expired: enter a new activation code', 'INVALID LICENSE': 'The license is not valid on this device: press Check License or enter a code',
  'DEVICE BLOCKED': 'This device is blocked by the seller', 'SERVER UNAVAILABLE': 'The license server cannot be reached: check the internet connection',
  'ACTIVATION REQUIRED': 'Activation is required: connect to the internet to start the trial or enter a code', 'NOT CONFIGURED': 'Licensing is not configured in this build (developer version)',
};
export const ERROR_TEXT = {
  network: 'The license server cannot be reached (internet connection?)', invalid_code: 'Wrong activation code', code_other_device: 'This activation code belongs to another device',
  code_used: 'This activation code was already used', code_cancelled: 'This activation code was cancelled', code_disabled: 'This activation code is disabled',
  already_active: 'This device already has an active license', fingerprint_mismatch: 'The license belongs to other hardware', device_blocked: 'This device is blocked',
  rate_limited: 'Too many attempts, try again later', bad_signature: 'Invalid answer from the license server', https_required: 'The license server must use HTTPS',
  recovery_limit: 'Too many re-registrations of this device: contact the seller', not_configured: 'Licensing is not configured in this build (developer version)',
};

const b64ToBytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
function bigToB64Url(n) {
  let hex = n.toString(16); if (hex.length % 2) hex = '0' + hex;
  const bytes = hex.match(/../g).map((h) => parseInt(h, 16));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
/** Same canonical JSON as Python json.dumps(sort_keys=True, separators=(",",":"), ensure_ascii=True). */
export function canonical(v) {
  const enc = (x) => {
    if (x === null || typeof x !== 'object') {
      if (typeof x === 'string') return JSON.stringify(x).replace(/[\u007f-\uffff]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
      return JSON.stringify(x);
    }
    if (Array.isArray(x)) return '[' + x.map(enc).join(',') + ']';
    return '{' + Object.keys(x).sort().map((k) => enc(k) + ':' + enc(x[k])).join(',') + '}';
  };
  return enc(v);
}
export function payloadOf(doc) {
  let p = doc && doc.payload;
  if (typeof p === 'string') p = JSON.parse(p);
  return p && typeof p === 'object' ? p : null;
}

export class LicenseManager {
  constructor(cfg) {
    this.url = String(cfg.SERVER_URL || '').replace(/\/+$/, '');
    this.apiStyle = cfg.API_STYLE || 'php';
    this.pem = String(cfg.PUBLIC_KEY_PEM || '').trim();
    this.nStr = String(cfg.PUBLIC_KEY_N || '0'); this.eStr = String(cfg.PUBLIC_KEY_E || '65537');
    this.key = null; this.doc = null; this.payload = null; this.maxSeen = 0; this.maxLocal = 0; this.lastCheck = 0; this.lastError = ''; this.invalidToken = false; this.checking = false;
  }
  get configured() { return !!(this.url && ((this.nStr && this.nStr !== '0') || this.pem)); }
  async init() {
    const di = deviceInfo();
    this.model = String(di.model || 'Android').slice(0, 40);
    const aid = di.androidId || 'unknown';
    this.fp = await sha256Hex(['e2smart-android-fp-v1', aid, di.model, di.brand].join('|'));
    const h = await sha256Hex('mac|' + aid);
    this.mac = '02:' + h.slice(0, 10).match(/../g).join(':');       // pseudo MAC (Android hides the real one)
    let id; try { id = JSON.parse(kv.get('lic_identity')); } catch (e) { id = null; }
    if (!id || id.device_id.length !== 32 || id.device_key.length !== 64) { id = { device_id: randHex(16), device_key: randHex(32), created: Math.floor(Date.now() / 1000) }; kv.set('lic_identity', JSON.stringify(id)); }
    this.identity = id;
    if (this.configured) {
      try {
        let nb, eb;
        if (this.pem) { const k = parsePem(this.pem); nb = k.n; eb = k.e; } else { nb = BigInt(this.nStr), eb = BigInt(this.eStr); }
        this.key = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: bigToB64Url(nb), e: bigToB64Url(eb), alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
      } catch (e) { this.key = null; }
    }
    await this.loadToken();
    return this;
  }
  get deviceId() { return this.identity.device_id; }
  deviceIdDisplay() { return this.deviceId.toUpperCase().match(/.{1,4}/g).join('-'); }
  async verifyDoc(doc, nonce) {
    try {
      if (!doc || typeof doc !== 'object' || !this.key) return false;
      const pl = doc.payload;
      const data = new TextEncoder().encode(typeof pl === 'string' ? pl : canonical(pl));
      if (!(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', this.key, b64ToBytes(doc.sig), data))) return false;
      const p = payloadOf(doc) || {};
      if (p.device_id !== this.deviceId || p.fp !== this.fp) return false;
      return nonce == null || p.nonce === nonce;
    } catch (e) { return false; }
  }
  async loadToken() {
    let t; try { t = JSON.parse(kv.get('lic_token')); } catch (e) { t = null; }
    if (!t) return;
    if (await this.verifyDoc(t.doc)) {
      this.doc = t.doc; this.payload = payloadOf(t.doc);
      this.maxSeen = Math.max(+t.max_seen || 0, +this.payload.server_time); this.lastCheck = +t.last_check || 0; this.maxLocal = +t.max_local || 0;
    } else this.invalidToken = true;
  }
  saveToken() { kv.set('lic_token', JSON.stringify({ doc: this.doc, max_seen: this.maxSeen, last_check: this.lastCheck, max_local: this.maxLocal })); }
  now() {
    const t = Math.floor(Date.now() / 1000);
    if (t > this.maxLocal + 600 && this.doc) { this.maxLocal = t; this.saveToken(); }
    return Math.max(t, this.maxSeen, this.maxLocal);
  }
  state() {
    if (!this.configured) return { kind: 'unconfigured', allowed: true };
    if (!this.doc) return { kind: this.invalidToken ? 'invalid' : 'unregistered', allowed: false, error: this.lastError };
    const p = this.payload, now = this.now();
    const st = { kind: p.status, allowed: false, trial_start: p.trial_start, trial_end: p.trial_end, activated_at: p.activated_at || 0, license: p.license, error: this.lastError,
      server_time: p.server_time, offline_until: p.offline_until, last_check: this.lastCheck, expires_at: p.expires_at || 0 };
    if (p.status === 'trial') {
      if (now >= p.trial_end) st.kind = 'expired';
      else if (now > p.offline_until) st.kind = 'verify_needed';
      else { st.allowed = true; st.days_left = Math.max(0, Math.floor((p.trial_end - now + 86399) / 86400)); }
    } else if (p.status === 'active') {
      if (p.expires_at && now >= p.expires_at) st.kind = 'license_expired';
      else if (now > p.offline_until) st.kind = 'verify_needed';
      else { st.allowed = true; if (p.expires_at) st.days_left = Math.max(0, Math.floor((p.expires_at - now + 86399) / 86400)); }
    }
    return st;
  }
  allowed() { return this.state().allowed; }
  needsCheck() { if (!this.configured) return false; if (!this.doc) return true; return this.now() >= this.payload.check_after || this.state().kind !== 'active'; }
  endpoint(action) { return this.apiStyle === 'v1' ? `${this.url}/api/v1/${action}` : `${this.url}/api/index.php?action=${action}`; }
  async post(action, data) {
    const url = this.endpoint(action);
    let host = ''; try { host = new URL(url).hostname.toLowerCase(); } catch (e) { /* */ }
    if (!url.startsWith('https://') && host !== '127.0.0.1' && host !== 'localhost') throw new LicenseFailure('https_required');
    // answers are RSA-signed, so a device without CA certificates may still talk to the server (insecure:true)
    let r = await http({ url, method: 'POST', body: JSON.stringify(data), headers: { 'Content-Type': 'application/json', 'User-Agent': 'E2SmartIPTV/' + VERSION }, timeout: 15000 });
    if (!r.ok && /cert|ssl|handshake/i.test(r.error || '')) r = await http({ url, method: 'POST', body: JSON.stringify(data), headers: { 'Content-Type': 'application/json' }, timeout: 15000, insecure: true });
    if (!r.ok) throw new LicenseFailure('network');
    let j = null; try { j = JSON.parse(r.text); } catch (e) { /* */ }
    if (r.status >= 400) throw new LicenseFailure((j && j.error) || 'http_' + r.status);
    if (!j) throw new LicenseFailure('network');
    return j;
  }
  async request(action, extra) {
    const nonce = randHex(16);
    const data = Object.assign({ device_id: this.deviceId, device_key: this.identity.device_key, mac: this.mac, fingerprint: this.fp, model: this.model, version: VERSION, nonce }, extra || {});
    const doc = await this.post(action, data);
    if (!(await this.verifyDoc(doc, nonce))) throw new LicenseFailure('bad_signature');
    const payload = payloadOf(doc);
    this.doc = { payload: doc.payload, sig: doc.sig }; this.payload = payload; this.invalidToken = false;
    this.maxSeen = Math.max(this.maxSeen, +payload.server_time); this.lastCheck = Math.floor(Date.now() / 1000); this.lastError = '';
    this.saveToken();
    return this.state();
  }
  async check() {
    if (!this.configured) return this.state();
    this.checking = true;
    try { return await this.request('hello'); } catch (e) { this.lastError = e.code || 'network'; return this.state(); } finally { this.checking = false; }
  }
  async activate(code) {
    if (!this.configured) throw new LicenseFailure('not_configured');
    return this.request('activate', { code: String(code || '').trim().slice(0, 60) });
  }
}
export function displayState(st) {
  if (st.kind === 'unregistered' && st.error === 'network') return 'SERVER UNAVAILABLE';
  return DISPLAY[st.kind] || 'ACTIVATION REQUIRED';
}
/** Reads n and e from a PEM public key (SPKI "BEGIN PUBLIC KEY" or PKCS#1 "BEGIN RSA PUBLIC KEY"). */
function parsePem(pem) {
  const b64 = String(pem).replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const buf = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const tlv = (pos) => {
    const tag = buf[pos]; let len = buf[pos + 1], hdr = 2;
    if (len & 0x80) { const nb = len & 0x7f; len = 0; for (let i = 0; i < nb; i++) len = len * 256 + buf[pos + 2 + i]; hdr = 2 + nb; }
    return { tag, start: pos + hdr, end: pos + hdr + len };
  };
  const big = (t) => { let v = 0n; for (let i = t.start; i < t.end; i++) v = (v << 8n) | BigInt(buf[i]); return v; };
  const pkcs1 = (pos) => { const seq = tlv(pos); const a = tlv(seq.start); const b = tlv(a.end); return { n: big(a), e: big(b) }; };
  const top = tlv(0); const first = tlv(top.start);
  if (first.tag === 0x02) return pkcs1(0);                       // PKCS#1
  const bits = tlv(first.end);                                    // SPKI: AlgorithmIdentifier, BIT STRING
  return pkcs1(bits.start + 1);
}

export async function loadLicense() {
  let cfg = {};
  try { cfg = await (await fetch('license_config.json')).json(); } catch (e) { cfg = {}; }
  return new LicenseManager(cfg).init();
}
