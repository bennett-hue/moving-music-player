#!/usr/bin/env node
// Checks the site header and the front page on a local Ghost that runs the theme from this repo:
// theme/partials/mm-header.hbs, theme/partials/navigation.hbs, theme/home.hbs and their styles
// (assets/css/mm/chrome.css, assets/css/mm/home.css).
//
//     node scripts/check_front_page.mjs                       # the checks
//     node scripts/check_front_page.mjs --shots /tmp/front    # and pictures
//     node scripts/check_front_page.mjs --with-code ghost     # the same, with the site's code injection in every page
//
// Before it: start the local Ghost and run scripts/local_ghost_setup.mjs. The steps are in
// docs/theme.md, "Test a theme change on a local Ghost". Nothing here touches movingmusic.works.
//
// It opens the front page as a visitor, as a free member and as a paid member, on a phone
// (390px), a tablet (820px) and a computer (1280px), and checks:
//   - the header: the site name, no links under it, no menu words (the eight things to click are
//     the menu), the account buttons for that reader, and nothing left of the sign-up sticker
//   - the magnifying glass: left of the account buttons at every width, for every reader; a tap opens
//     Ghost's own search, which finds a song and a songbook
//   - the Songbooks list: closed at first; a tap or Enter opens it; it holds Contents and
//     Index; Escape, a tap elsewhere and the keyboard moving on close it
//   - the songbooks: the homepage order, one size, two fans one above the other (two across on a phone), each a
//     link to its songbook with its picture and its song count; the last word of every title on one line
//     near the foot of its cover, here and on the Songbooks page
//   - the free account line and its email box: there for a visitor, gone for a member
//   - six links, each a picture with its name under it, or on it: the Chorus, the Teachers' Kit, Art, the Atlas, the garlic and About; no
//     featured song
//   - the membership: four prices, cheapest first; the button opens the sign-up for a visitor
//     and the paid plans for a free member; a paid member does not see it
//   - the look: no text under 12.5px (11.6px for the menu on a 320px phone), 4.5:1 contrast
//     for the new words, menu words and buttons tall enough to tap, every picture loaded, no
//     sideways scroll from 320px to 1600px
// Then it walks through the eight things to click: all closed (three stand large, with the
// other five in a small row below them), the books, a book, the albums, an album. What is open comes first and the other seven lie below it,
// in an arc, or on a phone four above three.
// With the code injection it also tries the song buttons in an open book: the play arrows, the + and Play all.
// Then it reads the header on a song, on the Songbooks page, on Index, on About and on the
// garlic page, the press clippings beside the story on About, and the newspaper page of a story
// in the press (the tag Media).
//
// --with-code <folder> puts <folder>/codeinjection-head.html and codeinjection-foot.html into
// every page where Ghost puts them (the end of <head>, the end of <body>), to show that the
// code still saved in Ghost Admin leaves the new header and front page alone. Use the repo's
// ghost/ folder, or a folder holding a fresh copy of the live values. That code loads
// picker.js and player.js, which talk to the live site and its worker. Here those calls are
// stopped before they leave this computer, and the one question the picker asks the worker
// (which songbook did this free member pick?) is answered here with "walking", so the
// "Your free songbook" mark can be checked on the new cards.
//
// Needs Playwright (npm i -g playwright, or NODE_PATH pointing at it) and Chrome. Set CHROME
// to the browser's path if Playwright has none of its own.

import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const BASE = 'http://127.0.0.1:2368';
const SITE = 'http://localhost:2368'; // the address the local Ghost writes into its links
const DIR = process.env.GHOST_LOCAL_DIR || path.join(os.homedir(), 'ghost-local');
const STATE = path.join(DIR, 'test-site.json');
const MIN = 4.5;
// The smallest text allowed at a screen width. Under 340px the menu words shrink to 11.6px to
// stay on one row.
const smallest = (width) => (width < 340 ? 11.6 : 12.5);
const argAfter = (flag) => { const at = process.argv.indexOf(flag); return at > -1 ? process.argv[at + 1] : null; };
const SHOTS = argAfter('--shots');
const CODE_DIR = argAfter('--with-code');
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
if (!fs.existsSync(STATE)) { console.error(`No ${STATE}. Run scripts/local_ghost_setup.mjs first.`); process.exit(2); }
const members = JSON.parse(fs.readFileSync(STATE, 'utf8')).members;
const CODE = CODE_DIR ? {
  head: fs.readFileSync(path.join(CODE_DIR, 'codeinjection-head.html'), 'utf8'),
  foot: fs.readFileSync(path.join(CODE_DIR, 'codeinjection-foot.html'), 'utf8'),
} : null;

const SIZES = { phone: [390, 844], tablet: [820, 1180], computer: [1280, 900] };
const BOOKS = [
  ['walking', 'Walking & Jogging'], ['rowing', 'Shanties/Chanties for Rowing, Paddling & Sailing'], ['gathering', 'Home, Gathering & Lullabies'],
  ['field-forest', 'Field & Forest'], ['love', 'Love Songs'], ['courage', 'Songs of Courage'], ['maine', 'The Maine Course'], ['dance-instrumentals', 'Dance & Instrumentals'], ['originals', 'Original Worksongs, Bluegrass & Country'],
];
const PRICES = ['Shipmate $5 a month or $48 a year', 'Friend $10 a month or $96 a year', 'Supporter $25 a month or $240 a year', 'Patron $100 a month or $960 a year'];
const BUTTONS = {
  visitor: [['Log in', 'signin'], ['Sign up', 'signup']],
  free: [['Free Account', 'account'], ['Support the songbook', 'account/plans']],
  paid: [['Account', 'account']],
};
const FREE_LINE = 'Sign up for a free account and get one of these songbooks.';
const GONE = '.mm-strap, .mm-lockup .l2, .mm-sticker, .gutter, .pennant, .tag--gutter, .tag--side, section.find, .mm-arc, .mm-pennant, [class*="mm2-door"]';

let pass = 0, fail = 0;
function ok(name, cond, extra = '') {
  if (cond) pass++; else fail++;
  console.log((cond ? '  ok    ' : '  FAIL  ') + name + (!cond && extra ? '\n          ' + extra : ''));
}
const note = (words) => console.log('  note  ' + words);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const browser = await chromium.launch({
  executablePath: process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined),
  // With the code injection this script hands the page to Chrome itself. Chrome then doesn't know that the page came from this
  // computer, and keeps it from calling the local Ghost ("access the loopback address space"): no Portal, and an empty search.
  args: ['--no-sandbox', '--disable-features=LocalNetworkAccessChecks'],
  proxy: proxy ? { server: proxy, bypass: '127.0.0.1,localhost' } : undefined,
});

// One sign-in for each member, kept for the whole run. Ghost lets a sign-in link work seven
// times, and for ten minutes after its first use; after that the setup script makes a new one.
const sessions = {};
async function session(who) {
  if (who === 'visitor') return undefined;
  if (sessions[who]) return sessions[who];
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  await p.goto(members[who].url.replace(SITE, BASE), { waitUntil: 'load' });
  const res = await ctx.request.get(BASE + '/members/api/member/');
  if (res.status() !== 200) {
    console.error(`The ${who} member's sign-in link has run out (it works for ten minutes after its first use). Run scripts/local_ghost_setup.mjs again for a new one.`);
    process.exit(2);
  }
  sessions[who] = await ctx.storageState();
  await ctx.close();
  return sessions[who];
}

// A browser for one reader. who: 'visitor', 'free' or 'paid'.
async function reader(size, who, width, height) {
  const [w, h] = SIZES[size];
  const ctx = await browser.newContext({ viewport: { width: width || w, height: height || h }, deviceScaleFactor: SHOTS ? 2 : 1, storageState: await session(who) });
  // Stripe and the member event calls are not needed, and nothing may reach the live site or its worker.
  await ctx.route('**/*', (route) => (/workers\.dev|ghost\.io|movingmusic\.works|stripe\.com|\/members\/api\/(events|feedback)/.test(route.request().url()) ? route.abort() : route.continue()));
  if (CODE) {
    // The picker's one question to the worker, answered here. Nothing is sent.
    await ctx.route(/workers\.dev\/pick\?/, (route) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: '{"pick":"walking"}' }));
    // The player from this repo, not the one the code injection names.
    await ctx.route(/moving-music-player@\w+\/player\.js/, (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: fs.readFileSync(new URL('../player.js', import.meta.url), 'utf8') }));
    // The site's code injection, where Ghost puts it.
    await ctx.route((url) => url.origin === BASE, async (route) => {
      if (route.request().resourceType() !== 'document') return route.fallback();
      const res = await route.fetch();
      if (!(res.headers()['content-type'] || '').includes('text/html')) return route.fulfill({ response: res });
      let html = await res.text();
      html = html.replace('</head>', () => CODE.head + '\n</head>');
      const at = html.lastIndexOf('</body>');
      if (at > -1) html = html.slice(0, at) + CODE.foot + '\n' + html.slice(at);
      await route.fulfill({ response: res, body: html });
    });
  }
  return ctx;
}

