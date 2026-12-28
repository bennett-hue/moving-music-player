#!/usr/bin/env node
// Opens a song list in headless Chrome and checks the two buttons on each row (player.js,
// v0.15.0): the play arrow plays the song at once, and the + only adds it.
//
//     node scripts/check_list_play.mjs
//
// The page is a bare stand-in for a list on movingmusic.works (the Index's own row markup),
// loading this repo's player.js. The songs are half a minute of silence. Nothing leaves this
// machine: every request the page makes is answered here.
//
// Needs Playwright (npm i -g playwright, or NODE_PATH pointing at it) and Chrome. Set CHROME
// to the browser's path if Playwright has none of its own.

import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SITE = 'https://movingmusic.works';
const SCRIPT = 'https://cdn.jsdelivr.net/gh/bennett-hue/moving-music-player@check/player.js';
const CHROME = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined);

// slug, title, who can open it, and whether its page holds a recording
const SONGS = [
  ['playable-alder', 'Alder Reel', 'public', true],
  ['playable-birch', 'Birch Waltz', 'public', true],
  ['playable-cedar', 'Cedar Jig', 'public', true],
  ['quiet-dogwood', 'Dogwood (no recording)', 'public', false],
  ['playable-elm', 'Elm Members Song', 'members', true],
  ['playable-fir', 'Fir Paid Song', 'paid', true],
];
const row = ([slug, title, vis]) => '<article class="feed mm-row post tag-library" data-t="' + title + '"><div class="feed-wrapper">'
  + '<h2 class="feed-title">' + title + '</h2><div class="feed-right"><div class="feed-visibility feed-visibility-' + vis + '"></div></div></div>'
  + '<a class="u-permalink" href="/' + slug + '/" aria-label="' + title + '"></a></article>';
const LIST_HTML = '<!doctype html><html><head><meta charset="utf-8"><title>Stand-in list</title>'
  + '<style>article.feed{position:relative}.u-permalink{position:absolute;top:0;right:0;bottom:0;left:0;z-index:50}</style></head>'
  + '<body class="mm-inner mm-taglist mm-index"><main><div class="post-feed mm-rows mm-idx">' + SONGS.map(row).join('') + '</div></main>'
  + '<script src="' + SCRIPT + '" defer></script></body></html>';

function silence() {
  const n = 8000 * 30;
  const b = Buffer.alloc(44 + n, 128);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVE', 8); b.write('fmt ', 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24);
  b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40);
  return b;
}
const SILENCE = silence();
const PLAYER = fs.readFileSync(path.join(ROOT, 'player.js'), 'utf8');

let failed = 0, passed = 0;
function check(name, ok, detail) {
  if (ok) { passed++; console.log('PASS  ' + name); } else { failed++; console.log('FAIL  ' + name + (detail !== undefined ? '\n      ' + JSON.stringify(detail) : '')); }
}

async function open(browser, { signedIn = false, viewport = { width: 1280, height: 900 } } = {}) {
  const context = await browser.newContext({ viewport });
  if (signedIn) await context.addInitScript(() => { const on = () => { if (document.body) document.body.classList.add('mm-signed-in'); }; document.addEventListener('DOMContentLoaded', on); on(); });
  const asked = [];
  await context.route('**/*', async (route) => {
    const url = route.request().url();
    const p = url.startsWith(SITE + '/') ? new URL(url).pathname : null;
    if (p === '/tag/library/') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: LIST_HTML });
    if (url === SCRIPT) return route.fulfill({ status: 200, contentType: 'application/javascript', body: PLAYER });
    if (p === '/media/silence.wav') return route.fulfill({ status: 200, contentType: 'audio/wav', body: SILENCE });
    const song = p && SONGS.find((s) => p === '/' + s[0] + '/');
    if (song) {
      asked.push(song[0]);
      return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<!doctype html><html><body><h1>' + song[1] + '</h1>' + (song[3] ? '<audio src="' + SITE + '/media/silence.wav"></audio>' : '<p>Words only.</p>') + '</body></html>' });
    }
    if (p && p.startsWith('/members/api/')) return route.fulfill({ status: 204, body: '' });
    if (url.startsWith('https://moving-music.ghost.io/ghost/api/content/')) return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: '{"posts":[]}' });
    if (p) return route.fulfill({ status: 404, contentType: 'text/html', body: 'not found' });
    return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' }, body: '' });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(SITE + '/tag/library/');
  await page.waitForSelector('.mmp-card-go');
  await page.waitForTimeout(600);
  return { context, page, errors, asked };
}

