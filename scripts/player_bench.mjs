// A bench for the player without a browser: the real player.js in plain Node, on a clock of its
// own, so an hour takes a moment. Written by the reviewer of Dec 29, 2026. Used by
// check_two_devices_fast.mjs. The page is a stand-in that accepts everything. What syncs (timers,
// requests, localStorage, page events, windows of one browser, the Back button's cache) is the
// player's own code, unchanged but for one line that hands out its functions. The Worker stores
// both documents as they come, so a plain store stands for it. It agreed with real Chrome
// (check_two_devices.mjs) wherever both were run, but it is no proof of what a browser does.
import fs from 'node:fs';
const compiled = new Map();
const ARGS = ['window', 'document', 'localStorage', 'sessionStorage', 'navigator', 'location', 'history', 'fetch', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'requestAnimationFrame', 'Date', 'Audio', 'MutationObserver', 'IntersectionObserver', 'DOMParser', 'CustomEvent', 'Event', 'MediaMetadata', 'YT', 'confirm', 'prompt', 'console', 'getComputedStyle', 'matchMedia', 'CSS'];
// `file`: the path of a player.js.
export function player(file) {
  if (compiled.has(file)) return compiled.get(file);
  let s = fs.readFileSync(file, 'utf8');
  const mark = "  if (document.readyState === 'loading') {\n    document.addEventListener('DOMContentLoaded', init);";
  if (s.split(mark).length !== 2) throw new Error('mark not found');
  const f = (n) => `get ${n}() { try { return ${n}; } catch (e) { return undefined; } }`;
  s = s.replace(mark, `  window.__t = { state, addToPlaylist, playNowCutInLine, removeFromPlaylist, clearPlaylist, saveCurrentAsSetlist, loadNamedSetlist, deleteNamedSetlist, loadNamedSetlists,
    reorder: (o) => { queueSortable = { toArray: () => o, destroy() {} }; handleQueueReorder(); }, ${['noted', 'line', 'agreed', 'heard', 'known', 'setlistChanges', 'memberUuid', 'pushTimer', 'sendWaits', 'readingSince', 'setlistsPushTimer'].map(f).join(', ')} };\n` + mark);
  const fn = new Function(...ARGS, s); compiled.set(file, fn); return fn;
}
const flush = () => new Promise((r) => setImmediate(r));
const noop = () => {};
function el(page, tag) {
  const kids = new Map(), hs = {}, cl = new Set();
  const e = { tagName: String(tag || 'div').toUpperCase(), children: [], childNodes: [], dataset: {}, style: { setProperty: noop, removeProperty: noop }, textContent: '', innerHTML: '', value: '', offsetWidth: 0, offsetHeight: 0, scrollTop: 0, hs,
    classList: { add: (...c) => c.forEach((x) => cl.add(x)), remove: (...c) => c.forEach((x) => cl.delete(x)), toggle: (c, f) => { const on = f === undefined ? !cl.has(c) : !!f; if (on) cl.add(c); else cl.delete(c); return on; }, contains: (c) => cl.has(c) },
    addEventListener: (k, f) => { (hs[k] = hs[k] || []).push(f); }, removeEventListener: noop, dispatchEvent: noop, appendChild: (c) => { e.children.push(c); return c; }, insertBefore: (c) => c, append: noop, prepend: noop, remove: noop, replaceWith: noop, replaceChildren: noop, insertAdjacentElement: noop, insertAdjacentHTML: noop, removeChild: noop, after: noop, before: noop,
    setAttribute: noop, getAttribute: () => null, removeAttribute: noop, hasAttribute: () => false, querySelectorAll: () => [], closest: () => null, matches: () => false, contains: () => false,
    querySelector: (s) => { if (!kids.has(s)) kids.set(s, el(page, 'div')); return kids.get(s); },
    getBoundingClientRect: () => ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }), focus: noop, blur: noop, click: noop, scrollIntoView: noop, scrollTo: noop, select: noop, cloneNode: () => el(page, tag), play: noop };
  return e;
}
let ids = 0;
export class World {
  constructor(side) { this.side = side; this.t = 1.9e12; this.t0 = this.t; this.q = []; this.n = 0; this.kv = new Map(); this.log = null; this.errors = []; }
  at(t, fn) { const e = { t: Math.max(t, this.t), n: this.n++, fn }; const q = this.q; let i = q.length; q.push(e); while (i > 0) { const j = (i - 1) >> 1; if (q[j].t < e.t || (q[j].t === e.t && q[j].n < e.n)) break; q[i] = q[j]; i = j; } q[i] = e; return e; }
  pop() { const q = this.q; const top = q[0]; const e = q.pop(); if (q.length) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= q.length) break; if (c + 1 < q.length && (q[c + 1].t < q[c].t || (q[c + 1].t === q[c].t && q[c + 1].n < q[c].n))) c++; if (e.t < q[c].t || (e.t === q[c].t && e.n < q[c].n)) break; q[i] = q[c]; i = c; } q[i] = e; } return top; }
  async wait(ms) { const end = this.t + ms; await flush(); while (this.q.length && this.q[0].t <= end) { const e = this.pop(); if (e.off) continue; this.t = e.t; e.fn(); await flush(); } this.t = end; }
  say(s) { if (this.log) this.log.push(((this.t - this.t0) / 1000).toFixed(2).padStart(7) + ' ' + s); }
  member() { return { uuid: 'aaaa' + String(++ids).padStart(4, '0') + '-1111-4111-8111-111111111111' }; }
  device(who, opt = {}) { return { name: opt.name || 'D' + (++ids), who, skew: opt.skew || 0, lat: opt.lat ?? 20, lag: opt.lag || 0, net: {}, ls: new Map(), pages: new Set(), edge: new Map(), sent: [], answerLost: false }; }
  // The store. `lag`: this device's place keeps a copy it has read for so long, and its own writes at once.
  get(d, k) { const c = d.edge.get(k); if (d.lag && c && this.t - c.at < d.lag) return c.v; const v = this.kv.get(k) ?? null; d.edge.set(k, { at: this.t, v }); return v; }
  put(d, k, v) { this.kv.set(k, v); d.edge.set(k, { at: this.t, v }); }
  list(who) { const v = this.kv.get('playlist:' + who.uuid); return v ? JSON.parse(v).queue.map((x) => x.slug) : null; }
  doc(who) { const v = this.kv.get('playlist:' + who.uuid); return v ? JSON.parse(v) : null; }
  sets(who) { const v = this.kv.get('setlists:' + who.uuid); const o = {}; if (v) for (const s of Object.values(JSON.parse(v).lists)) o[s.name] = s.songs.map((x) => x.slug); return o; }
}
class Page {
  constructor(w, d, url) {
    this.w = w; this.d = d; this.url = url; this.alive = true; this.frozen = false; this.held = []; this.hw = {}; this.hd = {}; this.answer = ''; this.buttons = []; this.audio = null; d.pages.add(this);
    const self = this; const on = (o) => (k, f) => { (o[k] = o[k] || []).push(f); };
    const later = (ms, f) => { const e = w.at(w.t + Math.max(0, ms || 0), () => { if (!self.alive || e.off) return; if (self.frozen) { self.held.push(() => { if (!e.off) f(); }); return; } self.run(f); }); return e; };
    const setT = (f, ms, ...a) => later(ms, () => f(...a)); const clearT = (e) => { if (e) e.off = true; };
    const document = { ...el(this, 'document'), body: el(this, 'body'), head: el(this, 'head'), documentElement: el(this, 'html'), title: 't', readyState: 'complete', visibilityState: 'visible', currentScript: null, cookie: '', querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, addEventListener: on(this.hd), removeEventListener: noop, dispatchEvent: noop, execCommand: noop, createElement: (t) => { const e = el(this, t); if (t === 'button') this.buttons.push(e); return e; }, createTextNode: () => el(this, 'text') };
    this.document = document;
    const ls = { getItem: (k) => (d.ls.has(k) ? d.ls.get(k) : null),
      setItem: (k, v) => { const old = d.ls.has(k) ? d.ls.get(k) : null; v = String(v); d.ls.set(k, v); if (old !== v) self.tell(k, old, v); }, removeItem: (k) => { const old = d.ls.has(k) ? d.ls.get(k) : null; d.ls.delete(k); if (old !== null) self.tell(k, old, null); } };
    class Audio { constructor() { this.paused = true; this.currentTime = 0; this.duration = 180; this.src = ''; this.volume = 1; this.h = {}; self.audio = this; } addEventListener(k, f) { (this.h[k] = this.h[k] || []).push(f); } fire(k) { (this.h[k] || []).forEach((f) => { try { f({ target: this }); } catch (e) { w.errors.push(e); } }); }
      play() { if (this.paused) { this.paused = false; later(0, () => { this.fire('play'); this.fire('playing'); }); this.tick(); } return Promise.resolve(); } tick() { const e = later(5000, () => { if (this.paused || this.now !== e) return; this.currentTime += 5; if (this.currentTime >= this.duration) { this.currentTime = 0; this.paused = true; this.fire('ended'); } else { this.fire('timeupdate'); this.tick(); } }); this.now = e; }
      pause() { if (!this.paused) { this.paused = true; later(0, () => this.fire('pause')); } } load() {} removeAttribute() { this.src = ''; } setAttribute() {} canPlayType() { return 'probably'; } }
    const window = { addEventListener: on(this.hw), removeEventListener: noop, dispatchEvent: noop, scrollTo: noop, confirm: () => true, prompt: () => self.answer, Sortable: undefined, innerWidth: 1200, innerHeight: 900 };
    this.window = window; window.window = window; window.document = document;
    const location = { pathname: url, search: '', hash: '', origin: 'https://site.example', href: 'https://site.example' + url, hostname: 'site.example', protocol: 'https:' }; window.location = location;
    const D = { now: () => Math.floor(w.t + d.skew) };
    const quiet = { log: noop, warn: noop, error: noop, info: noop };
    this.now = D.now;
    this.run(() => player(w.side)(window, document, ls, ls, { onLine: true, clipboard: null, userAgent: 'x' }, location, { pushState: noop, replaceState: noop }, (u, o) => self.fetch(String(u), o || {}), setT, clearT, setT, clearT, (f) => setT(f, 16), D, Audio, class { observe() {} disconnect() {} }, class { observe() {} disconnect() {} unobserve() {} }, class { parseFromString() { return document; } }, class {}, class {}, class {}, undefined, () => true, () => self.answer, quiet, () => ({}), () => ({ matches: false, addEventListener: noop }), { escape: (x) => x }));
    this.t = window.__t; if (!this.t) throw w.errors[0] || new Error('player did not start'); this.openedEmpty = !this.t.state.queue.length;
  }
  run(f) { try { f(); } catch (e) { this.w.errors.push(e); } }
  tell(k, oldValue, newValue) { for (const p of this.d.pages) if (p !== this && p.alive && !p.frozen) this.w.at(this.w.t + 2, () => { if (p.alive && !p.frozen) p.fire(p.hw, 'storage', { key: k, oldValue, newValue }); }); }
  fire(o, k, e = {}) { (o[k] || []).forEach((f) => { try { const r = f(e); if (r && r.catch) r.catch((x) => this.w.errors.push(x)); } catch (x) { this.w.errors.push(x); } }); }
  fetch(u, o) {
    const { w, d } = this; const m = o.method || 'GET';
    const kind = u.includes('/members/api/member') ? 'member' : u.includes('/members/api/entitlements') ? 'token' : u.includes('/playlist/') ? m + ' playlist' : u.includes('/setlists/') ? m + ' setlists' : 'other';
    return new Promise((ok, no) => {
      const n = d.net[kind] || {}; const lat = d.lat; const keep = !!o.keepalive;
      const give = (f) => { if (!this.alive) return; if (this.frozen) { if (d.answerLost) return; this.held.push(f); } else f(); };
      w.at(w.t + lat + (n.before || 0), () => {
        if (!this.alive && !keep) return;
        if (d.off || n.drop === 'before') return give(() => no(new TypeError('Failed to fetch')));
        let st = 200, body = 'ok';
        if (n.status) st = n.status;
        else if (kind === 'member') { if (d.who) body = JSON.stringify({ uuid: d.who.uuid, name: 'R' }); else { st = 204; body = ''; } } else if (kind === 'token') { if (d.who) body = 'a.b.c'; else st = 204; } else if (kind === 'other') st = 404;
        else { const key = kind.split(' ')[1] + ':' + u.split('/').pop(); if (m === 'GET') body = w.get(d, key) ?? 'null'; else { w.put(d, key, String(o.body)); d.sent.push({ t: w.t, kind, body: o.body }); if (w.log) { const x = JSON.parse(o.body); w.say('      > ' + d.name + ' ' + kind + ' ' + (x.queue ? '[' + short(x.queue.map((q) => q.slug)) + ']' + (x.linkedSetlistId ? ' linked' : '') : JSON.stringify(Object.fromEntries(Object.values(x.lists).map((s) => [s.name, short(s.songs.map((q) => q.slug))]))))); } } }
        w.at(w.t + lat + (n.after || 0), () => { if (d.off || n.drop === 'after') return give(() => no(new TypeError('Failed to fetch'))); give(() => ok({ ok: st >= 200 && st < 300, status: st, text: async () => body, json: async () => JSON.parse(body) })); });
      });
    });
  }
  freeze() { this.frozen = true; }
  thaw() { this.frozen = false; const h = this.held; this.held = []; h.forEach((f) => this.run(f)); }
  // What the member sees.
  get list() { return this.t.state.queue.map((x) => x.slug); }
  get head() { const s = this.t.loadNamedSetlists()[this.t.state.linkedSetlistId]; return s ? s.name : ''; }
  get on() { const x = this.t.state.queue[this.t.state.currentIdx]; return x ? x.slug : null; }
  setsHere() { return Object.values(this.t.loadNamedSetlists()); }
  card(s) { return { slug: s, title: s, audioUrl: 'u/' + s, cardEl: null }; }
  touch(k = 'pointerdown') { this.fire(this.hw, k); }
  add(s) { this.touch(); this.run(() => this.t.addToPlaylist(this.card(s))); }
  play(s) { this.touch(); this.run(() => this.t.playNowCutInLine(this.card(s))); }
  out(s) { this.touch(); this.run(() => this.t.removeFromPlaylist(s)); }
  clear() { this.touch(); this.run(() => this.t.clearPlaylist()); }
  save(n) { this.touch(); this.answer = n; this.run(() => this.t.saveCurrentAsSetlist()); }
  open(n) { this.touch(); const s = this.setsHere().find((x) => x.name === n); if (!s) return false; this.run(() => this.t.loadNamedSetlist(s.id)); return true; }
  del(n) { this.touch(); const s = this.setsHere().find((x) => x.name === n); if (s) this.run(() => this.t.deleteNamedSetlist(s.id)); }
  order(o) { this.touch(); this.run(() => this.t.reorder(o)); }
  playList(n, songs) { this.touch(); this.run(() => this.window.MMP.playList(n, songs.map((s) => ({ slug: s, title: s })))); }
  undo() { this.touch(); const b = this.buttons.filter((x) => x.textContent === 'Undo').pop(); if (b) b.hs.click.forEach((f) => this.run(f)); return !!b; }
  stop() { if (this.audio) this.run(() => this.audio.pause()); }
}
// One window: a page, and the pages behind it and before it that Back and Forward bring back.
export class Tab {
  constructor(w, d) { this.w = w; this.d = d; this.past = []; this.next = []; this.p = new Page(w, d, '/p0'); this.k = 0; }
  leave() { const p = this.p; p.fire(p.hw, 'beforeunload'); }
  hide(cache) { const p = this.p; p.fire(p.hw, 'pagehide', { persisted: cache }); p.document.visibilityState = 'hidden'; p.fire(p.hd, 'visibilitychange'); if (cache) p.freeze(); else this.drop(p); }
  drop(p) { p.alive = false; this.d.pages.delete(p); }
  // nav: ms from the tap to the new page. noUnload: the browser fires no beforeunload (iPhone).
  async go({ nav = 150, cache = true, noUnload = false } = {}) { if (!noUnload) this.leave(); await this.w.wait(nav); this.hide(cache); this.past.push(this.p.alive ? this.p : null); this.next.forEach((x) => x && this.drop(x)); this.next = []; this.p = new Page(this.w, this.d, '/p' + (++this.k)); return this.p; }
  async turn(from, to, { nav = 80, cache = true, noUnload = false } = {}) { if (!from.length) return this.p; if (!noUnload) this.leave(); await this.w.wait(nav); this.hide(cache); to.push(this.p.alive ? this.p : null); const p = from.pop();
    if (!p) { this.p = new Page(this.w, this.d, '/p' + (++this.k)); return this.p; }
    this.p = p; p.document.visibilityState = 'visible'; p.thaw(); p.fire(p.hw, 'pageshow', { persisted: true }); p.fire(p.hd, 'visibilitychange'); return p; }
  back(o) { return this.turn(this.past, this.next, o); }
  forward(o) { return this.turn(this.next, this.past, o); }
  // Out of view for ms, and back. asleep: nothing runs meanwhile (a phone that is locked).
  async away(ms, asleep) { const p = this.p; p.document.visibilityState = 'hidden'; p.fire(p.hd, 'visibilitychange'); if (asleep) p.freeze(); await this.w.wait(ms); p.document.visibilityState = 'visible'; if (asleep) p.thaw(); p.fire(p.hd, 'visibilitychange'); }
  close() { this.leave(); this.hide(false); [...this.past, ...this.next].forEach((x) => x && this.drop(x)); this.past = []; this.next = []; }
  kill() { this.drop(this.p); [...this.past, ...this.next].forEach((x) => x && this.drop(x)); }
}
export const short = (l) => (l ? l.map((x) => String(x).replace(/^[sq]-/, '')).join(' ') || '(empty)' : 'none');
export const S = (l) => (l.trim() ? l.trim().split(/\s+/).map((x) => 's-' + x) : []);
// A member whose phone made Friday row (songs) and has it open. opt.unsaved: the list only.
export async function start(side, opt = {}) {
  const w = new World(side); if (opt.log) w.log = []; const who = w.member(); const phone = w.device(who, { name: 'phone', ...(opt.phone || {}) }); const tab = new Tab(w, phone); await w.wait(1500);
  for (const s of S(opt.songs || 'a b c')) { tab.p.add(s); await w.wait(50); }
  if (!opt.playing) tab.p.stop();
  if (!opt.unsaved) tab.p.save('Friday row');
  await w.wait(9000);
  return { w, who, phone, tab };
}