async function open(ctx, route) {
  const page = await ctx.newPage();
  const errors = [];
  // With the code injection, the calls to the live site that this script stops fail inside the
  // page ("Failed to fetch"). Those are this script's doing and are not counted.
  page.on('pageerror', (e) => { const line = String(e).split('\n')[0].slice(0, 160); if (!(CODE && /Failed to fetch/.test(line))) errors.push(line); });
  const res = await page.goto(BASE + route, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  // Portal marks the buttons it has wired; wait for that, then let the page settle.
  await page.waitForSelector('.mm-head [data-portal].gh-portal-close', { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(CODE ? 2500 : 700);
  return { page, status: res.status(), errors };
}

// The menus as the local Ghost holds them, read through its own public settings.
async function menus(page) {
  const key = await page.evaluate(() => (document.querySelector('script[data-ghost][data-key]') || { dataset: {} }).dataset.key || null);
  if (!key) throw new Error('The page has no Portal script with a content key; is the members feature on?');
  const s = (await (await fetch(`${BASE}/ghost/api/content/settings/?key=${key}`)).json()).settings;
  const nav = s.navigation.map((n) => ({ label: n.label, path: n.url.replace(/^https?:\/\/[^/]+/, '') }));
  const book = nav.find((n) => n.path.endsWith('/songbooks/'));
  const drop = !!book;
  const row = nav.filter((n) => !(drop && n.path.endsWith('/tag/library/'))).map((n) => n.label);
  return {
    row,
    drop,
    word: drop ? book.label : null,                              // the word that opens the list
    next: drop ? row[row.indexOf(book.label) + 1] || null : null, // the menu word after it
    list: drop ? [['Contents', '/songbooks/'], ...nav.filter((n) => n.path.endsWith('/tag/library/')).map((n) => [n.label, n.path])] : [],
    foot: s.secondary_navigation.map((n) => n.label),
    order: nav.map((n) => n.label),
  };
}

// Opens the songbook pile into its fan, so each cover can be read.
async function fanOut(page) {
  if (await page.locator('.piles').count()) { await page.click('[data-pile=books]'); await page.mouse.move(1, 1); await page.waitForTimeout(900); }
}

// Everything the checks need from a page, read in the page.
function collect(args) {
  const { GONE, SITE } = args;
  const vis = (el) => { if (!el) return false; const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  const box = (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top + scrollY), w: Math.round(r.width), h: Math.round(r.height), r: Math.round(r.right) }; };
  const text = (el) => (el ? (el.textContent || '').replace(/\s+/g, ' ').trim() : null); // the words as written; CSS upper-cases the menu
  const local = (href) => (href || '').replace(SITE, '').replace(location.origin, '');
  const rgb = (s) => (s.match(/[\d.]+/g) || []).map(Number);
  const lum = (c) => c.slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
  const ground = (el) => { for (let e = el; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c.length && (c.length < 4 || c[3] > 0.9)) return c; } return [255, 255, 255]; };
  const contrast = (el, own) => { if (!el) return null; const [x, y] = [lum(rgb(getComputedStyle(el).color)), lum(own ? rgb(getComputedStyle(el).backgroundColor) : ground(el))].sort((p, q) => q - p); return +((x + 0.05) / (y + 0.05)).toFixed(2); };

  const head = document.querySelector('header.mm-head');
  const d = { heads: document.querySelectorAll('header.mm-head').length, gone: [...document.querySelectorAll(GONE)].map((e) => e.tagName.toLowerCase() + '.' + String(e.className).trim().split(/\s+/).join('.')) };
  d.sideways = document.documentElement.scrollWidth > innerWidth;
  d.wait = document.documentElement.classList.contains('mm2-wait');
  if (!head) return d;
  const name = head.querySelector('.mm-lockup');
  d.name = { text: text(name), to: local(name.getAttribute('href')), kids: name.children.length };
  d.headH = box(head).h;
  const words = [...head.querySelectorAll('.mm-nav > a.menu, .mm-nav > details.mm-drop > summary')].filter(vis);
  d.row = words.map((e) => ({ t: text(e), y: box(e).y, h: box(e).h, to: e.tagName === 'A' ? local(e.getAttribute('href')) : null, current: e.getAttribute('aria-current') === 'page' || e.classList.contains('is-current'), contrast: contrast(e) }));
  const drop = head.querySelector('.mm-nav details.mm-drop');
  d.drop = drop ? { open: drop.open, summary: text(drop.querySelector('summary')), list: [...drop.querySelectorAll('.mm-drop-list a')].map((a) => [text(a), local(a.getAttribute('href')), a.getAttribute('aria-current') === 'page']) } : null;
  d.buttons = [...head.querySelectorAll('.mm-login, .mm-sub')].filter(vis).map((e) => {
    const cs = getComputedStyle(e), clear = (c) => c === 'transparent' || /, 0\)$/.test(c);
    const filled = !clear(cs.backgroundColor), outlined = parseFloat(cs.borderTopWidth) > 0 && !clear(cs.borderTopColor);
    return { t: text(e), portal: e.dataset.portal, wired: e.classList.contains('gh-portal-close'), h: box(e).h, r: box(e).r, plain: !filled && !outlined, contrast: contrast(e, filled) };
  });
  d.foot = [...document.querySelectorAll('.mm-foot-links a')].map((a) => text(a));
  d.footShown = vis(document.querySelector('.mm-foot'));

  const main = document.querySelector('main.mm-home');
  if (!main) return d;
  d.sections = [...main.children].filter((e) => e.tagName === 'SECTION').map((e) => e.className);
  d.h1 = text(main.querySelector('h1'));
  // The songbooks, in a fan (theme 2.6.0). A cover is scaled in the fan, so its text size is measured with that scale.
  const wrap = main.querySelector('.books .wrap').getBoundingClientRect(), pad = parseFloat(getComputedStyle(main.querySelector('.books .wrap')).paddingLeft);
  d.left = Math.round(wrap.x + pad); d.right = Math.round(wrap.right - pad);
  d.cards = [...main.querySelectorAll('.fan.is-on .fan-book')].map((e) => {
    const a = e.querySelector('a.fan-cover'), m = new DOMMatrix(getComputedStyle(e).transform), name = a.querySelector('.front .name');
    return {
      slug: (a.className.match(/card--([a-z-]+)/) || [])[1], to: local(e.querySelector('a.all').getAttribute('href')), name: text(name), count: text(e.querySelector('.fan-leaf .n')),
      img: [...a.querySelectorAll('img')].every((i) => i.complete && i.naturalWidth > 0), px: +(parseFloat(getComputedStyle(name).fontSize) * Math.hypot(m.a, m.b)).toFixed(1),
      cloth: +((e.offsetHeight - name.offsetTop - name.offsetHeight) / e.offsetWidth).toFixed(3), start: +(name.offsetTop / e.offsetWidth).toFixed(3), tall: +(e.offsetHeight / e.offsetWidth).toFixed(3), // the cloth under the title, where the title starts, and the book's height, over its width
      fits: name.offsetTop + name.offsetHeight <= e.offsetHeight && name.scrollWidth <= name.clientWidth + 1, // no word runs past its strip of the cover
      // The embossed letters against the cloth: the brighter end of their color. 3 to 1 or close to it is what Bennett chose on Dec 23, 2026.
      tone: (() => { const l = (getComputedStyle(name).backgroundImage.match(/color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)/) || []).slice(1).map((v) => v * 255), h = getComputedStyle(a).getPropertyValue('--paint').trim(), p = [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16)); if (l.length < 3) return 0; const [x, y] = [lum(l), lum(p)].sort((u, v) => v - u); return +((x + 0.05) / (y + 0.05)).toFixed(2); })(),
      mark: !!a.querySelector('.mm-free-burst'), role: a.getAttribute('role'), open: a.getAttribute('aria-expanded') === 'true',
    };
  });
  d.face = [...main.querySelectorAll('.front .name, .fan-leaf h2, .mm-lp-tag, .mm-lp-notes h2')].every((n) => /^"?Alegreya Sans/.test(getComputedStyle(n).fontFamily)) && /Alegreya Sans/.test(getComputedStyle(document.querySelector('.mm-lockup .l1')).fontFamily);
  const free = main.querySelector('.books .free');
  d.free = free ? {
    line: text(free.querySelector('.free-line')), lineBox: box(free.querySelector('.free-line')), contrast: contrast(free.querySelector('.free-line')),
    form: free.querySelector('form') ? free.querySelector('form').dataset.membersForm : null, formBox: box(free.querySelector('form')),
    email: !!free.querySelector('form input[type="email"][data-members-email][required]'), emailH: box(free.querySelector('form input')).h,
    button: text(free.querySelector('form button')), buttonH: box(free.querySelector('form button')).h, buttonContrast: contrast(free.querySelector('form button'), true),
    note: vis(free.querySelector('.form-note .ok')),
  } : null;
  d.song = !!main.querySelector('.song, audio');
  const seen = (i) => !!i && i.complete && i.naturalWidth > 0;
  // What a click in the middle of a thing lands on, with the page scrolled to it.
  const hits = (e) => { const y = scrollY; e.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = e.getBoundingClientRect(), t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2), a = t && t.closest('a'); scrollTo({ top: y, behavior: 'instant' }); return a ? local(a.getAttribute('href')) : null; };
  d.links = [...main.querySelectorAll('.thing')].map((e) => ({ name: text(e.querySelector('.thing-name')) || e.querySelector('img').alt, to: local(e.getAttribute('href')), hits: hits(e), picture: seen(e.querySelector('img')), said: e.innerText.trim().replace(/\s+/g, ' '), spoken: [...e.querySelectorAll('img')].map((q) => q.alt).join('') + [...e.querySelectorAll('.thing-name')].map(text).join(''), ...box(e) }));
  const join = main.querySelector('section.join');
  d.join = join ? {
    panels: join.querySelectorAll('.panel').length, title: text(join.querySelector('.panel.member h3')), line: text(join.querySelector('.member-line')),
    prices: [...join.querySelectorAll('table.prices tr')].map((tr) => [...tr.cells].map(text).join(' ')), button: text(join.querySelector('.btn')), portal: join.querySelector('.btn').dataset.portal,
    wired: join.querySelector('.btn').classList.contains('gh-portal-close'), tip: text(join.querySelector('.tip')), tipPortal: (join.querySelector('.tip a') || { dataset: {} }).dataset.portal,
    lineContrast: contrast(join.querySelector('.member-line')), buttonContrast: contrast(join.querySelector('.btn'), true), buttonH: box(join.querySelector('.btn')).h,
  } : null;
  // The plain list the albums are read from is hidden, so its small covers never load.
  d.pictures = [...main.querySelectorAll('img')].filter((i) => !i.closest('.pile-albums[hidden]')).filter((i) => !(i.complete && i.naturalWidth > 0)).map((i) => i.getAttribute('src'));
  // The smallest text a reader can see. The player bar and the picker's "Your free songbook"
  // mark are left out: player.js and picker.js draw them, not the theme. The mark's own text
  // size is reported beside it. So are the words that are part of a picture: on the poster and the postmark.
  let small = null;
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const el = n.parentElement;
    if (!n.nodeValue.trim() || !el || el.closest('script, style, noscript, template, .vh, .mmp-bar, .mm-free-burst, .thing [aria-hidden], [hidden]') || !vis(el)) continue;
    let px = parseFloat(getComputedStyle(el).fontSize);
    if (!small || px < small.px) small = { px: +px.toFixed(2), text: n.nodeValue.trim().slice(0, 40) };
  }
  d.small = small;
  const mark = main.querySelector('.mm-free-burst-text');
  d.markPx = mark ? +parseFloat(getComputedStyle(mark).fontSize).toFixed(2) : null;
  return d;
}

const dropState = (page) => page.evaluate(() => {
  const dd = document.querySelector('.mm-head details.mm-drop'), l = dd.querySelector('.mm-drop-list'), r = l.getBoundingClientRect();
  return {
    open: dd.open, shown: l.checkVisibility(), inView: r.left >= 0 && r.right <= innerWidth, // a closed <details> keeps its children's boxes, so ask whether they are drawn
    heights: [...l.querySelectorAll('a')].map((a) => Math.round(a.getBoundingClientRect().height)), color: getComputedStyle(dd.querySelector('summary')).color,
    focus: document.activeElement ? (document.activeElement.textContent || '').replace(/\s+/g, ' ').trim() : '', headH: Math.round(document.querySelector('header.mm-head').getBoundingClientRect().height),
  };
});

