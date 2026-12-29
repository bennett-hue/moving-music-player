#!/usr/bin/env node
// What a member does on one page or device must not be lost to another (player v0.18.0,
// "Two devices" in docs/setlists.md). Plays the cases in real Chrome on two devices.
//
//     node scripts/check_two_devices.mjs                         all cases
//     ONLY=B1,C2 node scripts/check_two_devices.mjs              these
//     PLAYER_JS=/tmp/old.js node scripts/check_two_devices.mjs   another player
//
// Part A is one device, nothing else in play. The player before v0.18.0 fails five of its
// cases (A5, A6, A8, A9, A10): after Back it shows, and sends, the list from before.
// Needs what check_setlists_sync.mjs needs. Takes about eight minutes on two processors.
import * as L from './player_lab.mjs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const { friday, member, device, tab, go, plus, playNow, bigPlay, toggle, open, save, clear, reorder, crash, look, until, sleep, same, listAt, linkAt, setsAt, hide, show, short, store } = L;
const ONLY = (process.env.ONLY || '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const s = (letters) => letters.split(' ').filter(Boolean).map((x) => (/^[qy]-|^yt:/.test(x) ? x : 's-' + x));

const out = [];
let failures = 0;
// Every case ends in lines of this kind: what is on the page, at the Worker and in "Friday row".
const lines = new Map();
function expect(id, what, got, want) {
  const ok = Object.keys(want).every((k) => same(got[k], want[k]));
  if (!ok) failures++;
  const show1 = (v) => (Array.isArray(v) ? short(v) : String(v));
  lines.get(id).push((ok ? '  ok    ' : '  FAIL  ') + what + (ok ? '' : ': ' + Object.keys(want).filter((k) => !same(got[k], want[k])).map((k) => k + ' is "' + show1(got[k]) + '", not "' + show1(want[k]) + '"').join(', ')));
}
const all = async (who, p) => { const l = await look(p); return { page: l.list, head: l.head, on: l.on, worker: listAt(who), friday: setsAt(who)['Friday row'] }; };
const everywhere = (letters) => ({ page: s(letters), worker: s(letters), friday: s(letters) });
const linked = (letters) => ({ ...everywhere(letters), head: 'Friday row' });
// Waits until page, Worker and setlist agree, or eleven seconds.
const steady = async (who, p, ms = 5000) => { await sleep(ms); return all(who, p); };
const settled = async (who, p, want) => { await until(async () => { const g = await all(who, p); return Object.keys(want).every((k) => same(g[k], want[k])); }, 11000); return all(who, p); };
// A phone and a laptop, both with "Friday row" (a b c) open. The laptop has nothing playing.
async function both() {
  const { who, phone, p: ph } = await friday();
  const laptop = await device(who); const lp = await tab(laptop, '/');
  return { who, phone, ph, laptop, lp };
}
// The same with a playlist that is no saved setlist.
async function custom(letters = 'a b c') {
  const who = member(); const phone = await device(who); const ph = await tab(phone);
  for (const x of s(letters)) { await toggle(ph, x); await sleep(30); }
  await until(() => same(listAt(who), s(letters)), 9000);
  const laptop = await device(who); const lp = await tab(laptop, '/');
  return { who, phone, ph, laptop, lp };
}

// Makes the playlist g h, saved as "Market day".
async function market(who, d, p) {
  await clear(p); for (const x of s('g h')) await toggle(p, x); await save(d, p, 'Market day');
  await until(() => same(listAt(who), s('g h')) && !!setsAt(who)['Market day'] && !!linkAt(who), 12000); await sleep(700);
}
const goBack = async (p) => { await p.goBack({ waitUntil: 'commit' }).catch(() => {}); await L.ready(p); };
const quiet = (p) => p.evaluate(() => { const on = document.querySelector('.mmp-queue-item.is-current'); if (on && window.MMP.isPlaying(on.getAttribute('data-id'))) document.querySelector('.mmp-btn-play').click(); });
const away = async (p, ms = 61000) => { await hide(p); await show(p, ms); };
const hand = (p, ms) => p.evaluate((x) => { window.__jump(x); window.dispatchEvent(new Event('pointermove')); }, ms);
// Another device's clock and connection, and a songbook in place of the list.
const NONET = Object.fromEntries(['GET playlist', 'PUT playlist', 'GET setlists', 'PUT setlists', 'token'].map((k) => [k, { drop: 'before' }]));
const online = (p, ms = 61000) => p.evaluate((x) => { window.__jump(x); window.dispatchEvent(new Event('online')); }, ms);
const book = (p, letters) => p.evaluate((l) => window.MMP.playList('Book', l.map((x) => ({ slug: x, title: x }))), s(letters));
// "Friday row" is saved, and the phone has made a list k l a since, which is no setlist.
async function unsaved() {
  const { who, phone, p: ph } = await friday(); await clear(ph); for (const x of s('k l a')) await toggle(ph, x); await until(() => same(listAt(who), s('k l a'))); await sleep(700); await quiet(ph);
  const lp = await tab(await device(who), '/');
  return { who, phone, ph, lp, openIt: async () => { await open(lp, 'Friday row'); await until(() => same(listAt(who), s('a b c')) && !!linkAt(who)); await sleep(700); } };
}
const OLD = (() => { try { return execFileSync('git', ['-C', ROOT, 'show', 'c72f454:player.js'], { maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] }).toString(); } catch (e) { return null; } })();
const noOld = (id) => { if (!OLD) lines.get(id).push('  note  the old player (c72f454) is not in this clone, so this case is left out'); return !OLD; };