// What the rows and the player show.
const look = (page) => page.evaluate(() => {
  const rows = [...document.querySelectorAll('article.feed')].map((a) => {
    const t = a.querySelector('.feed-title'), go = a.querySelector('.mmp-card-go'), add = a.querySelector('.mmp-card-play');
    const slug = a.querySelector('.u-permalink').getAttribute('href').replace(/\//g, '');
    return {
      slug, goCount: a.querySelectorAll('.mmp-card-go').length, addCount: a.querySelectorAll('.mmp-card-play').length,
      goFirst: t.firstElementChild === go, go: go.dataset.icon, goLabel: go.getAttribute('aria-label'), locked: go.classList.contains('is-locked'),
      add: add.dataset.icon, addHidden: add.hidden || getComputedStyle(add).display === 'none', addLabel: add.getAttribute('aria-label'),
      on: a.classList.contains('mmp-is-on'), inList: window.MMP.inPlaylist(slug), playing: window.MMP.isPlaying(slug),
      goLeftOfText: go.getBoundingClientRect().right <= add.getBoundingClientRect().left || add.hidden,
    };
  });
  let queue = [];
  try { queue = (JSON.parse(localStorage.getItem('mmp-state-v1') || '{}').queue || []).map((t) => t.slug); } catch (e) {}
  // The player's own audio element is not in the page, so "playing" is asked of the player.
  return { rows, by: Object.fromEntries(rows.map((r) => [r.slug, r])), anyPlaying: rows.some((r) => r.playing), queue, path: location.pathname, toast: (document.querySelector('.mmp-toast') || {}).textContent || '' };
});
const go = (page, slug) => page.locator('article.feed:has(a[href="/' + slug + '/"]) .mmp-card-go').click();
const add = (page, slug) => page.locator('article.feed:has(a[href="/' + slug + '/"]) .mmp-card-play').click();
const settle = (page, ms = 1500) => page.waitForTimeout(ms);

// A request made as a page goes away can slip past Playwright's routes. This browser finds
// no host but this machine and uses no proxy, so such a request reaches no one.
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio', '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'] });
try {
  // ---------------- a visitor
  let d = await open(browser);
  let s = await look(d.page);
  check('each row has one play arrow and one +', s.rows.every((r) => r.goCount === 1 && r.addCount === 1), s.rows);
  check('the arrow comes first in the title, left of the +', s.rows.every((r) => r.goFirst && r.goLeftOfText), s.rows);
  check('an open song shows a play arrow and a +', ['playable-alder', 'playable-birch', 'playable-cedar', 'quiet-dogwood'].every((k) => s.by[k].go === 'play' && s.by[k].add === 'plus' && !s.by[k].addHidden), s.by);
  check('a song the visitor cannot open shows one lock, and no +', ['playable-elm', 'playable-fir'].every((k) => s.by[k].go === 'lock' && s.by[k].locked && s.by[k].addHidden), s.by);
  check('the buttons are named for their song', s.by['playable-alder'].goLabel === 'Play: Alder Reel' && s.by['playable-alder'].addLabel === 'Add to playlist: Alder Reel', s.by['playable-alder']);
  check('nothing is in the playlist yet', s.queue.length === 0 && s.rows.every((r) => !r.inList), s.queue);

  await go(d.page, 'playable-alder'); await settle(d.page, 2500);
  s = await look(d.page);
  check('the arrow plays its song at once', s.by['playable-alder'].playing, s.by['playable-alder']);
  check('the playing row shows pause, and its + shows a check', s.by['playable-alder'].go === 'pause' && s.by['playable-alder'].on && s.by['playable-alder'].add === 'check', s.by['playable-alder']);
  check('the song is in the playlist, alone', JSON.stringify(s.queue) === '["playable-alder"]', s.queue);

  await add(d.page, 'playable-birch'); await settle(d.page);
  s = await look(d.page);
  check('the + adds a song without playing it', s.by['playable-birch'].inList && !s.by['playable-birch'].playing && s.by['playable-birch'].go === 'play' && s.by['playable-birch'].add === 'check', s.by['playable-birch']);
  check('the first song goes on playing', s.by['playable-alder'].playing && JSON.stringify(s.queue) === '["playable-alder","playable-birch"]', { queue: s.queue, alder: s.by['playable-alder'] });

  await go(d.page, 'playable-birch'); await settle(d.page, 2500);
  s = await look(d.page);
  check('the arrow of a song already in the playlist plays it, and the order stays', s.by['playable-birch'].playing && !s.by['playable-alder'].playing && s.by['playable-alder'].go === 'play' && JSON.stringify(s.queue) === '["playable-alder","playable-birch"]', { queue: s.queue, birch: s.by['playable-birch'], alder: s.by['playable-alder'] });

  await go(d.page, 'playable-birch'); await settle(d.page);
  s = await look(d.page);
  check('the arrow of the playing song pauses it, and the song stays in the playlist', !s.anyPlaying && s.by['playable-birch'].go === 'play' && !s.by['playable-birch'].on && s.by['playable-birch'].inList, { anyPlaying: s.anyPlaying, birch: s.by['playable-birch'] });

  await go(d.page, 'playable-cedar'); await settle(d.page, 2500);
  s = await look(d.page);
  check('a new song cuts in after the current one and plays; the rest stays', s.by['playable-cedar'].playing && JSON.stringify(s.queue) === '["playable-alder","playable-birch","playable-cedar"]', s.queue);

  await add(d.page, 'playable-alder'); await settle(d.page);
  s = await look(d.page);
  check('the check takes a song off the playlist, and the playing song goes on', !s.by['playable-alder'].inList && s.by['playable-alder'].add === 'plus' && s.by['playable-cedar'].playing && JSON.stringify(s.queue) === '["playable-birch","playable-cedar"]', s.queue);

  await go(d.page, 'quiet-dogwood'); await settle(d.page, 2000);
  s = await look(d.page);
  check('a song with no recording says so and changes nothing', /No recording yet/.test(s.toast) && !s.by['quiet-dogwood'].inList && s.by['playable-cedar'].playing, { toast: s.toast, queue: s.queue });

  const before = JSON.stringify(s.queue);
  await go(d.page, 'playable-fir'); await settle(d.page);
  s = await look(d.page);
  check('a locked song does not play and is not added', JSON.stringify(s.queue) === before && !s.by['playable-fir'].inList && !d.asked.includes('playable-fir'), { queue: s.queue, asked: d.asked });
  check('no click left the list page', s.path === '/tag/library/', s.path);
  check('no script error on the visitor page', d.errors.length === 0, d.errors);
  await d.context.close();

  // ---------------- a signed-in member
  d = await open(browser, { signedIn: true });
  s = await look(d.page);
  check('signed in: every row shows a play arrow and a +, no lock', s.rows.every((r) => r.go === 'play' && !r.locked && r.add === 'plus' && !r.addHidden), s.rows);
  await go(d.page, 'playable-elm'); await settle(d.page, 2500);
  s = await look(d.page);
  check('signed in: a members song plays from its arrow', s.by['playable-elm'].playing && s.by['playable-elm'].go === 'pause', s.by['playable-elm']);
  check('no script error on the member page', d.errors.length === 0, d.errors);
  await d.context.close();

  // ---------------- a phone
  d = await open(browser, { viewport: { width: 390, height: 780 } });
  const sizes = await d.page.evaluate(() => [...document.querySelectorAll('.mmp-card-go, .mmp-card-play')].filter((b) => !b.hidden).map((b) => { const r = b.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }));
  check('on a phone both buttons are at least 34 by 34', sizes.length > 0 && sizes.every(([w, h]) => w >= 34 && h >= 34), sizes);
  await d.context.close();
} finally {
  await browser.close();
}
console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
