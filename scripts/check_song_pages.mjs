// Checks paging through a songbook on song pages: the bent corner, the previous and next song, and that no songbook is
// named. Run it like check_front_page.mjs, against a local Ghost set up by local_ghost_setup.mjs:
//     node scripts/check_song_pages.mjs [--with-code ghost] [--shots <folder>]
// Every request that is not to the local Ghost is blocked.
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
const require = createRequire(process.env.NODE_PATH ? process.env.NODE_PATH.split(':')[0] + '/' : import.meta.url);
const { chromium } = require('playwright');
const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const BASE = 'http://localhost:2368', shots = arg('--shots'), code = arg('--with-code');
const foot = code ? fs.readFileSync(path.join(code, 'codeinjection-foot.html'), 'utf8') : '', head = code ? fs.readFileSync(path.join(code, 'codeinjection-head.html'), 'utf8') : '';
let bad = 0, good = 0; const ok = (t, c, d) => { c ? good++ : bad++; console.log((c ? '  ok    ' : '  FAIL  ') + t + (c ? '' : '\n        ' + d)); };
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
for (const [size, width, height] of [['small phone', 320, 640], ['phone', 390, 844], ['tablet', 820, 1100], ['computer', 1280, 900]]) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, hasTouch: width < 900 }), page = await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await ctx.route('**/*', async (r) => {
    const u = new URL(r.request().url()); if (!/^(localhost|127\.0\.0\.1)$/.test(u.hostname)) return r.abort();
    if (!code || r.request().resourceType() !== 'document') return r.continue();
    const res = await r.fetch({ maxRedirects: 0 }); let body = await res.text();
    body = body.replace('</head>', () => head + '</head>').replace(/<\/body>/, () => foot + '</body>'); return r.fulfill({ response: res, body });
  });
  const go = async (u) => { await page.goto(BASE + u, { waitUntil: 'load' }); await page.waitForTimeout(400); };
  const at = () => new URL(page.url()).pathname;
  const see = () => page.evaluate(() => {
    const q = (s) => document.querySelector(s), box = (e) => { const b = e.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom, w: b.width }; };
    const c = q('.mm-turn'), n = q('.mm-next'), p = q('.mm-prev');
    return { corner: c && c.checkVisibility() ? box(c) : null, card: box(q('.mm-song-main')), hit: c ? parseFloat(getComputedStyle(c, '::after').width) : 0, next: n && n.checkVisibility() ? n.pathname : null, prev: p && p.checkVisibility() ? p.pathname : null, slips: [...document.querySelectorAll('.mm-slip')].filter((x) => x.checkVisibility()).map((x) => ({ to: x.pathname, h: Math.round(box(q('.mm-song-main')).t - box(x).t), ...box(x) })), title: c && c.title, words: n && n.innerText,
      label: [...document.querySelectorAll('.mm-pagehead .mm-kicker')].map((x) => x.textContent), date: !!q('.mm-crumb time'), wide: document.documentElement.scrollWidth - innerWidth };
  });
  const list = async (slug) => { await go(`/tag/${slug}/`); await page.waitForTimeout(500); return page.$$eval('article.feed a.u-permalink', (a) => a.map((x) => x.pathname)); };
  console.log('\n' + size);
  const walking = await list('walking');
  await page.locator(`article.feed a.u-permalink[href*="${walking[0]}"]`).click(); await page.waitForLoadState('load'); await page.waitForTimeout(2300);
  let s = await see();
  ok(`${size}: a song opened from a songbook has the bent corner in the card's top right`, s.corner && Math.abs(s.corner.r - s.card.r) < 1 && Math.abs(s.corner.t - s.card.t) < 1 && s.hit >= 44, JSON.stringify(s));
  ok(`${size}: no songbook name and no date`, !s.label.length && !s.date, JSON.stringify(s));
  ok(`${size}: two slips over the page's top edge, for the songs either side, clear of each other and of the corner`, s.slips.length === 2 && s.slips[0].to === s.prev && s.slips[1].to === s.next && s.slips.every((x) => x.h >= 38 && x.h < 60) && s.slips[0].l >= s.card.l && s.slips[0].r < s.slips[1].l && s.slips[1].r <= s.corner.l + 2, JSON.stringify(s));
  ok(`${size}: nothing sticks out sideways`, s.wide <= 0, JSON.stringify(s));
  if (shots) await page.screenshot({ path: path.join(shots, `song-${width}.png`), fullPage: true });
  const seen = []; for (let i = 0; i < walking.length; i++) { seen.push(at()); await page.locator('.mm-turn').click(); await page.waitForURL((u) => u.pathname !== seen[i]); await page.waitForLoadState('load'); await page.waitForTimeout(150); }
  ok(`${size}: the corner goes through the songbook in its list's order`, seen.join() === walking.join(), seen + ' | ' + walking);
  ok(`${size}: after the last song comes the first`, at() === walking[0], at());
  await page.locator('.mm-turns .mm-next').click(); await page.waitForURL('**' + walking[1]); await page.locator('.mm-turns .mm-prev').click(); await page.waitForURL('**' + walking[0]);
  await page.locator('.mm-slip--next').click({ position: { x: 30, y: 16 } }); await page.waitForURL('**' + walking[1]); await page.locator('.mm-slip--prev').click({ position: { x: 30, y: 16 } }); await page.waitForURL('**' + walking[0]);
  ok(`${size}: the words at the end and the slips go forward and back`, true);
  // A song in two or three songbooks follows the one the reader came from
  for (const slug of ['originals', 'walking']) { const l = await list(slug), i = l.indexOf('/t-two/'); await page.locator('article.feed a.u-permalink[href*="/t-two/"]').click(); await page.waitForURL('**/t-two/'); await page.waitForTimeout(300); s = await see(); ok(`${size}: a song in two songbooks, opened from ${slug}, goes on in ${slug}`, s.next === l[(i + 1) % l.length] && s.prev === l[(i + l.length - 1) % l.length], JSON.stringify(s) + l); }
  const album = await list('album-mountain-mover');
  await page.locator('article.feed a.u-permalink').first().click(); await page.waitForURL('**' + album[0]); await page.waitForTimeout(300); s = await see();
  ok(`${size}: an album pages the same way`, s.next === album[1], JSON.stringify(s));
  if (code) ok(`${size}: the album label stays`, s.label.length === 1 && /album/.test(s.label[0]), JSON.stringify(s));
  // The front page's open book
  await go('/'); await page.evaluate(() => localStorage.setItem('mm_from_book', 'walking'));
  await page.evaluate(() => { const a = document.querySelector('.fan-book a.all[href*="/tag/rowing/"]').closest('.fan-leaf').querySelector('li a'); a.addEventListener('click', (e) => e.preventDefault()); a.click(); });
  ok(`${size}: a song opened from a book on the front page remembers that book`, await page.evaluate(() => localStorage.getItem('mm_from_book')) === 'rowing', '');
  // Straight to a song
  await page.evaluate(() => localStorage.clear()); await go('/t-two/'); s = await see();
  ok(`${size}: a shared link pages through the song's first songbook`, s.next === walking[(walking.indexOf('/t-two/') + 1) % walking.length], JSON.stringify(s));
  await go('/t-none/'); s = await see(); ok(`${size}: a song in no songbook has no corner`, !s.corner && !s.next && !s.slips.length, JSON.stringify(s));
  ok(`${size}: no script errors`, !errors.filter((e) => !/fetch|NetworkError/i.test(e)).length, errors.join(' | '));
  await ctx.close();
}
await browser.close(); console.log(`\n${good} passed, ${bad} failed.`); process.exit(bad ? 1 : 0);
