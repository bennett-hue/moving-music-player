#!/usr/bin/env node
// One person with a phone and a laptop, one of them in hand at a time, at random. A turn:
// open the site there or come back to the open page, tap one to four times, put it away or
// close it. The first tap can come before the page has heard from the Worker. The same seed
// gives the same person to any player, so two players can be compared.
//
//     node scripts/check_two_devices_random.mjs                      seeds 1 to 40
//     FIRST=100 SEEDS=70 PLAYER_JS=/tmp/old.js node scripts/check_two_devices_random.mjs
//     SHOW=1 FIRST=157 SEEDS=1 node scripts/check_two_devices_random.mjs     one, step by step
//     BAD=0.2 ...                                                    a request fails in a fifth of the turns
//
// The books are kept here, from what the person taps and what the screen shows at that
// moment, and never from what the player says about itself. At the end every device opens a
// new page, and then:
//   P  a song put in last is not in the playlist (left out: it went into the setlist that the
//      page showed, and that setlist has it)        N  nor in any saved setlist: gone for good
//   S  a song put in while the heading showed a setlist is not in that setlist
//   F  a setlist holds a song that was never put in while it was shown
//   B  a song taken out last is back    D  a page showed a song twice    O  the devices differ
// P, N, S, D, O and page errors fail the check. F and B are printed: a tap before the page
// knows which setlist is open, or a page that plays on, can cause them, as before v0.18.0.
//
// Needs what check_setlists_sync.mjs needs. Page clocks run eight times faster (SPEED), and
// the 40 sequences take about five minutes.
process.env.SPEED = process.env.SPEED || '8'; // The lab reads it as it loads.
const L = await import('./player_lab.mjs');
const { simSleep, device, tab, go, look, listAt, setsAt, member, short, hide, show } = L;
const FIRST = +(process.env.FIRST || 1), SEEDS = +(process.env.SEEDS || 40), PAR = +(process.env.PAR || 3);
const TURNS = +(process.env.TURNS || 7), BAD = +(process.env.BAD || 0), SHOW = !!process.env.SHOW;
const rng = (seed) => { let a = seed * 2654435761 >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const POOL = L.SONGS.slice(0, 12);

// Reads the screen and taps, in one go, so that nothing comes between.
const act = (p, what, r, arg) => p.evaluate(([what, r, arg]) => {
  const list = [...document.querySelectorAll('.mmp-queue-item')].map((n) => n.getAttribute('data-id'));
  const head = (document.querySelector('.mmp-queue-label') || { textContent: '' }).textContent.trim();
  const mine = Object.values(JSON.parse(localStorage.getItem('mm-named-setlists-v1') || '{}'));
  const o = { list, head, did: null };
  const q = (s) => document.querySelector(s);
  const item = (n) => { q('.mmp-setlist-load').click(); return [...document.querySelectorAll('.mmp-setlist-item')].find((x) => x.querySelector('.mmp-setlist-name').textContent.trim() === n); };
  if (what === 'add' || what === 'play') { if (!list.includes(arg)) { q((what === 'add' ? '.mmp-card-play' : '.mmp-card-go') + '[data-slug="' + arg + '"]').click(); o.did = arg; } }
  if (what === 'remove' && list.length) { o.did = list[Math.floor(r * list.length)]; window.MMP.toggleSong({ slug: o.did, title: o.did }); }
  if (what === 'clear' && list.length) { q('.mmp-queue-clear').click(); o.did = true; }
  if (what === 'reorder' && list.length > 1 && window.__sort) { const k = 1 + Math.floor(r * (list.length - 1)); window.__order = list.slice(k).concat(list.slice(0, k)); window.__sort.opts.onEnd(); o.did = true; }
  if (what === 'save' && list.length) { q('.mmp-setlist-save').click(); o.did = arg; }
  if (what === 'open' && mine.length) { mine.sort((a, b) => (a.name < b.name ? -1 : 1)); const s = mine[Math.floor(r * mine.length)]; const el = item(s.name); if (el) { el.click(); o.did = s.name; o.now = [...document.querySelectorAll('.mmp-queue-item')].map((n) => n.getAttribute('data-id')); } }
  if (what === 'delete' && mine.length > 1) { mine.sort((a, b) => (a.name < b.name ? -1 : 1)); const s = mine[Math.floor(r * mine.length)]; const el = item(s.name); if (el) { el.querySelector('.mmp-setlist-del').click(); o.did = s.name; } q('.mmp-setlist-load').click(); }
  return o;
}, [what, r, arg]);

async function sequence(seed) {
  const R = rng(seed); const who = member(); let n = 0; const trace = [];
  const add = new Map(), out = new Map(), sets = new Map(); const wrong = [];
  const ds = []; for (let i = 0; i < 2; i++) { const d = await device(who, { skew: 0 }); d.name = ['laptop', 'phone'][i]; d.lat = [15, 60][i]; d.cur = null; ds.push(d); }
  const t0 = Date.now(); const say = (d, t) => trace.push(((Date.now() - t0) * L.SPEED / 1000).toFixed(1).padStart(6) + ' ' + d.name.padEnd(6) + ' ' + t);
  const pick = (r, w) => { let x = r * w.reduce((a, b) => a + b[1], 0); for (const [k, v] of w) { if ((x -= v) < 0) return k; } return w[0][0]; };
  let now = 0;
  try {
    for (let turn = 0; turn < TURNS; turn++) {
      const [r1, r2, r3, r4, r5, r6] = [R(), R(), R(), R(), R(), R()];
      if (turn && r1 < 0.65) now = 1 - now;
      const d = ds[now];
      d.lat = Math.round([15, 60][now] * (r5 < 0.15 ? 12 : 1 + 2 * r5)); d.net = {};
      if (r6 < BAD) { const k = ['GET playlist', 'PUT playlist', 'GET setlists', 'PUT setlists'][Math.floor(R() * 4)]; d.net[k] = { drop: R() < 0.5 ? 'before' : 'after' }; } else R(), R();
      const away = [4000, 20000, 61000, 600000][Math.floor(r2 * 4)];
      const early = r4 < 0.45;
      if (!d.cur || r3 < 0.35) { if (d.cur) await go(d.cur, '/p' + turn, false); else d.cur = await tab(d, '/p' + turn, { wait: false }); say(d, 'opens a page, ' + d.lat + ' ms' + (Object.keys(d.net).length ? ' ' + JSON.stringify(d.net) : '')); }
      else { await show(d.cur, away); say(d, 'comes back after ' + away / 1000 + ' s, ' + d.lat + ' ms' + (Object.keys(d.net).length ? ' ' + JSON.stringify(d.net) : '')); }
      if (!early) await simSleep(3000 + 4 * d.lat + 3000 * r5); else await simSleep(700 * r5);
      const ops = 1 + Math.floor(R() * 4);
      for (let i = 0; i < ops; i++) {
        const [q1, q2, q3] = [R(), R(), R()];
        const what = pick(q1, [['add', 60], ['play', 15], ['remove', 8], ['reorder', 3], ['open', 6], ['save', 5], ['clear', 3]]);
        const song = POOL[Math.floor(q2 * POOL.length)]; const label = 'L' + turn + '.' + i;
        if (what === 'save') d.answer = label;
        const o = await act(d.cur, what, q2, what === 'save' ? label : song); const S = sets.get(o.head);
        if (o.did) say(d, what + ' ' + (o.did === true ? '' : o.did) + '   (saw [' + short(o.list) + '] "' + o.head + '")' + (o.now ? ' now [' + short(o.now) + ']' : ''));
        if (new Set(o.list).size !== o.list.length) wrong.push('D ' + short(o.list));
        if (o.did && (what === 'add' || what === 'play')) { add.set(song, ++n); if (S) S.in.set(song, n); }
        if (o.did && what === 'remove') { out.set(o.did, ++n); if (S) S.out.set(o.did, n); }
        if (o.did && what === 'clear') o.list.forEach((s) => out.set(s, ++n));
        if (o.did && what === 'save') sets.set(o.did, { in: new Map(o.list.map((s) => [s, ++n])), out: new Map(), dead: false });
        if (o.did && what === 'open') { o.list.forEach((s) => out.set(s, ++n)); o.now.forEach((s) => add.set(s, ++n)); }
        await simSleep(200 + 5000 * q3 * q3);
      }
      const end = R(); const wait = [300, 1500, 2600, 5000][Math.floor(R() * 4)];
      await simSleep(wait);
      if (end < 0.3) { say(d, 'closes the tab ' + wait + ' ms after'); await go2(d.cur); await d.cur.close(); if (d.page === d.cur) d.page = null; d.cur = null; }
      else { say(d, 'is put away ' + wait + ' ms after'); await hide(d.cur); }
      await simSleep(1200);
    }
    trace.push('--- all is good again');
    for (const d of ds) { d.net = {}; d.lat = 5; }
    await simSleep(9000);
    for (const d of ds) { if (!d.cur) d.cur = await tab(d, '/p98', { wait: false }); else await show(d.cur, 61000); await simSleep(8000); }
    for (const d of ds) { await go(d.cur, '/p99', false); await simSleep(8000); }
    for (const d of ds) { await hide(d.cur); await show(d.cur, 61000); await simSleep(6500); }
    const seen = []; for (const d of ds) seen.push((await look(d.cur)).list);
    const at = listAt(who) || []; const S = setsAt(who); const anywhere = new Set(at.concat(...Object.values(S)));
    const want = [...add].filter(([s, k]) => k > (out.get(s) || 0)).map(([s]) => s);
    const inItsSetlist = (s) => [...sets].some(([name, x]) => (x.in.get(s) || 0) === add.get(s) && (S[name] || []).includes(s));
    const P = want.filter((s) => !seen.every((l) => l.includes(s)) && !inItsSetlist(s)); if (P.length) wrong.push('P ' + short(P));
    const N = want.filter((s) => !anywhere.has(s)); if (N.length) wrong.push('N ' + short(N));
    const B = at.filter((s) => (out.get(s) || 0) > (add.get(s) || 0)); if (B.length) wrong.push('B ' + short(B));
    if (seen.some((l) => String(l) !== String(at))) wrong.push('O ' + seen.map(short).join(' / ') + ' / Worker ' + short(at));
    for (const [name, s] of sets) { const has = S[name]; if (!has) { wrong.push('S ' + name + ' is not there'); continue; }
      const miss = [...s.in].filter(([x, k]) => k > (s.out.get(x) || 0) && !has.includes(x)).map(([x]) => x); if (miss.length) wrong.push('S ' + name + ' lacks ' + short(miss));
      const odd = has.filter((x) => !s.in.has(x)); if (odd.length) wrong.push('F ' + name + ' holds ' + short(odd)); }
    trace.push('end: list [' + short(at) + '] sets ' + JSON.stringify(Object.fromEntries(Object.entries(S).map(([a, b]) => [a, short(b)]))));
  } catch (e) { wrong.push('X ' + e.message.split('\n')[0].slice(0, 120)); }
  for (const d of ds) { if (d.errors.length) wrong.push('E ' + d.errors[0].slice(0, 100)); await d.ctx.close().catch(() => {}); }
  return { seed, wrong, trace };
}
const go2 = async (p) => { await p.goto('about:blank').catch(() => {}); await L.sleep(60); };

const done = []; let next = FIRST;
console.log('player: ' + L.PLAYER_FILE + '   seeds ' + FIRST + ' to ' + (FIRST + SEEDS - 1));
await Promise.all(Array.from({ length: PAR }, async () => {
  while (next < FIRST + SEEDS) {
    const r = await sequence(next++); done.push(r);
    if (SHOW) console.log(r.trace.join('\n'));
    if (r.wrong.length) console.log('seed ' + r.seed + '  ' + r.wrong.join('; '));
  }
}));
const count = (k) => done.filter((r) => r.wrong.some((x) => x[0] === k)).length;
console.log('\n' + done.length + ' sequences. ' + ['P', 'N', 'S', 'F', 'B', 'D', 'O', 'E', 'X'].map((k) => k + ' ' + count(k)).join(', '));
await L.done();
process.exitCode = ['P', 'N', 'S', 'D', 'O', 'E', 'X'].some((k) => count(k)) ? 1 : 0;
