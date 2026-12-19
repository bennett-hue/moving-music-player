#!/usr/bin/env node
// Opens the live Songbooks page and the songbook pages in headless Chrome and measures text
// contrast with and without the "Faded text made readable" block in
// ghost/codeinjection-head.html.
//
// Run it after any change to that block, and after the theme ships:
//
//     node scripts/check_faded_text.mjs                     # the checks
//     node scripts/check_faded_text.mjs --shots /tmp/fade   # and before and after pictures
//
// The pages are the real movingmusic.works pages, fetched over the network. Where the live
// site header code does not hold the block yet, the script adds it at the end of <head>,
// which is where the header code sits. Where the live code already holds it, the script
// switches it off for the "before" reading. Nothing is written to Ghost.
//
// The site's analytics, Stripe and the member lookup are blocked, so every page is read as a
// visitor who is not signed in. The paid member is a stand-in: the Songbooks page marks a
// paid member with the class mm-paid on <body>, and the script adds that class.
//
// Contrast is worked out from the computed colours: the text colour, weakened by the opacity
// of the element and everything around it, over the ground behind it. 4.5:1 is the least
// that text under 24px needs (WCAG 2.1, 1.4.3).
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
const MARK = 'Faded text made readable';
const MIN = 4.5;
const SONGBOOKS = ['walking', 'rowing', 'gathering', 'field-forest', 'originals', 'dance-instrumentals'];
// Pages the block must leave exactly as they are.
const OTHERS = ['/', '/walk-along-talk-along/', '/tag/love/', '/albums/', '/chorus/', '/about/'];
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

// Runs in the page. Reads every piece of text the block can touch.
function readPage() {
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
      strength: Math.round(o * 100) / 100,
      px: parseFloat(getComputedStyle(el).fontSize)
    };
  };
  const out = { rows: [], cover: null, labels: [] };
  for (const row of document.querySelectorAll('.route')) {
    if (!shown(row)) continue;
    const name = row.querySelector('h3 > a:not(.mm-tier-link)');
    if (!name) continue;
    const songs = name.querySelector('.mm-count');
    const line = row.querySelector(':scope > p:not(.tier-hint)');
    const tier = /tier-(paid|free|open)/.exec(row.className);
    out.rows.push({
      name: name.childNodes[0] ? name.childNodes[0].textContent.trim() : name.textContent.trim(),
      tier: tier ? tier[1] : '',
      parts: {
        name: read(name),
        count: songs && shown(songs) ? read(songs) : null,
        line: line && shown(line) ? read(line) : null
      }
    });
  }
  for (const label of document.querySelectorAll('.route .mm-tier-link')) {
    const cs = getComputedStyle(label);
    out.labels.push({ display: cs.display, opacity: Number(cs.opacity) });
  }
  const cover = document.querySelector('.mm-cover');
  if (cover) {
    out.cover = { kind: cover.className, parts: {} };
    for (const [key, sel] of [['label', '.mm-label'], ['title', '.mm-title, h1'], ['line', '.mm-desc'], ['count', '.mm-count']]) {
      const el = cover.querySelector(sel);
      if (el && shown(el) && el.textContent.trim()) out.cover.parts[key] = read(el);
    }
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

function worst(rows) {
  let low = null;
  for (const r of rows) for (const [part, v] of Object.entries(r.parts)) {
    if (v && (!low || v.contrast < low.contrast)) low = { row: r.name, part, contrast: v.contrast };
  }
  return low;
}
function under(rows) {
  return rows.filter((r) => Object.values(r.parts).some((v) => v && v.contrast < MIN));
}

async function shoot(page, name, find) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  const clip = await page.evaluate(find);
  if (clip) await page.screenshot({ path: path.join(SHOTS, name + '.png'), clip, fullPage: true });
}
const LIST_CLIP = () => {
  const card = [...document.querySelectorAll('.route')].filter((r) => r.getBoundingClientRect().height > 0)[0];
  if (!card) return null;
  let box = card.parentElement;
  while (box && box.parentElement && box.getBoundingClientRect().height < 260) box = box.parentElement;
  const r = box.getBoundingClientRect();
  const w = document.documentElement.clientWidth;
  return { x: Math.max(0, Math.min(r.left - 16, w - 375)), y: Math.max(0, r.top + scrollY - 10), width: Math.min(w, Math.max(375, r.width + 32)), height: Math.min(r.height + 20, 420) };
};
const COVER_CLIP = () => {
  const c = document.querySelector('.mm-cover');
  if (!c) return null;
  const r = c.getBoundingClientRect();
  return { x: 0, y: Math.max(0, r.top + scrollY), width: document.documentElement.clientWidth, height: Math.min(r.height, 640) };
};

