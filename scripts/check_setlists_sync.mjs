#!/usr/bin/env node
// Opens the player in headless Chrome as several devices and checks that a member's saved
// setlists follow them (player.js, with worker/setlists.js behind it).
//
//     cd worker && npm ci && cd ..          # once: the worker code needs its packages
//     node scripts/check_setlists_sync.mjs
//
// The page is a bare stand-in for movingmusic.works that loads this repo's player.js. The
// player talks to the real worker code (worker/worker.js), run inside this script, with KV
// as the Map from worker/test/fakes.js. Ghost's member tokens are signed here, with a key
// pair made for the run, the way Ghost signs them. Nothing leaves this machine: nothing
// is sent to the live worker, to Ghost or to the site.
//
// Each device is a browser with its own storage. The run takes about a minute, because
// the player waits three seconds after a change before it sends, and the checks wait too.
//
// Needs Playwright (npm i -g playwright, or NODE_PATH pointing at it) and Chrome. Set CHROME
// to the browser's path if Playwright has none of its own.

import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import worker from '../worker/worker.js';
import { forget } from '../worker/chorus.js';
import { fakeKV, makeKeys, entitlementToken } from '../worker/test/fakes.js';
import { restoreSetlist } from './restore_setlist.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SITE = 'https://movingmusic.works';
const WORKER = 'https://mmp-sync.bennett-727.workers.dev';
const SCRIPT = 'https://cdn.jsdelivr.net/gh/bennett-hue/moving-music-player@check/player.js';
const CHROME = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined);
const TOKEN = 'check-token';
const LISTS = 'mm-named-setlists-v1';
const PAGE_HTML = '<!doctype html><html><head><meta charset="utf-8"><title>Stand-in</title></head>'
  + '<body><main><h1>Stand-in page</h1></main><script src="' + SCRIPT + '" defer></script></body></html>';

const ANN = { uuid: '11111111-1111-4111-8111-111111111111', name: 'Ann Rower', email: 'ann@example.com' };
const BO = { uuid: '22222222-2222-4222-8222-222222222222', name: 'Bo Stacker', email: 'bo@example.com' };
const CY = { uuid: '33333333-3333-4333-8333-333333333333', name: 'Cy Hauler', email: 'cy@example.com' };
const DEE = { uuid: '44444444-4444-4444-8444-444444444444', name: 'Dee Sawyer', email: 'dee@example.com' };
const EVE = { uuid: '55555555-5555-4555-8555-555555555555', name: 'Eve Mower', email: 'eve@example.com' };
const FLO = { uuid: '66666666-6666-4666-8666-666666666666', name: 'Flo Picker', email: 'flo@example.com' };

// Half a minute of silence, for the songs whose slugs start with "playable-". The player
// brings a playlist and its link back from the browser only while a song is on, so the
// last check needs one that plays.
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
// Like check, for two values that should match. A failure prints what was there.
function equal(actual, expected, what) {
  const ok = same(actual, expected);
  check(ok, what + (ok ? '' : ': got ' + JSON.stringify(actual)));
}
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
const env = { MMP_KV: kv, SETLISTS_ADMIN_TOKEN: TOKEN, CHORUS_SITE: SITE, PLAYLIST_TOKEN: 'optional' };
const ctx = { waitUntil() {} };
// The site's keys, which the Worker fetches to check a member's token.
const keys = await makeKeys('page-check');
forget();
globalThis.fetch = (url) => (String(url) === SITE + '/members/.well-known/jwks.json'
  ? Promise.resolve(Response.json({ keys: [keys.jwk] }))
  : Promise.reject(new Error('unexpected fetch ' + url)));
const tokenFor = (who) => entitlementToken(keys, SITE, { sub: who.email, member_uuid: who.uuid });
const stored = (who) => { const e = kv.m.get('setlists:' + who.uuid); return e ? JSON.parse(e.v) : null; };
const storedNames = (who) => { const d = stored(who); return d ? Object.values(d.lists).map((s) => s.name).sort() : null; };
const storedList = (who, name) => { const d = stored(who); return (d && Object.values(d.lists).find((s) => s.name === name)) || null; };

