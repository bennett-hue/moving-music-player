// A small lab for the player: real Chrome, real requests, two devices. No interception, so
// the browser's own rules apply: requests sent while a page closes, the Back button's cache,
// a page that is killed. The site is http://localhost:<port> and the Worker
// http://127.0.0.1:<port>/<device>, both inside this script, with the real worker code and a
// store in memory. Chrome is told that no other host exists. Written by the reviewer of
// Dec 28, 2026. Used by check_two_devices.mjs and check_two_devices_random.mjs.
//
//     PLAYER_JS=<file>      the player to load in place of this repo's player.js
//     WORKER_DIR=<folder>   the worker folder to run in place of this repo's worker/
//     SPEED=8               page clocks and timers run this many times faster
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const PLAYER_FILE = path.resolve(process.env.PLAYER_JS || path.join(ROOT, 'player.js'));
const WD = path.resolve(process.env.WORKER_DIR || path.join(ROOT, 'worker'));
const CHROME = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined);
export const SPEED = +(process.env.SPEED || 1);
const imp = (f) => import(pathToFileURL(path.join(WD, f)).href);
const worker = (await imp('worker.js')).default;
const { makeKeys, entitlementToken } = await imp('test/fakes.js');
const REAL = 'https://movingmusic.works';
const keys = await makeKeys('lab');
globalThis.fetch = async (u) => { if (String(u) === REAL + '/members/.well-known/jwks.json') return Response.json({ keys: [keys.jwk] }); throw new Error('no network: ' + u); };
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const simSleep = (ms) => sleep(ms / SPEED);
export const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export async function until(fn, ms = 9000) { const end = Date.now() + ms; for (;;) { if (await fn()) return true; if (Date.now() > end) return false; await sleep(40); } }

