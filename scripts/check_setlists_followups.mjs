#!/usr/bin/env node
// Opens the player in headless Chrome as two devices of one member and plays out the
// cases the independent review of Dec 28, 2026 left open (its runs P, G and W and its
// scenario E), and the steps of the playlist route's move to the member's signed token.
//
//     cd worker && npm ci && cd ..          # once: the worker code needs its packages
//     node scripts/check_setlists_followups.mjs
//
// Built as scripts/check_setlists_sync.mjs is: a bare stand-in page that loads this
// repo's player.js, the real worker code run inside this script, KV as a Map, and member
// tokens signed here. Nothing leaves this machine.
//
// Two things differ from that script. First, a browser asks a server for leave before it
// sends a request with an Authorization header or a PUT (the preflight), and Playwright
// answers that itself. Here the worker's own answer decides, so a request the live
// worker would not allow is cut off, as in a real browser. Second, three settings pick
// what is run, so that a check can be shown to fail on the code before a change:
//
//     ONLY=P,G              run only these parts (P, W, G, S, F, L, H, K, M, N, E, R)
//     PLAYER_JS=<file>      the player to load in place of this repo's player.js
//     WORKER_DIR=<folder>   the worker folder to run in place of this repo's worker/
//     RESULTS=<file>        write what the member ends with in each case of parts M and N
//     AS_IS=1               run parts E and R even against a Worker that does not take the token
//
// Needs Playwright (npm i -g playwright, or NODE_PATH pointing at it) and Chrome. Set CHROME
// to the browser's path if Playwright has none of its own.

import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PLAYER_JS = path.resolve(process.env.PLAYER_JS || path.join(ROOT, 'player.js'));
const WORKER_DIR = path.resolve(process.env.WORKER_DIR || path.join(ROOT, 'worker'));
const ONLY = (process.env.ONLY || '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
const wanted = (part) => ONLY.length === 0 || ONLY.includes(part);

const { default: worker } = await import(pathToFileURL(path.join(WORKER_DIR, 'worker.js')).href);
const { forget } = await import(pathToFileURL(path.join(WORKER_DIR, 'chorus.js')).href);
const { fakeKV, makeKeys, entitlementToken } = await import(pathToFileURL(path.join(WORKER_DIR, 'test', 'fakes.js')).href);

const SITE = 'https://movingmusic.works';
const WORKER = 'https://mmp-sync.bennett-727.workers.dev';
const SCRIPT = 'https://cdn.jsdelivr.net/gh/bennett-hue/moving-music-player@check/player.js';
const CHROME = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined);
const LISTS = 'mm-named-setlists-v1';
const PAGE_HTML = '<!doctype html><html><head><meta charset="utf-8"><title>Stand-in</title></head>'
  + '<body><main><h1>Stand-in page</h1></main><script src="' + SCRIPT + '" defer></script></body></html>';

// Half a minute of silence, for the songs whose slugs start with "playable-". The player
// brings a playlist and its link back from the browser only while a song is on.
function silence() {
  const n = 8000 * 30;
  const b = Buffer.alloc(44 + n, 128);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVE', 8); b.write('fmt ', 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24);
  b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40);
  return b;
}
const SILENCE = silence();

let failures = 0;
function check(ok, what) {
  if (!ok) failures++;
  console.log((ok ? '  ok    ' : '  FAIL  ') + what);
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function equal(actual, expected, what) {
  const ok = same(actual, expected);
  check(ok, what + (ok ? '' : ': got ' + JSON.stringify(actual)));
}
// Something the notes name as a limit. It is printed as it was seen, and is not a failure.
const note = (what) => console.log('  note  ' + what);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 9000) {
  const end = Date.now() + ms;
  for (;;) {
    if (await fn()) return true;
    if (Date.now() > end) return false;
    await sleep(100);
  }
}

// ---------------------------------------------------------------- the stand-in back end

const kv = fakeKV();
// The script sets the Worker's PLAYLIST_TOKEN switch itself, part by part, so it does not
// matter which way the switch is set in worker.js.
const env = { MMP_KV: kv, CHORUS_SITE: SITE, PLAYLIST_TOKEN: 'optional' };
const ctx = { waitUntil() {} };
const keys = await makeKeys('followups-check');
forget();
globalThis.fetch = (url) => (String(url) === SITE + '/members/.well-known/jwks.json'
  ? Promise.resolve(Response.json({ keys: [keys.jwk] }))
  : Promise.reject(new Error('unexpected fetch ' + url)));
const tokenFor = (who) => entitlementToken(keys, SITE, { sub: who.email, member_uuid: who.uuid });
const stored = (who) => { const e = kv.m.get('setlists:' + who.uuid); return e ? JSON.parse(e.v) : null; };
const storedList = (who, name) => { const d = stored(who); return (d && Object.values(d.lists).find((s) => s.name === name)) || null; };
const slugsAt = (who, name) => ((storedList(who, name) || { songs: [] }).songs.map((x) => x.slug));
const playlistAt = (who) => { const e = kv.m.get('playlist:' + who.uuid); return e ? JSON.parse(e.v) : null; };
const playlistSlugsAt = (who) => ((playlistAt(who) || { queue: [] }).queue.map((x) => x.slug));

let made = 0;
const member = (name) => {
  made++;
  const n = String(made).padStart(2, '0');
  return { uuid: 'aaaaaa' + n + '-1111-4111-8111-1111111111' + n, name, email: name.toLowerCase().replace(/[^a-z]+/g, '.') + '@example.com' };
};

// What a browser does before a request that carries an Authorization header, a JSON body
// or a PUT: it asks the server first, and sends the request only if the answer allows it.
async function allowedByPreflight(method, url, headers) {
  const asked = [];
  if (headers.authorization) asked.push('authorization');
  if (headers['content-type'] && !/^(text\/plain|multipart\/form-data|application\/x-www-form-urlencoded)/i.test(headers['content-type'])) asked.push('content-type');
  const plainMethod = ['GET', 'HEAD', 'POST'].includes(method);
  if (asked.length === 0 && plainMethod) return true;
  const r = await worker.fetch(new Request(url, {
    method: 'OPTIONS',
    headers: { Origin: SITE, 'Access-Control-Request-Method': method, 'Access-Control-Request-Headers': asked.join(', ') },
  }), env, ctx);
  if (!r.ok) return false;
  const origin = r.headers.get('Access-Control-Allow-Origin');
  if (origin !== SITE && origin !== '*') return false;
  const allowHeaders = (r.headers.get('Access-Control-Allow-Headers') || '').toLowerCase().split(',').map((s) => s.trim());
  const allowMethods = (r.headers.get('Access-Control-Allow-Methods') || '').toUpperCase().split(',').map((s) => s.trim());
  if (!plainMethod && !allowMethods.includes(method)) return false;
  return asked.every((h) => allowHeaders.includes(h));
}

// ---------------------------------------------------------------- a device

