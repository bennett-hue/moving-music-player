#!/usr/bin/env node
// Opens song pages in headless Chrome and checks the songbook cover that the site header code
// puts beside a song's title: the block "Songbook cover on song pages" in
// ghost/codeinjection-head.html.
//
// Run it after any change to that block, or to the songbooks' names and order in picker.js:
//
//     node scripts/check_song_cover.mjs                             # the checks
//     node scripts/check_song_cover.mjs --live --shots /tmp/cover   # and pictures of the real pages
//     node scripts/check_song_cover.mjs --live --shots /tmp/cover --scale 2   # sharper pictures
//
// Without --live the pages are scripts/fixtures/song-page.html: a song page's head as the theme
// writes it, with no CSS, between the whole site header code and the whole site footer code, so
// the Share button and the album label run after the cover as they do on the site. Nothing
// leaves this machine.
//
// With --live the pages are the real movingmusic.works pages, fetched over the network. Where
// the live header code does not have the block yet, the check puts it at the end of the header
// code, where it will sit. The site's analytics, Stripe, the picker and the member lookup are
// blocked, so no visit is counted and no member is read.
//
// Needs Playwright (npm i -g playwright, or NODE_PATH pointing at it) and Chrome. Set CHROME to
// the browser's path if Playwright has none of its own.

import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SITE = 'https://movingmusic.works';
const args = process.argv.slice(2);
const LIVE = args.includes('--live');
const SHOTS = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : '';
const SCALE = args.includes('--scale') ? Number(args[args.indexOf('--scale') + 1]) || 1 : 1;
const CHROME = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined);

const HEADCODE = fs.readFileSync(path.join(ROOT, 'ghost/codeinjection-head.html'), 'utf8');
const FOOTCODE = fs.readFileSync(path.join(ROOT, 'ghost/codeinjection-foot.html'), 'utf8');
const MARK = '<!-- Songbook cover on song pages';
const at = HEADCODE.indexOf(MARK);
if (at < 0) {
  console.error('ghost/codeinjection-head.html has no "Songbook cover on song pages" block.');
  process.exit(2);
}
const BLOCK = HEADCODE.slice(at, HEADCODE.indexOf('</script>', at) + '</script>'.length);
const HEAD_WITHOUT = HEADCODE.slice(0, at) + HEADCODE.slice(at + BLOCK.length);
const FIXTURE = fs.readFileSync(path.join(ROOT, 'scripts/fixtures/song-page.html'), 'utf8');
const PICKER = fs.readFileSync(path.join(ROOT, 'picker.js'), 'utf8');

// The six songbooks in homepage order, with their cover colours in the theme's inner.css
// (body.mm-inner .mm-card--<slug>) on Dec 11, 2026. Gathering's gold takes dark words.
const BOOKS = [
  { slug: 'walking', name: 'Walking & Jogging', paint: '#54748D' },
  { slug: 'rowing', name: 'Rowing, Paddling & Sailing', paint: '#4F796F' },
  { slug: 'gathering', name: 'Home, Gathering & Lullabies', paint: '#DCB970', light: true },
  { slug: 'field-forest', name: 'Field & Forest', paint: '#6A744C' },
  { slug: 'originals', name: 'Original Worksongs, Bluegrass & Country', paint: '#8E3F33' },
  { slug: 'dance-instrumentals', name: 'Dance & Instrumentals', paint: '#735C7E' },
];
const book = (slug) => BOOKS.find((b) => b.slug === slug);
const firstBook = (tags) => BOOKS.find((b) => tags.includes(b.slug));

