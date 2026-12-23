#!/usr/bin/env node
// Makes the picture that a texted or pasted link to the site shows: every songbook, fanned out as on the front page,
// 1200 by 630, on the site's paper color.
//
//     node scripts/link_picture.mjs /tmp/link-picture.jpg
//
// Run it again when there is a new songbook or a new cover. Start the local Ghost and run scripts/local_ghost_setup.mjs
// first (docs/theme.md, "Test a theme change on a local Ghost"): the books are photographed off its front page. How the
// picture gets into Ghost is in docs/theme.md too, under "The picture a link shows". Nothing here touches
// movingmusic.works.
//
// Needs Playwright (npm i -g playwright, or NODE_PATH pointing at it), Chrome (set CHROME if it is not in the usual
// place) and ImageMagick's convert.

import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const out = process.argv[2];
if (!out) { console.error('Say where the picture goes: node scripts/link_picture.mjs /tmp/link-picture.jpg'); process.exit(1); }

const AIR = 30, SHADOW = 12; // kept around the books when they are photographed, and the extra below them
const WIDE = 992, TALL = 566, FOOT = 601; // the room the books get on the picture, and the line they stand on

const browser = await chromium.launch({ executablePath: process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined), args: ['--no-sandbox'] });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'link-picture-'));
try {
  // 1. The open fan, alone, on nothing.
  const site = await browser.newContext({ viewport: { width: 1512, height: 1000 }, deviceScaleFactor: 3 });
  await site.route(/ghost\.io|movingmusic\.works|workers\.dev|stripe/, (r) => r.abort());
  const page = await site.newPage();
  await page.goto('http://localhost:2368/', { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(900);
  await page.locator('[data-pile=books]').click();
  await page.mouse.move(2, 990);
  await page.waitForTimeout(2200); // the books have to come to rest
  await page.evaluate(() => scrollTo(0, 0));
  await page.addStyleTag({ content: 'html,body,main,section,.wrap,.piles{background:transparent!important}body *{visibility:hidden!important}.fan,.fan *{visibility:visible!important}' });
  await page.waitForTimeout(300);
  const box = await page.evaluate(() => { const r = [...document.querySelectorAll('.fan-cover')].map((e) => e.getBoundingClientRect()); return { n: r.length, x: Math.min(...r.map((k) => k.left)), y: Math.min(...r.map((k) => k.top)), right: Math.max(...r.map((k) => k.right)), foot: Math.max(...r.map((k) => k.bottom)) }; });
  const w = box.right - box.x, h = box.foot - box.y;
  const books = (await page.screenshot({ omitBackground: true, clip: { x: box.x - AIR, y: Math.max(0, box.y - AIR), width: w + 2 * AIR, height: h + 2 * AIR + SHADOW } })).toString('base64');

  // 2. The picture, twice the size, then halved, so that the small titles stay sharp.
  const scale = Math.round(Math.min(WIDE / w, TALL / h) * 1000) / 1000, width = (w + 2 * AIR) * scale;
  const card = await (await browser.newContext({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 2 })).newPage();
  await card.setContent(`<body style="margin:0;width:1200px;height:630px;overflow:hidden;position:relative;background:#f3ede1"><img src="data:image/png;base64,${books}" style="position:absolute;width:${width}px;left:${600 - width / 2}px;top:${FOOT - (h + AIR) * scale}px">`);
  await card.waitForTimeout(400);
  await card.screenshot({ path: path.join(tmp, 'twice.png') });
  execFileSync('convert', [path.join(tmp, 'twice.png'), '-resize', '1200x630', '-quality', '88', '-sampling-factor', '4:4:4', out]);
  console.log(`${out}: ${box.n} songbooks, ${fs.statSync(out).size.toLocaleString('en-US')} bytes`);
} finally {
  await browser.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