// member: who is signed in on it. player: the player file it loads. failGet: a GET to the
// Worker whose path starts with this fails. status500: the same, with a 500 from the
// Worker for an answer. slow: { path start: ms } holds a request back
// before the Worker sees it. slowAnswer: the same, for the answer to a GET the Worker has
// already read its store for.
// failPut: a send of the playlist fails. lostPutAnswer: the Worker takes it, and the answer
// does not come back.
// noToken: Ghost gives this signed-in member no token. ghostSlow: Ghost takes this long to
// give one. oldWorker: the Worker answers the playlist route as it did before the move to
// the token: a browser may not send one there, and the answer names no asker. sent: what it asked the Worker.
async function device(browser, label, who, { source = fs.readFileSync(PLAYER_JS, 'utf8') } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const d = { label, context, member: who, source, failGet: '', status500: '', slow: {}, slowAnswer: {}, failPut: false, lostPutAnswer: false, noToken: false, ghostSlow: 0, oldWorker: false, sent: [], blocked: [], errors: [], page: null, name: '' };
  await context.route('**/*', async (route) => {
    const req = route.request();
    const url = req.url();
    try {
      if (url === SITE + '/' || url.startsWith(SITE + '/?')) return await route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: PAGE_HTML });
      if (url === SCRIPT) return await route.fulfill({ status: 200, contentType: 'application/javascript', body: d.source });
      if (url.startsWith(SITE + '/members/api/member')) {
        return d.member
          ? await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ uuid: d.member.uuid, name: d.member.name, firstname: d.member.name.split(' ')[0] }) })
          : await route.fulfill({ status: 204, body: '' });
      }
      if (url.startsWith(SITE + '/members/api/entitlements')) {
        if (d.ghostSlow) await sleep(d.ghostSlow);
        return d.member && !d.noToken
          ? await route.fulfill({ status: 200, contentType: 'text/plain', body: await tokenFor(d.member) })
          : await route.fulfill({ status: 204, body: '' });
      }
      if (url.startsWith(WORKER + '/')) {
        const method = req.method();
        const pathname = new URL(url).pathname;
        const headers = await req.allHeaders();
        const entry = { m: method, p: pathname, token: !!headers.authorization, status: 0 };
        d.sent.push(entry);
        if (method === 'GET' && d.failGet && pathname.startsWith(d.failGet)) return await route.abort();
        if (method === 'GET' && d.status500 && pathname.startsWith(d.status500)) {
          entry.status = 500;
          return await route.fulfill({ status: 500, headers: { 'Access-Control-Allow-Origin': SITE }, body: 'error' });
        }
        if (method === 'PUT' && d.failPut && pathname.startsWith('/playlist/')) return await route.abort();
        const asBefore = d.oldWorker && pathname.startsWith('/playlist/');
        if ((asBefore && headers.authorization) || !(await allowedByPreflight(method, url, headers))) {
          d.blocked.push(method + ' ' + pathname);
          entry.status = -1;
          return await route.abort();
        }
        const wait = Object.keys(d.slow).find((start) => pathname.startsWith(start));
        if (wait) await sleep(d.slow[wait]);
        const r = await worker.fetch(new Request(url, { method, headers, body: req.postData() || undefined }), env, ctx);
        entry.status = r.status;
        if (method === 'PUT' && d.lostPutAnswer && pathname.startsWith('/playlist/')) return await route.abort();
        entry.asker = r.headers.get('X-Playlist-Asker');
        const hold = method === 'GET' && Object.keys(d.slowAnswer).find((start) => pathname.startsWith(start));
        if (hold) await sleep(d.slowAnswer[hold]);
        const out = {};
        r.headers.forEach((v, k) => { out[k] = v; });
        if (asBefore) delete out['x-playlist-asker'];
        return await route.fulfill({ status: r.status, headers: out, body: await r.text() });
      }
      if (url.startsWith('https://moving-music.ghost.io/ghost/api/content/')) {
        return await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: '{"posts":[]}' });
      }
      if (url === SITE + '/media/silence.wav') return await route.fulfill({ status: 200, contentType: 'audio/wav', body: SILENCE });
      if (/^\/playable-[a-z0-9-]+\/$/.test(new URL(url).pathname) && url.startsWith(SITE + '/')) {
        return await route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<!doctype html><html><body><audio src="' + SITE + '/media/silence.wav"></audio></body></html>' });
      }
      if (url.startsWith(SITE + '/')) return await route.fulfill({ status: 404, contentType: 'text/html', body: 'not found' });
      return await route.abort();
    } catch (e) {
      // A page that has moved on no longer takes an answer. The Worker still got the request.
      try { await route.abort(); } catch (e2) {}
    }
  });
  return d;
}

const asked = (d, from, method, start) => d.sent.slice(from).filter((e) => e.m === method && e.p.startsWith(start));

// Opens the page on a device, or opens it again. settle: wait for the player's first
// exchange with the Worker to finish.
async function load(d, { settle = true } = {}) {
  if (!d.page) {
    d.page = await d.context.newPage();
    d.page.on('pageerror', (e) => d.errors.push(String(e && e.message)));
    d.page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR|has been blocked by CORS/.test(m.text())) d.errors.push(m.text()); });
    d.page.on('dialog', async (dialog) => {
      try { if (dialog.type() === 'prompt') await dialog.accept(d.name); else await dialog.accept(); } catch (e) {}
    });
  }
  const from = d.sent.length;
  await d.page.goto(SITE + '/', { waitUntil: 'load', timeout: 30000 });
  await d.page.waitForFunction(() => !!(window.MMP && window.MMP.toggleSong && document.querySelector('.mmp-setlist-save')), null, { timeout: 15000 });
  if (!settle) return;
  if (d.member && !d.noToken) await until(() => asked(d, from, 'GET', '/setlists/').some((e) => e.status !== 0), 5000);
  await sleep(900);
}

const add = (d, slug) => d.page.evaluate((s) => window.MMP.toggleSong({ slug: s, title: s.replace(/-/g, ' ') }), slug);
const play = (d, slug) => d.page.evaluate((s) => window.MMP.playSong({ slug: s, title: s.replace(/-/g, ' ') }), slug);
async function save(d, name) {
  d.name = name;
  await d.page.evaluate(() => document.querySelector('.mmp-setlist-save').click());
}
// The playlist as this browser keeps it, and the words over it in the player.
const kept = (d) => d.page.evaluate(() => {
  const st = JSON.parse(localStorage.getItem('mmp-state-v1') || '{}');
  return { songs: (st.queue || []).map((x) => x.slug), linked: st.linkedSetlistId || null };
});
const heading = (d) => d.page.evaluate(() => (document.querySelector('.mmp-queue-label') || { textContent: '' }).textContent.trim());
const localSlugs = (d, name) => d.page.evaluate(([k, n]) => {
  const s = Object.values(JSON.parse(localStorage.getItem(k) || '{}')).find((x) => x.name === n);
  return s ? s.songs.map((x) => x.slug) : null;
}, [LISTS, name]);

const A = ['playable-a-one', 'playable-a-two'];

// One member, a phone and a laptop, both showing "Friday row" (two songs) as the playlist,
// linked to that saved setlist, with a song on. Then the phone adds a third song.
async function twoDevices(browser, name, { phoneAdds = true } = {}) {
  const who = member(name);
  const phone = await device(browser, 'phone', who);
  const laptop = await device(browser, 'laptop', who);
  await load(phone);
  await add(phone, A[0]);
  await add(phone, A[1]);
  await save(phone, 'Friday row');
  const ready = await until(() => same(slugsAt(who, 'Friday row'), A) && same(playlistSlugsAt(who), A) && !!(playlistAt(who) || {}).linkedSetlistId);
  await load(laptop);
  await play(laptop, A[0]);
  await sleep(1200);
  const id = (storedList(who, 'Friday row') || {}).id;
  check(ready && same(await kept(laptop), { songs: A, linked: id }), 'phone and laptop both show "Friday row" (two songs), linked to the saved setlist');
  if (phoneAdds) {
    await add(phone, 'playable-p-one');
    check(await until(() => same(slugsAt(who, 'Friday row'), [...A, 'playable-p-one']) && same(playlistSlugsAt(who), [...A, 'playable-p-one'])), 'the phone adds a song: the Worker holds "Friday row" and the playlist with three songs');
  }
  return { who, phone, laptop, id };
}

// ---------------------------------------------------------------- the checks

const devices = [];

