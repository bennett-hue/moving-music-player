#!/usr/bin/env node
// Thousands of random visits in a minute, without a browser: one member on a phone and a laptop,
// with two windows, Back and Forward, a bad network, wrong clocks and pages that are killed. The
// player's own code runs on a clock of its own (player_bench.mjs). At the end the books, kept
// from the taps, are held against what the store and the pages have. Written by the reviewer of
// Dec 29, 2026.
//
//     node scripts/check_two_devices_fast.mjs                    this repo's player and the one before
//     PLAYERS=/tmp/a.js,/tmp/b.js                                other players, by their files
//     FIRST=1 SEEDS=1000 OPS=22                                  which visits, and how long
//     NO=net,lag,offline,skew,kill                               a good network. Also: tabs, back, sets, whole, sleep
//     ONE=1                                                      one device
//     SHOW=17 RULE=N                                             makes visit 17 as short as it can be with that fault, and prints it
//
// The letters: N a song is gone for good, S a saved setlist lacks a song, M a saved setlist that
// nobody changed has another order, D a list holds a song twice, O the pages end up different, E an
// error. And: P a song is missing from the playlist (it may be in a setlist), B a song that was
// taken out is back, F a setlist has a song that was put in while the page did not show that
// setlist (some of that is meant). Fails if this repo's player shows S, M, D, O or E. N is never
// quite nothing: see "What it does not do" in docs/setlists.md.
import { World, Tab, S, short } from './player_bench.mjs';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const no = new Set((process.env.NO || '').split(',').filter(Boolean));
const FIRST = +(process.env.FIRST || 1), SEEDS = +(process.env.SEEDS || 1000), OPS = +(process.env.OPS || 22);
const before = () => { try { const f = path.join(os.tmpdir(), 'player-c72f454.js'); fs.writeFileSync(f, execFileSync('git', ['-C', ROOT, 'show', 'c72f454:player.js'], { maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] })); return [f]; } catch (e) { return []; } };
const PLAYERS = process.env.PLAYERS ? process.env.PLAYERS.split(',').map((f) => path.resolve(f)) : [path.join(ROOT, 'player.js'), ...before()];
const rng = (seed) => { let a = seed * 2654435761 >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const pick = (r, l) => l[Math.floor(r * l.length)];
const POOL = S('a b c d e f g h i j k l');
export function gen(seed) {
  const R = rng(seed); const bag = [...'aaaaaaa'].map(() => 'add').concat(['out', 'out', 'order', 'page', 'page', 'page', 'return', 'return', 'return']);
  if (!no.has('play')) bag.push('play'); if (!no.has('whole')) { bag.push('clear', 'playall', 'undo'); if (!no.has('sets')) bag.push('open', 'open'); }
  if (!no.has('sets')) bag.push('save', 'del'); if (!no.has('back')) bag.push('back', 'back', 'back', 'forward'); if (!no.has('kill')) bag.push('kill'); if (!no.has('tabs')) bag.push('tab', 'tab', 'close');
  if (!no.has('net')) bag.push('net', 'net', 'net', 'good', 'good');
  const setup = { saved: R() < 0.5 && !no.has('sets'), skew: no.has('skew') || R() < 0.5 ? [0, 0] : [0, 1].map(() => Math.round((R() - 0.5) * pick(R(), [2, 12]) * 3600e3)), answerLost: [R() < 0.5, R() < 0.5], noUnload: [R() < 0.3, R() < 0.3] };
  const ops = []; for (let i = 0; i < OPS; i++) ops.push({ i, d: R() < 0.5 || process.env.ONE ? 0 : 1, what: pick(R(), bag), r: R(), r2: R(), r3: R(), wait: pick(R(), [50, 300, 800, 1500, 2300, 4000, 9000, 20000]) });
  return { seed, setup, ops };
}
export async function play(side, { setup, ops }, log) {
  const w = new World(side); if (log) w.log = []; const who = w.member(); let n = 0; const add = new Map(), out = new Map(), sets = new Map(), blind = new Set(); const wrong = [];
  // A song put in on one device and taken out on the other within two seconds: either is right.
  const tapped = new Map(); const tap = (s, way, d) => tapped.set(s + way, [w.t, d]); const atOnce = (s) => { const a = tapped.get(s + '+'), b = tapped.get(s + '-'); return !!a && !!b && a[1] !== b[1] && Math.abs(a[0] - b[0]) < 2000; };
  const ds = [0, 1].map((i) => { const d = w.device(who, { name: ['phone', 'laptop'][i], skew: setup.skew[i], lat: 20 }); d.answerLost = setup.answerLost[i]; d.tabs = []; d.cur = null; return d; });
  const open = (d) => { d.cur = new Tab(w, d); d.tabs.push(d.cur); };
  const nm = (d) => d.name + (d.tabs.length > 1 ? ' window ' + (d.tabs.indexOf(d.cur) + 1) : '');
  open(ds[0]); await w.wait(1500);
  for (const s of S('a b c')) { ds[0].cur.p.add(s); add.set(s, ++n); await w.wait(50); } ds[0].cur.p.stop();
  if (setup.saved) { ds[0].cur.p.save('Friday'); sets.set('Friday', { saved: S('a b c'), in: new Map(S('a b c').map((s) => [s, ++n])), out: new Map() }); }
  await w.wait(9000); if (process.env.ONE) ds.pop(); else open(ds[1]); await w.wait(3000); w.say('--- a b c, ' + (setup.saved ? 'saved as Friday' : 'never saved') + ', on both devices');
  for (const o of ops) {
    const d = ds[o.d]; if (!d.cur) { open(d); w.say(d.name + ' opens a page'); await w.wait(100); }
    const t = d.cur; const p = t.p; const list = p.list; const head = p.head; const st = sets.get(head); const song = pick(o.r, POOL);
    const tell = (x) => w.say(nm(d) + ' ' + x + '   (saw [' + short(list) + ']' + (head ? ' "' + head + '"' : '') + ')');
    if (new Set(list).size !== list.length) wrong.push('D ' + short(list));
    if (st && ['add', 'play', 'out', 'order', 'undo'].includes(o.what)) st.touched = true;
    if ((o.what === 'add' || o.what === 'play') && !list.includes(song)) { tell((o.what === 'add' ? '+ ' : 'play now ') + short([song])); if (!p.t.heard && p.openedEmpty && !p.choseWhole) blind.add(song); p[o.what](song); tap(song, '+', o.d); add.set(song, ++n); if (st) st.in.set(song, n); if (o.r2 < 0.7) p.stop(); }
    if (o.what === 'out' && list.length) { const s = pick(o.r, list); tell('- ' + short([s])); p.out(s); tap(s, '-', o.d); out.set(s, ++n); if (st) st.out.set(s, n); }
    if (o.what === 'order' && list.length > 1) { const k = 1 + Math.floor(o.r * (list.length - 1)); tell('new order'); p.order(list.slice(k).concat(list.slice(0, k))); }
    if (o.what === 'clear' && list.length) { tell('clear'); p.clear(); [...add.keys()].concat(list).forEach((s) => out.set(s, ++n)); }
    if (o.what === 'save' && list.length) { const name = 'L' + o.i; tell('save as ' + name); p.save(name); sets.set(name, { saved: list.slice(), in: new Map(list.map((s) => [s, ++n])), out: new Map() }); }
    if (o.what === 'open') { const mine = p.setsHere().map((s) => s.name).sort(); if (mine.length) { const name = pick(o.r, mine); p.open(name); p.stop(); tell('opens ' + name + ' [' + short(p.list) + ']'); [...add.keys()].concat(list).forEach((s) => out.set(s, ++n)); const os = sets.get(name); p.list.forEach((s) => (os && (os.out.get(s) || 0) > (os.in.get(s) || 0) ? out : add).set(s, ++n)); } }
    if (o.what === 'del') { const mine = p.setsHere().map((s) => s.name).sort(); if (mine.length > 1) { const name = pick(o.r, mine); tell('deletes ' + name); const gone = (p.setsHere().find((x) => x.name === name) || { songs: [] }).songs.map((x) => x.slug); p.del(name); if (sets.get(name)) { sets.get(name).dead = true; gone.concat([...sets.get(name).in.keys()]).forEach((s) => { if (!p.list.includes(s)) out.set(s, ++n); }); } } }
    if (o.what === 'playall') { tell('Play all r1 r2'); p.choseWhole = true; p.playList('Worksongs', ['r1', 'r2']); p.stop(); [...add.keys()].concat(list).forEach((s) => out.set(s, ++n)); d.undo = { p, list, st }; }
    if (o.what === 'undo' && d.undo && d.undo.p === p && p.undo()) { p.stop(); tell('Undo, now [' + short(p.list) + ']'); const af = p.list; list.forEach((s) => { if (!af.includes(s)) out.set(s, ++n); }); af.forEach((s) => add.set(s, ++n)); d.undo = null; }
    if (o.what === 'page') { tell('next page'); await t.go({ nav: pick(o.r, [50, 150, 400]), cache: o.r2 < 0.85, noUnload: setup.noUnload[o.d] }); }
    if (o.what === 'back' && t.past.length) { tell('Back'); await t.back({ cache: o.r2 < 0.85, noUnload: setup.noUnload[o.d] }); w.say('      page shows [' + short(t.p.list) + ']'); }
    if (o.what === 'forward' && t.next.length) { tell('Forward'); await t.forward({ noUnload: setup.noUnload[o.d] }); }
    if (o.what === 'return') { const ms = pick(o.r, [1000, 16000, 61000]); const asleep = !no.has('sleep') && o.r2 < 0.3; tell('comes back after ' + ms / 1000 + ' s' + (asleep ? ', slept' : '')); await t.away(ms, asleep); }
    if (o.what === 'kill') { tell('page is killed'); t.kill(); d.tabs = d.tabs.filter((x) => x !== t); d.cur = d.tabs[0] || null; }
    if (o.what === 'tab') { if (d.tabs.length < 2) { open(d); w.say(d.name + ' opens a second window'); } else { d.cur = d.tabs.find((x) => x !== t); w.say(d.name + ' goes to the other window'); await d.cur.away(10); } }
    if (o.what === 'close' && d.tabs.length > 1) { tell('closes the window'); t.close(); d.tabs = d.tabs.filter((x) => x !== t); d.cur = d.tabs[0]; await d.cur.away(10); }
    if (o.what === 'net') { d.net = {}; d.off = false; const k = pick(o.r, ['GET playlist', 'PUT playlist', 'PUT playlist', 'GET setlists', 'PUT setlists', 'token']); let say = '';
      if (o.r2 < 0.2) { d.net[k] = { drop: 'before' }; say = k + ' lost'; } else if (o.r2 < 0.4) { d.net[k] = { drop: 'after' }; say = k + ' answer lost'; } else if (o.r2 < 0.5) { d.net[k] = { status: 500 }; say = k + ' refused'; } else if (o.r2 < 0.65) { d.net[k] = { [o.r3 < 0.5 ? 'before' : 'after']: 1000 + o.r3 * 5000 }; say = k + ' slow ' + JSON.stringify(d.net[k]); } else if (o.r2 < 0.8 && !no.has('offline')) { d.off = true; say = 'no connection'; }
      if (o.r2 > 0.6 && !no.has('lag')) { d.lag = 60000; say += ' old copies'; } d.lat = pick(o.r3, [5, 50, 200, 500, 1500]); w.say(d.name + ' network: ' + say + ', ' + d.lat + ' ms'); }
    if (o.what === 'good') { d.net = {}; d.off = false; d.lat = 20; d.lag = 0; w.say(d.name + ' network good'); }
    await w.wait(o.wait + Math.floor(o.r3 * 37) + o.d * 11);
  }
  w.say('--- all is good again'); for (const d of ds) { d.net = {}; d.off = false; d.lat = 20; d.lag = 0; if (!d.cur) open(d); }
  await w.wait(9000); for (const d of ds) for (const t of d.tabs.slice()) if (t !== d.cur) { t.close(); d.tabs = d.tabs.filter((x) => x !== t); } await w.wait(9000);
  for (let k = 0; k < 3; k++) for (const d of ds) { await d.cur.away(61000); await w.wait(6000); }
  for (const d of ds) { await d.cur.go(); await w.wait(8000); }
  for (let k = 0; k < 2; k++) for (const d of ds) { await d.cur.away(61000); await w.wait(6000); }
  const at = w.list(who) || []; const has = w.sets(who); const any = new Set(at.concat(...Object.values(has))); const seen = ds.map((d) => d.cur.p.list);
  const want = [...add].filter(([s, k]) => k > (out.get(s) || 0) && s.startsWith('s-') && !atOnce(s)).map(([s]) => s);
  const P = want.filter((s) => !at.includes(s)); if (P.length) wrong.push('P ' + short(P)); const N = want.filter((s) => !any.has(s)); if (N.length) wrong.push('N ' + short(N));
  const B = at.filter((s) => (out.get(s) || 0) > (add.get(s) || 0) && s.startsWith('s-')); if (B.length) wrong.push('B ' + short(B));
  if (seen.some((l) => String(l) !== String(at))) wrong.push('O ' + seen.map(short).join(' / ') + ' / stored ' + short(at));
  for (const [name, s] of sets) {
    if (s.dead) continue;
    if (!has[name]) { wrong.push('S ' + name + ' is not there'); continue; }
    const miss = [...s.in].filter(([x, k]) => k > (s.out.get(x) || 0) && !has[name].includes(x) && !atOnce(x)).map(([x]) => x); if (miss.length) wrong.push('S ' + name + ' lacks ' + short(miss));
    if (!s.touched && String(has[name].filter((x) => s.saved.includes(x))) !== String(s.saved)) wrong.push('M ' + name + ' was ' + short(s.saved) + ', is ' + short(has[name]));
    const odd = has[name].filter((x) => !s.in.has(x) && !blind.has(x)); if (odd.length) wrong.push('F ' + name + ' holds ' + short(odd));
  }
  if (w.errors.length) wrong.push('E ' + String(w.errors[0]).slice(0, 100)); w.say('end: [' + short(at) + '] ' + Object.entries(has).map(([a, b]) => a + '=' + short(b)).join('; '));
  for (const d of ds) for (const t of d.tabs) t.kill(); return { wrong, log: w.log };
}
const kinds = (x) => new Set(x.wrong.map((s) => s[0]));
// Takes ops away, then makes the rest plain, as long as `bad` holds.
export async function shrink(c, bad) { let cur = c; for (let again = true; again;) { again = false; for (let i = cur.ops.length - 1; i >= 0; i--) { const t = { ...cur, ops: cur.ops.filter((_, k) => k !== i) }; if (await bad(t)) { cur = t; again = true; } } }
  for (let i = 0; i < cur.ops.length; i++) for (const wait of [9000, 2300, 300]) { if (cur.ops[i].wait === wait) break; const t = { ...cur, ops: cur.ops.map((o, k) => (k === i ? { ...o, wait } : o)) }; if (await bad(t)) { cur = t; break; } }
  for (const s of [{ skew: [0, 0] }, { answerLost: [false, false] }, { noUnload: [false, false] }, { saved: false }]) { const t = { ...cur, setup: { ...cur.setup, ...s } }; if (await bad(t)) cur = t; } return cur; }
const nameOf = (f) => path.relative(process.cwd(), f).split(path.sep).pop();
if (process.env.SHOW) {
  const rule = process.env.RULE || 'N';
  const bad = async (c) => (await play(PLAYERS[0], c)).wrong.some((x) => x[0] === rule);
  let c = gen(+process.env.SHOW); if (await bad(c)) c = await shrink(c, bad); else console.log('this visit does not show ' + rule);
  for (const f of PLAYERS) { const r = await play(f, c, true); console.log('--- ' + nameOf(f) + ': ' + (r.wrong.join('; ') || 'right')); console.log(r.log.filter((x) => !/setlists \{\}/.test(x)).slice(0, 60).join('\n')); }
  process.exit(0);
}
const seen = new Map(PLAYERS.map((f) => [f, {}]));
for (let seed = FIRST; seed < FIRST + SEEDS; seed++) { const g = gen(seed); for (const f of PLAYERS) for (const k of kinds(await play(f, g))) { const c = seen.get(f); (c[k] = c[k] || []).push(seed); } }
console.log(SEEDS + ' visits, seeds from ' + FIRST + (no.size ? ', without: ' + [...no].join(',') : '') + (process.env.ONE ? ', one device' : ''));
console.log('player'.padEnd(26) + [...'NSMDOEPBF'].map((k) => k.padStart(6)).join(''));
for (const [f, c] of seen) console.log(nameOf(f).padEnd(26) + [...'NSMDOEPBF'].map((k) => String((c[k] || []).length).padStart(6)).join(''));
const own = seen.get(PLAYERS[0]); const faults = [...'SMDOE'].filter((k) => own[k]);
faults.forEach((k) => console.log('  FAIL  ' + k + ' in ' + own[k].slice(0, 12).join(', ')));
console.log(faults.length ? '' : '\nAll checks passed.');
process.exit(faults.length ? 1 : 0);
