#!/usr/bin/env node
// Checks the Albums page as a shelf (theme/page-albums.hbs, partials/mm-album-card.hbs,
// assets/js/mm/album-shelf.js) on a local Ghost that runs the theme from this repo.
//
//     node scripts/check_albums_page.mjs                       # the checks
//     node scripts/check_albums_page.mjs --shots /tmp/albums   # and pictures
//     node scripts/check_albums_page.mjs --with-code ghost     # the same, with the site's code injection in the page
//
// Before it: start the local Ghost and run scripts/local_ghost_setup.mjs. The steps are in
// docs/theme.md, "Test a theme change on a local Ghost". Every call to the live site, its
// worker or Stripe is stopped before it leaves this computer.
//
// Needs Playwright (npm i -g playwright, or NODE_PATH pointing at it) and Chrome.

import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = 'http://127.0.0.1:2368';
const argAfter = (flag) => { const at = process.argv.indexOf(flag); return at > -1 ? process.argv[at + 1] : null; };
const SHOTS = argAfter('--shots'), CODE_DIR = argAfter('--with-code');
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const code = (part) => (CODE_DIR ? fs.readFileSync(path.join(CODE_DIR, `codeinjection-${part}.html`), 'utf8') : '');
const HEAD = code('head'), FOOT = code('foot');
const COUNTS = [10, 10, 10, 14];
const FIFTH = '<a class="mm-album" href="/tag/album-new/" data-album="album-new"><span class="mm-album-cover"></span><span class="mm-album-text"><span class="mm-album-name">A New Album</span><span class="mm-album-count">1 song</span></span></a><template class="mm-album-songs"><ul><li><a href="/t-public/">One</a></li></ul></template>';

let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) pass++; else fail++; console.log((cond ? '  ok    ' : '  FAIL  ') + name + (cond ? '' : '\n          ' + JSON.stringify(extra))); };

const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const browser = await chromium.launch({
  executablePath: process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined),
  args: ['--no-sandbox'], proxy: proxy ? { server: proxy, bypass: '127.0.0.1,localhost' } : undefined,
});

async function open(width, height, { edit = (h) => h, js = true } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, javaScriptEnabled: js });
  await ctx.route('**/*', (r) => (/workers\.dev|ghost\.io|movingmusic\.works|stripe\.com|\/members\/api\/(events|feedback)/.test(r.request().url()) ? r.abort() : r.continue()));
  await ctx.route((u) => u.origin === BASE, async (r) => {
    if (r.request().resourceType() !== 'document') return r.fallback();
    const res = await r.fetch();
    const html = edit(await res.text()).replace('</head>', () => HEAD + '</head>').replace(/<\/body>(?![\s\S]*<\/body>)/, () => FOOT + '</body>');
    await r.fulfill({ response: res, body: html });
  });
  const page = await ctx.newPage(), errors = [];
  // The widest the page gets at any moment, the records' first peek included.
  await page.addInitScript(() => { window.mmWidest = 0; setInterval(() => { if (document.body) window.mmWidest = Math.max(window.mmWidest, document.documentElement.scrollWidth - innerWidth); }, 50); });
  page.on('pageerror', (e) => { if (!(CODE_DIR && /Failed to fetch/.test(String(e)))) errors.push(String(e).slice(0, 160)); });
  await page.goto(BASE + '/albums/', { waitUntil: 'load' });
  await page.waitForTimeout(js ? 2600 : 300);
  return { page, errors, ctx };
}

const look = (page) => page.evaluate(() => {
  const all = (s) => [...document.querySelectorAll(s)], box = (e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; };
  const seen = (e) => e.checkVisibility({ visibilityProperty: true });
  const cx = document.documentElement.clientWidth, stage = document.querySelector('.mm-shelf');
  if (!stage) return { shelf: 0 };
  const on = document.querySelector('.mm-lp-notes.is-on'), sleeves = all('.mm-sleeve').map(box), lips = all('.mm-plank').filter((p) => p.style.opacity === '1').map((p) => box(p.querySelector('.mm-lip')));
  const after = stage.closest('section').getBoundingClientRect().bottom;
  return {
    shelf: all('.mm-shelf').length, cards: all('a.mm-album').filter(seen).length, sleeves, lips, sideways: document.documentElement.scrollWidth > cx,
    inside: sleeves.every((s) => s.l >= 0 && s.r <= cx + 1), level: all('.mm-lp-in').every((e) => { const m = new DOMMatrix(getComputedStyle(e).transform); return Math.abs(m.m12) < 1e-6 && Math.abs(m.m21) < 0.001; }),
    onShelf: sleeves.map((s) => lips.some((l) => s.b > l.t && s.b < l.b)), discs: all('.mm-rec').map((e) => e.tagName), covers: all('.mm-sleeve img').map((i) => i.naturalWidth),
    tags: all('.mm-lp-tag').filter((t) => t.style.opacity === '1').map(box), openCount: all('.mm-lp.is-open').length, expanded: all('.mm-sleeve').map((b) => b.getAttribute('aria-expanded')),
    songs: on ? on.querySelectorAll('li a').length : 0, notes: on ? box(on) : null, heads: on ? { h: box(on.querySelector('h2')), b: box(document.querySelector('.mm-shelf-back')) } : null, end: after,
    tap: on ? Math.min(...[...on.querySelectorAll('li a')].map((a) => a.offsetHeight)) : 0,
    reach: on ? [...on.querySelectorAll('a')].every((a) => { a.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = a.getClientRects()[0]; return document.elementFromPoint(r.x + 4, r.y + r.height / 2)?.closest('a') === a; }) : null,
    hidden: all('.mm-lp-notes:not(.is-on) a').filter(seen).length, focus: document.activeElement.getAttribute('aria-label') || document.activeElement.textContent.trim().slice(0, 30),
  };
});
const apart = (a, b) => a.r <= b.l + 1 || b.r <= a.l + 1 || a.b <= b.t + 1 || b.b <= a.t + 1;