async function runP(browser) {
  console.log('\nRun P. Two devices change one setlist. The laptop loads a new page, and its read of the playlist fails');
  const { who, phone, laptop } = await twoDevices(browser, 'Pat Rower');
  devices.push(phone, laptop);
  laptop.failGet = '/playlist/';
  await load(laptop);
  equal(await localSlugs(laptop, 'Friday row'), [...A, 'playable-p-one'], 'the laptop\'s new page gets the setlist with the phone\'s song');
  equal((await kept(laptop)).songs, A, 'and keeps its own older playlist, because the playlist could not be read');
  equal({ heading: await heading(laptop), linked: (await kept(laptop)).linked }, { heading: 'Custom playlist', linked: null }, 'that playlist no longer matches "Friday row", so it is linked to nothing');
  await add(laptop, 'playable-x-one');
  await sleep(4500);
  equal(slugsAt(who, 'Friday row'), [...A, 'playable-p-one'], 'a song added on the laptop does not drop the phone\'s song from "Friday row"');
  equal(await localSlugs(laptop, 'Friday row'), [...A, 'playable-p-one'], 'nor from the laptop\'s own copy of it');
  equal((await kept(laptop)).songs, [...A, 'playable-x-one'], 'the laptop\'s playlist has the new song, and goes into no setlist');
}

// The page goes out of view and comes back, as when the member switches to another tab
// and returns. later: the page's clock first jumps ahead by this much, as if the tab had
// sat hidden that long (the player reads again at most once a minute).
const comeBack = (d, later = 0) => d.page.evaluate((ms) => {
  if (ms) {
    if (!window.__now) window.__now = Date.now.bind(Date);
    window.__ahead = (window.__ahead || 0) + ms;
    Date.now = () => window.__now() + window.__ahead;
  }
  const show = (v) => Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v });
  show('hidden'); document.dispatchEvent(new Event('visibilitychange'));
  show('visible'); document.dispatchEvent(new Event('visibilitychange'));
}, later);
const MINUTE = 61 * 1000;
const reads = (d, from) => [asked(d, from, 'GET', '/playlist/').length, asked(d, from, 'GET', '/setlists/').length];

async function runW(browser) {
  console.log('\nRun W. One device. The setlists are slow at page load, and the member adds a song in the first moment');
  const who = member('Wim Hauler');
  const d = await device(browser, 'device with slow setlists', who);
  devices.push(d);
  await load(d);
  await add(d, A[0]);
  await add(d, A[1]);
  await save(d, 'Friday row');
  check(await until(() => same(slugsAt(who, 'Friday row'), A) && same(playlistSlugsAt(who), A) && !!(playlistAt(who) || {}).linkedSetlistId), 'the member saves "Friday row": two songs, and the playlist is linked to it');
  const id = (storedList(who, 'Friday row') || {}).id;
  await sleep(1500);
  d.slow = { '/setlists/': 1500 };
  await load(d, { settle: false });
  await add(d, 'playable-w-one');
  const withSong = [...A, 'playable-w-one'];
  check(await until(() => same(slugsAt(who, 'Friday row'), withSong), 15000), '"Friday row" keeps the song, in the browser and at the Worker');
  d.slow = {};
  await sleep(1500);
  equal(await kept(d), { songs: withSong, linked: id }, 'the playlist keeps the song too, and stays linked to "Friday row"');
  equal(await heading(d), 'Friday row', 'and still shows the setlist\'s name');
  check(await until(() => same(playlistSlugsAt(who), withSong)), 'the Worker\'s copy of the playlist has the song');

  console.log('\nThe same, and the member leaves the page at once, before the read is in');
  await sleep(1500);
  d.slow = { '/setlists/': 1500, '/playlist/': 1500 };
  await load(d, { settle: false });
  await add(d, 'playable-w-two');
  await sleep(150);
  d.slow = {};
  await load(d);
  const both = [...withSong, 'playable-w-two'];
  check(await until(() => same(slugsAt(who, 'Friday row'), both), 12000), 'the song still goes into "Friday row", and reaches the Worker from the next page');
  equal(await localSlugs(d, 'Friday row'), both, 'the browser\'s copy of "Friday row" has it');
  equal({ ...(await kept(d)), heading: await heading(d) }, { songs: both, linked: id, heading: 'Friday row' }, 'and the playlist has it, still linked to "Friday row"');
}

async function runG(browser) {
  console.log('\nRun G. Two devices change one setlist. The laptop\'s page stays open and is not loaded again');
  const { who, phone, laptop, id } = await twoDevices(browser, 'Gus Stacker');
  devices.push(phone, laptop);
  let from = laptop.sent.length;
  await comeBack(laptop);
  await sleep(1500);
  equal(reads(laptop, from), [0, 0], 'a quick switch to another tab and back asks the Worker nothing');
  from = laptop.sent.length;
  await comeBack(laptop, MINUTE);
  check(await until(async () => same(await kept(laptop), { songs: [...A, 'playable-p-one'], linked: id })), 'back in view after more than a minute, the laptop shows the phone\'s song, still linked to "Friday row"');
  await sleep(600);
  equal(reads(laptop, from), [1, 1], 'after one read of the playlist and one of the setlists');
  from = laptop.sent.length;
  await comeBack(laptop);
  await sleep(1200);
  equal(reads(laptop, from), [0, 0], 'coming back again within the minute asks nothing more');
  await add(laptop, 'playable-x-one');
  check(await until(() => same(slugsAt(who, 'Friday row'), [...A, 'playable-p-one', 'playable-x-one'])), 'a song added on the laptop joins the phone\'s song in "Friday row"');

  console.log('\nThe same, and the member adds a song at once, before the read is in');
  const b = await twoDevices(browser, 'Hal Mower');
  devices.push(b.phone, b.laptop);
  b.laptop.slow = { '/setlists/': 1200, '/playlist/': 1200 };
  await comeBack(b.laptop, MINUTE);
  await add(b.laptop, 'playable-x-one');
  await sleep(6500);
  const joined = [...A, 'playable-p-one', 'playable-x-one'];
  check(await until(() => same(slugsAt(b.who, 'Friday row'), joined)), 'the phone\'s song stays in "Friday row", and the laptop\'s joins it: the change waited for the read');
  equal({ ...(await kept(b.laptop)), heading: await heading(b.laptop) }, { songs: joined, linked: b.id, heading: 'Friday row' }, 'the laptop shows both, still linked to "Friday row"');

  console.log('\nBack in view with nothing changed elsewhere');
  const solo = member('Ida Sawyer');
  const one = await device(browser, 'single device', solo);
  devices.push(one);
  await load(one);
  await add(one, A[0]);
  await add(one, A[1]);
  check(await until(() => same(playlistSlugsAt(solo), A)), 'a member with one device has a playlist of two songs, saved as no setlist');
  await sleep(2500);
  // The second song's audio address is found when it plays. The Worker's copy of the
  // playlist was sent before that, and does not have it.
  await play(one, A[1]);
  await sleep(1500);
  const on = () => one.page.evaluate(() => { const st = JSON.parse(localStorage.getItem('mmp-state-v1') || '{}'); return { slug: st.slug || null, audio: !!st.audioUrl, songs: (st.queue || []).map((x) => x.slug) }; });
  const before = await on();
  from = one.sent.length;
  await comeBack(one, MINUTE);
  check(await until(() => asked(one, from, 'GET', '/playlist/').some((e) => e.status === 200)), 'back in view, the page reads again');
  await sleep(800);
  equal(await on(), before, 'and the playlist, the song that is on and its audio are as they were');
  check(before.audio && before.slug === A[1] && !((playlistAt(solo) || { queue: [] }).queue[1] || {}).audioUrl, 'with a song on whose audio this page found itself');
  equal(asked(one, from, 'PUT', '/').length, 0, 'and nothing is sent');
  one.slow = { '/setlists/': 1200, '/playlist/': 1200 };
  await save(one, 'Solo list');
  check(await until(() => same(slugsAt(solo, 'Solo list'), A)), 'the member saves the playlist as "Solo list"');
  await sleep(1500);
  await comeBack(one, MINUTE);
  await add(one, 'playable-x-one');
  check(await until(() => same(slugsAt(solo, 'Solo list'), [...A, 'playable-x-one']), 15000), 'a song added before the next read is in goes into "Solo list" once the read is in');
  equal(await heading(one), 'Solo list', 'and the playlist stays linked to it');

  console.log('\nA page that stays in view the whole time');
  const c = await twoDevices(browser, 'Jo Picker');
  devices.push(c.phone, c.laptop);
  await add(c.laptop, 'playable-x-one');
  check(await until(() => same(slugsAt(c.who, 'Friday row'), joined) && same(playlistSlugsAt(c.who), joined)), 'the laptop never left view. A song added there joins the phone\'s, in "Friday row" and in the playlist');
}

