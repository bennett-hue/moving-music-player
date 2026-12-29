#!/usr/bin/env node
// A random test of the playlist's merge (docs/setlists.md, "The playlist's merge").
//
//     cd worker && npm ci && cd ..      # once
//     node scripts/check_playlist_random.mjs
//
// Two or three simulated devices of one member take turns at random: add a song, remove
// one, reorder, clear, save, open a saved setlist, leave the page, come back to it, lose a
// request, lose an answer, read slowly. Each device runs the real player.js, on a stand-in
// for the page that draws nothing, and talks to the real Worker code in this script. The
// clock is a made-up one, so a minute takes no time, and each device's clock is wrong by
// up to a day. No browser is started and nothing leaves this machine.
//
// The rules it checks. After every sequence the network is good again, every device opens
// the site, and each comes back into view a few times and
// loads one more page. Then:
//   1. Every song is there whose last add came after the last time a member took it out
//      on a page that showed it.
//   2. Every device and the Worker show the same playlist. No page ever shows a song twice.
//   3. A saved setlist holds only songs that were put into it: when it was saved, or added
//      while the playlist was linked to it.
//   4. The song that is on is the current song for as long as it is in the playlist. One
//      song is excused, until it is the current song again: one that the member took out
//      on this page and that plays all the same. That happens when it was still loading,
//      or when an empty setlist was opened, and it is so in the player before the merge.
//   5. With CALM=1 the network is always good and every open page has read the last step
//      before the next one. Then each page shows exactly the songs that were added and not
//      taken out since.
//
//     SEEDS=400          how many sequences. FIRST=1 is the first seed
//     PLAYER_JS=<file>   another player, WORKER_DIR=<folder> another worker folder
//     OPS=30             steps in a sequence
//     SHOW=1             print each step (use with FIRST=<seed> SEEDS=1)

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PLAYER_JS = path.resolve(process.env.PLAYER_JS || path.join(ROOT, 'player.js'));
const WORKER_DIR = path.resolve(process.env.WORKER_DIR || path.join(ROOT, 'worker'));
const imp = (f) => import(pathToFileURL(path.join(WORKER_DIR, f)).href);
const { default: worker } = await imp('worker.js');
const { fakeKV, makeKeys, entitlementToken } = await imp('test/fakes.js');
const FIRST = Number(process.env.FIRST || 1);
const SEEDS = Number(process.env.SEEDS || 400);
const OPS = Number(process.env.OPS || 30);
const SHOW = !!process.env.SHOW;
const CALM = !!process.env.CALM;

const SITE = 'https://movingmusic.works';
const WHO = { uuid: 'cccccc01-1111-4111-8111-111111111101', email: 'random@example.com' };
const keys = await makeKeys('random-check');
globalThis.fetch = (url) => (String(url) === SITE + '/members/.well-known/jwks.json'
  ? Promise.resolve(Response.json({ keys: [keys.jwk] })) : Promise.reject(new Error('unexpected fetch')));
let token = { at: 0, value: '' };
async function memberToken() {
  if (Date.now() - token.at > 120000) token = { at: Date.now(), value: await entitlementToken(keys, SITE, { sub: WHO.email, member_uuid: WHO.uuid }) };
  return token.value;
}
// Does this Worker let a browser send the token to the playlist route? (See check_setlists_followups.mjs.)
const takesToken = /authorization/i.test((await worker.fetch(new Request('https://w.test/playlist/abcd1234', { method: 'OPTIONS' }), { MMP_KV: fakeKV() }, {})).headers.get('Access-Control-Allow-Headers') || '');

// The player, with a small door into it for the steps that have no public name.
const source = fs.readFileSync(PLAYER_JS, 'utf8');
const end = source.lastIndexOf('})();');
const script = new vm.Script(source.slice(0, end) + `
  window.__door = {
    slugs: () => state.queue.map((t) => t.slug), link: () => state.linkedSetlistId || null,
    on: () => (state.queue[state.currentIdx] || {}).slug || null,
    clear: clearPlaylist, open: loadNamedSetlist, save: saveCurrentAsSetlist, lists: loadNamedSetlists,
    reorder: (order) => { queueSortable = { toArray: () => order, destroy() {} }; handleQueueReorder(); },
  };
` + source.slice(end), { filename: 'player.js' });