let want = null;
for (const who of ['visitor', 'free', 'paid']) {
  for (const size of Object.keys(SIZES)) {
    console.log(`\nFront page, ${who === 'visitor' ? 'a visitor' : `a ${who} member`}, ${size} (${SIZES[size][0]}px)${CODE ? ', with the code injection' : ''}`);
    const ctx = await reader(size, who);
    const { page, status, errors } = await open(ctx, '/');
    if (status !== 200) { ok('the front page loads', false, 'status ' + status); await ctx.close(); continue; }
    if (!want) want = await menus(page);
    if (CODE && who === 'free') await page.waitForSelector('.books .mm-free-burst', { timeout: 8000 }).catch(() => {}); // the picker draws its mark after it has asked for the pick
    await fanOut(page);
    const d = await page.evaluate(collect, { GONE, SITE });
    const at = `${who}, ${size}`;

    // The header
    ok(`${at}: one header; the name reads BENNETT'S SONGBOOK and opens the front page`, d.heads === 1 && d.name.text === "BENNETT'S SONGBOOK" && d.name.to === '/' && d.name.kids === 1, JSON.stringify(d.name));
    ok(`${at}: nothing is left of the links under the name, the sticker, the pennants, the garlic tag or the two panels`, d.gone.length === 0, d.gone.join(' '));
    ok(`${at}: no menu words in the header: ${want.row.join(', ')} are among the eight things to click`, d.row.length === 0 && same(want.row, ['Songbooks', 'Albums', 'Atlas', 'Chorus', 'About']), JSON.stringify([d.row.map((x) => x.t), want.row]));
    if (want.drop) ok(`${at}: ${want.word} is a closed list that holds ${want.list.map((x) => x[0]).join(' and ')}`, d.drop && !d.drop.open && d.drop.summary === want.word && same(d.drop.list.map((x) => x.slice(0, 2)), want.list), JSON.stringify(d.drop));
    ok(`${at}: the account buttons are ${BUTTONS[who].map((b) => b[0]).join(' and ')}, wired to Portal`, same(d.buttons.map((b) => [b.t, b.portal]), BUTTONS[who]) && d.buttons.every((b) => b.wired), JSON.stringify(d.buttons));
    const pills = d.buttons.filter((b) => !b.plain);
    if (pills.length) ok(`${at}: ${pills.map((b) => b.t).join(' and ')}: ${[...new Set(pills.map((b) => b.h))].join(' and ')}px tall, contrast ${Math.min(...pills.map((b) => b.contrast))} or more`, pills.every((b) => b.h >= 28 && b.contrast >= MIN), JSON.stringify(pills));
    // The plain blue account words are the Nov 12, 2026 signed-in header, kept as it is. Reported, not judged.
    for (const b of d.buttons.filter((x) => x.plain)) note(`${at}: ${b.t} is plain blue words, ${b.h}px tall, contrast ${b.contrast} (the signed-in header of Nov 12, 2026, kept as it is)`);
    ok(`${at}: the footer reads ${want.foot.join(', ')}`, same(d.foot, want.foot) && d.footShown, JSON.stringify(d.foot));

    // The front page
    ok(`${at}: the page is the things to click, ${who === 'paid' ? 'and nothing after them' : 'then the membership'}`, same(d.sections, who === 'paid' ? ['books'] : ['books', 'join']), d.sections.join(' '));
    ok(`${at}: ${BOOKS.length} songbooks in the homepage order, each a link to its songbook with its name, its song count and its picture`,
      same(d.cards.map((c) => [c.slug, c.name, c.to]), BOOKS.map(([slug, name]) => [slug, name, `/tag/${slug}/`])) && d.cards.every((c) => (c.slug === 'courage' ? /^\d+ songs?, free$/ : /^\d+ songs?$/).test(c.count) && c.img), JSON.stringify(d.cards.map((c) => [c.slug, c.name, c.to, c.count, c.img])));
    ok(`${at}: with the fan open, no book is; every songbook and album title is in the header's font, and each name fits its cover at ${d.cards.length ? Math.min(...d.cards.map((c) => c.px)) : '?'}px or more`,
      d.cards.length === BOOKS.length && d.cards.every((c) => c.role === 'button' && !c.open && c.fits && c.px >= 13) && d.face, JSON.stringify([d.face, d.cards]));
    ok(`${at}: the titles are embossed in the cover's own color, ${d.cards.length ? Math.min(...d.cards.map((c) => c.tone)) : '?'} to 1 or more against the cloth`, d.cards.every((c) => c.tone >= 2.8), JSON.stringify(d.cards.map((c) => [c.slug, c.tone])));
    // Bennett, Dec 23, 2026: "the books are too tall... they should be cut off". A fan's books share one height; on a phone, the two side by side do.
    const sets = size === 'phone' ? d.cards.filter((c, i) => i % 2 === 0).map((c, i) => d.cards.slice(i * 2, i * 2 + 2)) : [d.cards];
    ok(`${at}: no cover has more cloth than its longest title needs (books ${[...new Set(d.cards.map((c) => c.tall))].join(', ')} times as tall as wide)`,
      sets.every((set) => new Set(set.map((c) => c.tall)).size === 1 && Math.min(...set.map((c) => c.start)) >= 0.93 && (Math.min(...set.map((c) => c.start)) <= 0.955 || set[0].tall === 1.2)), JSON.stringify(d.cards.map((c) => [c.slug, c.tall, c.start])));
    // Bennett, Dec 23, 2026: "all the books should have their last word on that part of each cover", where "Country" is on Original Worksongs, Bluegrass & Country.
    ok(`${at}: the last word of every title stands on one line, ${d.cards.length ? d.cards[0].cloth : '?'} of a book's width above its foot`, d.cards.every((c) => Math.abs(c.cloth - 0.085) <= 0.004), JSON.stringify(d.cards.map((c) => [c.slug, c.cloth])));
    if (who === 'visitor') {
      ok(`${at}: "${FREE_LINE}" with an email box and a Sign up free button`, d.free && d.free.line === FREE_LINE && d.free.form === 'signup' && d.free.email && d.free.button === 'Sign up free' && !d.free.note, JSON.stringify(d.free));
      ok(`${at}: the email box and the button are ${d.free ? d.free.emailH + ' and ' + d.free.buttonH : '?'}px tall; contrast ${d.free ? d.free.contrast + ' for the line, ' + d.free.buttonContrast + ' for the button' : '?'}`, d.free && d.free.emailH >= 44 && d.free.buttonH >= 44 && d.free.contrast >= MIN && d.free.buttonContrast >= MIN);
      if (size === 'computer') ok(`${at}: the line starts at the left edge and the email box ends at the right edge`, d.free && Math.abs(d.free.lineBox.x - d.left) <= 1 && Math.abs(d.free.formBox.r - d.right) <= 1, JSON.stringify([d.free, d.left, d.right]));
    } else {
      ok(`${at}: no free account line for a member`, d.free === null, JSON.stringify(d.free));
    }
    const LINKS = [['Chorus', '/chorus/'], ["Teachers' Kit", '/teachers/'], ['Art', '/papercuttings/'], ['Atlas', '/atlas/'], ['Garlic', '/garlic/'], ['About', '/about/']];
    ok(`${at}: six links with a picture and a name: Chorus, Teachers' Kit, Art, Atlas, Garlic, About; each goes to its page; no song on its own`, !d.song && same(d.links.map((x) => [x.name, x.to]), LINKS) && same(d.links.map((x) => [x.spoken, x.hits]), LINKS) && d.links.every((x) => x.picture && x.w >= 44 && x.h >= 60 && x.x >= 0 && x.r <= SIZES[size][0]), JSON.stringify([d.song, d.links]));
    if (who === 'paid') {
      ok(`${at}: a paid member does not see the membership`, d.join === null);
    } else {
      ok(`${at}: the membership is one panel: its name, "Every songbook, every song, new ones included.", four prices from cheapest to dearest`, d.join && d.join.panels === 1 && d.join.title === "Bennett's Songbook membership" && d.join.line === 'Every songbook, every song, new ones included.' && same(d.join.prices, PRICES), JSON.stringify(d.join));
      ok(`${at}: Join Bennett's Songbook opens ${who === 'free' ? 'the paid plans' : 'the sign-up'}; the tip link opens the tip`, d.join && d.join.button === "Join Bennett's Songbook" && d.join.portal === (who === 'free' ? 'account/plans' : 'signup') && d.join.wired && d.join.tipPortal === 'support' && d.join.buttonH >= 44 && d.join.lineContrast >= MIN && d.join.buttonContrast >= MIN, JSON.stringify(d.join));
    }
    ok(`${at}: every picture loaded, no sideways scroll, no script errors`, d.pictures.length === 0 && !d.sideways && errors.length === 0, JSON.stringify([d.pictures, d.sideways, errors]));
    ok(`${at}: the smallest text is ${d.small ? d.small.px : '?'}px ("${d.small ? d.small.text : ''}")`, d.small && d.small.px >= smallest(SIZES[size][0]));
    console.log(`          header ${d.headH}px tall, page ${await page.evaluate(() => document.documentElement.scrollHeight)}px`);
    if (CODE) {
      ok(`${at}: the old page-building code did nothing: the page is not hidden and the footer shows`, !d.wait && d.footShown);
      if (who === 'free') {
        ok(`${at}: the picker marks Walking & Jogging as "Your free songbook", and no other songbook`, same(d.cards.map((c) => c.mark), BOOKS.map(([slug]) => slug === 'walking')), JSON.stringify(d.cards.map((c) => [c.slug, c.mark])));
        note(`${at}: the words in that mark are ${d.markPx}px (picker.js draws it, not the theme)`);
      }
      else ok(`${at}: the picker marks no songbook`, d.cards.every((c) => !c.mark));
    }
    if (SHOTS) {
      await page.screenshot({ path: path.join(SHOTS, `front-${who}-${size}-first.png`) });
      await page.addStyleTag({ content: '.mmp-bar{display:none!important}' }); // the player bar is fixed; a long picture would draw it mid-page
      await page.screenshot({ path: path.join(SHOTS, `front-${who}-${size}.png`), fullPage: true });
    }

    // The Songbooks list (once for each size, as a visitor)
    if (who === 'visitor' && want.drop) {
      const sum = '.mm-head details.mm-drop > summary';
      await page.goto(new URL('/t-public/', page.url()).href); // a song: the front page's menu has no Songbooks list
      let s = await dropState(page);
      const closedH = s.headH;
      await page.click(sum);
      await page.waitForTimeout(300); // the word's color and the arrow take 0.15s to change
      s = await dropState(page);
      ok(`${at}: a tap on ${want.word} opens the list inside the screen, over the page (the header stays ${closedH}px); each link is at least 44px tall; the word turns red`, s.open && s.shown && s.inView && s.headH === closedH && s.heights.every((x) => x >= 44) && s.color === 'rgb(138, 47, 34)', JSON.stringify(s));
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `front-${who}-${size}-menu.png`) });
      await page.keyboard.press('Escape');
      s = await dropState(page);
      ok(`${at}: Escape closes it and puts the keyboard back on ${want.word}`, !s.open && !s.shown && s.focus === want.word, JSON.stringify(s));
      await page.keyboard.press('Enter');
      s = await dropState(page);
      ok(`${at}: Enter opens it from the keyboard`, s.open && s.shown);
      const seen = [];
      for (let i = 0; i <= want.list.length; i++) { await page.keyboard.press('Tab'); seen.push((await dropState(page)).focus); }
      s = await dropState(page);
      ok(`${at}: Tab goes to ${want.list.map((x) => x[0]).join(', ')}, then on to ${want.next}, and the list closes`, same(seen, [...want.list.map((x) => x[0]), want.next]) && !s.open, seen.join(' / ') + ' open: ' + s.open);
      await page.click(sum);
      await page.mouse.click(4, 420);
      s = await dropState(page);
      ok(`${at}: a tap elsewhere closes it`, !s.open && !s.shown);
    }
    await ctx.close();
  }
}

