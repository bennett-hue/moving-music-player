#!/usr/bin/env node
// Opens the six songbook pages in headless Chrome and measures the contrast of the cover's
// text with and without the "Song counts at full strength" block in
// ghost/codeinjection-head.html.
//
// Run it after any change to that block, and after the theme ships:
//
//     node scripts/check_song_count.mjs                      # the checks
//     node scripts/check_song_count.mjs --shots /tmp/count   # and before and after pictures
//
// The pages are the real movingmusic.works pages, fetched over the network. Where the live
// site header code does not hold the block yet, the script adds it at the end of <head>,
// which is where the header code sits. Where the live code already holds it, the script
// switches it off for the "before" reading. Nothing is written to Ghost.
//
// The site's analytics, Stripe and the member lookup are blocked, so every page is read as a
// visitor who is not signed in.
//
// Contrast is worked out from the computed colours: the text colour, weakened by the opacity
// of the element and everything around it, over the ground behind it. 4.5:1 is the least
// that text under 24px needs (WCAG 2.1, 1.4.3).
//
// The block must not touch the Songbooks page. Its rows are dimmed to 55% on purpose: the
// dim carries the access signal (Bennett, Oct 17 and Dec 20, 2026).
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
const MARK = 'Song counts at full strength';
const MIN = 4.5;
const SONGBOOKS = ['walking', 'rowing', 'gathering', 'field-forest', 'originals', 'dance-instrumentals'];
// Pages the block must leave exactly as they are.
const OTHERS = ['/songbooks/', '/', '/walk-along-talk-along/', '/tag/love/', '/albums/', '/chorus/', '/about/'];
const args = process.argv.slice(2);
const SHOTS = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : '';
const CHROME = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined);

let failures = 0;
let count = 0;
function check(ok, what) {
  count++;
  if (!ok) failures++;
  console.log((ok ? '  ok    ' : '  FAIL  ') + what);
}
function note(what) { console.log('  note  ' + what); }

// The block's CSS, read from the repo copy of the site header code.
function blockCss() {
  const head = fs.readFileSync(path.join(ROOT, 'ghost/codeinjection-head.html'), 'utf8');
  const at = head.indexOf('<!-- ' + MARK);
  if (at < 0) throw new Error('No "' + MARK + '" block in ghost/codeinjection-head.html');
  const m = /<style>([\s\S]*?)<\/style>/.exec(head.slice(head.indexOf('-->', at)));
  if (!m) throw new Error('The "' + MARK + '" block has no <style>');
  return m[1].trim();
}
const CSS = blockCss();
const SELECTORS = CSS.split('}').map((r) => r.split('{')[0].trim()).filter(Boolean)
  .flatMap((s) => s.split(',').map((x) => x.replace(/\s+/g, ' ').trim()));

// Runs in the page. Reads each piece of text on the page's cover.
function readCover() {
  const rgba = (s) => {
    const m = /rgba?\(([^)]+)\)/.exec(s || '');
    if (!m) return [0, 0, 0, 0];
    const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number);
    return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
  };
  const lum = (c) => {
    const f = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  };
  const over = (top, under) => {
    const a = top[3];
    return [top[0] * a + under[0] * (1 - a), top[1] * a + under[1] * (1 - a), top[2] * a + under[2] * (1 - a), 1];
  };
  const ground = (el) => {
    const chain = [];
    for (let e = el; e; e = e.parentElement) chain.push(e);
    let c = [255, 255, 255, 1];
    for (const e of chain.reverse()) {
      const b = rgba(getComputedStyle(e).backgroundColor);
      if (b[3] > 0) c = over(b, c);
    }
    return c;
  };
  const shown = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    for (let e = el; e; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    }
    return true;
  };
  const read = (el) => {
    let o = 1;
    for (let e = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
    const bg = ground(el);
    const c = rgba(getComputedStyle(el).color);
    const fg = over([c[0], c[1], c[2], c[3] * o], bg);
    const x = lum(fg), y = lum(bg);
    return {
      contrast: Math.round(((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)) * 100) / 100,
      strength: Math.round(o * 100) / 100
    };
  };
  const cover = document.querySelector('.mm-cover');
  if (!cover) return null;
  const out = { kind: cover.className, parts: {} };
  for (const [key, sel] of [['label', '.mm-label'], ['title', '.mm-title, h1'], ['line', '.mm-desc'], ['count', '.mm-count']]) {
    const el = cover.querySelector(sel);
    if (el && shown(el) && el.textContent.trim()) out.parts[key] = read(el);
  }
  return out;
}

// Runs in the page. The opacity of every element, to see what the block changes.
function everyOpacity() {
  return [...document.querySelectorAll('*')].map((e) => getComputedStyle(e).opacity);
}