function random(seed) {
  let a = seed * 2654435761 >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---------------------------------------------------------------- a world with its own clock

function world(seed) {
  const w = { now: 1.8e12, timers: [], n: 0, busy: 0, kv: fakeKV() };
  const env = { MMP_KV: w.kv, CHORUS_SITE: SITE, PLAYLIST_TOKEN: 'optional' };
  w.after = (ms, fn, page) => { const t = { at: w.now + Math.max(0, ms || 0), n: ++w.n, fn, page }; w.timers.push(t); return t.n; };
  w.settle = async () => { do { await new Promise(setImmediate); } while (w.busy); await new Promise(setImmediate); };
  w.run = async (ms) => {
    const stop = w.now + ms;
    await w.settle();
    for (;;) {
      let next = null;
      for (const t of w.timers) if (t.at <= stop && (!next || t.at < next.at || (t.at === next.at && t.n < next.n))) next = t;
      if (!next) break;
      w.timers.splice(w.timers.indexOf(next), 1);
      w.now = Math.max(w.now, next.at);
      if (next.page && next.page.dead) continue;
      next.fn();
      await w.settle();
    }
    w.now = stop;
  };
  w.ask = async (method, url, headers, body) => {
    w.busy++;
    try {
      const r = await worker.fetch(new Request(url, { method, headers, body }), env, { waitUntil() {} });
      return { status: r.status, headers: r.headers, text: await r.text() };
    } finally { w.busy--; }
  };
  w.random = random(seed);
  return w;
}

function element() {
  const kids = new Map();
  const el = {
    style: {}, dataset: {}, textContent: '', innerHTML: '', className: '', id: '', firstChild: null,
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    querySelector(s) { if (!kids.has(s)) kids.set(s, element()); return kids.get(s); },
    querySelectorAll: () => [], getBoundingClientRect: () => ({ left: 0, top: 0, width: 0 }),
    addEventListener() {}, removeEventListener() {}, setAttribute() {}, getAttribute: () => null, removeAttribute() {},
    appendChild: (x) => x, insertBefore: (x) => x, remove() {}, closest: () => null, matches: () => false, cloneNode: () => element(),
  };
  return el;
}

function makeDevice(w, name, skew) {
  const store = new Map();
  const d = { name, page: null, net: { fail: 0, lost: 0, slow: 0 } };
  d.load = () => {
    const page = { dead: false, on: {} };
    d.page = page;
    const listen = (type, fn) => { (page.on[type] = page.on[type] || []).push(fn); };
    page.fire = (type, e = {}) => (page.on[type] || []).slice().forEach((fn) => fn(e));
    class FakeDate extends Date { constructor(...a) { if (a.length) super(...a); else super(w.now + skew); } static now() { return w.now + skew; } }
    class Audio {
      constructor() { this.paused = true; this.src = ''; this.currentTime = 0; this.on = {}; this.played = { length: 0 }; page.audio = this; }
      addEventListener(t, fn) { (this.on[t] = this.on[t] || []).push(fn); }
      play() { this.paused = false; (this.on.play || []).forEach((f) => f()); return Promise.resolve(); }
      pause() { this.paused = true; } load() {} removeAttribute() { this.src = ''; }
    }
    const answer = (status, text, headers = new Headers()) => ({ status, ok: status >= 200 && status < 300, headers, text: async () => text, json: async () => JSON.parse(text) });
    const fetch = (url, init = {}) => new Promise((yes, no) => {
      const u = String(url);
      const later = (ms, fn) => w.after(ms, () => { if (!page.dead) fn(); });
      if (u.startsWith('/members/api/member')) return later(60, () => yes(answer(200, JSON.stringify({ uuid: WHO.uuid, name: 'R' }))));
      if (u.startsWith('/members/api/entitlements')) { w.busy++; return memberToken().then((t) => { w.busy--; later(60, () => yes(answer(200, t))); }); }
      if (/^\/s-[a-z0-9-]+\/$/.test(u)) return later(60, () => yes(answer(200, '<audio src="https://movingmusic.works/m' + u + 'a.wav"></audio>')));
      if (!u.includes('workers.dev/')) return later(60, () => yes(answer(404, '')));
      const method = init.method || 'GET';
      const headers = init.headers || {};
      const roll = w.random();
      const lost = roll < d.net.fail;
      const deaf = !lost && roll < d.net.fail + d.net.lost;
      const slow = w.random() < d.net.slow ? 500 + w.random() * 3000 : 40 + w.random() * 100;
      if (lost || (headers.Authorization && !takesToken && u.includes('/playlist/'))) return later(slow, () => no(new TypeError('Failed to fetch')));
      // Half the wait is before the Worker gets it, half after. What went out before the page closed still arrives.
      w.after(slow / 2, () => {
        w.ask(method, u, headers, init.body).then((r) => later(slow / 2, () => (deaf ? no(new TypeError('Failed to fetch')) : yes(answer(r.status, r.text, r.headers)))));
      });
      return undefined;
    });
    const doc = element();
    Object.assign(doc, {
      readyState: 'complete', visibilityState: 'visible', title: '', body: element(), head: element(), currentScript: { src: 'https://x.test/player.js' },
      createElement: element, addEventListener: listen, dispatchEvent() {},
      querySelector: () => null, getElementById: () => null,
    });
    const win = {
      document: doc, navigator: { onLine: true }, location: { pathname: '/', search: '', origin: SITE, href: SITE + '/' }, history: { pushState() {}, replaceState() {} },
      localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => { if (!page.dead) store.set(k, String(v)); }, removeItem: (k) => { store.delete(k); } },
      addEventListener: listen, removeEventListener() {}, dispatchEvent() {}, confirm: () => true, prompt: () => page.name, Audio, Date: FakeDate, fetch,
      setTimeout: (fn, ms) => w.after(ms, fn, page), clearTimeout: (n) => { const i = w.timers.findIndex((t) => t.n === n); if (i >= 0) w.timers.splice(i, 1); },
      setInterval: () => 0, clearInterval() {}, requestAnimationFrame: (fn) => w.after(16, fn, page),
      MutationObserver: class { observe() {} disconnect() {} }, Event: class { constructor(t) { this.type = t; } }, CustomEvent: class { constructor(t) { this.type = t; } },
      URL, URLSearchParams, Headers, AbortController, console: { log() {}, warn() {}, error() {}, info() {} }, getComputedStyle: () => ({}),
      DOMParser: class {}, innerWidth: 1000, matchMedia: () => ({ matches: false, addEventListener() {} }),
    };
    win.window = win; win.self = win; win.top = win; win.parent = win;
    // The marks the player makes must not depend on anything but the seed.
    const context = vm.createContext(win);
    vm.runInContext('Math', context).random = w.random;
    script.runInContext(context);
    page.win = win;
    page.door = win.__door;
  };
  d.leave = () => { d.page.fire('beforeunload'); d.page.fire('pagehide', { persisted: false }); d.page.dead = true; d.page = null; };
  d.comeBack = () => { const doc = d.page.win.document; doc.visibilityState = 'hidden'; d.page.fire('visibilitychange'); doc.visibilityState = 'visible'; d.page.fire('visibilitychange'); };
  return d;
}