// The songs the checks open. Without --live they are stand-ins with these tags, in the order
// the post lists them. With --live they are the real songs at these addresses, which had these
// songbooks on Dec 11, 2026; the check says so if a song has moved since.
const SONGS = {
  two: { at: '/walk-along-talk-along/', tags: ['walking', 'rowing'] },
  three: { at: '/may-o/', tags: ['originals', 'field-forest', 'dance-instrumentals'] },
  one: { at: '/row-on/', tags: ['rowing'] },
  light: { at: '/time-to-eat/', tags: ['originals', 'gathering'] },
  album: { at: '/both-and/', tags: ['originals', 'field-forest', 'album-uncommon-kinship'] },
  none: { at: '/lonesome-mountain/', tags: ['album-uncommon-kinship', 'bluegrass-country'] },
};
const LOCKED = '/sundown-below/';
const ALBUM_PAGE = '/tag/album-uncommon-kinship/';
const MEMBER = 'mm_pick_00000000-0000-4000-8000-000000000000';

let failures = 0;
function check(ok, what) {
  if (!ok) failures++;
  console.log((ok ? '  ok    ' : '  FAIL  ') + what);
}

// ---------------------------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------------------------

function standIn(pathname, { twice, late, without }) {
  const head = late || without ? HEAD_WITHOUT : HEADCODE;
  const foot = FOOTCODE + (!without && (twice || late) ? '\n' + BLOCK : '');
  const fill = (o) => FIXTURE
    .replace(/\{\{TITLE\}\}/g, () => o.title)
    .replace('{{PATH}}', () => pathname)
    .replace('{{HEAD}}', () => head)
    .replace('{{BODY}}', () => o.body)
    .replace('{{CRUMB}}', () => o.crumb)
    .replace('{{FOOT}}', () => foot);
  const date = '<time class="mm-meta" datetime="2026-03-20">20 Mar 2026</time>';
  const key = Object.keys(SONGS).find((k) => SONGS[k].at === pathname) || (pathname === LOCKED ? 'two' : '');
  if (key) {
    const tags = SONGS[key].tags;
    const b = firstBook(tags);
    const label = b
      ? `<a class="mm-kicker${b.light ? ' mm-kicker--light' : ''}" style="--paint:${b.paint}" href="${SITE}/tag/${b.slug}/">${b.name.replace(/&/g, '&amp;')} songbook</a>\n`
      : '';
    return fill({
      title: 'Stand-in song: ' + key,
      body: 'post-template tag-songs tag-library ' + tags.map((t) => 'tag-' + t).join(' ') + ' mm-inner mm-song',
      crumb: `<p class="mm-crumb">${label}${date}</p>`,
    });
  }
  const tag = /^\/tag\/([^/]+)\//.exec(pathname);
  if (tag) return fill({ title: 'Stand-in tag: ' + tag[1], body: `tag-template tag-${tag[1]} mm-inner`, crumb: '' });
  if (pathname === '/') return fill({ title: 'Stand-in home', body: 'home-template', crumb: '' });
  return fill({ title: 'Stand-in page', body: 'page-template page-about mm-inner mm-pagebody', crumb: '' });
}

// The real page, with the block where the options put it.
function realPage(html, { twice, late, without }) {
  const has = html.includes(MARK);
  if (without) return has ? html.split(BLOCK).join('') : html;
  let inHead = '';
  let inBody = '';
  if (late) inBody = BLOCK + '\n';
  else if (!has) inHead = BLOCK + '\n';
  if (twice) inBody += BLOCK + '\n';
  if (late && has) html = html.split(BLOCK).join('');
  const h = html.indexOf('</head>');
  if (inHead && h >= 0) html = html.slice(0, h) + inHead + html.slice(h);
  const b = html.lastIndexOf('</body>');
  if (inBody && b >= 0) html = html.slice(0, b) + inBody + html.slice(b);
  return html;
}

