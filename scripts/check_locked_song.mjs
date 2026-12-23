#!/usr/bin/env node
// Checks what a reader sees in place of a song they cannot open (theme/partials/content-cta.hbs),
// on a local Ghost that runs the theme from this repo.
//
//     node scripts/check_locked_song.mjs                        # the checks
//     node scripts/check_locked_song.mjs --shots /tmp/locked    # and pictures
//
// Before it: start the local Ghost and run scripts/local_ghost_setup.mjs. The steps are in
// docs/theme.md, "Test a theme change on a local Ghost". Nothing here touches movingmusic.works.
//
// It opens one test song for each case, on a phone and on a computer:
//   - signed out, a song in one songbook: the sentence names that songbook
//   - signed out, a song in two or three songbooks: the sentence names one, the first in
//     homepage order
//   - signed out, a song with an open tag (free, courage, nasc): any free account opens it
//   - signed out, a song in no songbook, and a paid song: the membership
//   - signed out, a song with a part above the cut: that part shows, then the sentence
//   - signed out, a public song: no sentence, the song's words show
//   - a free member on a paid song: the membership, and no sign-in link
//   - a paid member: every song opens
// For each locked song it also checks the look: no border, background or padding, the song's
// own type, a button at least 44px tall, 4.5:1 contrast, no sideways scroll.
//
// The local site has none of the live site's code injection, so picker.js is not loaded. The
// picker's own line, for a free member on a song outside their songbook, is not covered here.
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
const DIR = process.env.GHOST_LOCAL_DIR || path.join(os.homedir(), 'ghost-local');
const STATE = path.join(DIR, 'test-site.json');
const MIN = 4.5;
const shotsAt = process.argv.indexOf('--shots');
const SHOTS = shotsAt > -1 ? process.argv[shotsAt + 1] : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
if (!fs.existsSync(STATE)) { console.error(`No ${STATE}. Run scripts/local_ghost_setup.mjs first.`); process.exit(2); }
const members = JSON.parse(fs.readFileSync(STATE, 'utf8')).members;

const FREE = (book) => ({ line: `Sign up for a free account and choose ${book} as your free songbook.`, button: 'Sign up free', portal: 'signup' });
const OPEN = { line: 'Sign up for a free account to see this song.', button: 'Sign up free', portal: 'signup' };
const JOIN = { line: 'This song comes with a membership.', button: "Join Bennett's Songbook", portal: 'signup' };
const SIGNED_OUT = {
  't-walking': FREE('Walking & Jogging'),
  't-rowing': FREE('Shanties and Chanteys for Rowing, Paddling & Sailing'),
  't-gathering': FREE('Home, Gathering & Lullabies'),
  't-field': FREE('Field & Forest'),
  't-originals': FREE('Original Worksongs, Bluegrass & Country'),
  't-dance': FREE('Dance & Instrumentals'),
  't-love': FREE('Love Songs'),
  't-maine': FREE('The Maine Course'),
  't-maine-love': FREE('Love Songs'),
  't-love-two': FREE('Original Worksongs, Bluegrass & Country'),
  't-two': FREE('Walking & Jogging'), // tagged Originals first; homepage order still decides
  't-three': FREE('Shanties and Chanteys for Rowing, Paddling & Sailing'),
  't-open-courage': OPEN,
  't-open-nasc': OPEN,
  't-open-free': OPEN,
  't-none': JOIN,
  't-paid': JOIN,
  't-preview': FREE('Home, Gathering & Lullabies'),
  't-public': null, // open to everyone
};
const PICTURES = ['t-walking', 't-originals', 't-open-courage', 't-none', 't-preview'];

let pass = 0, fail = 0;
function ok(name, cond, extra = '') {
  if (cond) pass++; else fail++;
  console.log((cond ? '  ok    ' : '  FAIL  ') + name + (!cond && extra ? '\n          ' + extra : ''));
}

const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const browser = await chromium.launch({
  executablePath: process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined),
  args: ['--no-sandbox'],
  proxy: proxy ? { server: proxy, bypass: '127.0.0.1,localhost' } : undefined,
});