console.log('\nThe header on other pages, a visitor, phone and computer');
for (const size of ['phone', 'computer']) {
  const ctx = await reader(size, 'visitor');
  for (const [route, what, current] of [['/t-public/', 'a song', null], ['/songbooks/', 'the Songbooks page', want.word], ['/tag/library/', 'Index', want.word || 'Index'], ['/about/', 'About', 'About'], ['/garlic/', 'the garlic page', null]]) {
    const { page, status, errors } = await open(ctx, route);
    const d = await page.evaluate(collect, { GONE, SITE });
    const at = `${what}, ${size}`;
    ok(`${at}: the same header: the name, ${want.row.join(', ')} on one row, Log in and Sign up, no script errors, no sideways scroll`,
      status === 200 && d.heads === 1 && d.name.text === "BENNETT'S SONGBOOK" && same(d.row.map((x) => x.t), want.row) && new Set(d.row.map((x) => x.y)).size === 1 && same(d.buttons.map((b) => [b.t, b.portal]), BUTTONS.visitor) && d.gone.length === 0 && !d.sideways && errors.length === 0,
      JSON.stringify([status, d.row && d.row.map((x) => [x.t, x.y]), d.buttons, d.gone, d.sideways, errors]));
    ok(`${at}: every menu word is at least 44px tall with contrast of ${Math.min(...d.row.map((x) => x.contrast))} or more`, d.row.every((x) => x.h >= 44 && x.contrast >= MIN), JSON.stringify(d.row));
    const marked = d.row.filter((x) => x.current).map((x) => x.t);
    ok(`${at}: ${current ? current + ' is marked as the page you are on' : 'no menu word is marked'}${route === '/songbooks/' ? ', and Contents inside the list' : route === '/tag/library/' ? ', and Index inside the list' : ''}`,
      same(marked, current ? [current] : []) && (route !== '/songbooks/' || (d.drop && same(d.drop.list.map((x) => x[2]), [true, false]))) && (route !== '/tag/library/' || (d.drop && same(d.drop.list.map((x) => x[2]), [false, true]))), JSON.stringify([marked, d.drop]));
    if (route === '/songbooks/') {
      const rows = await page.evaluate(() => { const y = {}; for (const e of document.querySelectorAll('.mm-card')) { const r = e.getBoundingClientRect(), n = e.querySelector('.mm-name').getBoundingClientRect(), k = e.querySelector('.mm-ccount').getBoundingClientRect(); (y[Math.round(r.top)] ||= []).push([e.className.match(/mm-card--([a-z-]+)/)[1], +(r.bottom - n.bottom).toFixed(1), +(k.bottom - n.bottom).toFixed(1), Math.round(r.height)]); } return Object.values(y); });
      ok(`${at}: in each row the last words of the titles stand on one line, with the number of songs ${size === 'phone' ? 'under them' : 'beside them'}`, rows.flat().length === BOOKS.length && rows.every((r) => new Set(r.map((x) => x[3])).size === 1 && r.every((x) => Math.abs(x[1] - r[0][1]) <= 1 && (size === 'phone' ? x[2] > 12 : Math.abs(x[2]) <= 4))), JSON.stringify(rows));
    }
    if (SHOTS && route !== '/about/') await page.screenshot({ path: path.join(SHOTS, `header-${route.replace(/\W+/g, '')}-${size}.png`), clip: { x: 0, y: 0, width: SIZES[size][0], height: 300 } });
    await page.close();
  }
  await ctx.close();
}

console.log('\nThe magnifying glass, every reader, fourteen widths');
// Left of the account buttons, on every page, as it was before Nov 9, 2026 (Bennett: "let's keep that!"). It may not make
// the header taller: on a phone the ring on the front page has no room to spare. A song's page has the menu too.
for (const who of ['visitor', 'free', 'paid']) for (const route of ['/', '/t-walking/']) {
  const bad = [], seen = [];
  for (const w of [320, 340, 360, 370, 375, 390, 430, 600, 601, 820, 901, 1120, 1121, 1440]) {
    const ctx = await reader('phone', who, w, 800), page = await ctx.newPage();
    await page.goto(BASE + route, { waitUntil: 'load' }); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(250);
    const d = await page.evaluate(() => {
      const box = (e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height }; };
      const head = document.querySelector('.mm-head'), a = head.querySelectorAll('.mm-search'); if (a.length !== 1) return { none: a.length };
      const g = box(a[0]), icon = box(a[0].querySelector('svg')), tall = head.getBoundingClientRect().height;
      // Everything else a reader sees in the header: words by their letters, buttons by their edge
      const letters = (e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); };
      const rest = [...head.querySelectorAll('.mm-lockup .l1, .mm-nav .menu, .mm-login, .mm-sub')].filter((e) => e.offsetParent && e.getBoundingClientRect().width).map((e) => ({ n: e.textContent.trim(), c: e.className, r: e.matches('.mm-login, .mm-sub') ? e.getBoundingClientRect() : letters(e) }));
      const same = rest.filter((x) => x.r.top < icon.b && x.r.bottom > icon.t), left = same.filter((x) => x.r.right <= icon.l + 1).sort((p, q) => q.r.right - p.r.right)[0], right = same.filter((x) => x.r.left >= icon.r - 1).sort((p, q) => p.r.left - q.r.left)[0];
      const on = same.filter((x) => x.r.right > icon.l && x.r.left < icon.r).map((x) => x.n);
      const out = { lines: Math.round(letters(head.querySelector('.mm-lockup .l1')).height / parseFloat(getComputedStyle(head.querySelector('.mm-lockup .l1')).fontSize) / 1.1), label: a[0].getAttribute('aria-label'), to: a[0].getAttribute('href'), tap: [g.w, g.h], on, left: left ? Math.round(icon.l - left.r.right) : null, right: right ? [right.n, Math.round(right.r.left - icon.r)] : null, sideways: document.documentElement.scrollWidth > innerWidth, inside: rest.every((x) => x.r.left >= 0 && x.r.right <= innerWidth), name: (() => { const l = letters(head.querySelector('.mm-lockup .l1')), next = rest.map((x) => x.r).filter((r) => r.left > l.left + 20 && r.top < l.bottom && r.bottom > l.top).concat(icon.t < l.bottom && icon.b > l.top ? [{ left: icon.l }] : []); return next.length ? Math.round(Math.min(...next.map((r) => r.left)) - l.right) : null; })() };
      a[0].style.display = 'none'; out.taller = Math.round((tall - head.getBoundingClientRect().height) * 10) / 10; return out;
    });
    await ctx.close();
    const first = who === 'visitor' ? 'Log in' : who === 'free' ? 'Free Account' : 'Account', wide = w > 600 ? 40 : 36;
    seen.push(`${w}: ${d.left ?? '-'}/${d.right ? d.right[1] : '-'}`);
    if (d.none !== undefined || d.label !== 'Search' || d.to !== '#/search' || d.tap[0] < wide || d.tap[1] < wide || d.on.length || (d.left !== null && d.left < 8) || !d.right || d.right[0] !== first || d.right[1] < 8 || d.right[1] > 32 || d.sideways || !d.inside || d.lines !== 1 || (d.name !== null && d.name < 8) || Math.abs(d.taller) > 0.6) bad.push([w, d]);
  }
  ok(`${who}, ${route}: one magnifying glass, just left of the account buttons, clear of the words on both sides, the site's name on one line (px to the left/right, ${seen.join(', ')}); the header is no taller for it`, bad.length === 0, JSON.stringify(bad).slice(0, 1500));
}
for (const size of ['phone', 'computer']) {
  const ctx = await reader(size, 'visitor'), { page, errors } = await open(ctx, '/');
  await page.locator('.mm-search').click(); const frame = page.frameLocator('iframe[title="portal-popup"], #sodo-search-root iframe, iframe').last(), field = frame.locator('input').first();
  const up = await field.waitFor({ timeout: 9000 }).then(() => true, () => false); let hits = [], stays = false;
  if (up) { stays = page.url().replace(BASE, '') === '/'; await field.fill('walking'); await frame.getByText('Test: Walking').first().waitFor({ timeout: 15000 }).catch(() => {}); hits = (await frame.locator('body').innerText()).split('\n').map((t) => t.trim()).filter(Boolean); if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `search-${size}.png`) }); }
  ok(`${size}: a tap on it opens Ghost's search, and "walking" finds the song and the songbook`, up && stays && hits.some((t) => /Test: Walking/.test(t)) && hits.some((t) => /Walking & Jogging/.test(t)) && errors.length === 0, JSON.stringify([up, stays, hits, errors]));
  if (up) { await page.keyboard.press('Escape'); await page.waitForTimeout(500); ok(`${size}: Escape closes it, and the page is as it was`, (await page.locator('#sodo-search-root iframe').count()) === 0 && (await page.locator('.piles').count()) === 1); }
  // A tap that comes before the search script has loaded
  const early = await ctx.newPage(); await early.goto(BASE + '/#/search', { waitUntil: 'load' });
  ok(`${size}: an early tap still opens it once the script is there`, await early.locator('#sodo-search-root iframe').waitFor({ timeout: 9000 }).then(() => true, () => false)); await ctx.close();
}

