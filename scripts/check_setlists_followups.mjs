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
//     ONLY=P,G              run only these parts (P, W, G, E, R)
//     PLAYER_JS=<file>      the player to load in place of this repo's player.js
//     WORKER_DIR=<folder>   the worker folder to run in place of this repo's worker/
//
// Needs Playwright (npm i -g playwright, or NODE_PATH pointing at it) and Chrome. Set CHROME
// to the browser's path if Playwright has none of its own.

import { createRequire } from 'node:module';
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
const env = { MMP_KV: kv, CHORUS_SITE: SITE };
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
// Worker whose path starts with this fails. slow: { path start: ms } holds an answer back.
// noToken: Ghost gives this signed-in member no token. sent: what it asked the Worker.
async function device(browser, label, who, { player = PLAYER_JS } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const d = { label, context, member: who, failGet: '', slow: {}, noToken: false, sent: [], blocked: [], errors: [], page: null, name: '' };
  const source = fs.readFileSync(player, 'utf8');
  await context.route('**/*', async (route) => {
    const req = route.request();
    const url = req.url();
    try {
      if (url === SITE + '/' || url.startsWith(SITE + '/?')) return await route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: PAGE_HTML });
      if (url === SCRIPT) return await route.fulfill({ status: 200, contentType: 'application/javascript', body: source });
      if (url.startsWith(SITE + '/members/api/member')) {
        return d.member
          ? await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ uuid: d.member.uuid, name: d.member.name, firstname: d.member.name.split(' ')[0] }) })
          : await route.fulfill({ status: 204, body: '' });
      }
      if (url.startsWith(SITE + '/members/api/entitlements')) {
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
        if (!(await allowedByPreflight(method, url, headers))) {
          d.blocked.push(method + ' ' + pathname);
          entry.status = -1;
          return await route.abort();
        }
        const wait = Object.keys(d.slow).find((start) => pathname.startsWith(start));
        if (wait) await sleep(d.slow[wait]);
        const r = await worker.fetch(new Request(url, { method, headers, body: req.postData() || undefined }), env, ctx);
        entry.status = r.status;
        const out = {};
        r.headers.forEach((v, k) => { out[k] = v; });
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
  equal(slugsAt(b.who, 'Friday row'), [...A, 'playable-p-one'], 'the phone\'s song stays in "Friday row": the laptop\'s change waited for the read, and went into no setlist');
  equal({ ...(await kept(b.laptop)), heading: await heading(b.laptop) }, { songs: [...A, 'playable-x-one'], linked: null, heading: 'Custom playlist' }, 'the laptop keeps the song the member added, as a custom playlist');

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

  console.log('\nWhat is left of run G: a page that stays in view the whole time');
  const c = await twoDevices(browser, 'Jo Picker');
  devices.push(c.phone, c.laptop);
  await add(c.laptop, 'playable-x-one');
  await sleep(4500);
  const left = slugsAt(c.who, 'Friday row');
  note('the laptop never left view and read nothing new. After its change "Friday row" holds ' + JSON.stringify(left)
    + (left.includes('playable-p-one') ? '' : ': the phone\'s song is gone, as the notes say (last change wins)'));
}

async function checks(browser) {
  if (wanted('P')) await runP(browser);
  if (wanted('W')) await runW(browser);
  if (wanted('G')) await runG(browser);

  console.log('\nThe pages');
  for (const d of devices) {
    check(d.errors.length === 0, 'no script errors on the ' + d.label + (d.errors.length ? ': ' + d.errors.slice(0, 3).join(' | ') : ''));
  }
}

console.log('player: ' + path.relative(process.cwd(), PLAYER_JS) + '   worker: ' + path.relative(process.cwd(), WORKER_DIR) + (ONLY.length ? '   only: ' + ONLY.join(',') : ''));
const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
try {
  await checks(browser);
} finally {
  await browser.close();
}
console.log(failures ? '\n' + failures + ' check(s) failed.' : '\nAll checks passed.');
process.exit(failures ? 1 : 0);