// One device whose playlist is the saved setlist "Friday row", linked, with a song on.
async function oneDevice(browser, name) {
  const who = member(name);
  const d = await device(browser, 'device of ' + name, who);
  devices.push(d);
  await load(d);
  await add(d, A[0]);
  await add(d, A[1]);
  await save(d, 'Friday row');
  const ready = await until(() => same(slugsAt(who, 'Friday row'), A) && same(playlistSlugsAt(who), A) && !!(playlistAt(who) || {}).linkedSetlistId);
  await sleep(1500);
  await play(d, A[0]);
  await sleep(1000);
  check(ready, 'the playlist is "Friday row" (two songs), linked to the saved setlist');
  return { who, d, id: (storedList(who, 'Friday row') || {}).id };
}

async function runS(browser) {
  const withSong = [...A, 'playable-s-one'];
  const cases = [
    ['at page load, with slow setlists', (d) => { d.slow = { '/setlists/': 4000 }; }, (d) => load(d, { settle: false })],
    ['on coming back into view, with slow setlists', (d) => { d.slow = { '/setlists/': 4000 }; }, (d) => comeBack(d, MINUTE)],
    ['on coming back into view, with a slow answer to the playlist read', (d) => { d.slowAnswer = { '/playlist/': 3000 }; }, (d) => comeBack(d, MINUTE)],
    ['that begins just after the change, before the change is sent', (d) => { d.slowAnswer = { '/playlist/': 3000 }; }, (d) => comeBack(d, MINUTE), true],
  ];
  for (let i = 0; i < cases.length; i++) {
    const [when, slowDown, begin, addFirst] = cases[i];
    console.log('\nSlow read ' + when + '. The song just added reaches the Worker before the read is in');
    const { who, d, id } = await oneDevice(browser, 'Sue Slow ' + (i + 1));
    slowDown(d);
    const from = d.sent.length;
    if (addFirst) {
      await add(d, 'playable-s-one');
      await sleep(1000);
      await begin(d);
    } else {
      await begin(d);
      await sleep(100);
      await add(d, 'playable-s-one');
    }
    await sleep(9000);
    equal({ ...(await kept(d)), heading: await heading(d) }, { songs: withSong, linked: id, heading: 'Friday row' }, 'the playlist keeps the song and stays linked to "Friday row"');
    equal([await localSlugs(d, 'Friday row'), slugsAt(who, 'Friday row')], [withSong, withSong], '"Friday row" has the song, in the browser and at the Worker');
    equal(playlistSlugsAt(who), withSong, 'the Worker\'s copy of the playlist has it');
    equal(asked(d, from, 'PUT', '/playlist/').length, 1, 'and the playlist was sent once');
  }
}

// The songs in the player's list on the page.
const rows = (d) => d.page.evaluate(() => [...document.querySelectorAll('.mmp-queue-item')].map((n) => n.getAttribute('data-id')));

async function runF(browser) {
  const withSong = [...A, 'playable-p-one'];
  for (const [what, set] of [['gets no answer', 'failGet'], ['gets an error (500)', 'status500']]) {
    console.log('\nFailed read. The phone adds a song, the laptop comes back into view, and its read of the playlist ' + what);
    const { who, phone, laptop } = await twoDevices(browser, 'Fay ' + set);
    devices.push(phone, laptop);
    laptop[set] = '/playlist/';
    const from = laptop.sent.length;
    await comeBack(laptop, MINUTE);
    await sleep(3500);
    check(asked(laptop, from, 'GET', '/playlist/').length > 0, 'the laptop asks for the playlist');
    equal(asked(laptop, from, 'PUT', '/playlist/').length, 0, 'and sends none of its own');
    equal(playlistSlugsAt(who), withSong, 'the Worker still holds the playlist with the phone\'s song');
    await load(phone);
    equal(await rows(phone), withSong, 'and the phone\'s next page shows it');
    laptop[set] = '';
    await comeBack(laptop, MINUTE);
    check(await until(async () => same(await rows(laptop), withSong)), 'when a later read works, the laptop shows it too');
  }

  console.log('\nA member the Worker holds no playlist for');
  const who = member('Fern First');
  const d = await device(browser, 'device with a playlist the Worker lacks', who);
  devices.push(d);
  await load(d);
  await play(d, A[0]);
  await add(d, A[1]);
  check(await until(() => same(playlistSlugsAt(who), A)), 'a playlist of two songs reaches the Worker');
  await sleep(1500);
  kv.m.delete('playlist:' + who.uuid);
  await load(d);
  check(await until(() => same(playlistSlugsAt(who), A)), 'if the Worker has none, the next page sends the one in the browser');
}

// The member changes the playlist and leaves the page before the player's two seconds are up.
async function runL(browser) {
  const L = ['playable-l-one', 'playable-l-two', 'playable-l-three', 'playable-l-four'];
  const begin = async (name, more = {}) => {
    const who = member(name);
    const d = Object.assign(await device(browser, 'page of ' + name, who), more);
    devices.push(d);
    await load(d);
    await add(d, L[0]);
    await add(d, L[1]);
    check(await until(() => same(playlistSlugsAt(who), L.slice(0, 2))), 'the member has a playlist of two songs at the Worker');
    await sleep(2500);
    return { who, d };
  };
  const leaves = async (who, d, songs) => {
    check(await until(() => same(playlistSlugsAt(who), songs), 5000), 'the song added just before leaving reaches the Worker');
    equal(await rows(d), songs, 'and the next page shows it');
  };

  if (process.env.AS_IS || await workerTakesToken()) {
    console.log('\nChange the playlist and leave at once. The Worker asks for the token');
    env.PLAYLIST_TOKEN = 'required';
    const { who, d } = await begin('Lee Rower');
    const from = d.sent.length;
    await add(d, L[2]);
    await load(d);
    await leaves(who, d, L.slice(0, 3));
    const puts = asked(d, from, 'PUT', '/playlist/');
    check(puts.length === 1 && puts[0].token && puts[0].status === 200, 'it was sent once, at once, with the token in hand');
    env.PLAYLIST_TOKEN = 'optional';
  }

  console.log('\nChange the playlist and leave at once. The Worker is one from before the move to the token');
  const b = await begin('Lou Hauler', { oldWorker: true });
  await add(b.d, L[2]);
  await load(b.d);
  await leaves(b.who, b.d, L.slice(0, 3));

  console.log('\nLeave while the player waits for Ghost to give a token. The Worker does not ask for one');
  const c = await begin('Lin Mower');
  // The token in hand is too old to send, and Ghost is slow to give another.
  await c.d.page.evaluate((ms) => { const now = Date.now.bind(Date); Date.now = () => now() + ms; }, 5 * MINUTE);
  c.d.ghostSlow = 4000;
  const from = c.d.sent.length;
  await add(c.d, L[2]);
  await sleep(3000);
  equal(asked(c.d, from, 'PUT', '/playlist/').length, 0, 'three seconds after the change the player still waits for Ghost');
  c.d.ghostSlow = 0;
  await load(c.d);
  await leaves(c.who, c.d, L.slice(0, 3));
}