// One visitor: a browser of their own, with nothing remembered unless the options say so.
//   last     the songbook this browser opened last, as the block remembers it
//   pick     a free member's own songbook, as picker.js caches it
//   blocked  the browser refuses localStorage
//   twice    the block is on the page twice: in the header code, and again after the footer code
//   late     the block is only after the footer code, so it runs once the whole page is in
//   without  the page as it was before the block
async function visitor(browser, { width = 390, height = 844, last, pick, blocked, twice, late, without } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: SCALE, ignoreHTTPSErrors: true });
  await context.addInitScript(({ last, pick, blocked, MEMBER }) => {
    // Before each frame is drawn: is the theme's songbook label still on a song that gets a cover?
    window.__mmLabelFrames = 0;
    window.__mmFrames = 0;
    const frame = () => {
      window.__mmFrames++;
      if (document.querySelector('.mm-pagehead .mm-crumb .mm-kicker:not(.mm-kicker--album)')) window.__mmLabelFrames++;
      if (window.__mmFrames < 600) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    if (blocked) {
      Object.defineProperty(window, 'localStorage', {
        get() { throw new DOMException('The operation is insecure.', 'SecurityError'); },
      });
      return;
    }
    if (sessionStorage.getItem('mm_check_seeded')) return; // the visitor's first page only
    sessionStorage.setItem('mm_check_seeded', '1');
    if (last) localStorage.setItem('mm_last_songbook', last);
    if (pick) localStorage.setItem(MEMBER, pick);
  }, { last, pick, blocked, MEMBER });
  await context.route('**/*', async (route) => {
    const req = route.request();
    const url = req.url();
    try {
      if (url.startsWith(SITE + '/') && req.resourceType() === 'document') {
        if (!LIVE) {
          return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: standIn(new URL(url).pathname, { twice, late, without }) });
        }
        const r = await route.fetch();
        return route.fulfill({ response: r, body: realPage(await r.text(), { twice, late, without }) });
      }
      if (!LIVE) return route.abort();
      if (/ghost-stats|member-attribution|\/\.ghost\/analytics\/|js\.stripe\.com|\/picker\.js|\/members\/api\//.test(url)) return route.abort();
      return route.continue();
    } catch (e) {
      return route.abort();
    }
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message || e)));
  return {
    page,
    errors,
    async open(pathname) {
      await page.goto(SITE + pathname, { waitUntil: LIVE ? 'load' : 'domcontentloaded', timeout: 60000 });
      return look(page);
    },
    close: () => context.close(),
  };
}

function look(page) {
  return page.evaluate(() => {
    const head = document.querySelector('.mm-pagehead');
    const covers = [...document.querySelectorAll('.mm-book')];
    const a = covers[0];
    const row = head && head.querySelector('.mm-headrow');
    const text = head && head.querySelector('.mm-headtext');
    const crumb = head && head.querySelector('.mm-crumb');
    const img = a && a.querySelector('img');
    const firstClass = (e) => e.className.split(' ')[0] || e.tagName.toLowerCase();
    let last = null;
    try { last = localStorage.getItem('mm_last_songbook'); } catch (e) { last = '(blocked)'; }
    return {
      body: document.body.className.split(/\s+/),
      covers: covers.length,
      slug: a ? a.getAttribute('data-songbook') : null,
      href: a ? a.getAttribute('href') : null,
      aria: a ? a.getAttribute('aria-label') : null,
      name: a ? a.textContent.trim() : null,
      paint: a ? a.style.getPropertyValue('--paint') : null,
      on: a ? a.style.getPropertyValue('--on') : null,
      img: img ? img.getAttribute('src') : null,
      imgAlt: img ? img.getAttribute('alt') : null,
      hasBook: !!(head && head.classList.contains('mm-has-book')),
      rowKids: row ? [...row.children].map(firstClass) : [],
      textKids: text ? [...text.children].map(firstClass) : [],
      labels: crumb ? [...crumb.querySelectorAll('.mm-kicker:not(.mm-kicker--album)')].map((e) => e.textContent.trim()) : [],
      albums: crumb ? [...crumb.querySelectorAll('.mm-kicker--album')].map((e) => e.textContent.trim()) : [],
      crumbKids: crumb ? [...crumb.children].map(firstClass) : [],
      date: crumb && crumb.querySelector('time') ? crumb.querySelector('time').textContent.trim() : null,
      share: !!(head && head.querySelector('.mm-titlerow .mm-share')),
      h1: head && head.querySelector('h1') ? head.querySelector('h1').textContent.trim() : null,
      last,
      frames: window.__mmFrames,
      labelFrames: window.__mmLabelFrames,
    };
  });
}

