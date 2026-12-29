#!/usr/bin/env node
// What a member does on one page or device must not be lost to another (player v0.18.0,
// "Two devices" in docs/setlists.md). Plays the cases in real Chrome on two devices.
//
//     node scripts/check_two_devices.mjs                         all cases
//     ONLY=B1,C2 node scripts/check_two_devices.mjs              these
//     PLAYER_JS=/tmp/old.js node scripts/check_two_devices.mjs   another player
//
// Part A must hold for the player before v0.18.0 too: one device, nothing else in play.
// Needs what check_setlists_sync.mjs needs. Takes about two minutes.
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
    await lp.evaluate(() => { window.__jump(40000); window.dispatchEvent(new Event('pointermove')); });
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
    laptop.net = {}; await c.send('Page.setWebLifecycleState', { state: 'active' });
    const got = async () => { const g = await all(who, lp); return { page: g.page.slice().sort(), worker: (g.worker || []).slice().sort(), friday: (g.friday || []).slice().sort() }; };
    const want = everywhere('a b c e k l');
    await until(async () => same(await got(), want), 15000);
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

  // ---- the player before v0.18.0 still open on the other device
  async E1(id) {
    let old = null;
    try { old = execFileSync('git', ['-C', ROOT, 'show', 'c72f454:player.js'], { maxBuffer: 1 << 26 }).toString(); } catch (e) {}
    if (!old) { lines.get(id).push('  note  the old player (c72f454) is not in this clone, so this case is left out'); return; }
    const who = member(); const phone = await device(who, { source: old }); const ph = await tab(phone);
    for (const x of s('a b c')) { await toggle(ph, x); await sleep(30); } await until(() => same(listAt(who), s('a b c')));
    const laptop = await device(who); const lp = await tab(laptop, '/'); await hide(lp);
    await toggle(ph, 's-b'); await plus(ph, 's-l'); await until(() => same(listAt(who), s('a c l'))); await show(lp, 61000);
    let want = { page: s('a c l'), worker: s('a c l') };
    expect(id, 'the old player on the phone takes out b and adds l: the laptop shows that', await settled(who, lp, want), want);
    await plus(lp, 's-e'); await until(() => same(listAt(who), s('a c l e'))); await go(ph, '/p2'); await sleep(1500);
    want = { page: s('a c l e'), worker: s('a c l e') };
    expect(id, 'and the old player reads what the new one stored', await settled(who, ph, want), want);
  },
};

console.log('player: ' + path.relative(process.cwd(), L.PLAYER_FILE));
const ids = Object.keys(cases).filter((id) => !ONLY.length || ONLY.includes(id) || ONLY.includes(id[0]));
const queue = ids.slice();
await Promise.all(Array.from({ length: +(process.env.PAR || 4) }, async () => {
  while (queue.length) {
    const id = queue.shift(); lines.set(id, []);
    try { await cases[id](id); } catch (e) { failures++; lines.get(id).push('  FAIL  ' + id + ' stopped: ' + e.message.split('\n')[0]); }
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