console.log('\nThe press clippings on About, fifteen widths');
// Bennett, Dec 23, 2026: "Clippings, no dates". The outlets are named in words: a logo needs its outlet's permission, and he chose "the names are enough".
// They were on the front page too, for one evening: "i'm having second thoughts on the newspaper clippings on the home page".
const CLIPS = [
  ['The New York Times', 'City Slickers Take to the Crops, With Song', '/city-slickers-take-to-the-crops-with-song-new-york-times-2010/'],
  ['Associated Press', 'Sea Shanties Are Having a Moment Amid Isolation of Pandemic', '/sea-shanties-are-having-a-moment-amid-isolation-of-pandemic-ap-news-2021/'],
  ['Library of Congress', 'Homegrown: Work Songs from Maine', '/homegrown-work-songs-from-maine-library-of-congress/'],
  ['TEDxFruitvale', 'Transforming Work Into Joy', '/transforming-work-into-joy-tedxfruitvale-2011/'],
  ['Maine Public', 'Mainers Are Working To Give Historical Sea Chanties New Life', '/mainers-are-working-to-give-historical-sea-chanties-new-life-maine-public-npr-2019/'],
];
for (const [who, route] of [['visitor', '/'], ['visitor', '/about/'], ['free', '/about/'], ['paid', '/about/']]) {
  const about = route === '/about/', list = about ? CLIPS : [], bad = [], seen = [];
  for (const w of [320, 340, 360, 390, 430, 600, 700, 701, 760, 761, 820, 900, 1000, 1186, 1512]) {
    const ctx = await reader('phone', who, w, 900), page = await ctx.newPage(), errors = []; page.on('pageerror', (e) => { const line = String(e).split('\n')[0]; if (!(CODE && /Failed to fetch/.test(line))) errors.push(line.slice(0, 160)); });
    await page.goto(BASE + route, { waitUntil: 'load' }); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(250);
    const d = await page.evaluate((SITE) => {
      const words = (e) => e.textContent.replace(/\s+/g, ' ').trim(), papers = [...document.querySelectorAll('.mm-clip')], R = papers.map((e) => e.getBoundingClientRect());
      const lum = (c) => c.match(/[\d.]+/g).slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
      const letters = (e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); };
      const panel = document.querySelector('.mm-about-support'), first = R[0];
      return {
        list: papers.map((e) => [words(e.querySelector('b')), words(e.querySelector('i')), e.getAttribute('href').replace(SITE, '').replace(location.origin, '')]),
        cut: papers.flatMap((e) => [...e.querySelectorAll('b, i')]).filter((e) => e.scrollWidth > e.clientWidth + 1 || (e.tagName === 'B' && letters(e).height > 40)).map(words), // a name on two lines, or words past the paper
        small: Math.min(...papers.flatMap((e) => [...e.querySelectorAll('b, i')]).map((e) => parseFloat(getComputedStyle(e).fontSize))),
        contrast: papers.length ? +((lum(getComputedStyle(papers[0].querySelector('span')).backgroundColor) + 0.05) / (lum(getComputedStyle(papers[0].querySelector('b')).color) + 0.05)).toFixed(1) : null,
        low: Math.min(...R.map((r) => r.height)), out: R.some((r) => r.left < 0 || r.right > innerWidth), sideways: document.documentElement.scrollWidth > innerWidth,
        touch: R.flatMap((a, i) => R.slice(i + 1).filter((b) => a.right > b.left + 1 && a.left < b.right - 1 && a.bottom > b.top + 1 && a.top < b.bottom - 1)).length,
        across: new Set(R.map((r) => Math.round((r.left - (first ? first.left : 0)) / 40))).size && R.filter((r) => Math.abs(r.top - first.top) < 12).length,
        support: panel ? [!panel.hidden && panel.getBoundingClientRect().height > 60, words(panel), Math.round((first ? first.top : 0) - panel.getBoundingClientRect().bottom), !![...document.querySelectorAll('.gh-content h2, .gh-content h3')].find((h) => /support the work/i.test(h.textContent))] : null,
      };
    }, SITE);
    await ctx.close();
    if (list.length) seen.push(`${w}: ${d.across} across, ${d.small}px`);
    const want = w > 700 ? 1 : 2; // clippings side by side
    if (!same(d.list, list) || errors.length || d.sideways || (list.length && (d.cut.length || d.out || d.touch || d.across !== want || d.low < 60 || d.contrast < 7 || d.small < smallest(w))) || (about && !(d.support && d.support[0] && /^Support the work ?A test line/.test(d.support[1]) && d.support[2] >= 8 && d.support[2] <= 40 && !d.support[3]))) bad.push([w, d, errors]);
  }
  const at = `${who === 'visitor' ? 'a visitor' : `a ${who} member`}, ${about ? 'About' : 'the front page'}`;
  if (!list.length) ok(`${at}: no clippings`, bad.length === 0, JSON.stringify(bad).slice(0, 1500));
  else ok(`${at}: ${list.map((c) => c[0]).join(', ')}, each with its headline and a link to its story, no dates; each name on one line, nothing cut off, touching or past the screen${about ? '; "Support the work" stands above them' : ''} (${seen.join('; ')})`, bad.length === 0 && !list.some((c) => /\b(19|20)\d\d\b/.test(c[0] + c[1])), JSON.stringify(bad).slice(0, 1500));
}

console.log('\nA story in the press, fifteen widths');
// Bennett, Dec 24, 2026, with a picture of his story in the New York Times: "Make something like this for each of the media pages".
{
  // slug, outlet, headline, who wrote it, the day, what stands in the photo's place
  const STORIES = [
    ['t-press-photo', 'The Test Times', 'Walkers Take to the Road, With Song', 'By Test Reporter', 'May 27, 2010', 'photo'],
    ['t-press-video', 'TEDxTest', 'Turning a Test Into a Tune', 'With Test Singer', 'October 14, 2011', 'video'],
    ['t-press-long', 'Spirit of Leadership Podcast', 'A Long Headline About Bringing Some Joy into Work and Life', 'With Test Host', 'December 1, 2025', null],
    ['t-press-plain', null, 'A story with no outlet in its title', null, 'May 20, 2019', null],
  ];
  const ctx0 = await reader('phone', 'visitor'), page0 = await ctx0.newPage(); await page0.goto(BASE + '/tag/media/', { waitUntil: 'load' });
  const all = await page0.evaluate(() => [...document.querySelectorAll('article.feed a.u-permalink')].map((a) => new URL(a.href).pathname)); await ctx0.close();
  for (const [slug, outlet, headline, by, day, kind] of STORIES) {
    const bad = [], seen = [];
    for (const w of [320, 340, 360, 390, 430, 600, 700, 701, 760, 820, 821, 900, 1024, 1186, 1512]) {
      const ctx = await reader('phone', 'visitor', w, 900), page = await ctx.newPage(), errors = []; page.on('pageerror', (e) => { const line = String(e).split('\n')[0]; if (!(CODE && /Failed to fetch/.test(line))) errors.push(line.slice(0, 160)); });
      await ctx.route(/youtube\.com|ytimg\.com|google\.com|doubleclick/, (route) => route.abort());
      await page.goto(BASE + '/' + slug + '/', { waitUntil: 'load' }); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(250);
      const d = await page.evaluate(() => {
        const one = (s) => document.querySelector(s), words = (e) => (e ? e.textContent.replace(/\s+/g, ' ').trim() : null), R = (e) => (e ? e.getBoundingClientRect() : null), style = (e) => getComputedStyle(e);
        const lum = (c) => c.match(/[\d.]+/g).slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
        const letters = (e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); };
        const sheet = one('.mm-sheet'), name = one('.mm-masthead'), h1 = one('h1.mm-title'), pic = one('.mm-press-photo img') || one('.kg-embed-card iframe[src*="youtube"]'), cap = one('.mm-sheet figcaption'), by = one('.mm-byline'), text = one('.mm-sheet .gh-content > p'), quote = one('.mm-sheet blockquote'), share = one('.mm-share');
        const S = R(sheet), N = name && letters(name), H = R(h1), P = R(pic), C = cap && letters(cap), B = R(by), T = R(text), Q = R(quote), paper = lum(getComputedStyle(one('.mm-newsprint'), '::before').backgroundColor);
        const all = [name, h1, cap, cap && cap.querySelector('em'), by.querySelector('b'), by.querySelector('time'), quote, text, ...document.querySelectorAll('.mm-sheet h3, .mm-sheet li a')].filter(Boolean), pad = parseFloat(style(sheet).paddingLeft);
        const top = (r) => (r ? r.top : null), order = [N, H, P, B, Q, T].filter(Boolean).map(top);
        return {
          outlet: words(name), caps: name ? style(name).textTransform : null, headline: words(h1), by: words(by.querySelector('b')), day: words(by.querySelector('time')), title: document.title, body: document.body.className,
          name: N ? [N.height < 60, N.left >= S.left + pad - 1 && N.right <= S.right - pad + 1, Math.abs((N.left + N.right) / 2 - (S.left + S.right) / 2) < 4] : null, // on one line, inside the page, in the middle
          order: order.every((v, i) => !i || v > order[i - 1]), sideways: document.documentElement.scrollWidth > innerWidth,
          pic: P ? +(P.width / (S.width - 2 * pad)).toFixed(2) : null, loaded: pic && pic.tagName === 'IMG' ? pic.naturalWidth > 0 : null,
          cap: C ? (C.left >= P.right + 10 ? ['beside', Math.abs(C.bottom - P.bottom) <= 10] : ['under', C.top >= P.bottom + 4 && C.left <= P.left + 4]) : null,
          // off the paper: beside its top corner, or under it on a line with "More media"
          share: share ? (() => { const r = R(share), m = R(one('.mm-press-more .mm-label')), l = R(one('.mm-press-more ul')); return r.left >= S.right + 8 ? ['beside it', r.right <= innerWidth - 8 && Math.abs(r.top - S.top) < 20] : ['under it', r.top >= S.bottom + 12 && Math.abs(r.right - S.right) < 3 && r.bottom <= l.top && Math.abs((r.top + r.bottom) / 2 - (m.top + m.bottom) / 2) < 10]; })() : null,
          size: parseFloat(style(text).fontSize), small: Math.min(...all.map((e) => parseFloat(style(e).fontSize))), contrast: +Math.min(...all.map((e) => (paper + 0.05) / (lum(style(e).color) + 0.05))).toFixed(1),
          songs: !!one('.mm-side, .mm-slips, .mm-song-grid'), more: [...document.querySelectorAll('.mm-press-more a')].map((a) => new URL(a.href).pathname),
        };
      });
      await ctx.close();
      const want = { side: w > 700 ? 'beside' : 'under', pic: kind === 'video' ? 0.6 : 0.5 };
      const right = d.outlet === outlet && d.headline === headline && d.by === by && d.day === day && d.title.startsWith(outlet ? outlet + ': ' + headline : headline) && / mm-press\b/.test(d.body)
        && (!outlet || (d.name.every(Boolean) && d.caps === (/^TEDx/.test(outlet) ? 'none' : 'uppercase'))) && d.order && !d.sideways && !d.songs && !errors.length
        && (!kind || (d.cap[0] === want.side && d.cap[1] && (w > 700 ? d.pic >= want.pic : d.pic > 0.98) && d.loaded !== false)) && (!d.share || (d.share[1] && d.share[0] === (w >= 1160 ? 'beside it' : 'under it')))
        && d.size >= (w > 700 ? 24 : 21) && d.small >= smallest(w) && d.contrast >= MIN && same([...d.more].sort(), all.filter((x) => x !== '/' + slug + '/').sort());
      if (!right) bad.push([w, d, errors]);
      seen.push(`${w}: ${d.size}px${kind ? ', ' + d.cap[0] : ''}${d.share ? ', Share ' + d.share[0] : ''}`);
    }
    ok(`${outlet || 'no outlet'}${kind ? `, with a ${kind}` : ''}: the outlet's name on one line, the headline, ${kind ? `the ${kind} and its caption, ` : ''}${by ? 'who wrote it, ' : ''}the day, then the words; the other stories under the page, no songs beside it, the Share button off the paper (${seen.join('; ')})`, bad.length === 0, JSON.stringify(bad).slice(0, 1800));
  }
  // A picture of the page itself, at the top of the text of a story with no photo, is the page. Bennett, for the Times: "I would rather use my screenshot".
  {
    const bad = [], seen = [];
    for (const w of [320, 340, 360, 390, 430, 600, 700, 701, 760, 820, 821, 900, 1024, 1186, 1512]) {
      const ctx = await reader('phone', 'visitor', w, 900), page = await ctx.newPage(), errors = []; page.on('pageerror', (e) => { const line = String(e).split('\n')[0]; if (!(CODE && /Failed to fetch/.test(line))) errors.push(line.slice(0, 160)); });
      await page.goto(BASE + '/t-press-page/', { waitUntil: 'load' }); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(300);
      const d = await page.evaluate(() => {
        const one = (s) => document.querySelector(s), R = (e) => (e ? e.getBoundingClientRect() : null), tiny = (e) => { const r = R(e); return r.width <= 1 && r.height <= 1 && e.textContent.trim().length > 3; };
        const img = one('.gh-content > .kg-image-card:first-child img'), P = R(img), S = R(one('.mm-sheet')), H = R(one('h1')), T = R(one('.mm-sheet .gh-content > p')), share = R(one('.mm-share')), more = R(one('.mm-press-more'));
        return { heard: tiny(one('.mm-masthead')) && tiny(one('.mm-byline')), h1: one('h1').textContent.trim(), loaded: img.complete && img.naturalWidth > 0 && !!img.alt, paper: getComputedStyle(one('.mm-newsprint')).display, pic: [Math.round(P.left), Math.round(P.right)], sheet: [Math.round(S.left), Math.round(S.right)], order: H.bottom <= P.top + 1 && P.bottom <= T.top && T.bottom < more.top, share: !share || (share.bottom <= P.top + 1 && share.right <= S.right + 1), sideways: document.documentElement.scrollWidth > innerWidth, wide: innerWidth };
      });
      if (w === 390 || w === 1512) { // a tap opens the picture at its full size
        await page.locator('.gh-content > .kg-image-card:first-child img').click({ position: { x: 60, y: 120 } }); await page.waitForTimeout(700); d.opens = await page.evaluate(() => !!document.querySelector('.pswp.pswp--open')); await page.keyboard.press('Escape');
      }
      await ctx.close();
      const edge = w > 700 ? d.pic[0] === d.sheet[0] && d.pic[1] === d.sheet[1] && d.sheet[1] - d.sheet[0] <= 860 : d.pic[0] === 0 && d.pic[1] === w;
      if (!(d.heard && d.h1 === 'A Story Shown as a Picture of Its Page' && d.loaded && d.paper === 'none' && edge && d.order && d.share && !d.sideways && d.opens !== false && !errors.length)) bad.push([w, d, errors]);
      seen.push(`${w}: ${d.pic[1] - d.pic[0]}px`);
    }
    ok(`a picture of the page: the headline and the Share button above it, the words under it, edge to edge on a phone; the outlet, the reporter and the day are there to be heard; a tap opens it (${seen.join('; ')})`, bad.length === 0, JSON.stringify(bad).slice(0, 1800));
  }
  const ctx = await reader('computer', 'visitor'), page = await ctx.newPage(); await page.goto(BASE + '/t-public/', { waitUntil: 'load' });
  const song = await page.evaluate(() => [!!document.querySelector('.mm-song-grid .mm-side'), !!document.querySelector('.mm-sheet, link[href*="press.css"]'), document.body.className]); await ctx.close();
  ok('a song page is as it was: its card with the songs beside it, and nothing of the newspaper page', song[0] && !song[1] && !/mm-press/.test(song[2]), JSON.stringify(song));
}

