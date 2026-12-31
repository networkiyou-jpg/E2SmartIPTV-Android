import { $, esc, el } from './util.js';
import { _ } from './i18n.js';
import { toast as nativeToast } from './native.js';

// ---------- keys ----------
const DOM_KEYS = { ArrowUp: 'UP', ArrowDown: 'DOWN', ArrowLeft: 'LEFT', ArrowRight: 'RIGHT', Enter: 'OK', ' ': 'OK', Escape: 'BACK', Backspace: 'BACK', PageUp: 'PGUP', PageDown: 'PGDN',
  F1: 'RED', F2: 'GREEN', F3: 'YELLOW', F4: 'BLUE', ContextMenu: 'MENU', MediaPlayPause: 'PLAYPAUSE', MediaStop: 'STOP', MediaTrackNext: 'NEXT', MediaTrackPrevious: 'PREV',
  MediaFastForward: 'FF', MediaRewind: 'REW', ChannelUp: 'CHUP', ChannelDown: 'CHDN', Info: 'INFO', Guide: 'EPG', MediaRecord: 'RECORD', ColorF0Red: 'RED', ColorF1Green: 'GREEN', ColorF2Yellow: 'YELLOW', ColorF3Blue: 'BLUE' };
let dispatcher = () => false;
export function setDispatcher(f) { dispatcher = f; }
export function dispatch(k, repeat) { return dispatcher(k, repeat); }
window.nativeKey = (name, repeat) => dispatch(name, !!repeat);
window.addEventListener('keydown', (e) => {
  const t = e.target;
  const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA');
  let k = DOM_KEYS[e.key] || (/^[0-9]$/.test(e.key) ? e.key : null);
  if (typing) { if (k === 'OK' && e.key === 'Enter') { dispatch('OK'); e.preventDefault(); } else if (k === 'BACK' && e.key === 'Escape') { dispatch('BACK'); e.preventDefault(); } else if (k === 'UP' || k === 'DOWN') { dispatch(k); e.preventDefault(); } return; }
  if (!k) return;
  if (dispatch(k, e.repeat)) e.preventDefault();
}, true);

// ---------- toast ----------
let toastT = 0;
export function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2600);
}