// How the cover sits and reads, measured in the real page.
function measure(page) {
  return page.evaluate(async () => {
    await document.fonts.ready;
    const a = document.querySelector('.mm-book');
    const h1 = document.querySelector('.mm-pagehead h1');
    const img = a.querySelector('img');
    const span = a.querySelector('span');
    if (!img.complete) await new Promise((r) => { img.onload = img.onerror = r; });
    const ra = a.getBoundingClientRect();
    const rh = h1.getBoundingClientRect();
    const lum = (rgb) => {
      const c = rgb.match(/[\d.]+/g).slice(0, 3).map((v) => {
        const s = Number(v) / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    };
    const fg = lum(getComputedStyle(span).color);
    const bg = lum(getComputedStyle(a).backgroundColor);
    return {
      leftOfTitle: ra.right <= rh.left + 0.5,
      topGap: Math.round(Math.abs(ra.top - rh.top)),
      width: Math.round(ra.width),
      height: Math.round(ra.height),
      nameFits: span.scrollWidth <= span.clientWidth && a.scrollWidth <= a.clientWidth,
      nameSize: parseFloat(getComputedStyle(span).fontSize),
      contrast: Math.round(((Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05)) * 10) / 10,
      art: img.naturalWidth > 0,
      pageOverflows: document.documentElement.scrollWidth > window.innerWidth + 1,
    };
  });
}

// Script errors the block adds: the same visit with the block and without it. Other scripts on
// these pages can fail on their own (a stand-in has no network; a real page may refuse storage).
async function errorsAdded(browser, opts, paths) {
  const count = async (without) => {
    const v = await visitor(browser, { ...opts, without });
    for (const p of paths) await v.open(p);
    const errors = v.errors.slice();
    await v.close();
    return errors;
  };
  const withBlock = await count(false);
  const before = await count(true);
  return { added: withBlock.length - before.length, withBlock, before };
}

// ---------------------------------------------------------------------------------------------
// The checks
// ---------------------------------------------------------------------------------------------

async function run(browser) {
  console.log(LIVE ? 'The real pages, with the block where it will sit.' : 'Stand-in pages (scripts/fixtures/song-page.html).');

  console.log('\nThe songbooks');
  {
    const mine = [...BLOCK.matchAll(/\['([^']+)', '([^']+)', '(#[0-9A-Fa-f]{6})'(?:, '(#[0-9A-Fa-f]{6})')?\]/g)]
      .map((m) => ({ slug: m[1], name: m[2], paint: m[3], on: m[4] || '' }));
    const theirs = [...PICKER.matchAll(/\{ slug: '([^']+)',\s+name: '([^']+)' \}/g)].map((m) => ({ slug: m[1], name: m[2] }));
    check(mine.length === 6 && theirs.length === 6
      && mine.every((b, i) => b.slug === theirs[i].slug && b.name === theirs[i].name),
      'the block lists the six songbooks under the names and in the order picker.js has');
    check(mine.every((b, i) => b.slug === BOOKS[i].slug && b.paint.toLowerCase() === BOOKS[i].paint.toLowerCase() && !!b.on === !!BOOKS[i].light),
      'each has its cover colour, and gathering alone takes dark words');
    if (LIVE) {
      const v = await visitor(browser);
      const css = await v.page.request.get(SITE + '/assets/css/mm/inner.css').then((r) => r.text()).catch(() => '');
      await v.close();
      const off = mine.filter((b) => {
        const m = new RegExp('\\.mm-card--' + b.slug + '\\{--paint:(#[0-9A-Fa-f]{6})').exec(css);
        return !m || m[1].toLowerCase() !== b.paint.toLowerCase();
      }).map((b) => b.slug);
      check(off.length === 0, 'the colours are the theme\'s own (inner.css)' + (off.length ? ': differs for ' + off.join(', ') : ''));
    }
  }

  if (LIVE) {
    console.log('\nThe songs under test');
    for (const key of Object.keys(SONGS)) {
      const v = await visitor(browser, { without: true });
      const s = await v.open(SONGS[key].at);
      await v.close();
      const want = BOOKS.filter((b) => SONGS[key].tags.includes(b.slug)).map((b) => b.slug);
      const got = BOOKS.filter((b) => s.body.includes('tag-' + b.slug)).map((b) => b.slug);
      check(s.body.includes('mm-song') && want.join() === got.join(),
        `${SONGS[key].at} is still in ${want.join(' and ') || 'no songbook'}` + (want.join() === got.join() ? '' : ' (now ' + (got.join(', ') || 'none') + '): update SONGS'));
    }
  }

  console.log('\nWhich cover');
  for (const key of ['two', 'three', 'one', 'light']) {
    const v = await visitor(browser);
    const s = await v.open(SONGS[key].at);
    await v.close();
    const want = firstBook(SONGS[key].tags).slug;
    check(s.covers === 1 && s.slug === want, `a shared link to a song in ${SONGS[key].tags.filter(book).join(', ')} shows ${want}, the songbook the label named`);
  }
  for (const [key, via] of [['two', 'walking'], ['two', 'rowing'], ['three', 'field-forest'], ['three', 'originals'], ['three', 'dance-instrumentals'], ['light', 'originals']]) {
    const v = await visitor(browser);
    const t = await v.open(`/tag/${via}/`);
    const s = await v.open(SONGS[key].at);
    await v.close();
    check(t.last === via && t.covers === 0, `opening the ${via} songbook remembers it and puts no cover there`);
    check(s.covers === 1 && s.slug === via, `then a song in ${SONGS[key].tags.filter(book).join(', ')} shows ${via}`);
  }
  if (!LIVE) {
    // The real songbooks list every song on one page, so only a stand-in has a second page.
    const v = await visitor(browser);
    await v.open('/tag/rowing/page/2/');
    const s = await v.open(SONGS.two.at);
    await v.close();
    check(s.slug === 'rowing', 'a songbook\'s second page counts as that songbook');
  }
  {
    const v = await visitor(browser);
    await v.open('/tag/field-forest/');
    const s = await v.open(SONGS.two.at);
    await v.close();
    check(s.slug === 'walking' && s.last === 'field-forest', 'after a songbook the song is not in, the song shows the label\'s songbook and the memory stays');
  }
  {
    const v = await visitor(browser);
    await v.open('/tag/rowing/');
    const a = await v.open(ALBUM_PAGE);
    const h = await v.open('/');
    const s = await v.open(SONGS.two.at);
    await v.close();
    check(a.last === 'rowing' && h.last === 'rowing' && s.slug === 'rowing', 'an album\'s page and the homepage leave the memory alone');
  }
  {
    const v = await visitor(browser, { last: 'walking', pick: 'rowing' });
    const s = await v.open(SONGS.two.at);
    await v.close();
    check(s.slug === 'rowing', 'a free member sees their own songbook on a song in it, whatever they opened last');
  }
  {
    const v = await visitor(browser, { last: 'rowing', pick: 'field-forest' });
    const s = await v.open(SONGS.two.at);
    await v.close();
    check(s.slug === 'walking', 'on a song outside their songbook they see the label\'s songbook, which picker.js names in its line');
  }
  {
    const v = await visitor(browser, { blocked: true });
    const t = await v.open('/tag/rowing/');
    const s = await v.open(SONGS.two.at);
    await v.close();
    check(t.last === '(blocked)' && s.covers === 1 && s.slug === 'walking', 'a browser that refuses storage still gets the label\'s songbook');
    const e = await errorsAdded(browser, { blocked: true }, ['/tag/rowing/', SONGS.two.at]);
    check(e.added <= 0, 'and the block adds no script error there' + (e.added > 0 ? ': ' + e.withBlock.join(' | ') : ''));
  }

  console.log('\nThe page head');
  {
    const v = await visitor(browser);
    const s = await v.open(SONGS.two.at);
    await v.close();
    const b = book('walking');
    check(s.href === '/tag/walking/' && s.aria === b.name + ' songbook' && s.name === b.name, 'the cover links to its songbook and is named "' + b.name + ' songbook"');
    check(/^\/assets\/images\/mm\/pc-walking\.jpg\?v=\w+$/.test(s.img || '') && s.imgAlt === '', 'it shows the songbook\'s papercut, as decoration');
    check(s.labels.length === 0, 'the theme\'s songbook label is gone');
    check(s.hasBook && s.rowKids.join() === 'mm-book,mm-headtext' && s.textKids.join() === 'mm-titlerow,mm-crumb',
      'the cover comes first, then the title with Share, then the date line');
    check(s.share && !!s.h1 && !!s.date, 'the title, the Share button and the date are all still there');
    const e = await errorsAdded(browser, {}, ['/tag/rowing/', SONGS.two.at, SONGS.none.at, '/about/', '/']);
    check(e.added <= 0, 'the block adds no script error on a songbook, a song, a page or the homepage' + (e.added > 0 ? ': ' + e.withBlock.join(' | ') : ''));
  }
  {
    const v = await visitor(browser);
    const s = await v.open(SONGS.light.at);
    await v.close();
    check(s.paint.toLowerCase() === '#dcb970' && s.on.toLowerCase() === '#231f1b', 'the gold cover takes dark words');
  }
  {
    const v = await visitor(browser);
    const s = await v.open(SONGS.album.at);
    await v.close();
    check(s.slug === 'field-forest' && s.albums.length === 1 && /album/.test(s.albums[0]) && s.crumbKids.join() === 'mm-kicker,mm-meta',
      'a song on an album keeps its album label, beside the date: ' + (s.albums[0] || 'none'));
  }
  {
    const v = await visitor(browser, { twice: true });
    const s = await v.open(SONGS.two.at);
    await v.close();
    check(s.covers === 1 && s.rowKids.join() === 'mm-book,mm-headtext', 'the block pasted twice still draws one cover');
  }
  {
    const v = await visitor(browser, { late: true, last: 'rowing' });
    const s = await v.open(SONGS.album.at);
    const t = await v.open(SONGS.two.at);
    await v.close();
    check(s.covers === 1 && s.textKids.join() === 'mm-titlerow,mm-crumb' && s.albums.length === 1 && t.slug === 'rowing' && t.share,
      'pasted after the footer code instead, it still builds the same page head');
  }

  console.log('\nLeft alone');
  {
    const v = await visitor(browser, { last: 'walking' });
    const s = await v.open(SONGS.none.at);
    await v.close();
    check(s.covers === 0 && !s.hasBook && s.rowKids.length === 0 && !!s.date, 'a song in no songbook');
  }
  for (const [at, what] of [['/about/', 'the About page'], ['/', 'the homepage'], ['/tag/walking/', 'a songbook\'s own page']]) {
    const v = await visitor(browser, { last: 'rowing' });
    const s = await v.open(at);
    await v.close();
    check(s.covers === 0 && !s.hasBook && s.rowKids.length === 0, what);
  }

  if (!LIVE) return;

  console.log('\nHow it sits and reads');
  // One song for each cover: [song, songbook to show].
  const each = [['two', 'walking'], ['two', 'rowing'], ['light', 'gathering'], ['three', 'field-forest'], ['three', 'originals'], ['three', 'dance-instrumentals']];
  for (const [width, height, what] of [[390, 844, 'a phone'], [768, 1024, 'a tablet'], [1280, 900, 'a computer']]) {
    const bad = [];
    let note = '';
    let labelFrames = 0;
    for (const [key, slug] of each) {
      const v = await visitor(browser, { width, height, last: slug });
      const s = await v.open(SONGS[key].at);
      const m = await measure(v.page);
      await v.close();
      labelFrames += s.labelFrames;
      if (s.slug !== slug) bad.push(slug + ': wrong cover');
      if (!m.leftOfTitle) bad.push(slug + ': not left of the title');
      if (m.topGap > 12) bad.push(slug + ': top ' + m.topGap + 'px from the title\'s');
      if (!m.nameFits) bad.push(slug + ': name does not fit');
      if (m.nameSize < 14) bad.push(slug + ': name ' + m.nameSize + 'px');
      if (m.contrast < 4.5) bad.push(slug + ': contrast ' + m.contrast);
      if (!m.art) bad.push(slug + ': no art');
      if (m.pageOverflows) bad.push(slug + ': page wider than the window');
      if (slug === 'walking') note = `${m.width}x${m.height}px cover, ${m.nameSize}px name`;
    }
    check(bad.length === 0, `on ${what} (${width}px): every cover sits left of the title, its name fits and reads, its art loads` + (bad.length ? ': ' + bad.join('; ') : ` (${note})`));
    check(labelFrames === 0, `on ${what}: the cover is in place before the page is drawn, so the old label never shows` + (labelFrames ? `: ${labelFrames} frame${labelFrames === 1 ? '' : 's'} drawn with the label` : ''));
  }
  {
    const v = await visitor(browser, { width: 1280, height: 900 });
    await v.open(SONGS.two.at);
    // Tab until the cover has the focus, then read its outline.
    let outline = null;
    for (let i = 0; i < 60 && !outline; i++) {
      await v.page.keyboard.press('Tab');
      outline = await v.page.evaluate(() => {
        const a = document.activeElement;
        return a && a.classList.contains('mm-book') ? getComputedStyle(a).outlineStyle + ' ' + getComputedStyle(a).outlineWidth : null;
      });
    }
    await v.close();
    check(!!outline && /^solid/.test(outline) && parseFloat(outline.split(' ')[1]) >= 2, 'the Tab key reaches the cover and it shows a focus ring' + (outline ? '' : ': never reached'));
  }

  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  console.log('\nPictures in ' + SHOTS);
  const shots = [
    ['before', SONGS.two.at, { without: true, last: 'rowing' }],
    ['shared-link', SONGS.two.at, {}],
    ['from-rowing', SONGS.two.at, { last: 'rowing' }],
    ['gold', SONGS.light.at, {}],
    ['from-dance', SONGS.three.at, { last: 'dance-instrumentals' }],
    ['originals', SONGS.three.at, { last: 'originals' }],
    ['album', SONGS.album.at, {}],
    ['locked-before', LOCKED, { without: true, last: 'rowing' }],
    ['locked', LOCKED, { last: 'rowing' }],
    ['no-songbook', SONGS.none.at, {}],
  ];
  for (const [width, height] of [[390, 844], [1280, 900]]) {
    for (const [name, at, opts] of shots) {
      const v = await visitor(browser, { width, height, ...opts });
      await v.open(at);
      await v.page.evaluate(async () => {
        await document.fonts.ready;
        const img = document.querySelector('.mm-book img');
        if (img && !img.complete) await new Promise((r) => { img.onload = img.onerror = r; });
      });
      await v.page.waitForTimeout(600);
      const file = path.join(SHOTS, `${name}-${width}.png`);
      await v.page.screenshot({ path: file });
      await v.close();
      console.log('  ' + file);
    }
  }
}

const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'], proxy: LIVE && proxy ? { server: proxy } : undefined });
try {
  await run(browser);
} finally {
  await browser.close();
}
console.log(failures ? `\n${failures} check${failures === 1 ? '' : 's'} failed.` : '\nAll checks passed.');
process.exit(failures ? 1 : 0);