// ---------------------------------------------------------------- a device

// member: who is signed in on it, or null. down: the Worker cannot be reached from it.
// status: the Worker answers it with this error. log: what it asked the Worker.
async function device(browser, label, member, { cannotKeep = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  if (cannotKeep) {
    await context.addInitScript((key) => {
      const real = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) {
        if (k === key) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
        return real.call(this, k, v);
      };
    }, LISTS);
  }
  const d = { label, context, member, down: false, status: 0, log: [], errors: [], page: null, name: '' };
  const player = fs.readFileSync(path.join(ROOT, 'player.js'), 'utf8');
  await context.route('**/*', async (route) => {
    const req = route.request();
    const url = req.url();
    try {
      if (url === SITE + '/' || url.startsWith(SITE + '/?')) return await route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: PAGE_HTML });
      if (url === SCRIPT) return await route.fulfill({ status: 200, contentType: 'application/javascript', body: player });
      if (url.startsWith(SITE + '/members/api/member')) {
        return d.member
          ? await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ uuid: d.member.uuid, name: d.member.name, firstname: d.member.name.split(' ')[0] }) })
          : await route.fulfill({ status: 204, body: '' });
      }
      if (url.startsWith(SITE + '/members/api/entitlements')) {
        return d.member
          ? await route.fulfill({ status: 200, contentType: 'text/plain', body: await tokenFor(d.member) })
          : await route.fulfill({ status: 204, body: '' });
      }
      if (url.startsWith(WORKER + '/')) {
        d.log.push(req.method() + ' ' + new URL(url).pathname);
        if (d.down) return await route.abort();
        if (d.status) return await route.fulfill({ status: d.status, headers: { 'Access-Control-Allow-Origin': SITE }, body: 'error' });
        const headers = await req.allHeaders();
        const r = await worker.fetch(new Request(url, { method: req.method(), headers, body: req.postData() || undefined }), env, ctx);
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

// Opens the page on a device, or opens it again, and waits for the player's first
// exchange with the Worker to finish.
async function load(d, query = '') {
  if (!d.page) {
    d.page = await d.context.newPage();
    d.page.on('pageerror', (e) => d.errors.push(String(e && e.message)));
    d.page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR/.test(m.text())) d.errors.push(m.text()); });
    d.page.on('dialog', async (dialog) => {
      try { if (dialog.type() === 'prompt') await dialog.accept(d.name); else await dialog.accept(); } catch (e) {}
    });
  }
  const from = d.log.length;
  await d.page.goto(SITE + '/' + query, { waitUntil: 'load', timeout: 30000 });
  await d.page.waitForFunction(() => !!(window.MMP && window.MMP.toggleSong && document.querySelector('.mmp-setlist-save')), null, { timeout: 15000 });
  if (d.member && !d.down) await until(() => d.log.slice(from).some((l) => l === 'GET /setlists/' + d.member.uuid), 5000);
  await sleep(700);
}

const since = (d, from, start) => d.log.slice(from).filter((l) => l.startsWith(start));
const local = (d) => d.page.evaluate((k) => Object.values(JSON.parse(localStorage.getItem(k) || '{}')).map((s) => s.name).sort(), LISTS);
const localList = (d, name) => d.page.evaluate(([k, n]) => Object.values(JSON.parse(localStorage.getItem(k) || '{}')).find((s) => s.name === n) || null, [LISTS, name]);
const add = (d, slug) => d.page.evaluate((s) => window.MMP.toggleSong({ slug: s, title: s.replace(/-/g, ' ') }), slug);

// Save: the player asks for a name in a prompt, which the dialog handler above answers.
// The playlist must hold a song. A page that could not reach the Worker starts with none,
// because the player brings the playlist back from the browser only while a song is playing.
async function save(d, name) {
  d.name = name;
  await d.page.evaluate(() => document.querySelector('.mmp-setlist-save').click());
}