// The member changes a linked playlist while a read is on its way, and moves on before the
// read is in.
async function runH(browser) {
  const withSong = [...A, 'playable-h-one'];
  const clear = (d) => d.page.evaluate(() => document.querySelector('.mmp-queue-clear').click());
  const begin = async (name) => {
    const one = await oneDevice(browser, name);
    one.d.slow = { '/setlists/': 1500 };
    await comeBack(one.d, MINUTE);
    await add(one.d, 'playable-h-one');
    await sleep(200);
    return one;
  };

  console.log('\nAdd a song before the read is in, then clear the playlist');
  const a = await begin('Hope Clear');
  await clear(a.d);
  check(await until(() => same(slugsAt(a.who, 'Friday row'), withSong)), 'the song goes into "Friday row" all the same');
  equal(await kept(a.d), { songs: [], linked: null }, 'and the playlist is empty, linked to nothing');

  console.log('\nAdd a song before the read is in, then save the playlist as a new setlist');
  const b = await begin('Hope Copy');
  await save(b.d, 'Copy');
  await add(b.d, 'playable-h-two');
  check(await until(() => same(slugsAt(b.who, 'Friday row'), withSong) && same(slugsAt(b.who, 'Copy'), [...withSong, 'playable-h-two'])), 'the first song goes into "Friday row", and a song added after that into the new setlist');
  equal(await heading(b.d), 'Copy', 'and the playlist is linked to the new one');

  console.log('\nThe same clear, and the phone changed the setlist meanwhile');
  const c = await twoDevices(browser, 'Hope Phone');
  devices.push(c.phone, c.laptop);
  c.laptop.slow = { '/setlists/': 1500 };
  await comeBack(c.laptop, MINUTE);
  await add(c.laptop, 'playable-h-one');
  await sleep(200);
  await clear(c.laptop);
  await sleep(6500);
  equal(slugsAt(c.who, 'Friday row'), [...A, 'playable-p-one'], 'the phone\'s change to "Friday row" stands');
}

// The Worker's store shows an older playlist for a while after a write.
async function runK(browser) {
  console.log('\nThe store has not caught up. The page comes back into view and reads the playlist from before its own last change');
  const { who, d, id } = await oneDevice(browser, 'Kit Early');
  const older = kv.m.get('playlist:' + who.uuid);
  const withSong = [...A, 'playable-k-one'];
  await add(d, 'playable-k-one');
  check(await until(() => same(playlistSlugsAt(who), withSong) && same(slugsAt(who, 'Friday row'), withSong)), 'a song added reaches the Worker, in the playlist and in "Friday row"');
  await sleep(800);
  const newer = kv.m.get('playlist:' + who.uuid);
  kv.m.set('playlist:' + who.uuid, older);
  const from = d.sent.length;
  await comeBack(d, MINUTE);
  await sleep(2500);
  equal({ ...(await kept(d)), heading: await heading(d) }, { songs: withSong, linked: id, heading: 'Friday row' }, 'the page keeps the song, still linked to "Friday row"');
  check(same(playlistSlugsAt(who), withSong) && asked(d, from, 'PUT', '/').length === 1, 'and sends it once more, because the copy it read lacks the song');
  kv.m.set('playlist:' + who.uuid, newer);

  // Another device's later change is taken as always.
  const phone = await device(browser, 'phone of Kit Early', who);
  devices.push(phone);
  await load(phone);
  await play(phone, A[0]);
  await phone.page.evaluate((ms) => { const now = Date.now.bind(Date); Date.now = () => now() + ms; }, 2 * MINUTE);
  await add(phone, 'playable-k-two');
  await until(() => playlistSlugsAt(who).length === 4);
  await comeBack(d, MINUTE);
  check(await until(async () => same((await kept(d)).songs, [...withSong, 'playable-k-two'])), 'a later change from the phone still arrives');
}

// ---------------------------------------------------------------- the playlist's merge

const M = ['playable-a-one', 'playable-a-two', 'playable-a-three'];
const OTHER = ['playable-s-one', 'playable-s-two'];
const ELSE = ['playable-m-one', 'playable-m-two'];
const short = (l) => (l || []).map((x) => x.replace('playable-', '')).join(' ') || '(empty)';
const results = []; // [case, what the member ends with], for comparing two players

const reorder = (d, order) => d.page.evaluate((o) => { window.__order = o; window.__sort.opts.onEnd(); }, order);
const clear = (d) => d.page.evaluate(() => document.querySelector('.mmp-queue-clear').click());
async function openSaved(d, name) {
  await d.page.evaluate(() => document.querySelector('.mmp-setlist-load').click());
  await d.page.waitForFunction((n) => [...document.querySelectorAll('.mmp-queue-list *')].some((x) => x.children.length === 0 && x.textContent.trim() === n), name, { timeout: 8000 });
  await d.page.evaluate((n) => [...document.querySelectorAll('.mmp-queue-list *')].find((x) => x.children.length === 0 && x.textContent.trim() === n).click(), name);
}
async function seeded(browser, label, who, at = 0) {
  const d = await device(browser, label, who);
  await d.context.addInitScript(() => { window.Sortable = class { constructor(list, opts) { this.opts = opts; window.__sort = this; } toArray() { return window.__order; } destroy() {} }; });
  if (at) await d.context.addInitScript((ms) => { const now = Date.now.bind(Date); Date.now = () => now() + ms; }, at);
  devices.push(d);
  return d;
}
// A member with two saved setlists and a playlist of three songs at the Worker, sent by a phone.
async function threeSongs(browser, name, { songs = M, phoneAt = 0, laptopAt = 0 } = {}) {
  const who = member(name);
  const set = (id, title, list) => ({ id, name: title, songs: list.map((slug) => ({ slug, title: slug })), created_at: 1, updated_at: Date.now() - 1000 });
  kv.m.set('setlists:' + who.uuid, { v: JSON.stringify({ v: 1, lists: { sl_other: set('sl_other', 'Other', OTHER), sl_else: set('sl_else', 'Elsewhere', ELSE) }, deleted: {}, savedAt: 1 }) });
  const phone = await seeded(browser, 'phone of ' + name, who, phoneAt);
  await load(phone);
  for (const s of songs) await add(phone, s);
  await until(() => same(playlistSlugsAt(who), songs));
  await sleep(300);
  return { who, phone, laptop: await seeded(browser, 'laptop of ' + name, who, laptopAt) };
}
// What the member has in the end: both devices load a new page.
async function inTheEnd(what, who, ds) {
  for (const d of ds) await load(d);
  await sleep(300);
  const shown = [];
  for (const d of ds) shown.push(await rows(d));
  results.push([what, short(shown[0])]);
  return shown.every((x) => same(x, shown[0])) && same(playlistSlugsAt(who), shown[0]) ? shown[0] : { devices: shown, worker: playlistSlugsAt(who) };
}