async function songbooksPage(browser, width, height) {
  console.log('\nThe Songbooks page, ' + width + ' px wide');
  const { context, page, live, set } = await open(browser, '/songbooks/', width, height);
  note(live ? 'the live header code holds the block' : 'the live header code does not hold the block yet; the script adds it');

  await set(false);
  const before = await page.evaluate(readPage);
  await shoot(page, 'songbooks-' + width + '-before', LIST_CLIP);
  await set(true);
  const after = await page.evaluate(readPage);
  await shoot(page, 'songbooks-' + width + '-after', LIST_CLIP);

  const dimmed = after.rows.filter((r) => r.tier === 'paid' || r.tier === 'free');
  const clear = after.rows.filter((r) => r.tier === 'open');
  const failedBefore = under(before.rows);
  if (failedBefore.length) {
    const low = worst(before.rows);
    note('without the block, ' + failedBefore.length + ' of ' + before.rows.length + ' rows read under ' + MIN + ':1 (lowest ' + low.contrast + ':1, the ' + low.part + ' of ' + low.row + ')');
  } else {
    note('without the block every row already reads ' + MIN + ':1 or more: the theme has the fix, so delete the block');
  }

  check(after.rows.length >= 10 && dimmed.length >= 1 && clear.length >= 1,
    'the page shows ' + after.rows.length + ' rows: ' + dimmed.length + ' dimmed, ' + clear.length + ' at full strength');
  const failedAfter = under(after.rows);
  const low = worst(after.rows);
  check(failedAfter.length === 0,
    'every name, song count and line reads ' + MIN + ':1 or more (lowest ' + low.contrast + ':1, the ' + low.part + ' of ' + low.row + ')'
    + (failedAfter.length ? '; under: ' + failedAfter.map((r) => r.name).join(', ') : ''));
  const dimLine = Math.max(...dimmed.map((r) => (r.parts.line || r.parts.name).contrast));
  const clearLine = Math.min(...clear.map((r) => (r.parts.line || r.parts.name).contrast));
  check(dimmed.every((r) => r.parts.name.strength < 1) && clearLine - dimLine >= 2,
    'the dim still shows: dimmed rows read ' + dimLine + ':1 at most, full-strength rows ' + clearLine + ':1 at least');
  check(clear.every((r) => Object.values(r.parts).every((v) => !v || v.strength === 1)),
    'rows a visitor can open in full stay at full strength');
  check(JSON.stringify(before.rows.filter((r) => r.tier === 'open')) === JSON.stringify(clear),
    'the block leaves the full-strength rows as they were');
  check(after.labels.length >= 1 && after.labels.every((l) => l.opacity === 0),
    'all ' + after.labels.length + ' labels are hidden when the page loads');

  // A label shows when its row is hovered or holds keyboard focus.
  const row = page.locator('.route.tier-paid:visible, .route.tier-free:visible').first();
  await row.scrollIntoViewIfNeeded();
  const labelOpacity = () => row.locator('.mm-tier-link').evaluate((el) => Number(getComputedStyle(el).opacity));
  if (width >= 700) {
    await row.hover();
    await page.waitForTimeout(400);
    check(await labelOpacity() === 1, 'the label shows when the pointer is over its row');
    await page.mouse.move(2, 2);
    await page.waitForTimeout(400);
  }
  await row.locator('h3 > a:not(.mm-tier-link)').focus();
  await page.waitForTimeout(400);
  check(await labelOpacity() === 1, 'the label shows when its row holds keyboard focus');
  await page.evaluate(() => document.activeElement && document.activeElement.blur());

  // Each selector in the block still finds something to style.
  const hits = await page.evaluate((sels) => sels.map((s) => document.querySelectorAll(s).length), SELECTORS);
  const here = SELECTORS.map((s, i) => [s, hits[i]]).filter(([s]) => s.includes('.route'));
  check(here.length >= 1 && here.every(([, n]) => n > 0),
    'each of the block\'s ' + here.length + ' row selectors matches the page (' + here.map(([, n]) => n).join(', ') + ' elements)');
  const strength = await row.locator('h3 > a:not(.mm-tier-link)').evaluate((el) => getComputedStyle(el).opacity);
  check(Number(strength) === 0.82, 'the block\'s value wins over the theme\'s: a dimmed name is at ' + strength);

  // A paid member: nothing dimmed, no labels.
  await page.evaluate(() => {
    document.body.classList.add('mm-paid');
    document.querySelectorAll('.mm-tier-link, .tier-hint').forEach((el) => { el.style.display = 'none'; });
  });
  await page.waitForTimeout(250);
  const paid = await page.evaluate(readPage);
  check(paid.rows.every((r) => Object.values(r.parts).every((v) => !v || v.strength === 1)) && paid.labels.every((l) => l.display === 'none'),
    'for a paid member no row is dimmed and no label shows');
  await context.close();
}