console.log('\nThe eight things to click, phone, tablet and computer');
for (const size of ['phone', 'tablet', 'computer']) {
  const ctx = await reader(size, 'visitor');
  const { page, errors } = await open(ctx, '/');
  const state = () => page.evaluate(() => {
    const all = (q) => [...document.querySelectorAll(q)], box = (e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width }; };
    const e = document.querySelector('.fan-book.is-open'), leaf = e && e.querySelector('.fan-leaf'), r = leaf && leaf.getBoundingClientRect(), on = document.querySelector('.mm-lp-notes.is-on');
    const shown = (a) => a.checkVisibility({ checkVisibilityCSS: true }), name = (k) => { const n = document.querySelector(`[data-pile=${k}]`); return { text: n.textContent, open: n.getAttribute('aria-expanded'), h: n.offsetHeight, ...box(n) }; };
    return { mode: document.querySelector('.piles').dataset.mode, books: name('books'), albums: name('albums'), at: location.pathname, sideways: document.documentElement.scrollWidth > innerWidth,
      book: e && e.querySelector('.fan-cover').className.match(/card--([a-z-]+)/)[1], openBooks: all('.fan-book.is-open').length,
      turned: !!e && e.querySelector('.fan-cover').getBoundingClientRect().right <= r.left + r.width * 0.1,   // the cover lies to the left of the page
      spill: leaf ? leaf.scrollHeight - leaf.clientHeight : 0, inside: !r || (r.left >= 0 && r.right <= innerWidth), hit: !!leaf && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2).closest('.fan-leaf') === leaf,
      bookLinks: all('.fan-leaf a').filter(shown).length, leafLinks: leaf ? leaf.querySelectorAll('a').length : 0,
      album: on && on.querySelector('h2').textContent, albumSongs: on ? on.querySelectorAll('li a').length : 0, noteLinks: all('.mm-lp-notes a').filter(shown).length, sleeves: all('.mm-sleeve').map(box),
      lips: all('.mm-plank').filter((q) => q.style.opacity === '1').length, nameW: Math.min(...all('.pile-name span').map((n) => n.offsetWidth)), under: ['.fan-book:last-child .fan-cover', '.mm-sleeve'].every((q, i) => box(document.querySelectorAll('.pile-name span')[i]).t >= box(document.querySelector(q)).b - 2), ring: getComputedStyle(document.activeElement).outlineStyle, tabs: all('.piles [tabindex="0"], .piles .mm-sleeve:not([tabindex="-1"])').length, words: document.querySelector('.piles').innerText,
      // How far below the header what is open starts, and how far below the header's lowest word.
      ...(() => { const head = document.querySelector('.mm-head'), words = [...head.querySelectorAll('a, button')].filter((a) => a.checkVisibility() && a.textContent.trim()).map((a) => { const g = document.createRange(); g.selectNodeContents(a); return g.getBoundingClientRect().bottom; });
        const top = Math.min(...(document.querySelector('.piles').dataset.mode === 'albums' ? all('.mm-lp.is-open .mm-sleeve').concat(on ? [] : all('.mm-sleeve')) : e ? [leaf] : all('.fan-cover')).map((q) => box(q).t));
        return { top: Math.round(top - box(head).b), clear: Math.round(top - Math.max(...words)) }; })(),
      // The things to click that are not open: each one's box, its name and where the name is, and what it lies on or under.
      ...(() => { const see = (q) => q.checkVisibility({ visibilityProperty: true, opacityProperty: true }), now = document.querySelector('.piles').dataset.mode;
        const whole = (list) => { const b = list.map(box); return { l: Math.min(...b.map((q) => q.l)), r: Math.max(...b.map((q) => q.r)), t: Math.min(...b.map((q) => q.t)), b: Math.max(...b.map((q) => q.b)) }; };
        const row = [['books', '[data-pile=books]', '.fan-cover'], ['albums', '[data-pile=albums]', '.mm-sleeve'], ['chorus', '.chorus-bill', '.chorus-bill .it'], ['teach', '.teach-burgee', '.teach-burgee .it'], ['art', '.art-frame', '.art-frame .it'], ['atlas', '.atlas-book', '.atlas-book .it'], ['garlic', '.garlic-bulb', '.garlic-bulb .it'], ['about', '.about-stamp', '.about-stamp .st']].filter((q) => q[0] !== now)
          // The burgee has its name on it. Its foot stands for the name that the others have under them.
          .map(([, by, what]) => { const n = document.querySelector(by + ' .thing-name'), pic = whole(all(what)); return { name: n ? n.textContent : document.querySelector(by + ' img').alt, at: n ? box(n) : { l: pic.l, r: pic.r, t: pic.b, b: pic.b }, ...pic }; });
        const open = (now === 'books' ? all('.fan-cover, .fan-book.is-open .fan-leaf') : now === 'albums' ? all('.mm-sleeve, .mm-plank, .mm-lp-tag, .mm-lp-notes.is-on') : []).filter(see).map(box);
        const over = (a, b) => a.r > b.l + 1 && a.l < b.r - 1 && a.b > b.t + 1 && a.t < b.b - 1, parts = row.flatMap((q, k) => [{ k, ...q }, { k, ...q.at }]);
        return { row, touch: parts.filter((a, m) => open.some((b) => over(a, b)) || parts.some((b, n) => n > m && b.k !== a.k && over(a, b))).map((a) => a.name || 'name ' + a.k), after: open.length ? Math.round(Math.min(...row.map((q) => q.t)) - Math.max(...open.map((b) => b.b))) : null }; })(),
      bottom: document.querySelector('.piles').getBoundingClientRect().bottom, next: document.querySelector('.books .free').getBoundingClientRect().top, focus: document.activeElement.dataset.pile || document.activeElement.className };
  });
  const settle = () => page.waitForTimeout(1700);
  const mid = async (sel) => { await page.locator(sel).evaluate((e) => { const r = e.getBoundingClientRect(); if (r.top < 0 || r.bottom > innerHeight - 80) scrollBy({ top: r.top + r.height / 2 - innerHeight / 2, behavior: 'instant' }); }); const r = await page.locator(sel).boundingBox(); await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2); await page.mouse.move(1, 1); await settle(); };
  const shot = async (what) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `piles-${size}-${what}.png`), fullPage: true }); };
  await settle(); let s = await state(); await shot('closed');
  ok(`${size}: the songbooks and the albums lie in two piles, each with its name below it; nothing else in them takes the keyboard`, s.mode === 'piles' && s.books.text === 'Songbooks' && s.albums.text === 'Albums' && s.nameW > 45 && s.under && s.books.h >= 44 && s.sleeves.length === 4 && s.tabs === 0 && s.bottom <= s.next + 1 && !s.sideways, JSON.stringify(s));
  // Bennett, Dec 23, 2026: "Think of this as a carousel. When albums or songbooks is clicked the other three go to the bottom". Dec 25, 2026: "the three
  // biggies ... then we keep the icons in a small row of 5 of them below the big 3".
  const middle = SIZES[size][0] / 2, cx = (x) => (x.at.l + x.at.r) / 2, near = (a, b, by) => Math.abs(a - b) <= by, foot = () => Math.max(...s.row.map((x) => Math.max(x.b, x.at.b))), wide = size === 'computer', KIT = "Teachers' Kit";
  const over = (row) => row.every((x) => x.l >= 0 && x.r <= SIZES[size][0] && x.at.t >= x.b - 12 && (x.name === 'Garlic' ? near(cx(x), x.l + 0.685 * (x.r - x.l), 12) : near(cx(x), (x.l + x.r) / 2, 24))); // each stands inside the screen, over its name; the garlic's is under the bulb
  const screen = SIZES[size][1] - 62; // what shows above the player's bar
  // On one line, by their names, or beside the burgee by their feet. On a computer the stamp and the poster, and the garlic and the Atlas, may stand a little apart.
  const level = (a, b, by = 1) => (a.name === KIT || b.name === KIT ? near(a.b, b.b, 14) : near(a.at.t, b.at.t, by)), inLine = (row) => row.every((x, i) => !i || cx(row[i - 1]) < cx(x) - 30);
  const [so, al, ch, te, ar, at, ga, ab] = s.row;
  const big = [so, al, at], small = [ab, ch, te, ar, ga], tall = (x) => x.b - x.t, lowest = Math.max(...big.map((x) => x.at.b));
  ok(`${size}: three big things, ${size === 'phone' ? 'the songbooks above the albums and the Atlas' : 'the albums, the songbooks and the Atlas in a row'}, then About, Chorus, the Teachers' Kit, Art and Garlic in one small row; each over its name, none touching another, all on the first screen (they end at ${Math.round(foot())}px)`,
    same(s.row.map((x) => x.name), ['Songbooks', 'Albums', 'Chorus', KIT, 'Art', 'Atlas', 'Garlic', 'About']) && s.touch.length === 0 && foot() <= screen && over(s.row) &&
    (size === 'phone' ? near(cx(so), middle, 2) && so.at.b <= al.t && level(al, at) && cx(al) < cx(at) : inLine([al, so, at]) && level(al, so) && level(so, at) && tall(so) > 1.3 * tall(al)) && near(Math.min(al.l, at.l) + Math.max(al.r, at.r), 2 * middle, 30) &&
    small.every((x) => x.t > lowest && tall(x) < 0.75 * tall(al)) && inLine(small) && small.every((x) => x.name === KIT || level(x, ab)), JSON.stringify([s.row, s.touch]));
  // The other seven, from the left. On a phone they lie four above three, as they stood in the ring.
  const below = (what, order, fits) => { const find = (n) => s.row.find((x) => x.name === n), row = order.map(find), up = ['About', order.find((n) => /^(Songbooks|Albums)$/.test(n)), 'Art', 'Chorus'].map(find), low = ['Garlic', 'Atlas', KIT].map(find);
    ok(`${size}: ${what}, the other seven lie ${size === 'phone' ? 'four above three' : 'in an arc'} below it: ${(size === 'phone' ? [...up, ...low] : row).map((x) => x && x.name).join(', ')}; on nothing else${fits ? `, and still on the first screen (they end at ${Math.round(foot())}px)` : ''}`,
      row.every(Boolean) && s.row.length === 7 && s.touch.length === 0 && s.after >= -4 && over(row) && foot() <= s.bottom + 1 && (!fits || foot() <= screen) &&
      (size === 'phone' ? [up, low].every((r) => inLine(r) && r.every((x) => r.every((y) => level(x, y)))) && low[0].at.t > up[0].at.t + 60
        : inLine(row) && [[0, 6], [1, 5], [2, 4]].every(([a, b]) => level(row[a], row[b])) && row[1].at.t > row[0].at.t + 8 && row[1].at.t < row[0].at.t + 30), JSON.stringify([row, s.touch, s.after, s.bottom])); };
  if (size === 'computer') {
    // Bennett, Dec 23, 2026: "Songbooks and Albums should bump up like the others".
    const PICS = { Songbooks: ['[data-pile=books]', '.fan-cover'], Albums: ['[data-pile=albums]', '.mm-sleeve'], Chorus: ['.chorus-bill', '.chorus-bill .it'], Atlas: ['.atlas-book', '.atlas-book .it'], Art: ['.art-frame', '.art-frame .it'], "Teachers' Kit": ['.teach-burgee', '.teach-burgee .it'], Garlic: ['.garlic-bulb', '.garlic-bulb .it'], About: ['.about-stamp', '.about-stamp .it'] };
    const rises = async (names) => { const out = {}; for (const n of names) { const [by, pic] = PICS[n], top = () => page.evaluate(([a, b]) => [Math.min(...[...document.querySelectorAll(b)].map((e) => e.getBoundingClientRect().top)), (document.querySelector(a + ' .thing-name') || document.querySelector(a)).getBoundingClientRect().top], [by, pic]);
      await page.mouse.move(1, 1); await page.waitForTimeout(450); const a = await top(), r = await page.locator(by).boundingBox(); await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2); await page.waitForTimeout(450); const b = await top(); out[n] = [+(a[0] - b[0]).toFixed(1), +(a[1] - b[1]).toFixed(1)]; } await page.mouse.move(1, 1); await page.waitForTimeout(450); return out; };
    const up = await rises(Object.keys(PICS));
    ok(`computer: each of the eight rises 4px under the pointer, and its name stays`, Object.values(up).every(([pic, name]) => Math.abs(pic - 4) <= 0.3 && Math.abs(name) <= 0.1), JSON.stringify(up));
    await page.click('[data-pile=books]'); await settle(); const low = await rises(['Albums', 'Garlic', "Teachers' Kit"]); await page.keyboard.press('Escape'); await settle();
    await page.click('[data-pile=albums]'); await settle(); const low2 = await rises(['Songbooks', 'About']); await page.keyboard.press('Escape'); await settle();
    ok(`computer: so does each one that waits below an open pile`, [...Object.values(low), ...Object.values(low2)].every(([pic, name]) => Math.abs(pic - 4) <= 0.3 && Math.abs(name) <= 0.1), JSON.stringify([low, low2]));
    await page.mouse.move(1, 1); s = await state();
  }
  ok(`${size}: no open or close words`, !/open the|close the|back to/i.test(s.words), s.words);
  await mid('.fan-book:last-child .front'); s = await state(); await shot('books');
  ok(`${size}: a tap on the songbook pile opens the fan`, s.mode === 'books' && s.openBooks === 0 && s.books.open === 'true' && s.tabs === BOOKS.length && !s.sideways, JSON.stringify(s));
  below('with the songbooks out', ['About', 'Garlic', 'Atlas', 'Art', 'Chorus', 'Albums', KIT], size !== 'phone'); // Bennett: "move the teachers' kit to the far right of the bottom"
  // Bennett, Dec 23, 2026: "reduce the space between the header and the top of the books. They should almost reach the header."
  ok(`${size}: the books start ${s.top}px from the header, ${s.clear}px under its words`, s.top <= 12 && s.clear >= 12, JSON.stringify([s.top, s.clear]));
  if (size === 'computer') {
    const r = await page.locator('.card--gathering').boundingBox(); await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2); await settle(); const up = await state();
    ok(`computer: a book under the pointer rises, and stays ${up.clear}px under the header's words`, up.top < s.top - 8 && up.clear >= 0, JSON.stringify([s.top, up.top, up.clear]));
    await page.mouse.move(1, 1); await settle();
  }
  await page.locator('.card--rowing .front .name').click(); await page.mouse.move(1, 1); await settle(); s = await state(); await shot('book');
  ok(`${size}: a tap on a cover opens that book; the page inside is on top, inside the screen, with nothing cut off`, s.openBooks === 1 && s.book === 'rowing' && s.at === '/' && s.turned && s.inside && s.hit && s.spill <= 0 && !s.sideways, JSON.stringify(s));
  below('with a book open', ['About', 'Garlic', 'Atlas', 'Art', 'Chorus', 'Albums', KIT]);
  ok(`${size}: only the open book's links can be reached`, s.bookLinks > 0 && s.bookLinks <= s.leafLinks && s.noteLinks === 0, JSON.stringify(s));
  await page.locator('.card--originals').evaluate((e) => scrollBy(0, e.getBoundingClientRect().top - innerHeight / 2)); // clear of the player bar
  const peek = await page.locator('.card--originals').boundingBox();   // the top of it shows below the open book
  await page.mouse.click(peek.x + peek.width / 2, peek.y + 36); await settle(); s = await state();
  ok(`${size}: a tap on another book opens that one instead`, s.openBooks === 1 && s.book === 'originals', JSON.stringify(s));
  // A tap on a bare spot of the piles' box, at least 24px across, found the way a reader finds one: scrolling down to it.
  const gap = async () => {
    const at = await page.evaluate(() => {
      const stage = document.querySelector('.piles'), bare = (x, y) => { const e = document.elementFromPoint(x, y); return !!e && stage.contains(e) && !e.closest('.fan-cover, .fan-leaf, .mm-lp, .mm-lp-notes, .pile-name, .thing'); };
      for (let down = 0; down < stage.offsetHeight; down += 200) {
        scrollTo({ top: down, behavior: 'instant' }); const r = stage.getBoundingClientRect();
        for (let y = Math.max(r.top, 0) + 14; y < Math.min(r.bottom, innerHeight - 80) - 12; y += 12) for (let x = r.left + 13; x < r.right - 12; x += 12)
          if ([[0, 0], [-12, -12], [12, -12], [-12, 12], [12, 12]].every(([a, b]) => bare(x + a, y + b))) return [x, y];
      }
      return null;
    });
    if (at) { await page.mouse.click(...at); await settle(); }
    return at;
  };
  await gap(); s = await state();
  ok(`${size}: a tap on the empty space closes the book first`, s.openBooks === 0 && s.mode === 'books', JSON.stringify(s));
  await mid('.mm-lp:nth-child(1 of .mm-lp) .mm-sleeve'); s = await state(); await shot('albums');
  ok(`${size}: a tap on the small album pile stands the albums on the shelf, and the songbooks wait`, s.mode === 'albums' && s.albums.open === 'true' && s.books.open === 'false' && s.lips === (size === 'phone' ? 2 : 1) && s.tabs === 4 && s.sleeves.every((x) => x.w > 110 && x.l >= 0 && x.r <= SIZES[size][0]) && !s.sideways, JSON.stringify(s));
  ok(`${size}: the albums start ${s.top}px from the header, in view`, s.sleeves[0].t >= 0 && s.sleeves[0].b < SIZES[size][1] && s.top <= 32 && s.clear >= 12, JSON.stringify(s));
  below('with the albums out', ['Songbooks', 'About', 'Garlic', 'Atlas', 'Art', 'Chorus', KIT], size !== 'phone');
  await page.locator('.mm-sleeve').nth(1).click(); await page.mouse.move(1, 1); await settle(); s = await state(); await shot('album');
  below('with an album open', ['Songbooks', 'About', 'Garlic', 'Atlas', 'Art', 'Chorus', KIT]);
  ok(`${size}: a tap on an album opens it with its songs`, /^In The Field/.test(s.album || '') && s.albumSongs === 10 && s.bottom <= s.next + 1 && !s.sideways, JSON.stringify(s));
  await page.keyboard.press('Escape'); await settle(); s = await state();
  ok(`${size}: Escape puts the album back`, !s.album && s.mode === 'albums', JSON.stringify(s));
  await gap(); s = await state();
  ok(`${size}: a tap on the empty space gathers both piles`, s.mode === 'piles', JSON.stringify(s));
  await page.click('[data-pile=books]'); await settle(); await page.keyboard.press('Shift'); s = await state();
  ok(`${size}: a click and then a key draws no outline`, s.mode === 'books' && s.ring === 'none', JSON.stringify(s));
  await page.keyboard.press('Escape'); await settle();
  await page.focus('[data-pile=books]'); await page.keyboard.press('Enter'); await settle();
  await page.focus('.card--walking'); await page.keyboard.press('Enter'); await settle(); s = await state();
  ok(`${size}: Enter opens the pile and a book from the keyboard`, s.book === 'walking', JSON.stringify(s));
  await page.keyboard.press('Escape'); await settle(); await page.keyboard.press('Escape'); await settle(); s = await state();
  ok(`${size}: Escape twice closes the book, then the pile, and the keyboard is on its name`, s.mode === 'piles' && s.focus === 'books' && errors.length === 0, JSON.stringify([s, errors]));
  await page.click('[data-pile=books]'); await settle(); await page.locator('.card--gathering .front .name').click(); await settle();
  await page.click('.fan-book.is-open a.all'); await page.waitForLoadState('load');
  ok(`${size}: the "See all" link goes to the songbook`, new URL(page.url()).pathname === '/tag/gathering/', page.url());
  await ctx.close();
}