for (const [name, w, h] of [['small phone', 320, 640], ['phone', 390, 844], ['tablet', 820, 1180], ['computer', 1280, 900], ['wide', 1600, 1000]]) {
  console.log(`\n${name}, ${w}px`);
  const { page, errors, ctx } = await open(w, h);
  let d = await look(page);
  ok('four sleeves stand level on the shelf, each behind the lip, inside the screen, and the plain list is gone', d.shelf === 1 && d.cards === 0 && d.sleeves.length === 4 && d.level && d.inside && d.onShelf.every(Boolean) && d.lips.length === (w < 760 ? 2 : 1) && !d.sideways, d);
  ok('the page never gets wider than the screen while the records peek out', (await page.evaluate(() => window.mmWidest)) <= 0, await page.evaluate(() => window.mmWidest));
  ok('every cover is the large one', d.covers.length === 4 && d.covers.every((x) => x >= 700), d.covers);
  ok('a vinyl record in Mountain Mover, a CD in the other three', d.discs.join() === 'svg,DIV,DIV,DIV', d.discs);
  ok('no name runs into another name or a sleeve', d.tags.every((t, i) => d.tags.every((u, k) => i === k || apart(t, u)) && d.sleeves.every((s) => apart(t, s))), d);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `shelf-${w}.png`), fullPage: true });
  for (let i = 0; i < 4; i++) {
    await page.evaluate(() => scrollTo(0, 0));
    await page.locator('.mm-sleeve').nth(i).click();
    await page.mouse.move(1, 1); await page.waitForTimeout(1900);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `open-${w}-${i}.png`), fullPage: true });
    d = await look(page);
    ok(`album ${i + 1} opens: ${COUNTS[i]} songs, every link can be tapped, nothing covers the title, the other three wait on the small shelf under the notes`,
      d.openCount === 1 && d.expanded[i] === 'true' && d.songs === COUNTS[i] && d.reach && d.hidden === 0 && apart(d.heads.h, d.heads.b) && d.onShelf.filter(Boolean).length === 3 && d.lips.length === 1 && d.sleeves.every((s, k) => k === i || s.t >= d.notes.b) && d.end >= Math.max(...d.lips.map((l) => l.b)) && !d.sideways && (w > 760 || d.tap >= 40), d);
    if (i % 2) await page.keyboard.press('Escape'); else await page.locator('.mm-shelf-back').click();
    await page.waitForTimeout(900);
    d = await look(page);
    ok(`and goes back (${i % 2 ? 'Escape' : 'the link'}), with the keyboard on its sleeve`, d.openCount === 0 && d.focus.endsWith(`, ${COUNTS[i]} songs`) && d.onShelf.every(Boolean), [d.openCount, d.focus, d.onShelf]);
  }
  // From an open album straight to one on the small shelf, then the window changes size.
  await page.locator('.mm-sleeve').nth(0).click(); await page.waitForTimeout(1200);
  await page.locator('.mm-sleeve').nth(2).click(); await page.waitForTimeout(1500);
  await page.setViewportSize({ width: w === 820 ? 600 : w + 40, height: h }); await page.waitForTimeout(1200);
  d = await look(page);
  ok('one album to the next, then a new window size: still in place', d.openCount === 1 && d.expanded[2] === 'true' && d.reach && !d.sideways, d);
  ok('no script errors', errors.length === 0, errors);
  await ctx.close();
}

console.log('\nA fifth album with no image');
for (const w of [390, 1280]) {
  const { page, errors, ctx } = await open(w, 900, { edit: (h) => h.replace('<div class="mm-albums">', '<div class="mm-albums">' + FIFTH) });
  let d = await look(page);
  ok(`${w}px: five sleeves on ${w < 760 ? 3 : 2} shelves`, d.sleeves.length === 5 && d.onShelf.every(Boolean) && d.lips.length === (w < 760 ? 3 : 2) && !d.sideways && d.tags.every((t) => d.sleeves.every((s) => apart(t, s))), d);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `five-${w}.png`), fullPage: true });
  await page.locator('.mm-sleeve').first().click(); await page.waitForTimeout(1500);
  d = await look(page);
  ok(`${w}px: it opens, and the other four fit below`, d.songs === 1 && d.inside && !d.sideways && !errors.length, [d, errors]);
  await ctx.close();
}

console.log('\nWithout the script');
{
  const { page, ctx } = await open(1280, 900, { js: false });
  const n = await page.locator('a.mm-album:visible').count(), t = await page.locator('.mm-album-songs').count();
  ok('without the script: the four cards, as before', n === 4 && t === 4 && /mountain mover/i.test(await page.locator('.mm-albums').innerText()) && !(await page.locator('.mm-albums').innerText()).includes('album song'), [n, t]);
  await ctx.close();
}

await browser.close();
console.log(`\n${pass} passed, ${fail} failed.`);
process.exit(fail ? 1 : 0);