// ---------- focus (spatial navigation among .f elements) ----------
export function focusables(root) { return Array.from(root.querySelectorAll('.f')).filter((e) => e.offsetParent !== null && !e.classList.contains('disabled')); }
export function setFocus(root, node) {
  root.querySelectorAll('.f.focus').forEach((e) => e.classList.remove('focus'));
  if (node) { node.classList.add('focus'); node.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
}
export function currentFocus(root) { return root.querySelector('.f.focus'); }
export function moveFocus(root, dir) {
  const list = focusables(root); if (!list.length) return false;
  const cur = currentFocus(root);
  if (!cur || !list.includes(cur)) { setFocus(root, list[0]); return true; }
  const r = cur.getBoundingClientRect(); const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  let best = null, bs = Infinity;
  for (const n of list) {
    if (n === cur) continue;
    const b = n.getBoundingClientRect(); const nx = b.left + b.width / 2, ny = b.top + b.height / 2;
    const dx = nx - cx, dy = ny - cy;
    let ok = false, prim = 0, sec = 0;
    if (dir === 'UP') { ok = dy < -2; prim = -dy; sec = Math.abs(dx); }
    else if (dir === 'DOWN') { ok = dy > 2; prim = dy; sec = Math.abs(dx); }
    else if (dir === 'LEFT') { ok = dx < -2; prim = -dx; sec = Math.abs(dy); }
    else { ok = dx > 2; prim = dx; sec = Math.abs(dy); }
    if (!ok) continue;
    const s = prim + sec * 2.5;
    if (s < bs) { bs = s; best = n; }
  }
  if (best) { setFocus(root, best); return true; }
  return false;
}
export function focusKey(root, k) {
  if (k === 'OK') { const c = currentFocus(root); if (c) { c.click(); return true; } return false; }
  if (['UP', 'DOWN', 'LEFT', 'RIGHT'].includes(k)) return moveFocus(root, k) || true;
  return false;
}

export function setTransparent(on) { document.documentElement.classList.toggle('transparent', !!on); document.body.classList.toggle('transparent', !!on); }
// ---------- navigation stack ----------
export class Screen {
  constructor() { this.el = el('<div class="screen"></div>'); this.footer = []; this.transparent = false; }
  mount() {}            // called once when pushed
  show() {}             // every time it becomes the top
  hide() {}
  destroy() {}
  key(k) { return focusKey(this.el, k); }
  setFooter(items) { this.footer = items; if (nav.top() === this) renderFooter(this); }
}
export const nav = {
  stack: [],
  top() { return this.stack[this.stack.length - 1]; },
  push(s) {
    const prev = this.top(); if (prev) { prev.hide(); prev.el.classList.add('under'); }
    this.stack.push(s); $('#stack').appendChild(s.el);
    setTransparent(s.transparent);
    s.mount(); renderFooter(s); s.show();
    return s;
  },
  pop() {
    if (this.stack.length <= 1) return false;
    const s = this.stack.pop(); s.hide(); s.destroy(); s.el.remove();
    const t = this.top(); t.el.classList.remove('under');
    setTransparent(t.transparent);
    renderFooter(t); t.show(); return true;
  },
  replace(s) { const old = this.stack.pop(); if (old) { old.hide(); old.destroy(); old.el.remove(); } this.stack.push(s); $('#stack').appendChild(s.el); setTransparent(s.transparent); s.mount(); renderFooter(s); s.show(); },
  reset(s) { while (this.stack.length) { const o = this.stack.pop(); o.hide(); o.destroy(); o.el.remove(); } this.push(s); },
};
export function renderFooter(s) {
  const f = $('#footer'); f.innerHTML = '';
  if (s.transparent && s.noFooter) { f.style.display = 'none'; return; }
  f.style.display = '';
  const colors = { RED: 'c-red', GREEN: 'c-green', YELLOW: 'c-yellow', BLUE: 'c-blue' };
  for (const [key, label] of s.footer || []) {
    const b = el(`<button class="fbtn ${colors[key] || ''}" data-k="${key}"><i></i><span>${esc(_(label))}</span></button>`);
    b.onclick = () => dispatch(key);
    f.appendChild(b);
  }
}

// ---------- modal layer ----------
const layers = [];
export function topLayer() { return layers[layers.length - 1]; }
function openLayer(node, keyFn, onClose) {
  const wrap = el('<div class="modal"><div class="box"></div></div>');
  wrap.firstChild.appendChild(node);
  $('#layer').appendChild(wrap);
  const L = { wrap, key: keyFn, close(v) { const i = layers.indexOf(L); if (i >= 0) layers.splice(i, 1); wrap.remove(); if (onClose) onClose(v); } };
  layers.push(L);
  wrap.addEventListener('click', (e) => { if (e.target === wrap) L.key('BACK'); });
  return L;
}
export function hasLayer() { return layers.length > 0; }
export function layerKey(k) { const L = topLayer(); return L ? (L.key(k), true) : false; }

/** options: [{label, value, hint?, check?}] -> Promise(value | undefined) */
export function menu(title, options, selected) {
  return new Promise((resolve) => {
    const node = el(`<div class="menu"><h3>${esc(title)}</h3><div class="mlist"></div></div>`);
    const list = node.querySelector('.mlist');
    let idx = Math.max(0, options.findIndex((o) => o.value === selected));
    const rows = options.map((o, i) => {
      const r = el(`<div class="mrow f"><span class="chk">${o.check ? '✓' : (o.value === selected ? '●' : '')}</span><span class="mlabel">${esc(o.label)}</span>${o.hint ? `<span class="mhint">${esc(o.hint)}</span>` : ''}</div>`);
      r.onclick = () => { L.close(o.value); }; list.appendChild(r); return r;
    });
    const sync = () => setFocus(node, rows[idx]);
    const L = openLayer(node, (k) => {
      if (k === 'UP') idx = Math.max(0, idx - 1); else if (k === 'DOWN') idx = Math.min(rows.length - 1, idx + 1);
      else if (k === 'PGUP') idx = Math.max(0, idx - 6); else if (k === 'PGDN') idx = Math.min(rows.length - 1, idx + 6);
      else if (k === 'OK') { L.close(options[idx].value); return; } else if (k === 'BACK' || k === 'MENU') { L.close(undefined); return; } else return;
      sync();
    }, resolve);
    sync();
  });
}
export function confirm(text, yes, no, focusYes) {
  return new Promise((resolve) => {
    const node = el(`<div class="dlg"><p>${esc(text)}</p><div class="btns"><button class="btn f">${esc(yes || _('Yes'))}</button><button class="btn f">${esc(no || _('No'))}</button></div></div>`);
    const [b1, b2] = node.querySelectorAll('button');
    const L = openLayer(node, (k) => { if (k === 'BACK') L.close(false); else focusKey(node, k); }, resolve);
    b1.onclick = () => L.close(true); b2.onclick = () => L.close(false);
    setFocus(node, focusYes ? b1 : b2);
  });
}
export function message(text) {
  return new Promise((resolve) => {
    const node = el(`<div class="dlg"><p>${esc(text)}</p><div class="btns"><button class="btn f">OK</button></div></div>`);
    const L = openLayer(node, (k) => { if (k === 'BACK' || k === 'OK') L.close(); }, resolve);
    node.querySelector('button').onclick = () => L.close(); setFocus(node, node.querySelector('button'));
  });
}
export function prompt(title, initial, opts) {
  opts = opts || {};
  return new Promise((resolve) => {
    const node = el(`<div class="dlg"><h3>${esc(title)}</h3><input class="inp f" type="${opts.password ? 'password' : (opts.number ? 'number' : 'text')}" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${esc(opts.placeholder || '')}"/><div class="btns"><button class="btn f">${esc(_('OK'))}</button><button class="btn f">${esc(_('Cancel'))}</button></div></div>`);
    const inp = node.querySelector('input'); inp.value = initial || '';
    const [ok, cancel] = node.querySelectorAll('button');
    const L = openLayer(node, (k) => {
      if (k === 'BACK') return L.close(undefined);
      if (k === 'OK' && document.activeElement === inp) { L.close(inp.value); return; }
      if (k === 'DOWN' && document.activeElement === inp) { inp.blur(); setFocus(node, ok); return; }
      if (k === 'UP' && document.activeElement !== inp) { setFocus(node, inp); inp.focus(); return; }
      focusKey(node, k);
    }, resolve);
    ok.onclick = () => L.close(inp.value); cancel.onclick = () => L.close(undefined);
    inp.addEventListener('focus', () => setFocus(node, inp));
    setFocus(node, inp); setTimeout(() => inp.focus(), 50);
  });
}
/** Progress dialog; returns {set(text), close(), cancelled} */
export function progress(title, onCancel) {
  const node = el(`<div class="dlg"><h3>${esc(title)}</h3><p class="ptxt">…</p><div class="bar"><i></i></div><div class="btns"><button class="btn f">${esc(_('Cancel'))}</button></div></div>`);
  const L = openLayer(node, (k) => { if (k === 'BACK' || k === 'OK') { P.cancelled = true; if (onCancel) onCancel(); L.close(); } }, null);
  const P = { cancelled: false, set(t, pct) { node.querySelector('.ptxt').textContent = t; if (pct != null) node.querySelector('.bar i').style.width = pct + '%'; }, close() { L.close(); } };
  node.querySelector('button').onclick = () => { P.cancelled = true; if (onCancel) onCancel(); L.close(); };
  setFocus(node, node.querySelector('button'));
  return P;
}

/** Dialog with custom HTML and a Cancel button; onCancel is called when it is dismissed by the user. */
export function waitBox(title, html, onCancel) {
  const node = el(`<div class="dlg phone"><h3>${esc(title)}</h3><div class="pbody">${html}</div><div class="btns"><button class="btn f">${esc(_('Cancel'))}</button></div></div>`);
  const L = openLayer(node, (k) => { if (k === 'BACK' || k === 'OK') { L.close(); if (onCancel) onCancel(); } }, null);
  node.querySelector('button').onclick = () => { L.close(); if (onCancel) onCancel(); };
  setFocus(node, node.querySelector('button'));
  return L;
}

// ---------- virtual list / grid ----------
export class VList {
  /** opts: {host, rowH, cellW, render(item,i)->html, onActivate, onFocus, cls} ; cellW => grid */
  constructor(opts) {
    Object.assign(this, { items: [], idx: 0, active: false, cols: 1 }, opts);
    this.host.classList.add('vl'); this.host.innerHTML = '<div class="vsp"></div>';
    this.sp = this.host.firstChild; this.nodes = new Map();
    this.host.addEventListener('scroll', () => this.draw());
    this.host.addEventListener('click', (e) => {
      const n = e.target.closest('.vi'); if (!n) return;
      const i = +n.dataset.i; this.idx = i; this.draw(); if (this.onFocus) this.onFocus(this.items[i], i);
      if (this.onTap) this.onTap(this.items[i], i); else if (this.onActivate) this.onActivate(this.items[i], i);
    });
    this.ro = new ResizeObserver(() => { this.layout(); }); this.ro.observe(this.host);
  }
  setItems(items, keep) { this.items = items || []; if (!keep) { this.idx = 0; this.host.scrollTop = 0; } this.idx = Math.min(this.idx, Math.max(0, this.items.length - 1)); this.layout(); if (this.onFocus && this.items.length && !keep) this.onFocus(this.items[this.idx], this.idx); }
  layout() {
    const w = this.host.clientWidth || 1;
    if (this.cellW) { this.cols = Math.max(1, Math.floor(w / this.cellW)); this.cw = w / this.cols; } else { this.cols = 1; this.cw = w; }
    const rows = Math.ceil(this.items.length / this.cols);
    this.sp.style.height = rows * this.rowH + 'px';
    this.nodes.forEach((n) => n.remove()); this.nodes.clear(); this.draw();
  }
  draw() {
    const h = this.host.clientHeight || 1, st = this.host.scrollTop;
    const r0 = Math.max(0, Math.floor(st / this.rowH) - 2), r1 = Math.ceil((st + h) / this.rowH) + 2;
    const i0 = r0 * this.cols, i1 = Math.min(this.items.length, r1 * this.cols);
    for (const [i, n] of this.nodes) if (i < i0 || i >= i1) { n.remove(); this.nodes.delete(i); }
    for (let i = i0; i < i1; i++) {
      let n = this.nodes.get(i);
      if (!n) {
        n = document.createElement('div'); n.className = 'vi'; n.dataset.i = i;
        n.style.cssText = `position:absolute;height:${this.rowH}px;width:${this.cw}px;top:${Math.floor(i / this.cols) * this.rowH}px;inset-inline-start:${(i % this.cols) * this.cw}px`;
        n.innerHTML = this.render(this.items[i], i); this.sp.appendChild(n); this.nodes.set(i, n);
      }
      n.classList.toggle('sel', i === this.idx); n.classList.toggle('focus', this.active && i === this.idx);
    }
  }
  refresh() { this.nodes.forEach((n) => n.remove()); this.nodes.clear(); this.draw(); }
  setActive(a) { this.active = a; this.draw(); }
  scrollToIdx() {
    const top = Math.floor(this.idx / this.cols) * this.rowH, h = this.host.clientHeight;
    if (top < this.host.scrollTop) this.host.scrollTop = top; else if (top + this.rowH > this.host.scrollTop + h) this.host.scrollTop = top + this.rowH - h;
  }
  current() { return this.items[this.idx]; }
  move(d) { const n = this.idx + d; if (n < 0 || n >= this.items.length) return false; this.setIdx(n); return true; }
  setIdx(n) { this.idx = Math.max(0, Math.min(this.items.length - 1, n)); this.scrollToIdx(); this.draw(); if (this.onFocus) this.onFocus(this.items[this.idx], this.idx); }
  /** returns true if consumed */
  key(k) {
    if (!this.items.length) return false;
    const rtl = document.documentElement.dir === 'rtl';
    const page = Math.max(1, Math.floor(this.host.clientHeight / this.rowH) - 1) * this.cols;
    if (k === 'UP') { if (this.idx - this.cols < 0) return false; this.setIdx(this.idx - this.cols); return true; }
    if (k === 'DOWN') { if (this.idx + this.cols >= this.items.length) { if (this.idx < this.items.length - 1 && this.cols > 1) this.setIdx(this.items.length - 1); return this.cols > 1; } this.setIdx(this.idx + this.cols); return true; }
    if (this.cols > 1 && (k === 'LEFT' || k === 'RIGHT')) {
      const d = (k === 'RIGHT') !== rtl ? 1 : -1; const n = this.idx + d;
      if (n < 0 || n >= this.items.length || Math.floor(n / this.cols) !== Math.floor(this.idx / this.cols)) return false;
      this.setIdx(n); return true;
    }
    if (k === 'PGUP') { this.setIdx(this.idx - page); return true; }
    if (k === 'PGDN') { this.setIdx(this.idx + page); return true; }
    if (k === 'OK') { if (this.onActivate) this.onActivate(this.items[this.idx], this.idx); return true; }
    return false;
  }
  destroy() { this.ro.disconnect(); }
}