const cases = {
  // ---- one device, nothing else in play
  async A1(id) { // the play arrow keeps the song where it is, and the music goes on
    L.page.cards = s('a b c d e f g h i j k l').concat('q-x');
    const { who, p } = await friday();
    await playNow(p, 'q-x'); await sleep(8500); // q-x is four seconds long
    const got = await all(who, p);
    expect(id, 'the play arrow on x while a plays: x comes after a, and stays there', got, { page: s('a q-x b c'), worker: s('a q-x b c'), friday: s('a q-x b c') });
    expect(id, 'when x has ended, b plays', got, { on: 's-b' });
  },
  async A2(id) {
    const { who, phone, p } = await friday(); phone.sent.length = 0;
    await plus(p, 's-d'); await sleep(200); await toggle(p, 's-b'); await sleep(200); await reorder(p, s('d a c')); await sleep(7000);
    expect(id, 'add, take out, move: as done, on the page, at the Worker and in the setlist', await all(who, p), linked('d a c'));
    expect(id, 'and the playlist is sent once', { sends: phone.sent.filter((e) => e.kind === 'PUT playlist').length }, { sends: 1 });
  },
  async A3(id) {
    const who = member(); const d = await device(who); const p = await tab(d);
    await p.evaluate((l) => window.MMP.playList('Order of the evening', l.map((x) => ({ slug: x, title: x }))), s('a b c a')); await sleep(3000);
    await plus(p, 's-e'); await sleep(5000);
    expect(id, 'a list with the same song first and last keeps both', await all(who, p), { page: s('a b c a e'), worker: s('a b c a e') });
  },
  async A4(id) {
    const { who, phone, p } = await friday(); phone.sent.length = 0;
    await hide(p); await show(p, 61000); await sleep(2500);
    expect(id, 'coming back to a page when nothing has changed sends nothing', { sends: phone.sent.filter((e) => e.kind.startsWith('PUT')).length, ...(await all(who, p)) }, { sends: 0, ...linked('a b c') });
  },
  // The Back button wakes an old page. What was done on it must not be done again.
  async A5(id) {
    const { who, ph: p } = await custom(); await quiet(p); await toggle(p, 's-b'); await sleep(400); await go(p, '/p2');
    await plus(p, 's-b'); await sleep(5000); await goBack(p);
    const want = { page: s('a c b'), worker: s('a c b') };
    expect(id, 'b taken out, on the next page put in again, Back: b is in', await steady(who, p), want);
  },
  async A6(id) {
    const { who, p } = await friday(); await clear(p); for (const x of s('g h')) await toggle(p, x); await sleep(3000); await quiet(p);
    await plus(p, 's-e'); await sleep(400); await go(p, '/p2'); await open(p, 'Friday row'); await sleep(1500); await quiet(p); await sleep(3500); await goBack(p);
    expect(id, 'e put in, on the next page "Friday row" opened, Back: the page shows it, and e is not in it', await steady(who, p), linked('a b c'));
  },
  async A7(id) {
    const { who, p: ph } = await friday(); await ph.goto('about:blank');
    const d = await device(who, { lat: 200 }); const p = await tab(d, '/', { wait: false }); await sleep(30); await go(p, '/p2'); await sleep(1500); await goBack(p);
    expect(id, 'Back to a page that was left before Ghost had said who it is: it shows the playlist', await settled(who, p, linked('a b c')), linked('a b c'));
  },
  async A8(id) { // the page is left before its first answer, and an older page wakes
    for (const what of ['b taken out', 'cleared']) {
      const { who, phone, ph: p } = await custom(); await quiet(p); phone.net = { 'GET playlist': { after: 2000 } };
      await go(p, '/p2', false); await sleep(400); if (what === 'cleared') await clear(p); else await toggle(p, 's-b'); await sleep(100); phone.net = {}; await goBack(p);
      const left = what === 'cleared' ? [] : s('a c');
      expect(id, what + ' in a page\'s first moment, and Back at once: it stays so', await steady(who, p), { page: left, worker: left });
    }
  },
  async A9(id) {
    const { who } = await custom(); const d = await device(who, { lat: 400 }); const p = await tab(d, '/', { wait: false }); await plus(p, 's-e'); await sleep(200); await go(p, '/p2', false); d.lat = 20;
    await until(async () => (await look(p)).list.includes('s-e') && (listAt(who) || []).includes('s-e')); await toggle(p, 's-e'); await until(() => same(listAt(who), s('a b c'))); await sleep(700); await goBack(p);
    expect(id, 'e put in on a page that is left at once, taken out on the next page, Back: e stays out', await steady(who, p), { page: s('a b c'), worker: s('a b c') });
  },

  async A10(id) {
    const { who, phone, p } = await friday(); await quiet(p); await go(p, '/p2'); await toggle(p, 's-b'); await plus(p, 's-e');
    await until(() => same(listAt(who), s('a c e')) && same(setsAt(who)['Friday row'], s('a c e'))); await sleep(700); phone.lat = 600; await goBack(p); await plus(p, 's-k');
    expect(id, '"Friday row" changed on the next page, Back, and k put in at once: b stays out, and e and k are in', await settled(who, p, linked('a c e k')), linked('a c e k'));
  },

  // ---- a tap before the page has heard from the Worker
  async B1(id) {
    const { who, phone } = await friday(); await phone.page.goto('about:blank');
    const d = await device(who, { lat: 150 }); const p = await tab(d, '/', { wait: false });
    await plus(p, 's-e'); await settled(who, p, linked('a b c e')); await plus(p, 's-f');
    expect(id, 'on a device that kept nothing, + as the page opens and + later: both are in the playlist and in "Friday row"', await settled(who, p, linked('a b c e f')), linked('a b c e f'));
  },
  async B2(id) {
    const { who, phone, p } = await friday(); phone.lat = 150;
    await go(p, '/p2', false); await playNow(p, 's-e');
    expect(id, 'the play arrow as the next page opens: the song is in, after the one that was on', await settled(who, p, linked('a e b c')), { ...linked('a e b c'), on: 's-e' });
  },
  async B3(id) {
    const { who, phone, p } = await friday(); phone.lat = 150;
    await go(p, '/p2', false); await toggle(p, 's-b');
    expect(id, 'a song taken out as the page opens stays out', await settled(who, p, linked('a c')), linked('a c'));
  },
  async B4(id) {
    const { who, phone, p } = await friday(); await clear(p); for (const x of s('g h')) await toggle(p, x); await save(phone, p, 'Market day');
    await until(() => same(listAt(who), s('g h')) && !!setsAt(who)['Market day'] && !!linkAt(who)); await sleep(700);
    phone.lat = 150; await go(p, '/p2', false); await open(p, 'Friday row');
    const want = { page: s('a b c'), head: 'Friday row', worker: s('a b c') };
    expect(id, 'a setlist opened as the page opens stays open, by itself', await settled(who, p, want), want);
    expect(id, 'and the other setlist is as it was', { market: setsAt(who)['Market day'] }, { market: s('g h') });
  },
  async B5(id) {
    const { who, phone } = await friday(); await phone.page.goto('about:blank');
    const d = await device(who, { lat: 150 }); const p = await tab(d, '/', { wait: false });
    await bigPlay(p); await sleep(6000);
    expect(id, 'the big Play as a page opens does not fill the member\'s playlist with the page\'s songs', await all(who, p), linked('a b c'));
  },
  async B6(id) {
    const { who, phone } = await friday(); await phone.page.goto('about:blank');
    const d = await device(who, { lat: 400 }); const p = await tab(d, '/', { wait: false });
    await plus(p, 's-e'); await sleep(200); await go(p, '/p2', false); d.lat = 20;
    expect(id, 'a page left before it heard from the Worker: the next page puts its song in', await settled(who, p, linked('a b c e')), linked('a b c e'));
  },
  async B7(id) {
    const { who, phone, p } = await friday(); await clear(p); for (const x of s('j k')) await toggle(p, x); await until(() => same(listAt(who), s('j k'))); await sleep(700);
    phone.net = { 'GET playlist': { after: 3000 } }; await go(p, '/p2', false); await sleep(700); await open(p, 'Friday row'); await sleep(1700); phone.net = {}; await go(p, '/p3', false);
    expect(id, 'a setlist opened before the page had heard, and the page left: the next page has it', await settled(who, p, linked('a b c')), linked('a b c'));
  },
  async B8(id) {
    const { who, phone, p } = await friday(); await market(who, phone, p); await open(p, 'Friday row'); await until(() => same(listAt(who), s('a b c'))); await sleep(700);
    const d = await device(who, { lat: 400 }); const q = await tab(d, '/', { wait: false }); await plus(q, 's-e'); await sleep(200); await q.goto('about:blank'); d.lat = 20;
    await open(p, 'Market day'); await until(() => same(listAt(who), s('g h'))); await sleep(700); await go(q, '/p2');
    const got = { ...(await steady(who, q)), market: setsAt(who)['Market day'] };
    expect(id, 'as B6, but another setlist was opened elsewhere since: the song does not go into that one', got, { page: s('g h'), head: 'Market day', market: s('g h') });
  },
  async B9(id) {
    const { who, phone, p } = await friday(); const laptop = await device(who); const lp = await tab(laptop, '/'); await market(who, laptop, lp);
    phone.lat = 150; await go(p, '/p2', false); await plus(p, 's-e');
    const want = { page: s('g h'), head: 'Market day', friday: s('a b c e') };
    expect(id, '+ as the page opens, and another device had opened another setlist: the song is in the setlist that was on the page', await settled(who, p, want), want);
    expect(id, 'and not in the other', { market: setsAt(who)['Market day'] }, { market: s('g h') });
  },
  async B10(id) {
    const { who, phone, ph, laptop, lp } = await custom(); void laptop; await quiet(ph); await hide(lp);
    phone.lat = 150; await go(ph, '/p2', false); await clear(ph); await until(() => same(listAt(who), [])); await sleep(700); await show(lp, 61000);
    expect(id, 'cleared as the page opens: cleared on the other device too, when the member comes back to it', await steady(who, lp), { page: [], worker: [] });
  },
  async B11(id) {
    const { who, phone, ph, lp } = await custom(); await quiet(ph); phone.net = { 'PUT playlist': { drop: 'after' } };
    await plus(ph, 's-e'); await sleep(200); await ph.goto('about:blank'); await until(() => (listAt(who) || []).includes('s-e')); phone.net = {};
    await away(lp); await until(async () => (await look(lp)).list.includes('s-e')); await toggle(lp, 's-e'); await until(() => same(listAt(who), s('a b c'))); await sleep(700); await go(ph, '/p2');
    expect(id, '+ and the page left at once, with no answer, but the Worker had the song. Taken out on the other device: it stays out', await steady(who, ph), { page: s('a b c'), worker: s('a b c') });
  },
  async B19(id) {
    const { who, phone, ph } = await custom(); await quiet(ph); phone.net = { 'PUT playlist': { drop: 'before' } }; await plus(ph, 's-e'); await sleep(200); phone.lat = 300; await go(ph, '/p2', false); phone.net = {}; const before = (await look(ph)).list; await toggle(ph, 's-e');
    expect(id, 'e put in and the page left, and the send does not get through. Taken out on the next page before it has heard: e stays out', { before, ...(await steady(who, ph)) }, { before: s('a b c e'), page: s('a b c'), worker: s('a b c') });
  },
  async B12(id) {
    const { who, phone, ph } = await custom(); await quiet(ph); phone.net = Object.fromEntries(['GET playlist', 'PUT playlist', 'GET setlists'].map((k) => [k, { drop: 'before' }]));
    await go(ph, '/p2', false); await sleep(300); await plus(ph, 's-e'); await sleep(300); await go(ph, '/p3', false); await sleep(300); await plus(ph, 's-f'); await sleep(300); phone.net = {}; await go(ph, '/p4');
    const want = { page: s('a b c e f'), worker: s('a b c e f') };
    expect(id, 'two pages in a row without the Worker, a song on each: the third page puts both in', await settled(who, ph, want), want);
  },
  async B13(id) {
    const { who, phone, ph } = await custom(); await quiet(ph); const key = 'playlist:' + who.uuid; const old = store.now(key);
    await plus(ph, 's-e'); await until(() => same(listAt(who), s('a b c e'))); await sleep(700); const now = store.now(key);
    // The store answers the next page with the copy from before.
    store.put(key, old, phone.id); await go(ph, '/p2'); store.put(key, now, phone.id); await plus(ph, 's-f');
    const want = { page: s('a b c e f'), worker: s('a b c e f') };
    expect(id, 'the next page gets an old copy from the store, and the right one a little later: no song is lost', await settled(who, ph, want), want);
  },
  async B14(id) {
    const { who, ph, laptop, lp } = await custom(); await quiet(ph); await hide(ph); laptop.net = { 'GET playlist': { after: 2000 } };
    await go(lp, '/p2', false); await sleep(400); const before = (await look(lp)).list; await book(lp, 'd e'); await sleep(100); await lp.goto('about:blank');
    await until(() => same(listAt(who), s('d e'))); await sleep(700); await show(ph, 61000);
    expect(id, 'a songbook played on a page that shows no list yet: the phone\'s open page keeps its unsaved songs', { before, ...(await steady(who, ph)) }, { before: [], page: s('a b c'), worker: s('d e') });
  },

  async B20(id) {
    const { who, phone, ph, lp } = await custom(); await quiet(ph); await plus(ph, 's-e'); await until(() => same(listAt(who), s('a b c e'))); await sleep(700); await hide(ph);
    await plus(lp, 's-h'); await sleep(200); await lp.goto('about:blank'); await until(() => same(listAt(who), s('a b c h'))); await sleep(700);
    const p = await tab(phone, '/p2'); await until(async () => same((await look(p)).list, s('a b c h'))); await plus(p, 's-f'); await until(() => same(listAt(who), s('a b c h f'))); await sleep(700); await show(ph, 61000);
    const want = { page: s('a b c e h f'), worker: s('a b c e h f') };
    expect(id, 'the laptop has put h in without having seen e, and a second window on the phone took that list and put f in: the first window, which shows e, brings it back', await settled(who, ph, want), want);
  },
  async B15(id) { // nothing was played on the laptop, so its pages open without a list
    const { who, ph } = await custom(); await quiet(ph); const d = await device(who); d.net = { 'GET playlist': { after: 4000 } }; const p = await tab(d, '/', { wait: false });
    await plus(p, 's-e'); await sleep(900); await go(p, '/p2', false); await plus(p, 's-f'); await sleep(900); const before = listAt(who); d.net = {}; await go(p, '/p3', false);
    const want = { page: s('a b c e f'), worker: s('a b c e f') };
    expect(id, 'two pages in a row left before their first answer, a song put in on each: the playlist keeps its songs, and has both', { before, ...(await settled(who, p, want)) }, { before: s('a b c'), ...want });
  },
  async B16(id) { // the store answers the next page with the copy from before, and with the right one a little later
    for (const [x, end, what] of [['s-b', 'a c b', 'b taken out, and put in again'], ['s-e', 'a b c', 'e put in, and taken out again']]) {
      const { who, phone, ph } = await custom(); await quiet(ph); const key = 'playlist:' + who.uuid; const old = store.now(key);
      await toggle(ph, x); await until(() => store.now(key) !== old); await sleep(700); const now = store.now(key);
      phone.lat = 300; store.put(key, old, phone.id); await go(ph, '/p2', false); await toggle(ph, x); await sleep(2500); if (store.now(key) === old) store.put(key, now, phone.id); await away(ph);
      expect(id, what + ' as the next page opens, which gets an old copy: it stays so', await steady(who, ph), { page: s(end), worker: s(end) });
    }
  },
  async B17(id) {
    const { who, phone, p } = await friday(); await quiet(p); phone.net = { 'GET setlists': { after: 5000 } }; await go(p, '/p2', false); await sleep(200); await book(p, 'd e'); await sleep(8000); phone.net = {};
    expect(id, 'a songbook played as the page opens, and the setlists are slow to come in: it stays', await settled(who, p, { worker: s('d e') }), { page: s('d e'), worker: s('d e'), friday: s('a b c') });
  },
  async B18(id) { // the page has a list, and its first answer takes more than ten seconds
    const e = (p) => plus(p, 's-e'); const less = async (p) => { await toggle(p, 's-b'); await e(p); }; const round = async (p) => { await reorder(p, s('c b a')); await e(p); };
    for (const [what, act, earlier, page, set] of [['put e in since', e, 0, 'a b c e', 'a b c e'], ['turned it round and put e in since', round, 0, 'a e b c', 'a e b c'], ['taken b out and put e in since', less, 0, 'a c e', 'a b c'], ['taken b out and put e in before that', less, 1, 'a c e', 'a b c']]) {
      const { who, phone, ph, lp } = await custom(); await quiet(ph); phone.net = NONET; await go(ph, '/p2', false); await sleep(300);
      const other = async () => { await act(lp); await until(() => (listAt(who) || []).includes('s-e')); await sleep(700); };
      if (earlier) await other(); await save(phone, ph, 'Friday row'); if (!earlier) await other();
      phone.net = {}; await online(ph); const want = { page: s(page), worker: s(page), friday: s(set) };
      expect(id, 'the list saved as "Friday row" on a page without a connection, and the laptop has ' + what + ': e stays', await settled(who, ph, want), want);
    }
  },

  // ---- two devices
  async C1(id) {
    for (const gap of [1000, 4000]) {
      const { who, ph, lp } = await both();
      await plus(ph, 's-l'); await sleep(gap); await plus(lp, 's-e');
      const want = { friday: s('a b c l e'), page: s('a b c l e'), worker: s('a b c l e'), head: 'Friday row' };
      expect(id, '"Friday row" open on both, one song on each, ' + gap / 1000 + ' s apart: it has both', await settled(who, lp, want), want);
    }
  },
  async C2(id) {
    const { who, ph, lp } = await custom();
    await plus(ph, 's-l'); await until(() => same(listAt(who), s('a b c l'))); await plus(lp, 's-e');
    const want = { page: s('a b c l e'), worker: s('a b c l e') };
    expect(id, 'a playlist that is no setlist, one song on each device: it has both', await settled(who, lp, want), want);
  },
  async C3(id) {
    const { who, phone, ph, lp } = await both();
    await clear(ph); for (const x of s('g h')) await toggle(ph, x); await save(phone, ph, 'Market day');
    await until(() => same(listAt(who), s('g h')) && !!setsAt(who)['Market day']); await sleep(700);
    await plus(lp, 's-e');
    expect(id, 'another setlist open on each: the page in use keeps its own', await settled(who, lp, linked('a b c e')), linked('a b c e'));
    expect(id, 'and the other setlist is as it was', { market: setsAt(who)['Market day'] }, { market: s('g h') });
  },
  async C4(id) {
    const { who, ph, laptop, lp } = await both(); await hide(lp);
    await plus(ph, 's-l'); await until(() => same(setsAt(who)['Friday row'], s('a b c l')) && same(listAt(who), s('a b c l')));
    laptop.sent.length = 0; await show(lp, 5000); await sleep(1500);
    expect(id, 'back on the laptop after five seconds: it does not ask again', { asked: laptop.sent.length }, { asked: 0 });
    await hide(lp); await show(lp, 61000);
    expect(id, 'back after a minute: it shows the phone\'s song', await settled(who, lp, linked('a b c l')), linked('a b c l'));
    await plus(lp, 's-e');
    expect(id, 'and a song added now goes into the same setlist', await settled(who, lp, linked('a b c l e')), linked('a b c l e'));
  },
  async C5(id) {
    const { who, ph, lp } = await custom();
    await toggle(ph, 's-b'); await plus(ph, 's-l'); await until(() => same(listAt(who), s('a c l')));
    await hand(lp, 40000);
    const want = { page: s('a c l'), worker: s('a c l') };
    expect(id, 'a laptop that was in view all along shows the phone\'s changes when the mouse moves', await settled(who, lp, want), want);
  },
  async C6(id) {
    const { who, ph, lp } = await custom(); await playNow(lp, 's-a'); await sleep(1500); await hide(lp);
    await clear(ph); for (const x of s('g h')) { await toggle(ph, x); await sleep(30); } await until(() => same(listAt(who), s('g h')));
    await show(lp, 61000); await sleep(2500);
    expect(id, 'the laptop is playing a from its own playlist: it goes on, and the phone\'s unsaved songs are put at the end', await all(who, lp), { page: s('a b c g h'), on: 's-a', worker: s('g h') });
    await plus(lp, 's-e');
    expect(id, 'and nothing is lost when it changes', await settled(who, lp, { worker: s('a b c g h e') }), { page: s('a b c g h e'), worker: s('a b c g h e') });
  },
  async C7(id) {
    const { who, ph, lp } = await custom(); await hide(lp);
    await clear(ph); await until(() => same(listAt(who), [])); await show(lp, 61000);
    expect(id, 'cleared on the phone: empty on the laptop when the member comes back to it', await settled(who, lp, { page: [] }), { page: [], worker: [] });
  },
  async C8(id) {
    const { who, ph, laptop, lp } = await custom(); await clear(ph); for (const x of s('g h i')) await toggle(ph, x); await until(() => same(listAt(who), s('g h i')));
    await sleep(400); await quiet(ph); await hide(ph); laptop.lat = 1000;
    await away(lp); await plus(lp, 's-l'); await sleep(300); await lp.goto('about:blank'); await until(() => (listAt(who) || []).includes('s-l')); await show(ph, 61000);
    const want = { page: s('g h i a b c l'), worker: s('g h i a b c l') };
    expect(id, 'the laptop, on a slow line, sends its old list and is closed before it could look: the phone keeps its own songs, and has both', await settled(who, ph, want), want);
  },
  async C9(id) {
    const { who, phone, p } = await friday(); await plus(p, 's-d'); await sleep(2600); await hide(p);
    const t = await tab(phone, '/p2'); await plus(t, 's-h'); await sleep(4500); await t.close(); await show(p, 100); await sleep(300); await plus(p, 's-l');
    expect(id, 'two tabs of one browser, a song in each, back in the first within seconds: "Friday row" has them all', await settled(who, p, linked('a b c d h l')), linked('a b c d h l'));
  },
  async C10(id) { // the phone has not seen e, adds k, and is closed at once: its copy of "Friday row" goes over the laptop's
    for (const how of ['comes back to the laptop', 'opens a new page there']) {
      const { who, ph, lp } = await both(); await plus(lp, 's-e'); await until(() => same(setsAt(who)['Friday row'], s('a b c e')) && same(listAt(who), s('a b c e'))); await sleep(700);
      await plus(ph, 's-k'); await sleep(200); await ph.goto('about:blank'); await until(() => (setsAt(who)['Friday row'] || []).includes('s-k'));
      if (how.startsWith('comes')) await away(lp); else await go(lp, '/p2');
      expect(id, 'the phone sends "Friday row" without the laptop\'s song. The member ' + how + ': it has both', await settled(who, lp, linked('a b c e k')), linked('a b c e k'));
    }
  },
  async C13(id) {
    const { who, ph, lp } = await both(); await toggle(ph, 's-b'); await sleep(300); await plus(lp, 's-e');
    expect(id, '"Friday row" open on both, b taken out on one and e put in on the other: b is out and e is in', await settled(who, lp, linked('a c e')), linked('a c e'));
    await away(ph);
    expect(id, 'on the phone too', await settled(who, ph, linked('a c e')), linked('a c e'));
  },
  async C14(id) {
    const { who, ph, lp } = await both(); await playNow(lp, 's-b'); await sleep(1500); await toggle(ph, 's-b'); await until(() => same(setsAt(who)['Friday row'], s('a c')) && same(listAt(who), s('a c'))); await sleep(700); await away(lp); await sleep(2500);
    expect(id, 'the laptop is playing b when the phone takes it out of "Friday row": it plays on, from a list of its own', await all(who, lp), { page: s('a b c'), on: 's-b', head: 'Custom playlist' });
    await plus(lp, 's-e'); await sleep(6000);
    expect(id, 'and what is added there does not bring b back into "Friday row"', { friday: setsAt(who)['Friday row'] }, { friday: s('a c') });
  },
  async C11(id) {
    const { who, ph, lp } = await both(); await plus(ph, 's-l'); await until(() => (setsAt(who)['Friday row'] || []).includes('s-l')); await sleep(500);
    await lp.evaluate(() => { document.querySelector('.mmp-setlist-load').click(); [...document.querySelectorAll('.mmp-setlist-item')].find((x) => x.querySelector('.mmp-setlist-name').textContent.trim() === 'Friday row').querySelector('.mmp-setlist-share').click(); }); await sleep(7000);
    expect(id, '"Friday row" shared from a laptop that has not seen the phone\'s song: the song stays in it', { friday: setsAt(who)['Friday row'] }, { friday: s('a b c l') });
  },
  async C12(id) {
    const { who, ph, lp } = await both(); await plus(ph, 's-l'); await until(() => (setsAt(who)['Friday row'] || []).includes('s-l')); await sleep(500);
    await lp.evaluate(() => { window.__jump(61000); window.dispatchEvent(new Event('pointerdown')); window.Sortable.active = {}; }); await sleep(2500);
    expect(id, 'a row is being moved when the answer comes in: the list does not change under the hand', await look(lp).then((l) => ({ page: l.list })), { page: s('a b c') });
    await lp.evaluate(() => { window.Sortable.active = null; }); await reorder(lp, s('c a b'));
    expect(id, 'and then it has the new order and the phone\'s song', await settled(who, lp, linked('c a b l')), linked('c a b l'));
  },
  async C15(id) { // both changes are made to a copy whose time is still to come
    const { who, p: ph } = await friday(undefined, { skew: 3600000 }); await ph.goto('about:blank');
    const lp = await tab(await device(who, { skew: 1 }), '/'); const tp = await tab(await device(who, { skew: 1 }), '/');
    await Promise.all([plus(lp, 's-e'), plus(tp, 's-k')]); await sleep(200); await tp.goto('about:blank');
    expect(id, '"Friday row" comes from a phone whose clock is an hour ahead, and two other devices each put a song in: it has both', await settled(who, lp, linked('a b c k e')), linked('a b c k e'));
  },
  async C16(id) {
    const { who, phone, p } = await friday(); const q = await tab(phone, '/p2');
    const got = async () => ({ one: (await look(p)).list, two: (await look(q)).list, friday: setsAt(who)['Friday row'] });
    await plus(p, 's-d'); await sleep(300); await plus(q, 's-h'); await sleep(300); await plus(p, 's-l'); await sleep(300); await toggle(q, 's-b');
    const three = (l) => ({ one: s(l), two: s(l), friday: s(l) }); await until(async () => same(await got(), three('a c d h l')), 11000);
    expect(id, 'two windows of one browser side by side, "Friday row" in both: each shows what was done in the other', await got(), three('a c d h l'));
    const lp = await tab(await device(who), '/'); await plus(lp, 's-k'); await until(() => (setsAt(who)['Friday row'] || []).includes('s-k')); await sleep(300); await plus(p, 's-e'); await sleep(300); await plus(q, 's-f');
    const sorted = async () => { const g = await got(); return Object.fromEntries(Object.entries(g).map(([k, l]) => [k, (l || []).slice().sort()])); };
    await until(() => ['s-e', 's-f', 's-k'].every((x) => (setsAt(who)['Friday row'] || []).includes(x))); await sleep(700); await away(p);
    await until(async () => same(await sorted(), three('a c d e f h k l')), 14000);
    expect(id, 'a laptop puts in one more, and each window another before it has looked: all are there', await sorted(), three('a c d e f h k l'));
  },
  async C17(id) { // the phone has sent its list more often than a line holds, and its clock is six hours ahead
    const who = member(); const phone = await device(who, { skew: 6 * 3600000 }); const ph = await tab(phone); const key = 'playlist:' + who.uuid;
    for (const x of s('a b c')) { await toggle(ph, x); await sleep(30); } await until(() => same(listAt(who), s('a b c'))); await sleep(500); await quiet(ph);
    const doc = JSON.parse(store.now(key)); doc.line = Array.from({ length: 60 }, (_, i) => doc.savedAt - (59 - i) * 60000); doc.savedAt += 10; store.put(key, JSON.stringify(doc), 'x'); await away(ph); await sleep(1500);
    const lp = await tab(await device(who, { skew: 1 }), '/'); await plus(lp, 's-e'); await until(() => same(listAt(who), s('a b c e'))); await sleep(500); await quiet(lp);
    await plus(ph, 's-h'); await sleep(200); await ph.goto('about:blank'); await until(() => (listAt(who) || []).includes('s-h')); await away(lp);
    const want = { page: s('a b c e h'), worker: s('a b c e h') };
    expect(id, 'a phone with a clock hours ahead, and a long history, sends its list without a look: the laptop\'s song stays', await settled(who, lp, want), want);
  },
  async C18(id) {
    const { who, ph, lp } = await both(); await plus(lp, 's-e'); await until(() => same(setsAt(who)['Friday row'], s('a b c e')) && same(listAt(who), s('a b c e'))); await sleep(700);
    await plus(ph, 's-k'); await sleep(200); await ph.goto('about:blank'); await until(() => (setsAt(who)['Friday row'] || []).includes('s-k')); await plus(lp, 's-f');
    expect(id, 'as C10, but the laptop puts in one more before it has looked: all are there', await settled(who, lp, linked('a b c e k f')), linked('a b c e k f'));
  },
  async C19(id) {
    const { who, ph, lp } = await both(); await clear(ph); for (const x of s('g h')) await toggle(ph, x); await until(() => same(listAt(who), s('g h'))); await sleep(700); await quiet(ph); await hide(ph);
    await plus(lp, 's-e'); await until(() => same(listAt(who), s('a b c e'))); await sleep(700); await show(ph, 61000);
    expect(id, 'songs on the phone in no setlist, and the laptop goes on with "Friday row": the phone\'s open page keeps them', await steady(who, ph), { page: s('g h'), head: 'Custom playlist', worker: s('a b c e') });
  },
  async C20(id) {
    const { who, phone, p } = await friday(); await quiet(p); const q = await tab(phone, '/p2'); await hide(q); await plus(p, 's-d'); await sleep(3500);
    await hide(p); await show(q); await sleep(300); await toggle(q, 's-b'); await sleep(4500); await hide(q); await show(p, 20000);
    expect(id, 'two tabs, d put in on one, b taken out on the other soon after: back in the first, b is out', await steady(who, p), linked('a c d'));
  },
  async C21(id) {
    const { who, ph, lp } = await both(); const tp = await tab(await device(who), '/'); await hide(tp);
    await plus(lp, 's-e'); await until(() => same(setsAt(who)['Friday row'], s('a b c e')) && same(listAt(who), s('a b c e'))); await sleep(700);
    await show(tp, 61000); await until(async () => (await look(tp)).list.includes('s-e')); await sleep(500); await hide(tp);
    await plus(ph, 's-k'); await sleep(200); await ph.goto('about:blank'); await until(() => (setsAt(who)['Friday row'] || []).includes('s-k')); await away(lp); await until(() => same(setsAt(who)['Friday row'], s('a b c e k'))); await sleep(700);
    await go(ph, '/p2'); await toggle(ph, 's-e'); await until(() => same(setsAt(who)['Friday row'], s('a b c k'))); await sleep(700); await show(tp, 61000);
    expect(id, 'three devices: a song that two of them put together again is taken out on one, and stays out on the third', await steady(who, tp), linked('a b c k'));
  },
  async C22(id) {
    const { who, ph, lp } = await custom(); await quiet(ph); await quiet(lp); await reorder(ph, s('c a b')); await until(() => same(listAt(who), s('c a b'))); await sleep(700); await hide(ph);
    await clear(lp); await until(() => same(listAt(who), [])); await sleep(700); await show(ph, 61000);
    expect(id, 'the phone has only changed the order when the laptop clears the list: it is cleared on both', await steady(who, ph), { page: [], worker: [] });
  },
  async C23(id) {
    const { who, ph, laptop, lp } = await custom(); await quiet(ph); await quiet(lp); await plus(ph, 's-e'); await until(() => same(listAt(who), s('a b c e'))); await sleep(700); laptop.sent.length = 0;
    await plus(lp, 's-e'); await sleep(5000);
    expect(id, 'the same song put in on both: the second device finds it there and sends nothing', { ...(await all(who, lp)), sends: laptop.sent.filter((e) => e.kind === 'PUT playlist').length }, { page: s('a b c e'), worker: s('a b c e'), sends: 0 });
    await toggle(ph, 's-e'); await until(() => same(listAt(who), s('a b c'))); await sleep(700); await away(lp);
    expect(id, 'taken out on one of them then, it is out on both', await steady(who, lp), { page: s('a b c'), worker: s('a b c') });
  },
  async C24(id) {
    const { who, ph, lp } = await custom(); await quiet(ph); await playNow(lp, 's-b'); await sleep(1500); await toggle(ph, 's-b'); await until(() => same(listAt(who), s('a c'))); await sleep(700); await plus(lp, 's-e');
    const want = { page: s('a b c e'), on: 's-b', worker: s('a b c e') };
    expect(id, 'the laptop is playing b when the phone takes it out, and puts e in: its list stands, with e', await settled(who, lp, want), want);
  },

  // The phone's list is no setlist, and "Friday row" is opened on the laptop.
  async C25(id) {
    for (const [what, act] of [['a taken out', (p) => toggle(p, 's-a')], ['f put in', (p) => plus(p, 's-f')], ['the order changed', (p) => reorder(p, s('a l k'))]]) {
      const { who, phone, ph, openIt } = await unsaved(); phone.net = NONET; await act(ph); await sleep(300); await openIt(); phone.net = {}; await online(ph);
      expect(id, what + ' on the phone with no connection, and then "Friday row" opened on the laptop: "Friday row" stays as it was', await steady(who, ph), linked('a b c'));
    }
  },
  async C26(id) {
    for (const [x, end, what] of [['s-a', 'a b c', 'takes a out of the old list: "Friday row" stays as it was'], ['s-f', 'a b c f', 'puts f in: f goes into "Friday row"']]) {
      const { who, phone, ph, openIt } = await unsaved(); await openIt(); phone.lat = 200;
      await ph.evaluate((y) => { window.__jump(61000); window.dispatchEvent(new Event('pointerdown')); window.MMP.toggleSong({ slug: y, title: y }); }, x);
      expect(id, '"Friday row" is open on the laptop, and the first touch of the phone ' + what, await steady(who, ph), linked(end));
    }
  },
  async C27(id) {
    const { who, phone, ph, laptop, lp } = await custom(); await quiet(ph); phone.net = NONET; await plus(ph, 's-f'); await sleep(300);
    await save(laptop, lp, 'Friday row'); await until(() => !!linkAt(who) && !!setsAt(who)['Friday row']); await sleep(700); phone.net = {}; await online(ph);
    expect(id, 'f put in on the phone with no connection, and then the same list saved as "Friday row" on the laptop: f goes into it', await settled(who, ph, linked('a b c f')), linked('a b c f'));
  },
  async C28(id) {
    const { who, ph, laptop, lp } = await custom(); await quiet(lp); await plus(ph, 's-e'); await until(() => same(listAt(who), s('a b c e'))); await sleep(700); await save(laptop, lp, 'Friday row');
    expect(id, 'e put in on the phone, and the laptop, which does not show it yet, saves the list as "Friday row": e is in it', await settled(who, lp, linked('a b c e')), linked('a b c e'));
  },
  async C29(id) {
    const { who, ph, laptop, lp } = await custom(); await quiet(ph); await save(laptop, lp, 'Friday row'); await until(() => !!linkAt(who) && !!setsAt(who)['Friday row']); await sleep(700); await plus(ph, 's-l');
    expect(id, 'the list saved as "Friday row" on the laptop, and l put in on the phone, which does not know yet: l goes into it', await settled(who, ph, linked('a b c l')), linked('a b c l'));
  },
  async C30(id) {
    const { who, phone, p } = await friday(); const q = await tab(phone, '/p2'); await quiet(q); await playNow(p, 's-b'); await sleep(1200); await toggle(q, 's-b'); await sleep(300); await plus(q, 's-k'); await sleep(4500); await plus(p, 's-l'); await sleep(6000);
    expect(id, 'two windows, and one plays b when b is taken out and k put in in the other: it goes on with a list of its own, and l is put in there', await all(who, p), { page: s('a b c l'), on: 's-b', head: 'Custom playlist', friday: s('a c k') });
  },
  async C31(id) {
    const { who, phone, p } = await friday(); await quiet(p); const q = await tab(phone, '/p2'); await p.evaluate(() => window.addEventListener('storage', (e) => e.stopImmediatePropagation(), true)); await hide(p);
    await toggle(q, 's-b'); await sleep(4500); await hide(q); await show(p, 5000); await plus(p, 's-e');
    expect(id, 'b taken out in one tab while the other sleeps and hears nothing of it. Back there e is put in: b stays out', await settled(who, p, linked('a c e')), linked('a c e'));
  },
  async C32(id) {
    const { who, ph, lp } = await both(); await plus(ph, 's-k'); await until(() => (setsAt(who)['Friday row'] || []).includes('s-k') && (listAt(who) || []).includes('s-k')); await sleep(700);
    await book(lp, 'd e'); await sleep(4500); await lp.evaluate(() => document.querySelector('.mmp-toast-action').click()); await sleep(300); await plus(lp, 's-l');
    expect(id, 'k put in "Friday row" on the phone. On the laptop a songbook is played, then Undo, and l is put in: k stays', await settled(who, lp, linked('a b c k l')), linked('a b c k l'));
  },
  async C34(id) {
    const { who, ph, laptop, lp } = await both(); await quiet(ph); laptop.net = { 'PUT setlists': { drop: 'after' } }; await toggle(lp, 's-a'); await until(() => same(setsAt(who)['Friday row'], s('b c'))); laptop.net = { 'GET setlists': { drop: 'before' }, 'PUT setlists': { drop: 'before' } }; await until(() => same(listAt(who), s('b c')));
    await away(ph); await until(async () => same((await look(ph)).list, s('b c'))); await sleep(500); await toggle(ph, 's-a'); await until(() => same(setsAt(who)['Friday row'], s('b c a')) && same(listAt(who), s('b c a'))); await sleep(700); laptop.net = {}; await plus(lp, 's-e');
    expect(id, 'a taken out of "Friday row" on the laptop, and the answer to that is lost. The phone puts a in again, and the laptop then e: both are in', await settled(who, lp, linked('b c a e')), linked('b c a e'));
  },
  async C33(id) {
    const { who, ph, lp } = await custom(); await quiet(ph); await playNow(lp, 's-c'); await sleep(1500); await toggle(ph, 's-c'); await toggle(ph, 's-a'); await until(() => same(listAt(who), s('b'))); await sleep(700); await away(lp); await sleep(1500); await quiet(lp); await go(lp, '/p2');
    expect(id, 'the laptop plays c when the phone takes c and a out, and goes on with its own list. On its next page they are out there too', await steady(who, lp), { page: s('b'), worker: s('b') });
  },

  // ---- trouble
  async D1(id) {
    const { who, phone, p } = await friday();
    await plus(p, 's-e'); await sleep(400); await crash(phone, p);
    const q = await tab(phone, '/', { wait: false });
    expect(id, 'the page is killed right after +: the next page has the song, in the list and in the setlist', await settled(who, q, linked('a b c e')), linked('a b c e'));
  },
  async D2(id) {
    const { who, phone, ph, laptop, lp } = await custom();
    laptop.net = { 'GET playlist': { drop: 'before' } }; await plus(ph, 's-l'); await until(() => same(listAt(who), s('a b c l')));
    await plus(lp, 's-e'); await sleep(3500); laptop.net = {};
    const want = { page: s('a b c l e'), worker: s('a b c l e') };
    expect(id, 'the look before the send fails once: it is tried again, and the phone\'s song stays', await settled(who, lp, want), want);
  },
  async D3(id) {
    const { who, ph, laptop, lp } = await both(); laptop.net = { 'GET playlist': { after: 1500 }, 'GET setlists': { after: 1500 } };
    await plus(lp, 's-e'); await sleep(2300);
    const c = await laptop.ctx.newCDPSession(lp); await c.send('Page.setWebLifecycleState', { state: 'frozen' });
    await go(ph, '/'); await plus(ph, 's-k'); await sleep(200); await plus(ph, 's-l');
    await until(() => (setsAt(who)['Friday row'] || []).includes('s-l') && (listAt(who) || []).includes('s-l'), 12000); await sleep(9000);
    laptop.net = {}; await c.send('Page.setWebLifecycleState', { state: 'active' }); await sleep(2000); await hand(lp, 0);
    const got = async () => { const g = await all(who, lp); return { page: g.page.slice().sort(), worker: (g.worker || []).slice().sort(), friday: (g.friday || []).slice().sort() }; };
    const want = everywhere('a b c e k l');
    await until(async () => same(await got(), want), 25000);
    expect(id, 'the laptop sleeps in the middle of a look, and the phone adds two songs meanwhile: all are there', await got(), want);
  },
  async D4(id) {
    const { who, phone, p } = await custom().then(({ who, phone, ph }) => ({ who, phone, p: ph }));
    const was = phone.who; phone.who = null; await go(p, '/p2'); await clear(p); await toggle(p, 's-g'); await sleep(2500);
    phone.who = was; await go(p, '/p3'); await sleep(3000);
    expect(id, 'what someone does on the browser after the member signed out is not done to the member\'s playlist', await all(who, p), { page: s('a b c'), worker: s('a b c') });
  },
  async D5(id) {
    const { who, phone, ph } = await custom();
    await plus(ph, 's-d'); await until(() => same(listAt(who), s('a b c d'))); await sleep(500);
    // The store answers this phone with the copy from before its own last send.
    const key = 'playlist:' + who.uuid; const old = JSON.parse(store.now(key)); const now = store.now(key);
    old.queue = old.queue.slice(0, 3); old.savedAt -= 60000; store.put(key, JSON.stringify(old), phone.id);
    await hide(ph); await show(ph, 61000); await sleep(1500);
    expect(id, 'an old copy from the store does not take a song away', await all(who, ph), { page: s('a b c d') });
    store.put(key, now, phone.id);
  },
  async D6(id) {
    const { who, p } = await friday(); const doc = JSON.parse(store.now('playlist:' + who.uuid));
    doc.queue.push({ slug: 's-z', title: 'not hers' }); doc.savedAt += 5000; store.put('playlist:' + who.uuid, JSON.stringify(doc), 'x');
    await hide(p); await show(p, 61000); await sleep(2000); await plus(p, 's-e'); await sleep(6000);
    expect(id, 'a playlist with a song that is not in the setlist it names never gets into that setlist', { friday: setsAt(who)['Friday row'].includes('s-z') }, { friday: false });
  },
  async D7(id) {
    const { who, ph, laptop, lp } = await custom('j k'); laptop.net = { 'PUT playlist': { drop: 'after' } }; await clear(lp); await until(() => same(listAt(who), [])); await sleep(1500); laptop.net = {};
    await go(ph, '/p2'); for (const x of s('g h')) await toggle(ph, x); await until(() => same(listAt(who), s('g h'))); await sleep(700); await away(lp);
    const want = { page: s('g h'), worker: s('g h') };
    expect(id, 'cleared on the laptop, but the answer to that is lost. A new playlist on the phone: it stays when the member comes back to the laptop', await steady(who, lp), want);
  },
  async D8(id) {
    const { who, ph, lp } = await both(); const key = 'setlists:' + who.uuid; const old = store.now(key);
    await toggle(ph, 's-b'); await until(() => same(listAt(who), s('a c')) && same(setsAt(who)['Friday row'], s('a c'))); await sleep(700);
    // The store still answers the laptop with the setlists of before.
    const now = store.now(key); store.put(key, old, 'x'); await go(lp, '/p2'); await sleep(1200);
    expect(id, 'a song taken out on the phone, and the laptop gets the new playlist with the old setlists: the page shows the new playlist', await look(lp).then((l) => ({ page: l.list })), { page: s('a c') });
    store.put(key, now, 'x'); await plus(lp, 's-e'); await sleep(6000);
    expect(id, 'and the song does not come back', { ...(await all(who, lp)), b: (setsAt(who)['Friday row'] || []).includes('s-b') }, { page: s('a c e'), b: false });
  },
  async D9(id) {
    const { who, phone, ph, laptop, lp } = await both(); void phone; await clear(ph); for (const x of s('g h')) await toggle(ph, x); await until(() => same(listAt(who), s('g h'))); await sleep(700);
    laptop.net = { song: { after: 1500 } };
    await lp.evaluate(() => { window.__jump(61000); window.dispatchEvent(new Event('pointerdown')); document.querySelectorAll('.mmp-queue-play')[1].click(); }); await sleep(4500);
    expect(id, 'back at the laptop the member plays b, which takes long to load, and the phone\'s playlist comes in: the page keeps the list that b is in', await all(who, lp), { page: s('a b c'), on: 's-b', head: 'Friday row' });
  },
  async D10(id) {
    const { who, ph, laptop, lp } = await custom(); laptop.net = { 'PUT playlist': { status: 500 } }; await toggle(lp, 's-b'); await sleep(4000);
    await plus(ph, 's-l'); await until(() => same(listAt(who), s('a b c l'))); await sleep(500); laptop.net = {}; await away(lp);
    const want = { page: s('a c l'), worker: s('a c l') };
    expect(id, 'b taken out on the laptop, and the send fails: it is taken out when the member comes back, and the phone\'s song stays', await settled(who, lp, want), want);
  },
  async D11(id) {
    const { who, ph, laptop, lp } = await both(); laptop.net = { 'PUT setlists': { status: 500 } }; await toggle(lp, 's-b'); await sleep(5000);
    await plus(ph, 's-l'); await until(() => (setsAt(who)['Friday row'] || []).includes('s-l')); await sleep(500); laptop.net = {}; await away(lp);
    expect(id, 'the same in "Friday row", and the send of the setlists fails', await settled(who, lp, { friday: s('a c l') }), { friday: s('a c l') });
  },
  async D12(id) {
    const { who, ph, laptop, lp } = await both(); await hide(lp); await plus(ph, 's-l'); await until(() => (setsAt(who)['Friday row'] || []).includes('s-l') && (listAt(who) || []).includes('s-l')); await sleep(500);
    laptop.net = { 'GET playlist': { drop: 'before' }, 'GET setlists': { drop: 'before' } }; await show(lp, 600000); await sleep(2000);
    laptop.net = {}; await lp.evaluate(() => window.dispatchEvent(new Event('online')));
    expect(id, 'a laptop that wakes before its network does shows the phone\'s song as soon as it is back', await settled(who, lp, linked('a b c l')), linked('a b c l'));
  },
  async D15(id) {
    const { who, p: ph } = await friday(undefined, { skew: 3600000 }); const lp = await tab(await device(who, { skew: 1 }), '/'); await L.del(lp, 'Friday row'); await sleep(6000); await away(ph); await sleep(4000);
    expect(id, '"Friday row" comes from a phone whose clock is an hour ahead, and is deleted on the laptop: it is gone on both', { worker: Object.keys(setsAt(who)), phone: await L.setHere(ph, 'Friday row'), laptop: await L.setHere(lp, 'Friday row') }, { worker: [], phone: null, laptop: null });
  },
  async D14(id) {
    const { who, ph, laptop, lp } = await custom(); laptop.net = { 'PUT playlist': { status: 500 } }; await plus(lp, 's-e'); await sleep(4000);
    await toggle(ph, 's-b'); await until(() => same(listAt(who), s('a c'))); await sleep(500); laptop.net = {}; await away(lp);
    const want = { page: s('a c e'), worker: s('a c e') };
    expect(id, 'e put in on the laptop, and the send fails. The phone takes b out: b stays out, and e is in', await settled(who, lp, want), want);
  },
  async D16(id) {
    const { who, phone, ph, lp } = await custom(); await quiet(ph); await quiet(lp); phone.net = { 'PUT playlist': { drop: 'after' } }; await plus(ph, 's-e'); await sleep(200); await go(ph, '/p2'); await until(() => (listAt(who) || []).includes('s-e')); phone.net = {};
    await plus(lp, 's-h'); await sleep(200); await lp.goto('about:blank'); await until(() => (listAt(who) || []).includes('s-h')); await goBack(ph);
    const want = { page: s('a b c e h'), worker: s('a b c e h') };
    expect(id, 'e put in and the page left, and the answer to that is lost. The laptop, which has not seen e, sends h. Back: both are there', await settled(who, ph, want), want);
  },
  async D17(id) {
    const { who, phone, ph } = await custom(); await quiet(ph); phone.net = { 'PUT playlist': { drop: 'before' }, 'GET playlist': { after: 1500 } }; await plus(ph, 's-e'); await sleep(200); await go(ph, '/p2', false); await sleep(200); await goBack(ph); await sleep(300); phone.net = {};
    const want = { page: s('a b c e'), worker: s('a b c e') };
    expect(id, 'e put in and the page left, the send does not get through, and Back at once: e is sent', await settled(who, ph, want), want);
  },
  async D18(id) {
    const { who, phone, ph } = await custom(); await quiet(ph); phone.net = { 'PUT playlist': { drop: 'before' } }; await toggle(ph, 's-b'); await sleep(200); await go(ph, '/p2', false); phone.net = {};
    const want = { page: s('a c'), worker: s('a c') };
    expect(id, 'b taken out and the page left, and the send does not get through: b stays out on the next page, which sends it', await settled(who, ph, want), want);
  },
  async D19(id) {
    const { who, ph, lp } = await custom(); await quiet(ph); await quiet(lp); const key = 'playlist:' + who.uuid; const doc = JSON.parse(store.now(key)); doc.savedAt = 1e300; store.put(key, JSON.stringify(doc), 'x'); await away(ph); await away(lp); await sleep(1500);
    await plus(ph, 's-e'); await until(() => (listAt(who) || []).includes('s-e')); await sleep(700); await away(lp); await sleep(1500); await plus(lp, 's-f');
    const want = { page: s('a b c e f'), worker: s('a b c e f') };
    expect(id, 'a stored playlist with an impossible time does not put the devices out of step', await settled(who, lp, want), want);
  },
  async D20(id) {
    const { who, ph } = await custom(); await quiet(ph); const key = 'playlist:' + who.uuid; await plus(ph, 's-e'); await until(() => same(listAt(who), s('a b c e'))); await sleep(700); const older = store.now(key);
    // The send of that one lands late, after the next.
    await plus(ph, 's-f'); await until(() => same(listAt(who), s('a b c e f'))); await sleep(700); store.put(key, older, 'x'); await away(ph, 180000);
    const want = { page: s('a b c e f'), worker: s('a b c e f') };
    expect(id, 'one send overtakes another, and the store is left with the older list. When the member comes back after three minutes it gets the newer one again', await settled(who, ph, want), want);
  },
  async D21(id) {
    const { who, ph, laptop, lp } = await custom(); await quiet(ph); await quiet(lp); await plus(lp, 's-e'); await until(() => same(listAt(who), s('a b c e'))); await sleep(700);
    await plus(ph, 's-h'); await sleep(200); await ph.goto('about:blank'); await until(() => same(listAt(who), s('a b c h'))); laptop.net = { 'PUT playlist': { drop: 'before' } }; await away(lp); await sleep(1500); laptop.net = {}; await away(lp);
    const want = { page: s('a b c e h'), worker: s('a b c e h') };
    expect(id, 'the laptop joins its list with the phone\'s, and the send of that fails: it goes out when the member comes back again', await settled(who, lp, want), want);
  },
  async D22(id) {
    const { who, ph, laptop, lp } = await custom(); await quiet(ph); await playNow(lp, 's-c'); await sleep(1500);
    laptop.net = { 'PUT playlist': { drop: 'after' } }; await plus(lp, 's-e'); await until(() => (listAt(who) || []).includes('s-e')); await sleep(700); laptop.net = {};
    await away(ph); await until(async () => (await look(ph)).list.includes('s-e')); await clear(ph); await until(() => same(listAt(who), [])); await sleep(700); for (let i = 0; i < 2; i++) { await away(lp); await sleep(2500); }
    expect(id, 'the laptop plays c, and the answer to its last send is lost. The phone clears the list: the laptop plays on, and the list stays empty', { worker: listAt(who), on: (await look(lp)).on }, { worker: [], on: 's-c' });
  },
  async D23(id) {
    for (const two of [false, true]) {
      const { who, ph, laptop, lp } = await custom(); await quiet(ph); await quiet(lp);
      const sent = () => laptop.sent.filter((x) => x.kind === 'PUT playlist').length; laptop.sent.length = 0; laptop.net = { 'PUT playlist': two ? { before: 14000 } : { drop: 'after' } }; await plus(lp, 's-e');
      if (two) { await until(() => sent() === 1); laptop.net = { 'PUT playlist': { drop: 'before' } }; await plus(lp, 's-g'); await until(() => sent() === 2, 20000); }
      await until(() => (listAt(who) || []).includes('s-e')); await sleep(700); laptop.net = {}; if (!two) { await away(lp); await sleep(1500); }
      await plus(ph, 's-h'); await sleep(200); await ph.goto('about:blank'); await until(() => same(listAt(who), s('a b c h'))); await away(lp);
      const list = s(two ? 'a b c e h g' : 'a b c e h'); const want = { page: list, worker: list };
      expect(id, (two ? 'e and g put in on the laptop. The answer for e comes when the send with g is out, and that one is lost.' : 'e put in on the laptop, and the answer to that is lost.') + ' The phone, which has not seen that, puts h in and is closed at once: all are there', await settled(who, lp, want), want);
    }
  },
  async D13(id) {
    const { ph, laptop, lp } = await both(); void ph; laptop.net = { 'GET playlist': { drop: 'before' }, 'GET setlists': { drop: 'before' }, token: { drop: 'before' } };
    await hand(lp, 70000); await sleep(500); laptop.sent.length = 0;
    await lp.evaluate(async () => { for (let i = 0; i < 250; i++) { window.dispatchEvent(new Event('pointermove')); await new Promise((r) => setTimeout(r, 20)); } });
    expect(id, 'with the Worker out of reach, five seconds of a moving mouse ask for nothing more', { asked: laptop.sent.length }, { asked: 0 });
  },

  // ---- the player before v0.18.0 still open on the other device. It does not say which
  // playlist it had seen, so a song may come back that was taken out there, and none is lost.
  async E1(id) {
    if (noOld(id)) return;
    const who = member(); const laptop = await device(who, { source: OLD }); const lp = await tab(laptop);
    for (const x of s('a b c')) { await toggle(lp, x); await sleep(30); } await until(() => same(listAt(who), s('a b c'))); await quiet(lp);
    const phone = await device(who); const ph = await tab(phone, '/'); await clear(ph); for (const x of s('g h i')) await toggle(ph, x); await until(() => same(listAt(who), s('g h i')));
    await sleep(400); await quiet(ph); await hide(ph); await plus(lp, 's-l'); await until(() => (listAt(who) || []).includes('s-l')); await sleep(400); await show(ph, 61000);
    const want = { page: s('g h i a b c l'), worker: s('g h i a b c l') };
    expect(id, 'an old page sends its old list over the new one: the phone keeps its own songs, and has both', await settled(who, ph, want), want);
  },
  async E2(id) {
    if (noOld(id)) return;
    const who = member(); const phone = await device(who, { source: OLD }); const ph = await tab(phone);
    for (const x of s('a b c')) { await toggle(ph, x); await sleep(30); } await until(() => same(listAt(who), s('a b c')));
    const laptop = await device(who); const lp = await tab(laptop, '/'); await hide(lp);
    await toggle(ph, 's-b'); await plus(ph, 's-l'); await until(() => same(listAt(who), s('a c l'))); await show(lp, 61000);
    let want = { page: s('a b c l'), worker: s('a b c l') };
    expect(id, 'the old player on the phone takes out b and adds l: the laptop has l, and keeps b', await settled(who, lp, want), want);
    await plus(lp, 's-e'); await until(() => same(listAt(who), s('a b c l e'))); await go(ph, '/p2'); await sleep(1500);
    want = { page: s('a b c l e'), worker: s('a b c l e') };
    expect(id, 'and the old player reads what the new one stored', await settled(who, ph, want), want);
  },
  async E3(id) {
    if (noOld(id)) return;
    const who = member(); const laptop = await device(who, { source: OLD }); const lp = await tab(laptop);
    for (const x of s('a b c')) { await toggle(lp, x); await sleep(30); } await save(laptop, lp, 'Friday row'); await until(() => !!setsAt(who)['Friday row'] && !!linkAt(who)); await sleep(700); await quiet(lp);
    const phone = await device(who); const ph = await tab(phone, '/'); await plus(ph, 's-h'); await until(() => (setsAt(who)['Friday row'] || []).includes('s-h')); await sleep(700); await hide(ph);
    await plus(lp, 's-l'); await until(() => (setsAt(who)['Friday row'] || []).includes('s-l') && (listAt(who) || []).includes('s-l')); await sleep(700); await show(ph, 61000);
    expect(id, '"Friday row" on both, and the old page writes over the new song: the phone puts it back', await settled(who, ph, linked('a b c h l')), linked('a b c h l'));
  },
  async E4(id) {
    if (noOld(id)) return;
    const { who, phone, p } = await friday(); await quiet(p); phone.source = OLD; const old = await tab(phone, '/p2'); await hide(p); await show(p); await sleep(500);
    await plus(p, 's-h'); await until(() => (listAt(who) || []).includes('s-h') && (setsAt(who)['Friday row'] || []).includes('s-h')); await sleep(700); await hide(p);
    await plus(old, 's-l'); await until(() => (listAt(who) || []).includes('s-l') && (setsAt(who)['Friday row'] || []).includes('s-l')); await sleep(700); await show(p, 61000);
    expect(id, 'an old and a new page in one browser: the same', await settled(who, p, linked('a b c h l')), linked('a b c h l'));
  },
};

console.log('player: ' + path.relative(process.cwd(), L.PLAYER_FILE));
const ids = Object.keys(cases).filter((id) => !ONLY.length || ONLY.includes(id) || ONLY.includes(id[0]));
const queue = ids.slice();
await Promise.all(Array.from({ length: +(process.env.PAR || 4) }, async () => {
  while (queue.length) {
    const id = queue.shift(); lines.set(id, []);
    try { await L.inOneCase(() => cases[id](id)); } catch (e) { failures++; lines.get(id).push('  FAIL  ' + id + ' stopped: ' + e.message.split('\n')[0]); }
  }
}));
const titles = { A: 'One device, nothing else in play', B: 'A tap before the page has heard from the Worker', C: 'Two devices', D: 'Trouble', E: 'The player from before v0.18.0 on the other device' };
let part = '';
for (const id of ids) {
  if (id[0] !== part) { part = id[0]; console.log('\n' + titles[part]); }
  lines.get(id).forEach((l) => console.log(l.replace(/^( {2}\S+\s+)/, '$1' + id + ' ')));
}
console.log(failures ? '\n' + failures + ' check(s) failed.' : '\nAll checks passed.');
await L.done();
process.exitCode = failures ? 1 : 0;