const savedView = (d, on) => d.page.evaluate((want) => {
  const bar = document.querySelector('.mmp-bar');
  if (bar.classList.contains('is-setlists-mode') !== want) document.querySelector('.mmp-setlist-load').click();
}, on);

// The names under "My lists" in the player.
async function shown(d) {
  await savedView(d, true);
  const names = await d.page.evaluate(() => [...document.querySelectorAll('.mmp-setlist-item:not(.is-starter) .mmp-setlist-name')].map((n) => n.textContent.trim()).sort());
  await savedView(d, false);
  return names;
}

// Opens a saved setlist from "My lists": the playlist becomes its songs, linked to it.
async function openSaved(d, name) {
  const s = await localList(d, name);
  await savedView(d, true);
  await d.page.evaluate((id) => document.querySelector('.mmp-setlist-item[data-id="' + id + '"] .mmp-setlist-name').click(), s.id);
  await sleep(300);
}

// Plays a list that is not a saved setlist, as the songbooks on the front page do.
const playList = (d, name, slugs) => d.page.evaluate(([n, ss]) => window.MMP.playList(n, ss.map((x) => ({ slug: x, title: x.replace(/-/g, ' ') }))), [name, slugs]);

async function remove(d, name) {
  const s = await localList(d, name);
  await savedView(d, true);
  await d.page.evaluate((id) => document.querySelector('.mmp-setlist-del[data-id="' + id + '"]').click(), s.id);
  await savedView(d, false);
}

// ---------------------------------------------------------------- the checks