async function reader(size, who) {
  const ctx = await browser.newContext({ viewport: size === 'phone' ? { width: 390, height: 844 } : { width: 1280, height: 900 }, deviceScaleFactor: 2 });
  // Stripe and the member event calls are not needed, and nothing may reach the live site or its worker.
  await ctx.route('**/*', (route) => (/workers\.dev|ghost\.io|movingmusic\.works|stripe\.com|\/members\/api\/(events|feedback)/.test(route.request().url()) ? route.abort() : route.continue()));
  if (who) {
    const p = await ctx.newPage();
    await p.goto(members[who].url.replace('http://localhost:2368', BASE), { waitUntil: 'load' });
    await p.waitForTimeout(500);
    await p.close();
  }
  return ctx;
}

async function open(ctx, slug) {
  const page = await ctx.newPage();
  const res = await page.goto(`${BASE}/${slug}/`, { waitUntil: 'load' });
  await page.waitForTimeout(400);
  const d = await page.evaluate(() => {
    const content = document.querySelector('.gh-content');
    const cta = document.querySelector('.gh-content .single-cta');
    const text = (el) => (el ? (el.innerText || '').replace(/\s+/g, ' ').trim() : null);
    const out = {
      hasCta: !!cta,
      words: /Walk along, talk along/.test(content ? content.innerText : ''),
      preview: /above the cut/.test(content ? content.innerText : ''),
      chip: text(document.querySelector('.mm-crumb .mm-kicker')),
      sideways: document.documentElement.scrollWidth > innerWidth,
    };
    if (!cta) return out;
    const line = cta.querySelector('.single-cta-line'), btn = cta.querySelector('.single-cta-button'), foot = cta.querySelector('.single-cta-footer');
    const parts = [...cta.children].map((c) => c.tagName.toLowerCase() + '.' + c.className.split(' ').filter((k) => k !== 'gh-portal-close').join('.')).join(' ');
    // Not this theme's markup (Edition's stock box, say): report what is there and stop.
    if (!line || !btn) return Object.assign(out, { other: true, line: text(cta.querySelector('h2, p')), parts });
    const cs = getComputedStyle(cta), ls = getComputedStyle(line);
    const rgb = (s) => s.match(/[\d.]+/g).slice(0, 3).map(Number);
    const lum = (c) => c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
    const ratio = (a, b) => { const [x, y] = [lum(rgb(a)), lum(rgb(b))].sort((p, q) => q - p); return +((x + 0.05) / (y + 0.05)).toFixed(2); };
    const ground = getComputedStyle(cta.closest('.mm-island')).backgroundColor;
    return Object.assign(out, {
      line: text(line), button: text(btn), portal: btn.dataset.portal,
      signin: foot ? text(foot) : null, signinPortal: foot ? foot.dataset.portal : null,
      parts, // Portal adds gh-portal-close to what it wires up; it is left out of parts
      wired: [...cta.querySelectorAll('[data-portal]')].every((b) => b.classList.contains('gh-portal-close')),
      box: [cs.borderTopWidth, cs.borderBottomWidth, cs.borderLeftWidth, cs.padding].join(' '), ground: cs.backgroundColor, align: cs.textAlign,
      type: ls.fontFamily.split(',')[0].replace(/"/g, '') + ' ' + ls.fontSize,
      buttonHeight: Math.round(btn.getBoundingClientRect().height),
      contrast: { line: ratio(ls.color, ground), signin: foot ? ratio(getComputedStyle(foot).color, ground) : null, button: ratio(getComputedStyle(btn).color, getComputedStyle(btn).backgroundColor) },
      afterPreview: !!(cta.previousElementSibling && /above the cut/.test(cta.previousElementSibling.innerText || '')),
    });
  });
  return { page, status: res.status(), d };
}

for (const size of ['phone', 'desk']) {
  console.log(`\nSigned out, ${size === 'phone' ? 'phone (390px)' : 'computer (1280px)'}`);
  const ctx = await reader(size, null);
  for (const [slug, want] of Object.entries(SIGNED_OUT)) {
    const { page, status, d } = await open(ctx, slug);
    if (status !== 200) { ok(`/${slug}/ loads`, false, 'status ' + status); await page.close(); continue; }
    if (!want) {
      ok(`/${slug}/: a public song shows its words and no sentence`, !d.hasCta && d.words, JSON.stringify(d));
    } else if (!d.hasCta || d.other) {
      ok(`/${slug}/: "${want.line}"`, false, d.hasCta ? `the page holds other markup: ${d.parts} ("${d.line}")` : 'no sentence on the page; words shown: ' + d.words);
    } else {
      ok(`/${slug}/: "${want.line}"`, d.line === want.line, 'got: ' + d.line);
      ok(`/${slug}/: the button says "${want.button}" and opens ${want.portal}; the sign-in link follows`, d.button === want.button && d.portal === want.portal && d.signin === 'Already have an account? Sign in' && d.signinPortal === 'signin' && d.wired, JSON.stringify([d.button, d.portal, d.signin, d.signinPortal, d.wired]));
      ok(`/${slug}/: one sentence, one button, one link; the song's words stay hidden`, d.parts === 'p.single-cta-line button.button.single-cta-button button.button-text.single-cta-footer' && !d.words, d.parts + ' words shown: ' + d.words);
      ok(`/${slug}/: no box, the song's type, a button ${d.buttonHeight}px tall, no sideways scroll`, d.box === '0px 0px 0px 0px' && /rgba\(0, 0, 0, 0\)|transparent/.test(d.ground) && d.align === 'left' && d.type === 'EB Garamond 19.2px' && d.buttonHeight >= 44 && !d.sideways, JSON.stringify([d.box, d.ground, d.align, d.type, d.buttonHeight, d.sideways]));
      ok(`/${slug}/: contrast ${d.contrast.line} for the sentence, ${d.contrast.signin} for the sign-in link, ${d.contrast.button} for the button`, d.contrast.line >= MIN && d.contrast.signin >= MIN && d.contrast.button >= MIN);
      if (slug === 't-preview') ok(`/${slug}/: the part above the cut shows, and the sentence comes after it`, d.preview && d.afterPreview);
      ok(`/${slug}/: no songbook is named above the title`, d.chip === null, 'chip: ' + d.chip);
    }
    if (SHOTS && PICTURES.includes(slug)) await page.screenshot({ path: path.join(SHOTS, `${size}-${slug}.png`) });
    await page.close();
  }
  await ctx.close();
}

console.log('\nA free member, phone');
{
  const ctx = await reader('phone', 'free');
  let r = await open(ctx, 't-walking');
  ok('/t-walking/: the song opens, with no sentence (Ghost gives a free member the song; the picker does the rest on the live site)', !r.d.hasCta && r.d.words, JSON.stringify(r.d));
  await r.page.close();
  r = await open(ctx, 't-paid');
  ok('/t-paid/: "This song comes with a membership.", the button opens the plans, and there is no sign-in link', r.d.hasCta && !r.d.other && r.d.line === JOIN.line && r.d.button === JOIN.button && r.d.portal === 'account/plans' && r.d.signin === null && !r.d.words, JSON.stringify(r.d));
  if (SHOTS) await r.page.screenshot({ path: path.join(SHOTS, 'phone-free-member-t-paid.png') });
  await r.page.close();
  await ctx.close();
}

console.log('\nA paid member, phone');
{
  const ctx = await reader('phone', 'paid');
  for (const slug of ['t-paid', 't-walking', 't-none']) {
    const r = await open(ctx, slug);
    ok(`/${slug}/: the song opens, with no sentence`, !r.d.hasCta && r.d.words, JSON.stringify(r.d));
    await r.page.close();
  }
  await ctx.close();
}

await browser.close();
console.log(`\n${pass + fail} checks. ${fail ? fail + ' failed.' : 'All passed.'}`);
process.exit(fail ? 1 : 0);