// The store. Each device is a place of its own: it sees its own writes at once, and another
// place's after `lag` ms (0: at once).
const log = new Map(); // key: [{ at, place, v }]
export const store = {
  lag: 0,
  get(key, place) { const h = log.get(key) || []; for (let i = h.length - 1; i >= 0; i--) if (h[i].place === place || !this.lagOf(place) || Date.now() - h[i].at >= this.lagOf(place)) return h[i].v; return null; },
  lagOf(place) { const d = devs.get(place); return d && d.lag ? d.lag / SPEED : 0; },
  put(key, v, place) { if (!log.has(key)) log.set(key, []); log.get(key).push({ at: Date.now(), place, v }); },
  now(key) { const h = log.get(key) || []; return h.length ? h[h.length - 1].v : null; },
  wipe(key) { log.delete(key); },
};
const kvFor = (place) => ({
  get: async (k, o) => { const v = store.get(k, place); return v == null ? null : (o === 'json' || (o && o.type === 'json') ? JSON.parse(v) : v); },
  put: async (k, v) => store.put(k, String(v), place), delete: async (k) => store.put(k, null, place),
  list: async () => ({ keys: [], list_complete: true }), getWithMetadata: async (k) => ({ value: store.get(k, place), metadata: null }),
});
const devs = new Map();
const listen = async (fn) => { const s = http.createServer(fn); s.listen(0, '127.0.0.1'); await new Promise((r) => s.once('listening', r)); return s; };
const src = fs.readFileSync(PLAYER_FILE, 'utf8');
const LIVE = 'https://mmp-sync.bennett-727.workers.dev';
if (!src.includes(LIVE)) throw new Error('syncUrl not found');
let site = '';
// net: { '<kind>': { before, after, drop: 'before'|'after', status } }; kinds: member, token, song,
// 'GET playlist', 'PUT playlist', 'GET setlists', 'PUT setlists'. `lat` is the wait each way.
const pass = async (d, kind, q, s, act) => {
  const n = (d && d.net[kind]) || {}; const lat = d ? d.lat : 0;
  await sleep((lat + (n.before || 0)) / SPEED);
  if (n.drop === 'before') { s.destroy(); return; }
  if (n.status) { s.writeHead(n.status, { 'Access-Control-Allow-Origin': site, Connection: 'close' }); s.end('x'); return; }
  const [st, h, b] = await act();
  await sleep((lat + (n.after || 0)) / SPEED);
  if (n.drop === 'after') { s.destroy(); return; }
  s.writeHead(st, { ...h, Connection: 'close' }); s.end(b);
};
const wsrv = await listen(async (q, s) => {
  const [, dn, ...rest] = q.url.split('/'); const d = devs.get(dn); const url = '/' + rest.join('/');
  const c = []; for await (const x of q) c.push(x); const body = Buffer.concat(c).toString();
  const h = {}; for (const k of ['authorization', 'content-type', 'access-control-request-method', 'access-control-request-headers']) if (q.headers[k]) h[k] = q.headers[k];
  if (q.headers.origin === site) h.origin = REAL;
  const ask = async () => {
    const r = await worker.fetch(new Request('https://w.example' + url, { method: q.method, headers: h, body: ['GET', 'HEAD', 'OPTIONS'].includes(q.method) ? undefined : body }),
      { MMP_KV: kvFor(dn), CHORUS_SITE: REAL }, { waitUntil() {} });
    const o = Object.fromEntries(r.headers); if (o['access-control-allow-origin'] === REAL) o['access-control-allow-origin'] = site;
    return [r.status, o, await r.text()];
  };
  if (q.method === 'OPTIONS') { const [st, o, b] = await ask(); s.writeHead(st, { ...o, Connection: 'close' }); s.end(b); return; }
  const kind = q.method + ' ' + rest[0];
  const e = { t: Date.now(), kind, songs: null }; if (d) d.sent.push(e);
  if (q.method === 'PUT' && rest[0] === 'playlist') { try { e.songs = JSON.parse(body).queue.map((x) => x.slug); } catch (x) {} }
  await pass(d, kind, q, s, async () => { const r = await ask(); e.status = r[0]; return r; });
});
function silence(sec) { const n = Math.round(8000 * sec); const b = Buffer.alloc(44 + n, 128); b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40); return b; }
const LONG = silence(120), SHORT = silence(4);
export const SONGS = 'abcdefghijklmnopqrstuvwxyz'.split('').map((x) => 's-' + x);
export const page = { cards: SONGS.slice(0, 12), body: 'tag-template' };
const html = (cards, cls) => '<!doctype html><html><head><meta charset="utf-8"><title>t</title></head><body class="' + cls + '"><main class="gh-main"><div class="post-feed">'
  + cards.map((x) => '<article class="feed post tag-library"><a class="u-permalink" href="/' + x + '/"></a><h2 class="feed-title">' + x + '</h2></article>').join('')
  + '</div></main><script src="/p.js" defer></script></body></html>';