async function checks(browser) {
  let from;

  console.log('\nA visitor who is not signed in');
  const visitor = await device(browser, 'visitor', null);
  await load(visitor);
  await add(visitor, 'oak-tree');
  await save(visitor, 'Made signed out');
  await sleep(3800);
  check(same(await local(visitor), ['Made signed out']), 'a setlist saves in the browser');
  check(visitor.log.length === 0, 'and nothing is asked of the Worker' + (visitor.log.length ? ': ' + visitor.log.join(', ') : ''));
  check(kv.m.size === 0, 'and nothing is stored');

  console.log('\nAnn on her phone');
  const phone = await device(browser, 'phone', ANN);
  await load(phone);
  check(since(phone, 0, 'GET /setlists/' + ANN.uuid).length === 1, 'the player reads her setlists from the Worker on page load');
  check(since(phone, 0, 'PUT /setlists/').length === 0 && stored(ANN) === null, 'and sends nothing while she has none');
  from = phone.log.length;
  await add(phone, 'haul-on-the-bowline');
  await add(phone, 'south-australia');
  await save(phone, 'Friday row');
  check(await until(() => same(storedNames(ANN), ['Friday row'])), 'a setlist she saves reaches the Worker a few seconds later');
  check((storedList(ANN, 'Friday row') || { songs: [] }).songs.length === 2, 'with its two songs');
  const sent = phone.log.slice(from);
  check(sent.indexOf('GET /setlists/' + ANN.uuid) >= 0 && sent.indexOf('GET /setlists/' + ANN.uuid) < sent.indexOf('PUT /setlists/' + ANN.uuid), 'the player reads the Worker\'s copy before it sends');
  check(await until(() => kv.m.has('playlist:' + ANN.uuid)), 'the playlist still syncs as before');

  console.log('\nAnn on her laptop');
  const laptop = await device(browser, 'laptop', ANN);
  await load(laptop);
  check(await until(async () => same(await local(laptop), ['Friday row'])), 'the setlist from the phone is there');
  check(same(await shown(laptop), ['Friday row']), 'and shows under My lists');
  check(since(laptop, 0, 'PUT /setlists/').length === 0, 'the laptop sends nothing: the Worker already holds it');
  await add(laptop, 'oak-tree');
  await save(laptop, 'Wood day');
  check(await until(() => same(storedNames(ANN), ['Friday row', 'Wood day'])), 'a setlist made on the laptop joins it at the Worker');

  console.log('\nBack on the phone, whose page has been open all along');
  await save(phone, 'Third');
  check(await until(() => same(storedNames(ANN), ['Friday row', 'Third', 'Wood day'])), 'a new setlist does not push the laptop\'s out of the Worker');
  check(await until(async () => same(await local(phone), ['Friday row', 'Third', 'Wood day'])), 'and the phone now has the laptop\'s too');

  console.log('\nA change to a setlist');
  // The laptop's playlist and the phone's were joined, so it is linked to neither setlist.
  await sleep(3000);
  await openSaved(phone, 'Third');
  const before = (storedList(ANN, 'Third') || { songs: [] }).songs.length;
  await add(phone, 'haul-away-joe');
  check(await until(() => (storedList(ANN, 'Third') || { songs: [] }).songs.length === before + 1), 'a song added on the phone reaches the Worker');
  await load(laptop);
  check(await until(async () => ((await localList(laptop, 'Third')) || { songs: [] }).songs.length === before + 1), 'and the laptop on its next page');

  console.log('\nA deleted setlist');
  await remove(laptop, 'Friday row');
  check(await until(() => same(storedNames(ANN), ['Third', 'Wood day'])), 'deleted on the laptop, it leaves the Worker');
  check(Object.keys((stored(ANN) || {}).deleted || {}).length === 1, 'and leaves a dated mark');
  check(same(await local(phone), ['Friday row', 'Third', 'Wood day']), 'the phone, not yet told, still has it');
  await add(phone, 'leave-her-johnny');
  check(await until(async () => same(await local(phone), ['Third', 'Wood day'])), 'the phone drops it at its next exchange');
  await sleep(600);
  check(same(storedNames(ANN), ['Third', 'Wood day']), 'and does not bring it back to the Worker');
  await load(laptop);
  check(same(await local(laptop), ['Third', 'Wood day']) && same(await shown(laptop), ['Third', 'Wood day']), 'nor to the laptop');

  console.log('\nThe Worker cannot be reached');
  laptop.down = true;
  await load(laptop);
  from = laptop.log.length;
  await add(laptop, 'blow-the-man-down');
  await save(laptop, 'Made offline');
  await sleep(3800);
  equal(await local(laptop), ['Made offline', 'Third', 'Wood day'], 'a setlist still saves in the browser');
  check(since(laptop, from, 'PUT /setlists/').length === 0, 'and the player sends nothing it could not merge first');
  equal(storedNames(ANN), ['Third', 'Wood day'], 'the Worker\'s copy is as it was');
  laptop.down = false;
  await load(laptop);
  check(await until(() => same(storedNames(ANN), ['Made offline', 'Third', 'Wood day'])), 'once the Worker is back, the next page sends it');

  console.log('\nThe Worker answers with an error');
  laptop.status = 500;
  await load(laptop);
  from = laptop.log.length;
  await add(laptop, 'shenandoah');
  await save(laptop, 'Made during an error');
  await sleep(3800);
  check(since(laptop, from, 'PUT /setlists/').length === 0, 'the player sends nothing');
  equal(storedNames(ANN), ['Made offline', 'Third', 'Wood day'], 'the Worker\'s copy is as it was');
  laptop.status = 0;
  await load(laptop);
  check(await until(() => same(storedNames(ANN), ['Made during an error', 'Made offline', 'Third', 'Wood day'])), 'and the next good page sends it');

  console.log('\nA browser that cannot keep setlists (private mode, storage full)');
  const full = await device(browser, 'full', ANN, { cannotKeep: true });
  await load(full);
  from = 0;
  await add(full, 'oak-tree');
  await save(full, 'Cannot be kept');
  await sleep(3800);
  check(since(full, 0, 'GET /setlists/').length >= 1, 'the player reads the Worker\'s copy');
  check(since(full, 0, 'PUT /setlists/').length === 0, 'and never sends its own, which would be missing the rest');
  equal(storedNames(ANN), ['Made during an error', 'Made offline', 'Third', 'Wood day'], 'the Worker\'s copy is whole');

  console.log('\nAnother member signs in on the same phone');
  const annsLists = ['Made during an error', 'Made offline', 'Third', 'Wood day'];
  await load(phone);
  equal(await local(phone), annsLists, 'first, the phone has all of Ann\'s');
  phone.member = BO;
  await load(phone);
  check(same(await local(phone), []) && same(await shown(phone), []), 'Bo does not see Ann\'s setlists');
  check(stored(BO) === null || same(storedNames(BO), []), 'and they are not stored as his');
  await add(phone, 'bo-song-one');
  await save(phone, 'Bo one');
  check(await until(() => same(storedNames(BO), ['Bo one'])), 'a setlist Bo saves is stored as his');
  equal(storedNames(ANN), annsLists, 'Ann\'s are untouched at the Worker');
  phone.member = ANN;
  await load(phone);
  check(await until(async () => same(await local(phone), annsLists)), 'when Ann signs in again, hers are back, without Bo\'s');
  check(same(storedNames(ANN), annsLists) && same(storedNames(BO), ['Bo one']), 'and each member\'s are still their own at the Worker');

  console.log('\nA setlist that never reached the Worker, then another member signs in');
  phone.down = true;
  await load(phone);
  await add(phone, 'roll-the-old-chariot');
  await save(phone, 'Only on this phone');
  await sleep(3800);
  check(!(storedNames(ANN) || []).includes('Only on this phone'), 'Ann saves a setlist while the Worker is out of reach');
  phone.down = false;
  phone.member = BO;
  await load(phone);
  equal(await local(phone), ['Bo one'], 'Bo signs in and sees only his own');
  check(!(storedNames(BO) || []).includes('Only on this phone') && !(storedNames(ANN) || []).includes('Only on this phone'), 'Ann\'s unsent setlist goes to nobody');
  phone.member = ANN;
  await load(phone);
  check(await until(() => (storedNames(ANN) || []).includes('Only on this phone')), 'Ann signs in again: the setlist was kept for her, and now reaches the Worker');
  equal(await local(phone), [...annsLists, 'Only on this phone'].sort(), 'and her phone has all of hers and none of Bo\'s');

  console.log('\nSetlists made before signing in');
  visitor.member = ANN;
  await load(visitor);
  check(await until(() => (storedNames(ANN) || []).includes('Made signed out')), 'go to the member who signs in');
  check(await until(async () => same(await local(visitor), [...annsLists, 'Made signed out', 'Only on this phone'].sort())), 'and that browser gets the rest of hers');

  console.log('\nPutting a deleted setlist back');
  const admin = (query) => worker.fetch(new Request(WORKER + '/admin/setlists' + query, { headers: { Authorization: 'Bearer ' + TOKEN } }), env, ctx);
  const kept = await (await admin('?kind=was&full=1&uuid=' + ANN.uuid)).json();
  const lost = kept.items.flatMap((i) => Object.values((i.doc && i.doc.lists) || {})).find((s) => s.name === 'Friday row');
  check(!!lost, 'the copy kept from before today\'s first change still holds "Friday row"');
  check(!(await local(phone)).includes('Friday row') && Object.keys((stored(ANN) || {}).deleted || {}).length === 1, 'which is deleted everywhere, with its mark');
  if (lost) {
    // As "wrangler kv key put" would: straight into the store.
    kv.m.set('setlists:' + ANN.uuid, { v: JSON.stringify(restoreSetlist(stored(ANN), lost, Date.now())), o: {} });
    await load(phone);
    check(await until(async () => (await local(phone)).includes('Friday row')), 'put back at the Worker, it returns to the phone');
    await sleep(600);
    check((storedNames(ANN) || []).includes('Friday row') && Object.keys((stored(ANN) || {}).deleted || {}).length === 0, 'and the phone does not delete it again');
  }

  console.log('\nWho may read and change a member\'s setlists');
  const ask = async (method, who, body) => worker.fetch(new Request(WORKER + '/setlists/' + ANN.uuid, {
    method, headers: who ? { Authorization: 'Bearer ' + (await tokenFor(who)) } : {}, body,
  }), env, ctx);
  const asItWas = JSON.stringify(stored(ANN));
  const wipe = JSON.stringify({ v: 1, lists: {}, deleted: {}, savedAt: Date.now() });
  check((await ask('GET', null)).status === 401 && (await ask('PUT', null, wipe)).status === 401, 'nobody without a member\'s signed token, even with her UUID');
  check((await ask('GET', BO)).status === 403 && (await ask('PUT', BO, wipe)).status === 403, 'not another member');
  check((await ask('GET', ANN)).status === 200, 'Ann herself');
  check(JSON.stringify(stored(ANN)) === asItWas, 'and the refused writes changed nothing');

  console.log('\nThe backup read');
  const noToken = await worker.fetch(new Request(WORKER + '/admin/setlists'), env, ctx);
  check(noToken.status === 401, 'is closed without the token');
  const read = await (await worker.fetch(new Request(WORKER + '/admin/setlists', { headers: { Authorization: 'Bearer ' + TOKEN } }), env, ctx)).json();
  const annItem = read.items.find((i) => i.uuid === ANN.uuid) || { setlists: [] };
  const boItem = read.items.find((i) => i.uuid === BO.uuid) || { setlists: [] };
  check(read.count === 2, 'lists both members');
  equal(annItem.setlists.map((s) => s.name).sort(), [...annsLists, 'Friday row', 'Made signed out', 'Only on this phone'].sort(), 'with every setlist Ann has on her devices');
  check(same(boItem.setlists.map((s) => s.name), ['Bo one']), 'and Bo\'s one');
  const csv = await (await worker.fetch(new Request(WORKER + '/admin/setlists?format=csv&token=' + TOKEN), env, ctx)).text();
  check(csv.trim().split('\n').length === 1 + annItem.setlists.length + boItem.setlists.length, 'the CSV has one row per setlist');

  console.log('\nA playlist linked to a setlist, on two devices');
  const slugsOf = (name) => ((storedList(CY, name) || { songs: [] }).songs.map((x) => x.slug));
  const tablet = await device(browser, 'tablet', CY);
  const desktop = await device(browser, 'desktop', CY);
  await load(tablet);
  await add(tablet, 'playable-row-one');
  await add(tablet, 'playable-row-two');
  await save(tablet, 'Rowing');
  check(await until(() => same(slugsOf('Rowing'), ['playable-row-one', 'playable-row-two'])), 'on the tablet the playlist is saved as "Rowing", and stays linked to it');
  await load(desktop);
  await desktop.page.evaluate(() => document.querySelector('.mmp-queue-clear').click());
  await add(desktop, 'playable-gig-one');
  await add(desktop, 'playable-gig-two');
  await save(desktop, 'Belfast gig');
  check(await until(() => same(slugsOf('Belfast gig'), ['playable-gig-one', 'playable-gig-two'])), 'on the desktop another playlist is saved as "Belfast gig"');
  check(await until(() => { const e = kv.m.get('playlist:' + CY.uuid); return !!e && same(JSON.parse(e.v).queue.map((x) => x.slug), ['playable-gig-one', 'playable-gig-two']); }), 'and the desktop\'s playlist is the one the Worker holds');
  await load(tablet);
  await add(tablet, 'playable-one-more');
  check(await until(() => same(slugsOf('Belfast gig'), ['playable-gig-one', 'playable-gig-two', 'playable-one-more'])), 'back on the tablet, which now shows the desktop\'s playlist, a song added goes into "Belfast gig"');
  await sleep(3800);
  equal(slugsOf('Rowing'), ['playable-row-one', 'playable-row-two'], 'and "Rowing" is not written over');

  // The next three play out ways a playlist could be written into a setlist it did not
  // come from. The first two were found by the independent review on Dec 28, 2026
  // (its runs C and E). All three failed before the guard in takeInPlaylist and the
  // change to playSharedNow.
  const songsAt = (who, name) => ((storedList(who, name) || { songs: [] }).songs);
  const slugsAt = (who, name) => songsAt(who, name).map((x) => x.slug);
  const playlistAt = (who) => { const e = kv.m.get('playlist:' + who.uuid); return e ? JSON.parse(e.v) : null; };
  const A_SONGS = ['playable-a-one', 'playable-a-two'];
  const K_SONGS = ['playable-k-one', 'playable-k-two'];

  console.log('\nOne device, with the Worker out of reach for a while');
  const lone = await device(browser, 'lone device', DEE);
  await load(lone);
  await add(lone, A_SONGS[0]);
  await add(lone, A_SONGS[1]);
  await save(lone, 'Friday row');
  check(await until(() => same(slugsAt(DEE, 'Friday row'), A_SONGS)), 'the member saves "Friday row"');
  await playList(lone, 'Kids', K_SONGS);
  await sleep(300);
  await save(lone, 'Kids songs');
  check(await until(() => same(slugsAt(DEE, 'Kids songs'), K_SONGS)), 'then plays other songs and saves them as "Kids songs"');
  check(await until(() => { const p = playlistAt(DEE); return !!p && same(p.queue.map((x) => x.slug), K_SONGS) && p.linkedSetlistId === storedList(DEE, 'Kids songs').id; }), 'the Worker holds that playlist, linked to "Kids songs"');
  await sleep(2600);
  lone.down = true;
  await openSaved(lone, 'Friday row');
  await sleep(2600);
  equal(await lone.page.evaluate(() => { const st = JSON.parse(localStorage.getItem('mmp-state-v1') || '{}'); return (st.queue || []).map((x) => x.slug); }), A_SONGS, 'with the Worker out of reach, the member opens "Friday row": the browser has it, the Worker does not hear');
  lone.down = false;
  await load(lone);
  equal(await lone.page.evaluate(() => { const st = JSON.parse(localStorage.getItem('mmp-state-v1') || '{}'); return (st.queue || []).map((x) => x.slug); }), A_SONGS, 'the next page still shows it: the change waited in the browser');
  await add(lone, 'playable-x-one');
  await sleep(4500);
  check(await until(() => same(slugsAt(DEE, 'Friday row'), [...A_SONGS, 'playable-x-one'])), 'a song added now goes into "Friday row", the setlist that is open');
  equal(slugsAt(DEE, 'Kids songs'), K_SONGS, 'and "Kids songs" is as it was');

  console.log('\nSomeone else writes to a member\'s playlist');
  const mark = await device(browser, 'member whose playlist is written to', EVE);
  await load(mark);
  await add(mark, A_SONGS[0]);
  await add(mark, A_SONGS[1]);
  await save(mark, 'Friday row');
  check(await until(() => same(slugsAt(EVE, 'Friday row'), A_SONGS) && !!(playlistAt(EVE) || {}).linkedSetlistId), 'the member saves "Friday row", and her playlist is linked to it');
  const asSaved = JSON.stringify(songsAt(EVE, 'Friday row'));
  const other = (method, path, body) => worker.fetch(new Request(WORKER + path, { method, headers: { 'Content-Type': 'application/json' }, body }), env, ctx);
  check((await other('GET', '/setlists/' + EVE.uuid)).status === 401, 'the setlists route turns the other party away');
  const seen = await (await other('GET', '/playlist/' + EVE.uuid)).json();
  check((await other('PUT', '/playlist/' + EVE.uuid, JSON.stringify({
    linkedSetlistId: seen.linkedSetlistId, dev: 'd_other',
    queue: [{ slug: 'junk-one', title: 'junk one' }, { slug: 'junk-two', title: 'junk two' }], savedAt: Date.now(),
  }))).status === 200, 'the playlist route, which asks for no token, takes a playlist of other songs under the same link');
  await load(mark);
  await add(mark, 'playable-x-one');
  await sleep(4500);
  equal(slugsAt(EVE, 'Friday row'), A_SONGS, 'the member adds a song: those other songs do not get into "Friday row"');
  // The same songs this time, with other titles and other audio.
  await other('PUT', '/playlist/' + EVE.uuid, JSON.stringify({
    linkedSetlistId: seen.linkedSetlistId,
    queue: [
      { slug: A_SONGS[0], title: 'not its title', audioUrl: 'https://elsewhere.test/a.mp3' },
      { slug: A_SONGS[1], title: 'not its title', youtubeId: 'AAAAAAAAAAA', ytStart: 5 },
    ],
    savedAt: Date.now(),
  }));
  await load(mark);
  await add(mark, 'playable-y-one');
  await sleep(4500);
  equal(JSON.stringify(songsAt(EVE, 'Friday row').slice(0, 2)), asSaved, 'a playlist of the same songs with other titles and audio leaves the setlist\'s own songs as they were');
  check(!JSON.stringify(stored(EVE)).includes('elsewhere.test') && !JSON.stringify(stored(EVE)).includes('not its title') && !JSON.stringify(stored(EVE)).includes('AAAAAAAAAAA'), 'and nothing the other party sent is in any of her setlists');

  console.log('\nPlaying a setlist someone shared, while the playlist is linked to one of your own');
  const guest = await device(browser, 'member with a share link', FLO);
  await load(guest);
  await add(guest, A_SONGS[0]);
  await add(guest, A_SONGS[1]);
  await save(guest, 'Friday row');
  check(await until(() => same(slugsAt(FLO, 'Friday row'), A_SONGS)), 'the member saves "Friday row"');
  // The same playlist coming back from the Worker must not cost the browser what it has
  // learned: the second song's audio address was found when it played, and is in neither
  // the saved setlist nor the Worker's copy of the playlist.
  await guest.page.evaluate((slug) => window.MMP.playSong({ slug, title: slug }), A_SONGS[1]);
  const onNow = () => guest.page.evaluate(() => { const st = JSON.parse(localStorage.getItem('mmp-state-v1') || '{}'); return { slug: st.slug || null, audio: !!st.audioUrl, linked: st.linkedSetlistId || null }; });
  await sleep(1500);
  await load(guest);
  equal(await onNow(), { slug: A_SONGS[1], audio: true, linked: storedList(FLO, 'Friday row').id }, 'a linked playlist that comes back unchanged keeps the song that was on, its audio and its link');
  await other('PUT', '/shared/sharecheck01', JSON.stringify({ shareId: 'sharecheck01', name: 'From a friend', owner_name: 'A Friend', shared_at: Date.now(), songs: [{ slug: 'playable-s-one', title: 'shared one' }, { slug: 'playable-s-two', title: 'shared two' }] }));
  await load(guest, '?setlist=sharecheck01');
  check(await until(() => guest.page.evaluate(() => !!document.querySelector('.mmp-import-play')), 5000), 'a friend\'s share link shows its banner');
  await guest.page.evaluate(() => document.querySelector('.mmp-import-play').click());
  await sleep(500);
  await add(guest, 'playable-x-one');
  await sleep(4500);
  equal(slugsAt(FLO, 'Friday row'), A_SONGS, 'after Play now, a song added does not write the friend\'s songs over "Friday row"');

  console.log('\nThe pages');
  for (const d of [visitor, phone, laptop, full, tablet, desktop, lone, mark, guest]) {
    check(d.errors.length === 0, 'no script errors on the ' + d.label + (d.errors.length ? ': ' + d.errors.slice(0, 3).join(' | ') : ''));
  }
}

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