async function runM(browser) {
  console.log('\nThe table in docs/setlists.md, "The playlist\'s merge". The laptop is open and in view, and has not seen what the phone did');
  const X = 'playable-x-one';
  const P = 'playable-p-one';
  const here = {
    'no change': async (d) => comeBack(d, MINUTE),
    'songs added': async (d) => add(d, X),
    'songs removed': async (d) => add(d, M[0]), // a second tap takes it out
    reordered: async (d) => reorder(d, [M[2], M[1], M[0]]),
    cleared: clear,
    'another setlist opened': async (d) => openSaved(d, 'Other'),
  };
  const there = {
    'no change': async () => {},
    'songs added': async (b) => { await add(b.phone, P); await until(() => playlistSlugsAt(b.who).includes(P)); },
    replaced: async (b) => { await openSaved(b.phone, 'Elsewhere'); await until(() => same(playlistSlugsAt(b.who), ELSE)); },
    empty: async (b) => { await clear(b.phone); await until(() => playlistSlugsAt(b.who).length === 0); },
    'nothing stored': async (b) => { kv.m.delete('playlist:' + b.who.uuid); },
    'read failed': async (b) => { await add(b.phone, P); await until(() => playlistSlugsAt(b.who).includes(P)); b.laptop.failGet = '/playlist/'; },
  };
  const back = [M[2], M[1], M[0]];
  const table = {
    'no change': [M, [...M, P], ELSE, [], M, [...M, P]],
    // In the last case the laptop leaves before it could read, and the Worker joins the two.
    'songs added': [[...M, X], [...M, P, X], [...ELSE, X], [X], [...M, X], [...M, X, P]],
    'songs removed': [M.slice(1), [...M.slice(1), P], ELSE, [], M.slice(1), [...M.slice(1), P]],
    reordered: [back, [...back, P], ELSE, [], back, [...back, P]],
    cleared: [[], [P], ELSE, [], [], [P]],
    'another setlist opened': [OTHER, [...OTHER, P], [...OTHER, ...ELSE], OTHER, OTHER, [...OTHER, P]],
  };
  const jobs = [];
  for (const [mine, row] of Object.entries(table)) Object.keys(there).forEach((theirs, i) => jobs.push({ mine, theirs, want: row[i] }));
  const one = async ({ mine, theirs, want }) => {
    const what = 'page: ' + mine + '. Worker: ' + theirs;
    const b = await threeSongs(browser, 'Mia ' + mine + ' ' + theirs);
    await load(b.laptop);
    await play(b.laptop, M[1]);
    await sleep(700);
    await there[theirs](b);
    const from = b.laptop.sent.length;
    await here[mine](b.laptop);
    await sleep(4500);
    const lines = [];
    if (theirs === 'read failed') {
      lines.push([asked(b.laptop, from, 'PUT', '/playlist/').length === 0, what + ': nothing is sent']);
      b.laptop.failGet = '';
    }
    const end = await inTheEnd(what, b.who, theirs === 'nothing stored' ? [b.laptop] : [b.laptop, b.phone]);
    lines.push([same(end, want), what + ': ' + short(want) + (same(end, want) ? '' : ', got ' + (Array.isArray(end) ? short(end) : JSON.stringify(end)))]);
    const lists = stored(b.who).lists;
    lines.push([same([lists.sl_other, lists.sl_else].map((s) => s.songs.map((q) => q.slug)), [OTHER, ELSE]), what + ': the saved setlists are as they were']);
    for (const d of [b.laptop, b.phone]) await d.page.close();
    return lines;
  };
  for (let i = 0; i < jobs.length; i += 6) (await Promise.all(jobs.slice(i, i + 6).map(one))).flat().forEach(([ok, what]) => check(ok, what));
}

const FIVE = ['one', 'two', 'three', 'four', 'five'].map((x) => 'playable-f-' + x);
async function runN(browser) {
  const X = 'playable-x-one';
  const lag = (d, ms) => { d.slow = { '/setlists/': ms, '/playlist/': ms }; };

  console.log('\nN1. A page that starts empty while the Worker holds five songs, and a tap on + at once');
  for (const [ms, wait] of [[0, 0], [300, 0], [300, 700], [1500, 2000]]) {
    const b = await threeSongs(browser, 'Nan First ' + ms + ' ' + wait, { songs: FIVE });
    lag(b.laptop, ms);
    await load(b.laptop, { settle: false });
    await sleep(wait);
    await add(b.laptop, X);
    await sleep(ms ? 9000 : 5000);
    lag(b.laptop, 0);
    const what = 'N1, first tap on a new device, ' + ms + ' ms a request, after ' + wait + ' ms';
    equal(await inTheEnd(what, b.who, [b.phone, b.laptop]), [...FIVE, X], what + ': the five songs and the new one');
  }

  console.log('\nThe same, and the member leaves before the first read is in');
  {
    const b = await threeSongs(browser, 'Nan Leaves', { songs: FIVE });
    lag(b.laptop, 2500);
    await load(b.laptop, { settle: false });
    await sleep(500);
    await add(b.laptop, X);
    await sleep(200);
    await b.laptop.page.goto('about:blank');
    await sleep(3500);
    equal(playlistSlugsAt(b.who), FIVE, 'the Worker still holds the five songs');
    lag(b.laptop, 0);
    const what = 'first tap on a new device, then leave before the read is in';
    equal(await inTheEnd(what, b.who, [b.laptop, b.phone]), [...FIVE, X], 'and the next page adds the new one');
  }

  console.log('\nN2. The next day: the browser\'s own copy is over 24 hours old');
  {
    const b = await threeSongs(browser, 'Nat Nextday', { songs: FIVE });
    await b.phone.page.goto('about:blank');
    await b.phone.context.addInitScript((ms) => { const now = Date.now.bind(Date); Date.now = () => now() + ms; }, 25 * 3600e3);
    lag(b.phone, 300);
    await load(b.phone, { settle: false });
    await add(b.phone, X);
    await sleep(6000);
    lag(b.phone, 0);
    equal(await inTheEnd('N2, first tap on the next day', b.who, [b.phone, b.laptop]), [...FIVE, X], 'the five songs and the new one');
  }

  for (const [what, set] of [['the send fails', 'failPut'], ['the Worker takes it and the answer is lost', 'lostPutAnswer']]) {
    console.log('\nN3. The laptop adds a song and ' + what + '. The phone adds three. The laptop comes back into view');
    const b = await threeSongs(browser, 'Ned ' + set);
    await load(b.laptop);
    b.laptop[set] = true;
    await add(b.laptop, X);
    await sleep(3500);
    b.laptop[set] = false;
    await load(b.phone);
    const P = ['playable-p-one', 'playable-p-two', 'playable-p-three'];
    for (const s of P) await add(b.phone, s);
    await until(() => P.every((s) => playlistSlugsAt(b.who).includes(s)));
    await sleep(500);
    await comeBack(b.laptop, MINUTE);
    await sleep(3500);
    const end = await inTheEnd('N3, ' + what, b.who, [b.phone, b.laptop]);
    check(Array.isArray(end) && same([...end].sort(), [...M, X, ...P].sort()), 'every song of both is there, once: ' + (Array.isArray(end) ? short(end) : JSON.stringify(end)));
  }

  console.log('\nN4. A device whose clock is wrong');
  for (const [what, clocks] of [['the phone 10 minutes behind', { phoneAt: -600000 }], ['the laptop 10 minutes ahead', { laptopAt: 600000 }]]) {
    const b = await threeSongs(browser, 'Nora ' + what, clocks);
    await load(b.laptop);
    await add(b.laptop, 'playable-l-one');
    await until(() => playlistSlugsAt(b.who).includes('playable-l-one'));
    await load(b.phone);
    await add(b.phone, 'playable-p-one');
    await until(() => playlistSlugsAt(b.who).includes('playable-p-one'));
    await comeBack(b.laptop, MINUTE);
    await sleep(1500);
    await add(b.laptop, X);
    await sleep(3500);
    equal(await inTheEnd('N4, ' + what, b.who, [b.phone, b.laptop]), [...M, 'playable-l-one', 'playable-p-one', X], what + ': every song is there');
  }

  console.log('\nN7. A page that took the Worker\'s playlist and played nothing, then a new page and a tap on + at once');
  {
    const b = await threeSongs(browser, 'Ngaio Same', { songs: FIVE });
    await load(b.laptop);
    lag(b.laptop, 300);
    await load(b.laptop, { settle: false });
    await add(b.laptop, X);
    await sleep(6000);
    lag(b.laptop, 0);
    equal(await inTheEnd('N7, first tap on the second page', b.who, [b.phone, b.laptop]), [...FIVE, X], 'the five songs and the new one');
  }

  console.log('\nThe song that is on');
  {
    const b = await threeSongs(browser, 'Nils Playing');
    lag(b.laptop, 800);
    await load(b.laptop, { settle: false });
    await add(b.laptop, X); // the first song of an empty playlist starts to play
    await sleep(6000);
    const on = await b.laptop.page.evaluate(() => ({ slug: JSON.parse(localStorage.getItem('mmp-state-v1')).slug, playing: window.MMP.isPlaying('playable-x-one'), row: (document.querySelector('.mmp-queue-item.is-current') || { getAttribute() {} }).getAttribute('data-id') }));
    equal(on, { slug: X, playing: true, row: X }, 'it plays on, and is the current song in the joined playlist');
    lag(b.laptop, 0);
  }

  console.log('\nThe link. Both devices have "Friday row" open, and the playlist was opened as another setlist on one');
  {
    const { who, phone, laptop, id } = await twoDevices(browser, 'Nell Linker');
    devices.push(phone, laptop);
    await add(laptop, X);
    const all = [...A, 'playable-p-one', X];
    check(await until(() => same(slugsAt(who, 'Friday row'), all) && same(playlistSlugsAt(who), all)), 'a song added on each: both are in "Friday row" and in the playlist');
    equal((await kept(laptop)).linked, id, 'and the playlist is still linked to it');
    const b = await threeSongs(browser, 'Nico Linker');
    await load(b.laptop);
    await openSaved(b.phone, 'Elsewhere');
    await until(() => same(playlistSlugsAt(b.who), ELSE));
    await openSaved(b.laptop, 'Other');
    await sleep(3500);
    equal({ ...(await kept(b.laptop)), heading: await heading(b.laptop) }, { songs: [...OTHER, ...ELSE], linked: null, heading: 'Custom playlist' }, 'two different setlists opened: all the songs, as a custom playlist');
    await add(b.laptop, X);
    await sleep(6500);
    equal([slugsAt(b.who, 'Other'), slugsAt(b.who, 'Elsewhere')], [OTHER, ELSE], 'and a song added then goes into neither');
    // Live today: the song goes into the setlist opened last. Here it is in the playlist only.
    check(playlistSlugsAt(b.who).includes(X), 'it is in the playlist');
    const c = await threeSongs(browser, 'Nia Linker');
    await load(c.laptop);
    await add(c.phone, M[1]); // a second tap takes it out
    await until(() => !playlistSlugsAt(c.who).includes(M[1]));
    await openSaved(c.laptop, 'Other');
    await sleep(3500);
    equal({ ...(await kept(c.laptop)), heading: await heading(c.laptop) }, { songs: OTHER, linked: 'sl_other', heading: 'Other' }, 'a setlist opened here, and a song taken out there: nothing is mixed, and the setlist stays open');
    await add(c.laptop, X);
    check(await until(() => same(slugsAt(c.who, 'Other'), [...OTHER, X]) && same(playlistSlugsAt(c.who), [...OTHER, X])), 'and a song added then goes into it');
  }
}