console.log('\nThe songs in the books, over eight visits');
{
  const seen = new Set(); const bad = [];
  for (let i = 0; i < 8; i++) {
    const ctx = await reader(i % 2 ? 'phone' : 'computer', 'visitor');
    const { page } = await open(ctx, '/');
    const books = await page.evaluate(() => [...document.querySelectorAll('.fan-book')].map((e) => [...e.querySelectorAll('li')].map((l) => ({ to: l.querySelector('a').pathname, open: l.dataset.access === 'public' }))));
    const all = books.flat().map((x) => x.to);
    if (new Set(all).size !== all.length) bad.push('a song in two books');
    if (books.some((b) => b.length > 7)) bad.push('more than seven');
    if (books.some((b) => b.some((x) => x.open) && !b[0].open)) bad.push('an open song that is not first');
    seen.add(JSON.stringify(books));
    await ctx.close();
  }
  ok('no song shows in two books, none lists more than seven, and a song open to anyone is first when there is one', bad.length === 0, bad.join(', '));
  ok(`the songs change from visit to visit (${seen.size} different sets in 8)`, seen.size > 1);
}

if (CODE) {
  console.log('\nThe song buttons in an open book');
  // On the local site Walking & Jogging, the free member's songbook, holds one song for paid members only.
  for (const who of ['visitor', 'free', 'paid']) for (const size of ['phone', 'computer']) {
    const ctx = await reader(size, who), { page, errors } = await open(ctx, '/');
    if (who === 'free') await page.waitForSelector('.books .mm-free-burst', { timeout: 8000 }).catch(() => {});
    await fanOut(page);
    const read = () => page.evaluate(() => [...document.querySelectorAll('.fan-book')].map((e) => { const leaf = e.querySelector('.fan-leaf'), go = leaf.querySelector('.leaf-all');
      return { slug: e.querySelector('.fan-cover').className.match(/card--([a-z-]+)/)[1], go: go.hidden ? null : go.textContent, total: parseInt(leaf.querySelector('.n').textContent, 10), spill: leaf.scrollHeight - leaf.clientHeight,
        songs: [...leaf.querySelectorAll('li')].map((li) => ({ to: li.querySelector('a').getAttribute('href'), access: li.dataset.access, play: li.querySelector('.leaf-play').dataset.icon, said: li.querySelector('.leaf-play').getAttribute('aria-label'), add: li.querySelector('.leaf-add').hidden ? null : li.querySelector('.leaf-add').dataset.icon })) }; }));
    const books = await read(), open1 = (b, x) => who === 'paid' || x.access === 'public' || (who === 'free' && x.access === 'members' && ['walking', 'courage'].includes(b.slug));
    ok(`${who}, ${size}: every song in every book has a play arrow and a +, or a lock when this reader can't open it`, books.length === BOOKS.length && books.every((b) => b.spill <= 0 && b.songs.every((x) => (x.play === 'play' && x.add === 'plus' && x.said.startsWith('Play: ')) || (x.play === 'lock' && !x.add && !open1(b, x)))) && books.every((b) => b.songs.every((x) => !open1(b, x) || x.play === 'play')), JSON.stringify(books));
    ok(`${who}, ${size}: the button of each book says Play all when all of it opens, and otherwise how many songs do: ${books.map((b) => b.go).join(', ')}`, books.every((b) => b.go === null || b.go === 'Play all' || (parseInt(b.go.slice(5), 10) < b.total)) && (who !== 'paid' || books.every((b) => b.go === 'Play all')) && (who !== 'free' || (books[0].go === `Play ${books[0].total - 1} songs` && books[5].go === 'Play all')), JSON.stringify(books.map((b) => [b.slug, b.go, b.total])));
    const at = books.findIndex((b) => b.go && b.songs.some((x) => x.play === 'play')), queue = () => page.evaluate(() => [document.querySelectorAll('.mmp-queue-item').length, document.querySelector('.mmp-queue-label').textContent]);
    if (at > -1) {
      await page.evaluate((i) => document.querySelectorAll('.fan-cover')[i].click(), at); await page.waitForTimeout(1600);
      const leaf = page.locator('.fan-book.is-open .fan-leaf');
      await leaf.locator('.leaf-add:visible').first().click(); await page.waitForTimeout(300); const one = await queue(), icon = await leaf.locator('.leaf-add:visible').first().getAttribute('data-icon');
      await leaf.locator('.leaf-all').click(); await page.waitForTimeout(500); const many = await queue(), wanted = books[at].go === 'Play all' ? books[at].total : parseInt(books[at].go.slice(5), 10);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `songs-${who}-${size}.png`) });
      await page.locator('.mmp-toast-action').click(); await page.waitForTimeout(400); const back = await queue();
      ok(`${who}, ${size}: + adds one song, one tap on ${books[at].go} puts all ${wanted} in the player under the book's name, and Undo brings the old playlist back`, one[0] === 1 && icon === 'check' && many[0] === wanted && many[1] === BOOKS[at][1] && back[0] === 1 && page.url().replace(/#.*/, '') === BASE + '/' && errors.length === 0, JSON.stringify([one, icon, many, back, page.url(), errors]));
    } else ok(`${who}, ${size}: a book with songs to play`, false);
    await ctx.close();
  }
}

