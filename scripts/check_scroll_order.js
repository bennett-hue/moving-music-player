#!/usr/bin/env node
// Check the order of the Scroll on the built page (tv.html).
//
//   python3 scripts/build_tv.py
//   node scripts/check_scroll_order.js              # the finds built into tv.html
//   node scripts/check_scroll_order.js finds.json   # another list, such as a saved copy of /tv-finds.json
//   node scripts/check_scroll_order.js --verbose    # one line for every list
//
// It lifts the page's own ordering code out of tv.html and runs it for every channel,
// with and without "At work only", in both orders, over 30 days of the Mix. Nothing
// opens in a browser. It checks the rules Bennett set on Nov 26, 2026
// (docs/movingmusic-tv.md, "The order"):
//
//   1. Every list holds the same videos as before it was ordered.
//   2. No tradition plays twice in a row. Where one tradition is more than half of a
//      list, its clubs take turns: never the same club or town twice in a row.
//   3. The Mix opens on the newest pick.
//   4. The Mix spreads each tradition evenly: in a list of 100 videos or more, the gaps
//      of a tradition with 5 or more videos stay within 25% to 250% of its even gap.
//      The last 10 places are left out: they take whatever is left.
//   5. The Mix is the same all day and different the next day: over a quarter of the places change.
//   6. In the default list, the same country follows itself in under 1% of places, and
//      the same kind of work and the same continent in under 3% each.
//   7. Journey starts where the route starts, and its first lap plays one video from
//      each tradition, in route order. A list where one tradition holds many of the
//      videos is skipped: there the tradition has to come around again early.
//
// Needs Node 14 or later. No packages.
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const args = process.argv.slice(2);
const verbose = args.includes('--verbose');
const findsFile = args.find(a => !a.startsWith('--'));
const DAYS = 30;
const START = "  // ---------- data: Atlas videos plus Bennett's finds ----------";
const END = '  // ---------- state ----------';

const html = fs.readFileSync(path.join(ROOT, 'tv.html'), 'utf8');
const blob = html.match(/<script[^>]*id="tv-data"[^>]*>([\s\S]*?)<\/script>/);
if (!blob || html.indexOf(START) < 0 || html.indexOf(END) < html.indexOf(START)) {
  console.error('tv.html: the data or the ordering code was not found. The section comments in tv/template.html may have changed.');
  process.exit(1);
}
const TV = JSON.parse(blob[1]);
const code = html.slice(html.indexOf(START), html.indexOf(END));
const page = new Function('TV', 'PLAT',
  'var ITEMS = [], STOPS = [], ORDER = { journey: [] }, pendingData = null; function updateFine() {}\n' + code +
  '\nreturn { assemble: assemble, commit: commit, mixOrder: mixOrder, journeyOrder: journeyOrder, townOf: townOf,' +
  ' items: function () { return ITEMS; }, stops: function () { return STOPS; }, order: function () { return ORDER; } };'
)(TV, { yt: 'YouTube', ig: 'Instagram', fb: 'Facebook', tt: 'TikTok', file: 'Video' });

if (findsFile) {
  const other = JSON.parse(fs.readFileSync(findsFile, 'utf8'));
  page.commit(page.assemble(other.finds, other.hide));
}
const ITEMS = page.items(), STOPS = page.stops(), ROUTE = page.order().journey;

let passed = 0;
const failed = [];
function ok(cond, what, detail) {
  if (cond) { passed++; return; }
  failed.push(what);
  console.log('  FAIL ' + what + (detail === undefined ? '' : ' :: ' + String(detail).slice(0, 240)));
}
const usesOf = it => it.u2 || STOPS[it.s].u || [];
const inChannel = (it, ch) => ch === 'all' || (ch === 'finds' ? !!it.f : usesOf(it).indexOf(ch) >= 0);
const dayOf = k => new Date(Date.UTC(2026, 10, 26 + k)).toISOString().slice(0, 10);
const share = (n, of) => (of ? (100 * n / of).toFixed(1) : '0.0') + '%';
const name = (i) => ITEMS[i].id + ' (' + ITEMS[i].gr + ')';

// Rules 1 and 2, for one ordered list.
function checkList(label, pool, list) {
  ok(list.length === pool.length && new Set(list).size === pool.length && list.every(i => pool.indexOf(i) >= 0),
    label + ': the same videos, each once', list.length + ' of ' + pool.length);
  const count = {};
  pool.forEach(i => { count[ITEMS[i].gr] = (count[ITEMS[i].gr] || 0) + 1; });
  const tally = { repeat: 0, club: 0, town: 0, country: 0, continent: 0, work: 0 };
  let first = '';
  for (let p = 1; p < list.length; p++) {
    const a = ITEMS[list[p - 1]], b = ITEMS[list[p]];
    if (a.co && a.co === b.co) tally.country++;
    if (a.ct && a.ct === b.ct) tally.continent++;
    if (usesOf(a).some(u => usesOf(b).indexOf(u) >= 0)) tally.work++;
    if (a.gr !== b.gr) continue;
    if (count[a.gr] <= Math.ceil(pool.length / 2)) { tally.repeat++; first = first || 'place ' + p + ': ' + name(list[p - 1]) + ' then ' + name(list[p]); continue; }
    if (a.by === b.by) { tally.club++; first = first || 'place ' + p + ': the club ' + a.by + ' twice'; }
    if (page.townOf(a) && page.townOf(a) === page.townOf(b)) { tally.town++; first = first || 'place ' + p + ': the town ' + page.townOf(a) + ' twice'; }
  }
  ok(tally.repeat === 0, label + ': no tradition twice in a row', first);
  ok(tally.club === 0 && tally.town === 0, label + ': where one tradition is over half, never the same club or town twice in a row', first);
  return tally;
}