// Does this Worker let a browser send the member's token to the playlist route?
const workerTakesToken = () => allowedByPreflight('GET', WORKER + '/playlist/abcd1234', { authorization: 'Bearer x' });
const other = (method, path, body, who) => (async () => worker.fetch(new Request(WORKER + path, {
  method, headers: { 'Content-Type': 'application/json', ...(who ? { Authorization: 'Bearer ' + (await tokenFor(who)) } : {}) }, body,
}), env, ctx))();

async function runE(browser) {
  console.log('\nScenario E. Someone who holds only a member\'s UUID asks for her playlist');
  const who = member('Eve Mower');
  const stranger = member('Sam Other');
  const mark = await device(browser, 'member whose playlist is asked for', who);
  devices.push(mark);
  await load(mark);
  await add(mark, A[0]);
  await add(mark, A[1]);
  await save(mark, 'Friday row');
  check(await until(() => same(slugsAt(who, 'Friday row'), A) && same(playlistSlugsAt(who), A) && !!(playlistAt(who) || {}).linkedSetlistId), 'the member saves "Friday row", and her playlist is linked to it');
  const id = (storedList(who, 'Friday row') || {}).id;
  const junk = JSON.stringify({ linkedSetlistId: id, queue: [{ slug: 'junk-one', title: 'junk one' }, { slug: 'junk-two', title: 'junk two' }], savedAt: Date.now() });

  env.PLAYLIST_TOKEN = 'optional';
  check((await other('GET', '/playlist/' + who.uuid)).status === 200, 'while the Worker does not ask for the token, the playlist route answers a request without one, as it does today');

  env.PLAYLIST_TOKEN = 'required';
  await sleep(2500);
  const asItWas = kv.m.get('playlist:' + who.uuid).v;
  const read = await other('GET', '/playlist/' + who.uuid);
  check(read.status === 401 && !(await read.text()).includes('playable'), 'once the Worker asks for the token, a read without one is refused (401) and gives nothing out');
  check((await other('PUT', '/playlist/' + who.uuid, junk)).status === 401, 'and a write without one is refused (401)');
  const asMember = await other('GET', '/playlist/' + who.uuid, null, stranger);
  check(asMember.status === 403 && (await other('PUT', '/playlist/' + who.uuid, junk, stranger)).status === 403, 'another signed-in member is refused too (403), read and write');
  check(kv.m.get('playlist:' + who.uuid).v === asItWas, 'the stored playlist is untouched');
  await load(mark);
  equal({ ...(await kept(mark)), heading: await heading(mark) }, { songs: A, linked: id, heading: 'Friday row' }, 'the member\'s next page shows her own playlist, linked to "Friday row"');
  await add(mark, 'playable-x-one');
  check(await until(() => same(slugsAt(who, 'Friday row'), [...A, 'playable-x-one']) && same(playlistSlugsAt(who), [...A, 'playable-x-one'])), 'a song she adds goes into "Friday row" and into her playlist at the Worker');
  check(asked(mark, 0, 'GET', '/playlist/').concat(asked(mark, 0, 'PUT', '/playlist/')).filter((e) => e.status === 200).every((e) => e.token), 'every playlist request her player made carried her token');
  env.PLAYLIST_TOKEN = 'optional';
}

// The player the live site loads today: the commit in the player.js line of the Site
// header code, as this repo records it.
function pinnedPlayer() {
  try {
    const head = fs.readFileSync(path.join(ROOT, 'ghost', 'codeinjection-head.html'), 'utf8');
    const pin = (head.match(/moving-music-player@([0-9a-f]{7,40})\/player\.js/) || [])[1];
    return { pin, source: execFileSync('git', ['-C', ROOT, 'show', pin + ':player.js'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }) };
  } catch (e) {
    return null;
  }
}

