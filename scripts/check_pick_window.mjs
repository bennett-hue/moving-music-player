#!/usr/bin/env node
// Opens the window where a free member picks a songbook, drawn by this repo's picker.js, and
// checks that a reader can reach all of it at phone and computer size.
//
//     node scripts/local_ghost_setup.mjs                        # the test site, once
//     node scripts/check_pick_window.mjs                        # the checks
//     node scripts/check_pick_window.mjs --shots /tmp/pick      # and pictures
//
// Why it exists: with eight songbooks the window was taller than a phone's screen, and its top
// was cut off with no way to scroll to it (Dec 23, 2026).
//
// The page is the local test Ghost with the site's code injection (ghost/) put in. The live site
// loads picker.js from a pinned commit; here that request gets the copy in this folder. The
// questions the picker asks Ghost and the worker are answered here. Nothing leaves this computer,
// and no pick is saved.

import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2), at = args.indexOf('--shots'), SHOTS = at > -1 ? args[at + 1] : '';
const BASE = 'http://localhost:2368';
const STATE = path.join(process.env.GHOST_LOCAL_DIR || path.join(os.homedir(), 'ghost-local'), 'test-site.json');
if (!fs.existsSync(STATE)) { console.error(`No ${STATE}. Run scripts/local_ghost_setup.mjs first.`); process.exit(2); }
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const picker = read('picker.js'), head = read('ghost/codeinjection-head.html'), foot = read('ghost/codeinjection-foot.html');
const list = (code) => code.slice(code.indexOf('PICKABLE = ['), code.indexOf('];', code.indexOf('PICKABLE = [')));
const BOOKS = [...list(picker).matchAll(/slug: '([^']+)',\s+name: '([^']+)'/g)].map((m) => [m[1], m[2]]);

let pass = 0, fail = 0;
function ok(name, cond, extra) { if (cond) pass++; else fail++; console.log((cond ? '  ok    ' : '  FAIL  ') + name + (cond ? '' : '\n          ' + JSON.stringify(extra))); }

const inWorker = [...list(read('worker/worker.js')).matchAll(/'([^']+)'/g)].map((m) => m[1]);
ok(`the window and the worker know the same ${BOOKS.length} songbooks`, BOOKS.length > 0 && BOOKS.map((b) => b[0]).sort().join() === inWorker.sort().join(), [BOOKS, inWorker]);

const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const browser = await chromium.launch({
  executablePath: process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined),
  args: ['--no-sandbox'],
  proxy: proxy ? { server: proxy, bypass: '127.0.0.1,localhost' } : undefined,
});
const first = await browser.newContext(), door = await first.newPage();
await door.goto(JSON.parse(fs.readFileSync(STATE, 'utf8')).members.free.url, { waitUntil: 'load' });
if ((await first.request.get(BASE + '/members/api/member/')).status() !== 200) { console.error("The free member's sign-in link has run out. Run scripts/local_ghost_setup.mjs again for a new one."); process.exit(2); }
const storageState = await first.storageState(); await first.close();
const json = (body) => ({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(body) });

// 664 is what an iPhone shows between Safari's two bars.
for (const [what, width, height] of [['a small phone', 320, 568], ['a phone', 390, 664], ['a computer with a low window', 1280, 560], ['a computer', 1280, 800]]) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: SHOTS ? 2 : 1, storageState });
  await ctx.route('**/*', (r) => (/workers\.dev|ghost\.io|movingmusic\.works|stripe\.com|\/members\/api\/(events|feedback)/.test(r.request().url()) ? r.abort() : r.continue()));
  await ctx.route(/workers\.dev\/pick\?/, (r) => r.fulfill(json({ pick: null })));
  await ctx.route(/ghost\.io\/ghost\/api\/content\/tags/, (r) => r.fulfill(json({ tags: BOOKS.map(([slug], i) => ({ slug, count: { posts: 17 + i * 4 } })) })));
  await ctx.route(/jsdelivr.*\/picker\.js/, (r) => r.fulfill({ status: 200, contentType: 'application/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: picker }));
  await ctx.route((u) => u.origin === BASE, async (r) => {
    if (r.request().resourceType() !== 'document') return r.fallback();
    const res = await r.fetch(), html = (await res.text()).replace('</head>', () => head + '\n</head>'), end = html.lastIndexOf('</body>');
    await r.fulfill({ response: res, body: html.slice(0, end) + foot + '\n' + html.slice(end) });
  });
  const page = await ctx.newPage();
  await page.goto(BASE + '/', { waitUntil: 'load' });
  await page.waitForSelector('.mm-picker-card', { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(900);
  const look = () => page.evaluate(() => {
    const card = document.querySelector('.mm-picker-card'); if (!card) return null;
    const box = (e) => { const r = e.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)]; }, opts = [...card.querySelectorAll('.mm-picker-opt')], err = card.querySelector('.mm-picker-err');
    return { names: opts.map((o) => o.querySelector('.mm-picker-opt-name').textContent), low: Math.min(...opts.map((o) => o.offsetHeight)), wide: opts.every((o) => o.scrollWidth <= o.clientWidth + 1),
      top: box(card)[0], title: box(card.querySelector('h2')), last: box(opts[opts.length - 1]), button: box(card.querySelector('.mm-picker-confirm')), err: [err.textContent, ...box(err)], sideways: card.parentElement.scrollWidth > card.parentElement.clientWidth };
  });
  let d = await look();
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `pick-${width}x${height}.png`) });
  ok(`${what}: the window opens with every songbook, each at least 44px tall, no name cut off`, !!d && d.names.join() === BOOKS.map((b) => b[1]).join() && d.low >= 44 && d.wide && !d.sideways, d);
  if (!d) { await ctx.close(); continue; }
  ok(`${what}: it starts at its top${width < 600 ? ', and the button is in view' : ''}`, d.top >= 0 && d.title[0] >= 0 && (width >= 600 || d.button[1] <= height), d);
  await page.locator('.mm-picker-opt').last().click(); await page.locator('.mm-picker-confirm').click(); await page.waitForTimeout(700); // the save is stopped above, so it fails
  await page.evaluate(() => { document.querySelector('.mm-picker-card').parentElement.scrollTop = 99999; });
  d = await look();
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `pick-${width}x${height}-end.png`) });
  ok(`${what}: the last songbook can be picked, clear of the button, and a save that fails says so in view`, d.last[1] <= d.button[0] && d.button[1] <= height && d.err[0] === 'Could not save. Please try again.' && d.err[1] >= d.last[1] && d.err[2] <= height, d);
  await ctx.close();
}
await browser.close();
console.log(`${pass + fail} checks. ${fail ? fail + ' failed.' : 'All passed.'}`);
process.exit(fail ? 1 : 0);