async function songbookPages(browser, width, height) {
  console.log('\nThe six songbook pages, ' + width + ' px wide');
  for (const slug of SONGBOOKS) {
    const { context, page, set } = await open(browser, '/tag/' + slug + '/', width, height);
    await set(false);
    const before = await page.evaluate(readPage);
    if (slug === 'walking') await shoot(page, 'walking-' + width + '-before', COVER_CLIP);
    await set(true);
    const after = await page.evaluate(readPage);
    if (slug === 'walking') await shoot(page, 'walking-' + width + '-after', COVER_CLIP);
    const b = before.cover && before.cover.parts.count;
    const a = after.cover && after.cover.parts.count;
    const parts = after.cover ? Object.entries(after.cover.parts) : [];
    check(!!a && a.contrast >= MIN && a.strength === 1 && parts.every(([, v]) => v.contrast >= MIN),
      slug + ': the song count reads ' + (a ? a.contrast : '?') + ':1 at full strength (' + (b ? b.contrast + ':1 at ' + Math.round(b.strength * 100) + '% without the block' : 'no count without the block')
      + '), and no cover text reads under ' + MIN + ':1');
    const hit = await page.evaluate((s) => document.querySelectorAll(s).length, SELECTORS.find((s) => s.includes('.mm-cover--book')));
    if (!hit) check(false, slug + ': the block\'s cover selector matches nothing on this page');
    await context.close();
  }
}

async function nothingElse(browser) {
  console.log('\nWhat the block changes, 1280 px wide');
  const want = { '/songbooks/': 'rows', '/tag/walking/': 'count' };
  for (const url of ['/songbooks/', '/tag/walking/', ...OTHERS]) {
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
    if (want[url]) {
      check(before.length === after.length && changed.length > 0 && stray.length === 0,
        url + ': the block changes ' + (want[url] === 'rows' ? changed.length + ' elements, all of them dimmed names and lines' : 'the cover\'s song count and nothing else'));
    } else {
      check(before.length === after.length && changed.length === 0, url + ': the block changes nothing');
    }
    await context.close();
  }
}

const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'], proxy: proxy ? { server: proxy } : undefined });
try {
  console.log('The block styles ' + SELECTORS.length + ' selectors.');
  await songbooksPage(browser, 375, 812);
  await songbooksPage(browser, 1280, 900);
  await songbookPages(browser, 375, 812);
  await songbookPages(browser, 1280, 900);
  await nothingElse(browser);
} finally {
  await browser.close();
}
console.log('\n' + count + ' checks. ' + (failures ? failures + ' failed.' : 'All passed.'));
process.exit(failures ? 1 : 0);