async function runR(browser) {
  const old = pinnedPlayer();
  if (!old) { note('could not read the pinned player from git, so the steps of the move are not played'); return; }
  const who = member('Rae Rower');
  const SONGS = ['playable-r-one', 'playable-r-two'];
  const tokens = (d, from) => asked(d, from, 'GET', '/playlist/').concat(asked(d, from, 'PUT', '/playlist/')).filter((e) => e.status === 200).map((e) => e.token);

  console.log('\nThe move, step A. The Worker takes the token and does not ask for it. The site still loads the pinned player (' + old.pin + ')');
  env.PLAYLIST_TOKEN = 'optional';
  const oldPage = await device(browser, 'page with the pinned player', who, { source: old.source });
  devices.push(oldPage);
  await load(oldPage);
  await add(oldPage, SONGS[0]);
  await add(oldPage, SONGS[1]);
  check(await until(() => same(playlistSlugsAt(who), SONGS)), 'the pinned player\'s playlist reaches the Worker as it does today');
  check(tokens(oldPage, 0).length > 0 && tokens(oldPage, 0).every((t) => !t) && oldPage.blocked.length === 0, 'it sends no token, and the browser stops nothing');
  const second = await device(browser, 'second page with the pinned player', who, { source: old.source });
  devices.push(second);
  await load(second);
  equal((await kept(second)).songs.length ? (await kept(second)).songs : await second.page.evaluate(() => [...document.querySelectorAll('.mmp-queue-item')].map((n) => n.getAttribute('data-id'))), SONGS, 'and a second device with the pinned player gets it');

  console.log('\nStep B. The new player is pinned. The Worker still does not ask');
  const fresh = await device(browser, 'page with the new player', who);
  devices.push(fresh);
  await load(fresh);
  equal(await fresh.page.evaluate(() => [...document.querySelectorAll('.mmp-queue-item')].map((n) => n.getAttribute('data-id'))), SONGS, 'a page with the new player shows the member\'s playlist');
  await add(fresh, 'playable-r-three');
  check(await until(() => same(playlistSlugsAt(who), [...SONGS, 'playable-r-three'])), 'and a song added there reaches the Worker');
  const sentB = asked(fresh, 0, 'GET', '/playlist/').concat(asked(fresh, 0, 'PUT', '/playlist/'));
  check(sentB.length > 0 && sentB.every((e) => e.token && e.status === 200 && e.asker === 'own') && fresh.blocked.length === 0, 'its playlist requests carry the member\'s token, and the Worker finds it good');
  await load(second);
  equal(await second.page.evaluate(() => [...document.querySelectorAll('.mmp-queue-item')].map((n) => n.getAttribute('data-id'))), [...SONGS, 'playable-r-three'], 'a page that still runs the pinned player keeps working beside it');

  console.log('\nStep C. The Worker asks for the token');
  env.PLAYLIST_TOKEN = 'required';
  await add(fresh, 'playable-r-four');
  const four = [...SONGS, 'playable-r-three', 'playable-r-four'];
  check(await until(() => same(playlistSlugsAt(who), four)), 'the new player goes on as before: a song added reaches the Worker');
  const third = await device(browser, 'another device with the new player', who);
  devices.push(third);
  await load(third);
  equal(await third.page.evaluate(() => [...document.querySelectorAll('.mmp-queue-item')].map((n) => n.getAttribute('data-id'))), four, 'and another device gets the playlist');

  console.log('\nStep C, and a page that was left open with the pinned player');
  let from = oldPage.sent.length;
  await add(oldPage, 'playable-r-late');
  await sleep(3500);
  const late = asked(oldPage, from, 'PUT', '/playlist/');
  check(late.length > 0 && late.every((e) => e.status === 401) && same(playlistSlugsAt(who), four), 'a song added there is refused by the Worker (401), and the Worker\'s copy is as it was');
  check((await kept(oldPage)).songs.includes('playable-r-late') && oldPage.errors.length === 0, 'the song stays in that browser\'s playlist, and the page shows no error');
  oldPage.source = fs.readFileSync(PLAYER_JS, 'utf8');
  await load(oldPage);
  const after = await oldPage.page.evaluate(() => [...document.querySelectorAll('.mmp-queue-item')].map((n) => n.getAttribute('data-id')));
  note('that page then loads the new player and takes the Worker\'s playlist ' + JSON.stringify(after)
    + (after.includes('playable-r-late') ? '' : ': the song added on the old page after step C is not in it. This is why step C waits until old pages are gone'));
  equal(after, four, 'everything the Worker held is there');

  console.log('\nStep C, and a signed-in member whom Ghost gives no token');
  const dry = member('Ned Hauler');
  const noTok = await device(browser, 'page of a member with no token', dry);
  devices.push(noTok);
  noTok.noToken = true;
  await load(noTok);
  await add(noTok, SONGS[0]);
  await add(noTok, SONGS[1]);
  await sleep(3500);
  const refused = asked(noTok, 0, 'GET', '/playlist/').concat(asked(noTok, 0, 'PUT', '/playlist/'));
  check(refused.length > 0 && refused.every((e) => e.status === 401) && playlistAt(dry) === null, 'the Worker refuses the playlist (401) and stores nothing');
  equal((await kept(noTok)).songs, SONGS, 'the playlist stays in the browser');
  noTok.noToken = false;
  await comeBack(noTok, 5 * MINUTE);
  check(await until(() => same(playlistSlugsAt(dry), SONGS)), 'when Ghost gives the token again and the page comes back into view, the page sends the playlist it kept');
  equal((await kept(noTok)).songs, SONGS, 'and still has it');

  console.log('\nBack from step C to step B (the rollback)');
  env.PLAYLIST_TOKEN = 'optional';
  from = second.sent.length;
  await load(second);
  await add(second, 'playable-r-five');
  check(await until(() => same(playlistSlugsAt(who), [...four, 'playable-r-five'])), 'a page with the pinned player syncs again');
}

// The new player against a Worker from before this change, which does not let a browser
// send the token to the playlist route. Run with WORKER_DIR set to such a Worker.
async function runOldWorker(browser) {
  console.log('\nThe new player against a Worker from before the move (a rollback of step A, or step B done first)');
  const who = member('Ola Picker');
  const SONGS = ['playable-o-one', 'playable-o-two'];
  const d = await device(browser, 'page with the new player, old Worker', who);
  devices.push(d);
  await load(d);
  await add(d, SONGS[0]);
  await add(d, SONGS[1]);
  check(await until(() => same(playlistSlugsAt(who), SONGS)), 'the playlist still reaches the Worker');
  const sent = asked(d, 0, 'PUT', '/playlist/').filter((e) => e.status === 200);
  check(d.blocked.some((b) => b.includes('/playlist/')), 'the browser stops the request that carries the token, as the old Worker does not allow it');
  check(sent.length > 0 && sent.every((e) => !e.token), 'and the player sends it again without the token, which that Worker takes');
  const e = await device(browser, 'second page with the new player, old Worker', who);
  devices.push(e);
  await load(e);
  equal(await e.page.evaluate(() => [...document.querySelectorAll('.mmp-queue-item')].map((n) => n.getAttribute('data-id'))), SONGS, 'a second device reads it the same way');
}

async function checks(browser) {
  if (wanted('P')) await runP(browser);
  if (wanted('W')) await runW(browser);
  if (wanted('G')) await runG(browser);
  if (wanted('S')) await runS(browser);
  if (wanted('F')) await runF(browser);
  if (wanted('L')) await runL(browser);
  if (wanted('H')) await runH(browser);
  if (wanted('K')) await runK(browser);
  if (wanted('M')) await runM(browser);
  if (wanted('N')) await runN(browser);
  if (process.env.RESULTS) fs.writeFileSync(process.env.RESULTS, JSON.stringify(results, null, 1));
  if (process.env.AS_IS || await workerTakesToken()) {
    if (wanted('E')) await runE(browser);
    if (wanted('R')) await runR(browser);
  } else {
    note('this Worker does not let a browser send the member\'s token to the playlist route, so parts E and R are replaced by one part');
    if (wanted('E') || wanted('R')) await runOldWorker(browser);
  }

  console.log('\nThe pages');
  for (const d of devices) {
    check(d.errors.length === 0, 'no script errors on the ' + d.label + (d.errors.length ? ': ' + d.errors.slice(0, 3).join(' | ') : ''));
  }
}

console.log('player: ' + path.relative(process.cwd(), PLAYER_JS) + '   worker: ' + path.relative(process.cwd(), WORKER_DIR) + (ONLY.length ? '   only: ' + ONLY.join(',') : ''));
// A request made as a page goes away can slip past Playwright's routes. This browser finds
// no host but this machine and uses no proxy, so such a request reaches no one.
const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'] });
try {
  await checks(browser);
} finally {
  await browser.close();
}
console.log(failures ? '\n' + failures + ' check(s) failed.' : '\nAll checks passed.');
process.exit(failures ? 1 : 0);