async function open(browser, url, width, height) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: SHOTS ? 2 : 1, ignoreHTTPSErrors: true });
  await context.route('**/*', (route) => (
    /ghost-stats|member-attribution|\/\.ghost\/analytics\/|js\.stripe\.com|\/members\/api\//.test(route.request().url())
      ? route.abort() : route.continue()
  ));
  const page = await context.newPage();
  await page.goto(SITE + url, { waitUntil: 'load', timeout: 60000 });
  await page.waitForTimeout(2000);
  await page.evaluate(() => document.fonts.ready);
  // Is the block already in the live header code?
  const live = await page.evaluate((css) => [...document.querySelectorAll('style')].some((s) => s.textContent.trim() === css), CSS);
  // Put the block in place once, then switch it on and off, so the page holds the same
  // elements for both readings.
  const set = async (on) => {
    await page.evaluate(({ css, on }) => {
      let mine = [...document.querySelectorAll('style')].filter((s) => s.textContent.trim() === css);
      if (!mine.length) {
        const s = document.createElement('style');
        s.textContent = css;
        document.head.appendChild(s);
        mine = [s];
      }
      for (const s of mine) s.media = on ? 'all' : 'not all';
    }, { css: CSS, on });
    await page.waitForTimeout(250);
  };
  return { context, page, live, set };
}

async function shoot(page, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  const clip = await page.evaluate(() => {
    const c = document.querySelector('.mm-cover');
    if (!c) return null;
    const r = c.getBoundingClientRect();
    return { x: 0, y: Math.max(0, r.top + scrollY), width: document.documentElement.clientWidth, height: Math.min(r.height, 640) };
  });
  if (clip) await page.screenshot({ path: path.join(SHOTS, name + '.png'), clip, fullPage: true });
}

async function songbookPages(browser, width, height) {
  console.log('\nThe six songbook pages, ' + width + ' px wide');
  let passedBefore = 0;
  let live = false;
  for (const slug of SONGBOOKS) {
    const opened = await open(browser, '/tag/' + slug + '/', width, height);
    const { context, page, set } = opened;
    live = opened.live;
    await set(false);
    const before = await page.evaluate(readCover);
    if (slug === 'walking') await shoot(page, 'walking-' + width + '-before');
    await set(true);
    const after = await page.evaluate(readCover);
    if (slug === 'walking') await shoot(page, 'walking-' + width + '-after');
    const b = before && before.parts.count;
    const a = after && after.parts.count;
    if (b && b.contrast >= MIN) passedBefore++;
    const parts = after ? Object.values(after.parts) : [];
    check(!!a && a.contrast >= MIN && a.strength === 1 && parts.every((v) => v.contrast >= MIN),
      slug + ': the song count reads ' + (a ? a.contrast : '?') + ':1 at full strength ('
      + (b ? b.contrast + ':1 at ' + Math.round(b.strength * 100) + '% without the block' : 'no count without the block')
      + '), and no cover text reads under ' + MIN + ':1');
    const hits = await page.evaluate((sels) => sels.map((s) => document.querySelectorAll(s).length), SELECTORS);
    check(hits.every((n) => n === 1), slug + ': the block\'s selector matches the song count and nothing else on the page');
    await context.close();
  }
  note(live ? 'the live header code holds the block' : 'the live header code does not hold the block yet; the script added it');
  if (passedBefore === SONGBOOKS.length) note('without the block every count already reads ' + MIN + ':1 or more: the theme has the fix, so delete the block');
  else note('without the block ' + (SONGBOOKS.length - passedBefore) + ' of the ' + SONGBOOKS.length + ' counts read under ' + MIN + ':1');
}

async function nothingElse(browser) {
  console.log('\nWhat the block changes, 1280 px wide');
  for (const url of ['/tag/walking/', ...OTHERS]) {
    const { context, page, set } = await open(browser, url, 1280, 900);
    await set(false);
    const before = await page.evaluate(everyOpacity);
    await set(true);
    const after = await page.evaluate(everyOpacity);
    const changed = [];
    for (let i = 0; i < before.length; i++) if (before[i] !== after[i]) changed.push(i);
    const expected = await page.evaluate((sels) => {
      const all = [...document.querySelectorAll('*')];
      const set = new Set();
      for (const s of sels) for (const el of document.querySelectorAll(s)) set.add(all.indexOf(el));
      return [...set];
    }, SELECTORS);
    const stray = changed.filter((i) => !expected.includes(i));
    if (url === '/tag/walking/') {
      check(before.length === after.length && changed.length === 1 && stray.length === 0,
        url + ': the block changes the cover\'s song count and nothing else');
    } else {
      check(before.length === after.length && changed.length === 0,
        url + ': the block changes nothing' + (url === '/songbooks/' ? ' (the 55% dim on its rows stays)' : ''));
    }
    await context.close();
  }
}

const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'], proxy: proxy ? { server: proxy } : undefined });
try {
  await songbookPages(browser, 375, 812);
  await songbookPages(browser, 1280, 900);
  await nothingElse(browser);
} finally {
  await browser.close();
}
console.log('\n' + count + ' checks. ' + (failures ? failures + ' failed.' : 'All passed.'));
process.exit(failures ? 1 : 0);