const psrv = await listen(async (q, s) => {
  const d = devs.get((/dev=(\w+)/.exec(q.headers.cookie || '') || [])[1]);
  const end = (st, t, b) => { s.writeHead(st, { 'content-type': t, Connection: 'close' }); s.end(b); };
  if (q.url === '/p.js') return end(200, 'application/javascript', (d && d.source ? d.source : src).replaceAll(LIVE, 'http://127.0.0.1:' + wsrv.address().port + '/' + (d ? d.id : 'none')));
  if (q.url.startsWith('/members/api/member')) return pass(d, 'member', q, s, async () => (d && d.who ? [200, { 'content-type': 'application/json' }, JSON.stringify({ uuid: d.who.uuid, name: 'R' })] : [204, {}, '']));
  if (q.url.startsWith('/members/api/entitlements')) return pass(d, 'token', q, s, async () => (d && d.who && !d.noToken ? [200, { 'content-type': 'text/plain' }, await entitlementToken(keys, REAL, { sub: d.who.email, member_uuid: d.who.uuid })] : [204, {}, '']));
  if (/^\/m\//.test(q.url)) { const b = q.url.includes('/q-') ? SHORT : LONG; s.writeHead(200, { 'content-type': 'audio/wav', 'content-length': b.length, 'accept-ranges': 'none', Connection: 'close' }); return s.end(b); }
  if (/^\/[sq]-[a-z0-9-]+\/$/.test(q.url)) return pass(d, 'song', q, s, async () => [200, { 'content-type': 'text/html' }, '<audio src="' + site + '/m' + q.url + 'a.wav"></audio>']);
  if (/^\/(p\d*)?(\?.*)?$/.test(q.url)) { const p = d && d.view ? d.view : page; return end(200, 'text/html', html(p.cards, p.body)); }
  end(404, 'text/plain', '');
});
site = 'http://localhost:' + psrv.address().port;
export const SITE = site;
export const browser = await chromium.launch({ executablePath: CHROME, ignoreDefaultArgs: ['--disable-back-forward-cache'],
  args: ['--no-sandbox', '--no-proxy-server', '--autoplay-policy=no-user-gesture-required', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--disable-features=MediaRouter', '--mute-audio'] });
// The devices made inside `fn` are closed when it ends. Left open, a hundred cases fill the memory.
const room = new AsyncLocalStorage();
export async function inOneCase(fn) { const mine = []; try { return await room.run(mine, fn); } finally { for (const d of mine) await d.ctx.close().catch(() => {}); } }
let made = 0;
export const member = () => { const n = String(++made).padStart(4, '0'); return { uuid: 'aaaa' + n + '-1111-4111-8111-11111111' + n, email: 'm' + n + '@example.com' }; };
export async function device(who, opt = {}) {
  const id = 'd' + (++made); const d = { id, who, net: {}, lat: opt.lat ?? 20, lag: 0, sent: [], source: opt.source || null, view: opt.view || null, answer: '', errors: [] };
  devs.set(id, d);
  d.ctx = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  const here = room.getStore(); if (here) here.push(d);
  await d.ctx.addCookies([{ name: 'dev', value: id, url: site }]);
  await d.ctx.addInitScript(({ speed, skew }) => {
    const t0 = 1.9e12; const real = Date.now.bind(Date); let off = 0; try { off = Number(sessionStorage.getItem('__off') || 0); } catch (e) { return; }
    window.__ahead = off; const base = real();
    if (speed !== 1 || skew) { Date.now = () => t0 + (real() - 1.79e12) * speed + skew + window.__ahead; const st = window.setTimeout.bind(window); window.setTimeout = (f, ms, ...a) => st(f, (ms || 0) / speed, ...a); } else Date.now = () => real() + window.__ahead;
    window.__jump = (ms) => { window.__ahead += ms; sessionStorage.setItem('__off', String(window.__ahead)); };
    window.addEventListener('pageshow', (e) => { if (e.persisted) window.__cached = (window.__cached || 0) + 1; });
    window.Sortable = class { constructor(l, o) { this.opts = o; window.__sort = this; } toArray() { return window.__order; } destroy() {} };
  }, { speed: SPEED, skew: opt.skew || 0 });
  return d;
}
export async function tab(d, url = '/', { wait = true } = {}) {
  const p = await d.ctx.newPage(); p.on('pageerror', (e) => d.errors.push(String(e && e.message)));
  p.on('dialog', async (x) => { try { if (x.type() === 'prompt') await x.accept(d.answer); else await x.accept(); } catch (e) {} });
  if (!d.page) d.page = p; await go(p, url, wait); return p;
}
export const ready = (p) => p.waitForFunction(() => !!(window.MMP && window.MMP.toggleSong && document.querySelector('.mmp-setlist-save')), null, { timeout: 20000, polling: 20 });
export async function go(p, url = '/', wait = true) { await p.goto(site + url, { waitUntil: 'commit' }); await ready(p); if (wait) await simSleep(1500); }
export const plus = (p, s) => p.evaluate((x) => document.querySelector('.mmp-card-play[data-slug="' + x + '"]').click(), s);
export const playNow = (p, s) => p.evaluate((x) => document.querySelector('.mmp-card-go[data-slug="' + x + '"]').click(), s);
export const toggle = (p, s) => p.evaluate((x) => window.MMP.toggleSong({ slug: x, title: x }), s);
export const clear = (p) => p.evaluate(() => document.querySelector('.mmp-queue-clear').click());
export const bigPlay = (p) => p.evaluate(() => document.querySelector('.mmp-btn-play').click());
export async function save(d, p, name) { d.answer = name; await p.evaluate(() => document.querySelector('.mmp-setlist-save').click()); }
export async function open(p, name) { await p.evaluate((n) => { document.querySelector('.mmp-setlist-load').click(); [...document.querySelectorAll('.mmp-setlist-item')].find((x) => x.querySelector('.mmp-setlist-name').textContent.trim() === n).click(); }, name); }
export async function del(p, name) { await p.evaluate((n) => { document.querySelector('.mmp-setlist-load').click(); [...document.querySelectorAll('.mmp-setlist-item')].find((x) => x.querySelector('.mmp-setlist-name').textContent.trim() === n).querySelector('.mmp-setlist-del').click(); document.querySelector('.mmp-setlist-load').click(); }, name); }
export const reorder = (p, order) => p.evaluate((o) => { window.__order = o; window.__sort.opts.onEnd(); }, order);
// What the member sees: the rows of the list, the words over it, the song that is on.
export const look = (p) => p.evaluate(() => ({ list: [...document.querySelectorAll('.mmp-queue-item')].map((n) => n.getAttribute('data-id')), head: (document.querySelector('.mmp-queue-label') || { textContent: '' }).textContent.trim(), on: (document.querySelector('.mmp-queue-item.is-current') || { getAttribute: () => null }).getAttribute('data-id') }));
export const setHere = (p, name) => p.evaluate((n) => { const s = Object.values(JSON.parse(localStorage.getItem('mm-named-setlists-v1') || '{}')).find((x) => x.name === n); return s ? s.songs.map((x) => x.slug) : null; }, name);
export const listAt = (who) => { const v = store.now('playlist:' + who.uuid); return v ? JSON.parse(v).queue.map((x) => x.slug) : null; };
export const linkAt = (who) => { const v = store.now('playlist:' + who.uuid); return v ? JSON.parse(v).linkedSetlistId : undefined; };
export const setsAt = (who) => { const v = store.now('setlists:' + who.uuid); const o = {}; if (v) for (const s of Object.values(JSON.parse(v).lists)) o[s.name] = s.songs.map((x) => x.slug); return o; };
export const back = (p, jump = 0) => p.evaluate((ms) => { if (ms) window.__jump(ms); const show = (v) => Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v }); show('hidden'); document.dispatchEvent(new Event('visibilitychange')); show('visible'); document.dispatchEvent(new Event('visibilitychange')); }, jump);
export const short = (l) => (l ? l.map((x) => x.replace(/^[sq]-/, '')).join(' ') || '(empty)' : 'none');
export async function crash(d, p) { const c = await d.ctx.newCDPSession(p); c.send('Page.crash').catch(() => {}); await sleep(300); try { await p.close({ runBeforeUnload: false }); } catch (e) {} }
export async function done() { await browser.close(); wsrv.close(); psrv.close(); }
// A member with a phone that made "Friday row" (songs) and has it open, all of it at the Worker.
export async function friday(songs = ['s-a', 's-b', 's-c'], opt = {}) {
  const who = member(); const phone = await device(who, opt); const p = await tab(phone);
  for (const s of songs) { await toggle(p, s); await sleep(30); }
  await save(phone, p, 'Friday row');
  await until(() => same(listAt(who), songs) && !!linkAt(who) && same(setsAt(who)['Friday row'], songs), 15000);
  await simSleep(700);
  return { who, phone, p };
}
export const say = (what, o) => console.log(what.padEnd(64) + ' | ' + Object.entries(o).map(([k, v]) => k + ': ' + (Array.isArray(v) ? short(v) : v)).join(' | '));

// Puts the page out of view, and brings it back `away` ms later by its own clock.
export const hide = (p) => p.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); });
export const show = (p, away = 0) => p.evaluate((ms) => { if (ms) window.__jump(ms); Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); document.dispatchEvent(new Event('visibilitychange')); }, away);