// ---------------------------------------------------------------- one sequence

async function sequence(seed) {
  const w = world(seed);
  const pick = (list) => list[Math.floor(w.random() * list.length)];
  const devices = Array.from({ length: 2 + Math.floor(w.random() * 2) }, (_, i) => makeDevice(w, 'ABC'[i], Math.round((w.random() - 0.5) * 2 * 86400e3)));
  const pool = Array.from({ length: 14 }, (_, i) => 's-' + 'abcdefghijklmn'[i]);
  const lastAdd = new Map(); const lastOut = new Map(); // song: number of the step
  const allowed = new Map(); // setlist id: the songs that may be in it
  const wrong = [];
  let step = 0;
  const added = (s, link) => { lastAdd.set(s, ++step); if (link && allowed.has(link)) allowed.get(link).add(s); };
  const say = (d, what) => { if (SHOW) console.log(String(Math.round((w.now - 1.8e12) / 100) / 10).padStart(8) + 's  ' + d.name + ' ' + what); };
  const took = (d, list) => { d.page.took = (d.page.took || []).concat(list); };
  const acts = {
    add(d) { const s = pick(pool.filter((x) => !d.page.door.slugs().includes(x)).concat(pool[0])); if (d.page.door.slugs().includes(s)) return; const link = d.page.door.link(); say(d, 'add ' + s); d.page.win.MMP.toggleSong({ slug: s, title: s }); added(s, link); },
    remove(d) { const s = pick(d.page.door.slugs()); if (!s) return; say(d, 'remove ' + s); d.page.win.MMP.toggleSong({ slug: s, title: s }); lastOut.set(s, ++step); took(d, [s]); },
    reorder(d) { const o = d.page.door.slugs(); if (o.length < 2) return; o.sort(() => w.random() - 0.5); say(d, 'reorder ' + o); d.page.door.reorder(o); },
    clear(d) { say(d, 'clear'); took(d, d.page.door.slugs()); d.page.door.slugs().forEach((s) => lastOut.set(s, ++step)); d.page.door.clear(); },
    save(d) { if (!d.page.door.slugs().length) return; d.page.name = 'L' + (++step); say(d, 'save ' + d.page.name); d.page.door.save(); allowed.set(d.page.door.link(), new Set(d.page.door.slugs())); },
    open(d) { const id = pick(Object.keys(d.page.door.lists())); if (!id) return; const was = d.page.door.slugs(); took(d, was); d.page.door.open(id); was.forEach((s) => lastOut.set(s, ++step)); d.page.door.slugs().forEach((s) => added(s, null)); say(d, 'open ' + id + ' ' + d.page.door.slugs()); },
    leave(d) { say(d, 'leave'); d.leave(); },
    back(d) { say(d, 'comes back into view'); d.comeBack(); },
    bad(d) { if (CALM) return; d.net = { fail: pick([0, 0.3, 1]), lost: pick([0, 0.3]), slow: pick([0, 0.5, 1]) }; say(d, 'network ' + JSON.stringify(d.net)); },
    good(d) { d.net = { fail: 0, lost: 0, slow: 0 }; say(d, 'network good'); },
  };
  const bag = ['add', 'add', 'add', 'add', 'add', 'remove', 'reorder', 'clear', 'save', 'open', 'leave', 'leave', 'back', 'back', 'bad', 'good'];
  const checkDoubles = () => {
    for (const d of devices) {
      const now = d.page ? d.page.door.slugs() : [];
      if (new Set(now).size !== now.length) wrong.push('2: ' + d.name + ' shows a song twice: ' + now);
    }
  };
  const checkOn = () => {
    for (const d of devices) {
      if (!d.page || d.page.audio.paused || !d.page.audio.src) continue;
      const s = d.page.audio.src.split('/')[4];
      // Excused until it is the current song again: see rule 4.
      if (d.page.door.on() === s) d.page.took = (d.page.took || []).filter((x) => x !== s);
      if (d.page.door.slugs().includes(s) && d.page.door.on() !== s && !(d.page.took || []).includes(s)) wrong.push('4: ' + d.name + ' plays ' + s + ', and the current song is ' + d.page.door.on());
    }
  };
  for (let i = 0; i < OPS; i++) {
    const d = pick(devices);
    if (!d.page) { say(d, 'opens the site'); d.load(); if (w.random() < 0.5) await w.run(pick([1, 50, 150, 400])); }
    acts[pick(bag)](d);
    if (CALM) {
      for (const x of devices.concat(devices)) { await w.run(65000); if (x.page) { x.comeBack(); await w.run(12000); } }
      const want = [...lastAdd].filter(([s, n]) => n > (lastOut.get(s) || 0)).map(([s]) => s).sort();
      for (const x of devices) if (x.page && wrong.length === 0 && String(x.page.door.slugs().sort()) !== String(want)) wrong.push('5: step ' + i + ', ' + x.name + ' shows ' + x.page.door.slugs() + ' and not ' + want);
    }
    const wait = pick([5, 100, 400, 1500, 2100, 4000, 9000, 9000, 65000]);
    await w.run(wait);
    // Within a moment of a tap the next song may still be loading while the last one plays.
    if (wrong.length === 0 && wait >= 1500) checkOn();
    if (wrong.length === 0) checkDoubles();
    if (SHOW) devices.forEach((x) => { if (x.page) console.log('             ' + x.name + ' [' + x.page.door.slugs().map((s) => s.slice(2)) + '] ' + (x.page.door.link() || '')); });
    if (SHOW) { const e = w.kv.m.get('playlist:' + WHO.uuid); console.log('             Worker [' + (e ? JSON.parse(e.v).queue.map((s) => s.slug.slice(2)) : 'none') + ']'); }
  }
  if (SHOW) console.log('--- the network is good, and every device opens the site');
  for (const d of devices) { acts.good(d); if (!d.page) d.load(); await w.run(9000); }
  for (let i = 0; i < 3; i++) for (const d of devices) { await w.run(65000); d.comeBack(); await w.run(12000); }
  for (const d of devices) { d.leave(); await w.run(9000); d.load(); await w.run(9000); }
  const e = w.kv.m.get('playlist:' + WHO.uuid);
  const atWorker = e ? JSON.parse(e.v).queue.map((q) => q.slug) : [];
  const lost = [...lastAdd].filter(([s, n]) => n > (lastOut.get(s) || 0) && !devices.every((d) => d.page.door.slugs().includes(s))).map(([s]) => s);
  if (lost.length) wrong.push('1: lost ' + lost);
  if (devices.some((d) => String(d.page.door.slugs()) !== String(atWorker))) wrong.push('2: not the same everywhere: ' + devices.map((d) => d.name + ' ' + d.page.door.slugs()).join(' | ') + ' | Worker ' + atWorker);
  if (new Set(atWorker).size !== atWorker.length) wrong.push('2: a song is in twice: ' + atWorker);
  const doc = w.kv.m.get('setlists:' + WHO.uuid);
  for (const [id, set] of Object.entries(doc ? JSON.parse(doc.v).lists : {})) {
    const strange = set.songs.map((s) => s.slug).filter((s) => allowed.has(id) && !allowed.get(id).has(s));
    if (strange.length) wrong.push('3: setlist ' + set.name + ' holds ' + strange);
  }
  return { wrong, lost: lost.length, back: atWorker.filter((s) => (lastOut.get(s) || 0) > (lastAdd.get(s) || 0)).length, kept: atWorker.length };
}