const channels = ['all', 'finds'].concat(TV.uses.map(u => u[0]));
let lists = 0;
console.log('The Scroll: ' + ITEMS.length + ' videos' + (findsFile ? ', finds from ' + findsFile : ''));

for (const ch of channels) {
  for (const work of [false, true]) {
    const pool = ROUTE.filter(i => inChannel(ITEMS[i], ch) && (!work || ITEMS[i].sh === 'at-work'));
    if (!pool.length) continue;
    const label = ch + (work ? ', at work only' : '');
    const count = {};
    pool.forEach(i => { count[ITEMS[i].gr] = (count[ITEMS[i].gr] || 0) + 1; });
    const over = Object.keys(count).some(g => count[g] > Math.ceil(pool.length / 2));

    // The Mix, day by day.
    const sum = { country: 0, continent: 0, work: 0, pairs: 0 };
    let lowGap = Infinity, highGap = 0, before = null, changed = Infinity, newest = -1;
    pool.forEach(i => { if (ITEMS[i].f && (newest < 0 || (ITEMS[i].a || '') > (ITEMS[newest].a || ''))) newest = i; });
    for (let k = 0; k < DAYS; k++) {
      const list = page.mixOrder(pool, dayOf(k));
      lists++;
      const tally = checkList('Mix, ' + label + ', ' + dayOf(k), pool, list);
      sum.country += tally.country; sum.continent += tally.continent; sum.work += tally.work; sum.pairs += Math.max(0, list.length - 1);
      if (newest >= 0) ok(list[0] === newest, 'Mix, ' + label + ', ' + dayOf(k) + ': opens on the newest pick', name(list[0]));
      const at = {};
      list.forEach((i, p) => { (at[ITEMS[i].gr] = at[ITEMS[i].gr] || []).push(p); });
      if (pool.length >= 100) {
        for (const g of Object.keys(at)) {
          if (at[g].length < 5 || count[g] > Math.ceil(pool.length / 2)) continue;
          const even = list.length / at[g].length;
          for (let j = 1; j < at[g].length; j++) {
            if (at[g][j] >= list.length - 10) break;
            const r = (at[g][j] - at[g][j - 1]) / even;
            lowGap = Math.min(lowGap, r); highGap = Math.max(highGap, r);
          }
        }
      }
      if (k === 0) ok(String(page.mixOrder(pool, dayOf(k))) === String(list), 'Mix, ' + label + ': the same day gives the same order');
      if (before && pool.length >= 20) changed = Math.min(changed, list.filter((v, p) => v !== before[p]).length / list.length);
      before = list;
    }
    if (lowGap !== Infinity) ok(lowGap >= 0.25 && highGap <= 2.5, 'Mix, ' + label + ': each tradition is spread evenly', 'gaps from ' + lowGap.toFixed(2) + ' to ' + highGap.toFixed(2) + ' of the even gap');
    if (changed !== Infinity) ok(changed > 0.25, 'Mix, ' + label + ': a new day gives a new order', share(changed, 1) + ' of places changed');
    if (ch === 'all' && !work) {
      ok(sum.country / sum.pairs < 0.01, 'Mix, the default list: the same country rarely follows itself', share(sum.country, sum.pairs));
      ok(sum.continent / sum.pairs < 0.03, 'Mix, the default list: the same continent rarely follows itself', share(sum.continent, sum.pairs));
      ok(sum.work / sum.pairs < 0.03, 'Mix, the default list: the same kind of work rarely follows itself', share(sum.work, sum.pairs));
    }

    // Journey.
    const trip = page.journeyOrder(pool);
    lists++;
    checkList('Journey, ' + label, pool, trip);
    ok(trip[0] === pool[0], 'Journey, ' + label + ': starts where the route starts', name(trip[0]));
    // A tradition with many of the videos left has to start its second lap early, so skip those lists.
    const stops = [];
    pool.forEach(i => { if (stops.indexOf(ITEMS[i].gr) < 0) stops.push(ITEMS[i].gr); });
    const most = Math.max.apply(null, Object.keys(count).map(g => count[g]));
    if (most - 1 <= Math.floor((pool.length - stops.length) / 2)) {
      const lap = trip.slice(0, stops.length).map(i => ITEMS[i].gr);
      ok(String(lap) === String(stops), 'Journey, ' + label + ': the first lap plays one video from each tradition, in route order');
    }
    if (verbose) {
      console.log('  ' + label.padEnd(38) + String(pool.length).padStart(4) + ' videos' + (over ? ', one tradition over half' : '') +
        ' | Mix: same country next ' + share(sum.country, sum.pairs) + ', same work ' + share(sum.work, sum.pairs) + ', same continent ' + share(sum.continent, sum.pairs) +
        (lowGap !== Infinity ? ', gaps ' + lowGap.toFixed(2) + ' to ' + highGap.toFixed(2) + ' of even' : ''));
    }
  }
}

console.log(lists + ' lists ordered. ' + passed + ' checks passed, ' + failed.length + ' failed');
process.exit(failed.length ? 1 : 0);