console.log('\nThe eight in real windows, a visitor');
// The window's height sets its size, so here are windows people have: Bennett's Mac and his iPhone under Chrome's bars first.
for (const [w, h, what] of [[1512, 828, "Bennett's Mac"], [1186, 871, "Ghost's own view of the site on his Mac"], [395, 678, "Bennett's iPhone"], [375, 667, 'a small iPhone'], [320, 568, 'the smallest phone'], [820, 1100, 'a tablet'], [768, 930, 'an older tablet'], [1024, 768, 'a tablet on its side'], [1000, 900, 'a small window'], [900, 1000, 'a narrow window'], [1366, 660, 'a low laptop'], [1920, 1080, 'a big screen']]) {
  const ctx = await reader(w < 720 ? 'phone' : w < 900 ? 'tablet' : 'computer', 'visitor', w, h);
  const { page } = await open(ctx, '/');
  await page.waitForTimeout(900);
  const d = await page.evaluate(() => {
    const box = (list) => { const b = list.map((e) => e.getBoundingClientRect()); return { l: Math.min(...b.map((q) => q.left)), r: Math.max(...b.map((q) => q.right)), t: Math.min(...b.map((q) => q.top)), b: Math.max(...b.map((q) => q.bottom)) }; }, all = (q) => [...document.querySelectorAll(q)];
    const parts = [['books', '[data-pile=books]', '.fan-cover'], ['albums', '[data-pile=albums]', '.mm-sleeve'], ...['chorus-bill', 'teach-burgee', 'art-frame', 'atlas-book', 'garlic-bulb', 'about-stamp'].map((k) => [k, '.' + k, `.${k} .it`])].flatMap(([k, by, pic]) => [{ k, ...box(all(pic)) }, ...all(by + ' .thing-name').map((n) => ({ k, name: 1, ...box([n]) }))]);
    const over = (a, b) => a.r > b.l + 1 && a.l < b.r - 1 && a.b > b.t + 1 && a.t < b.b - 1;
    const area = (q) => { const b = box(all(q)); return (b.r - b.l) * (b.b - b.t); }, share = (q) => +(area(q) / area('.mm-sleeve')).toFixed(2); // beside the pile of albums
    const five = ['about-stamp', 'chorus-bill', 'teach-burgee', 'art-frame', 'garlic-bulb'].map((k) => parts.find((q) => q.k === k && !q.name));
    const gaps = five.slice(1).map((z, i) => Math.round(z.l - five[i].r)); // from the left
    return { gaps, poster: share('.chorus-bill .it'), stamp: share('.about-stamp .st'), mark: Math.round(box(all('.about-stamp svg circle')).l), foot: Math.round(Math.max(...parts.map((q) => q.b))), head: Math.round(Math.min(...parts.map((q) => q.t)) - document.querySelector('.mm-head').getBoundingClientRect().bottom), l: Math.min(...parts.map((q) => q.l)), r: Math.max(...parts.map((q) => q.r)), touch: parts.flatMap((a, i) => parts.slice(i + 1).filter((b) => b.k !== a.k && over(a, b)).map((b) => a.k + (a.name ? ' name' : '') + ' on ' + b.k + (b.name ? ' name' : ''))), sideways: document.documentElement.scrollWidth > innerWidth };
  });
  ok(`${what}, ${w} by ${h}: all eight and their names show above the player's bar (they end at ${d.foot}px of ${h - 61}), none touches another`, d.foot <= h - 61 && d.head >= -4 && d.l >= 0 && d.r <= w && d.touch.length === 0 && !d.sideways, JSON.stringify(d));
  // The five are small beside the big three, and evenly spread.
  ok(`${what}: the five are small (the poster covers ${d.poster} of the pile of albums, the stamp ${d.stamp}) and stand ${d.gaps.join(', ')}px apart; the postmark shows whole (${d.mark}px from the edge)`, d.poster <= 0.6 && d.stamp <= 0.6 && Math.min(...d.gaps) >= 3 && Math.max(...d.gaps) - Math.min(...d.gaps) <= 14 && d.mark >= 3, JSON.stringify([d.poster, d.stamp, d.gaps, d.mark]));
  if (what === "Bennett's Mac") {
    await page.locator('[data-pile=books]').click(); await page.mouse.move(2, 2); await page.waitForTimeout(2300);
    const low = await page.evaluate(() => Math.round(Math.max(...[...document.querySelectorAll('.thing .thing-name,.teach-burgee .it,[data-pile=albums] .thing-name')].map((e) => e.getBoundingClientRect().bottom))));
    ok(`${what}, the songbooks open: the other seven and their names show above the player's bar too (they end at ${low}px of ${h - 61})`, low <= h - 61, String(low));
  }
  await ctx.close();
}

console.log('\nOther screen widths, a visitor and a free member on the front page');
for (const who of ['visitor', 'free']) {
  for (const width of [320, 360, 430, 600, 601, 760, 900, 901, 1000, 1120, 1121, 1600]) {
    const ctx = await reader(width <= 600 ? 'phone' : width <= 900 ? 'tablet' : 'computer', who, width);
    const { page } = await open(ctx, '/');
    await fanOut(page);
    const d = await page.evaluate(collect, { GONE, SITE });
    ok(`${who}, ${width}px: no sideways scroll, the buttons inside the screen, the names fit their covers, the links inside the screen, smallest text ${d.small.px}px (header ${d.headH}px)`,
      !d.sideways && d.buttons.every((b) => b.r <= width) && d.cards.length === BOOKS.length && d.cards.every((c) => c.fits && c.px >= 13 && c.cloth >= 0.07) && d.links.every((x) => x.x >= 0 && x.r <= width) && d.small.px >= smallest(width),
      JSON.stringify([d.sideways, d.buttons.map((b) => b.r), d.cards.map((c) => [c.name, c.px, c.fits]), d.links, d.small]));
    await page.goto(BASE + '/t-public/', { waitUntil: 'load' });
    const e = await page.evaluate(collect, { GONE, SITE });
    ok(`${who}, ${width}px, a song: the menu on one row, the buttons inside the screen, no sideways scroll`, e.row.length === 5 && new Set(e.row.map((x) => x.y)).size === 1 && e.buttons.every((b) => b.r <= width) && !e.sideways, JSON.stringify([e.row.map((x) => [x.t, x.y]), e.buttons.map((b) => b.r), e.sideways]));
    await ctx.close();
  }
}

await browser.close();
console.log(`\n${pass + fail} checks. ${fail ? fail + ' failed.' : 'All passed.'}`);
process.exit(fail ? 1 : 0);