console.log('player: ' + path.relative(process.cwd(), PLAYER_JS) + '   worker: ' + path.relative(process.cwd(), WORKER_DIR) + '   seeds ' + FIRST + ' to ' + (FIRST + SEEDS - 1));
const started = Date.now();
const count = { sequences: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, songs: 0, back: 0 };
for (let seed = FIRST; seed < FIRST + SEEDS; seed++) {
  const r = await sequence(seed);
  count.sequences++; count.songs += r.lost; count.back += r.back;
  for (const n of [1, 2, 3, 4, 5]) if (r.wrong.some((x) => x.startsWith(n + ':'))) count[n]++;
  if (r.wrong.length && (SHOW || !process.env.QUIET)) console.log('  FAIL  seed ' + seed + '  ' + r.wrong.join('; '));
}
console.log('\n' + count.sequences + ' sequences in ' + Math.round((Date.now() - started) / 1000) + ' s. Sequences that broke rule 1: ' + count[1] + ' (' + count.songs + ' songs lost), rule 2: ' + count[2] + ', rule 3: ' + count[3] + ', rule 4: ' + count[4] + (CALM ? ', rule 5: ' + count[5] : '') + '.');
console.log('Songs taken out on one page and in the playlist at the end, because another device still had them as new: ' + count.back);
const bad = count[1] + count[2] + count[3] + count[4] + count[5];
console.log(bad ? 'Some checks failed.' : 'All checks passed.');
process.exit(bad ? 1 : 0);
