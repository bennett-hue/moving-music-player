#!/usr/bin/env node
// Opens the Chorus page in headless Chrome and checks what chorus.js draws and does.
//
// Run it after any change to chorus.js, ghost/chorus.card.html or worker/chorus.js:
//
//     node scripts/check_chorus_page.mjs                      # the checks
//     node scripts/check_chorus_page.mjs --live --shots /tmp/chorus   # and pictures on the real page
//
// The page talks to the real worker code (worker/chorus.js), run inside this script. Ghost,
// Google Calendar and KV are the stand-ins from worker/test/fakes.js, so no member, label,
// RSVP or calendar is touched, and nothing is sent to the live worker.
//
// Without --live the page is scripts/fixtures/chorus-page.html: the Chorus page's structure
// and the theme's own script, with no CSS. Nothing leaves this machine.
//
// With --live the page is the real movingmusic.works/chorus/, fetched over the network, with
// ghost/chorus.card.html put where it will sit. The site's analytics script is blocked. The
// signed-in pictures use a stand-in header: Ghost draws the real one only for a real member.
//
// Needs Playwright (npm i -g playwright, or NODE_PATH pointing at it) and Chrome. Set CHROME
// to the browser's path if Playwright has none of its own.

import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { chorus, forget } from '../worker/chorus.js';
import { fakeKV, fakeGhost, makeKeys, entitlementToken } from '../worker/test/fakes.js';
import { calendar, vevent, stamp, HOUR, DAY } from '../worker/test/fixtures.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SITE = 'https://movingmusic.works';
const PAGE = SITE + '/chorus/';
const WORKER = 'https://mmp-sync.bennett-727.workers.dev';
const args = process.argv.slice(2);
const LIVE = args.includes('--live');
const SHOTS = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : '';
const CHROME = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined);

const UUID = {
  ann: '11111111-1111-4111-8111-111111111111',
  bo: '22222222-2222-4222-8222-222222222222',
  lead: '33333333-3333-4333-8333-333333333333',
};
const PEOPLE = {
  ann: { name: 'Ann Rower', email: 'ann@example.com' },
  bo: { name: 'Bo Stacker', email: 'bo@example.com' },
  lead: { name: 'Lee Leader', email: 'lee@example.com' },
};

let failures = 0;
function check(ok, what) {
  if (!ok) failures++;
  console.log((ok ? '  ok    ' : '  FAIL  ') + what);
}

// ---------------------------------------------------------------- the stand-in back end

// 10am Eastern on the day `days` from now, as a UTC stamp. Winter and summer differ by an
// hour, which does not matter to these checks.
function at(days, hour = 10, minutes = 0) {
  const d = new Date(Date.now() + days * DAY);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), hour + 5, minutes);
}

function sampleCalendar() {
  return calendar([
    vevent({ uid: 'wood@sample', title: 'Wood stacking', where: "Quill's End Farm\\, Penobscot",
      lines: ['DTSTART:' + stamp(at(3, 14)), 'DTEND:' + stamp(at(3, 16))], desc: 'Bring gloves.' }),
    vevent({ uid: 'walk@sample', title: 'Song walk', where: 'Footbridge\\, Belfast',
      lines: ['DTSTART:' + stamp(at(5, 7, 30)), 'DTEND:' + stamp(at(5, 8, 30))] }),
    vevent({ uid: 'shop@sample', title: "Workshop: Swedish FolkA'ppella Singing", where: 'Bagaduce Music\\, Blue Hill',
      lines: ['DTSTART:' + stamp(at(9, 15)), 'DTEND:' + stamp(at(9, 17))], desc: 'Sign up: https://bagaducemusic.org/' }),
    vevent({ uid: 'class@sample', title: 'Class row', where: 'COA dock\\, Bar Harbor',
      lines: ['DTSTART:' + stamp(at(11, 16, 10)), 'DTEND:' + stamp(at(11, 17, 30))], desc: 'No RSVP\\nEnrolled students only.' }),
    vevent({ uid: 'tip@sample', title: 'Balsam tipping', where: 'Mount Desert Island',
      lines: ['DTSTART:' + stamp(at(40, 15, 30)), 'DTEND:' + stamp(at(40, 17))] }),
  ]);
}

async function backend() {
  forget();
  const b = { kv: fakeKV(), ghost: fakeGhost(), keys: await makeKeys('page-check'), ics: sampleCalendar(), icsStatus: 200, after: [] };
  b.ghost.add(UUID.ann, PEOPLE.ann.name, PEOPLE.ann.email, ['pick:rowing']);
  b.ghost.add(UUID.bo, PEOPLE.bo.name, PEOPLE.bo.email);
  b.ghost.add(UUID.lead, PEOPLE.lead.name, PEOPLE.lead.email, ['Chorus'], 'Chorus leader');
  b.env = { MMP_KV: b.kv, GHOST_ADMIN_KEY: 'abc123:' + '0f'.repeat(32), GHOST_ADMIN_HOST: 'https://ghost.test', CHORUS_CALENDAR_ICS: 'https://cal.test/basic.ics' };
  // What the worker itself fetches: the site's keys, the calendar, Ghost.
  globalThis.fetch = (url, init = {}) => {
    const u = String(url);
    if (u === SITE + '/members/.well-known/jwks.json') return Promise.resolve(Response.json({ keys: [b.keys.jwk] }));
    if (u === 'https://cal.test/basic.ics') return Promise.resolve(new Response(b.ics, { status: b.icsStatus }));
    if (u.startsWith('https://ghost.test/ghost/api/admin/')) return b.ghost.handle(u, init);
    return Promise.reject(new Error('unexpected fetch ' + u));
  };
  b.labels = (who) => b.ghost.members.find((m) => m.uuid === UUID[who]).labels.map((l) => l.name);
  b.rsvps = () => [...b.kv.m.keys()].filter((k) => k.startsWith('chorus:rsvp:'));
  return b;
}

// ---------------------------------------------------------------- the page

const card = fs.readFileSync(path.join(ROOT, 'ghost/chorus.card.html'), 'utf8');
const script = fs.readFileSync(path.join(ROOT, 'chorus.js'), 'utf8');
const VISITOR_HEAD = '<a class="mm-login mm-login--head" href="#/portal/signin" data-portal="signin">Log in</a>\n<a class="mm-sub" href="#/portal/signup" data-portal="signup">Sign up</a>';
const MEMBER_HEAD = '<a class="mm-sub" href="#/portal/account" data-portal="account">Account</a>';

// One line of the hand-typed list, the way Bennett types them: "Wed Dec 16, 3pm. What, where".
function typedLine(days, text) {
  const d = new Date(Date.now() + days * DAY);
  const day = d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).replace(',', '');
  return '<li>' + day + ', 3pm. ' + text + '</li>';
}

function standIn(member, typedFuture) {
  const typed = [typedLine(-20, 'Potato harvest, Quill\'s End Farm, Penobscot.'), typedLine(-9, '<a href="https://example.org/rows">Singing row</a>, Belfast harbor')];
  if (typedFuture) typed.push(typedLine(2, '<a href="https://example.org/sing">Song circle</a>, Blue Hill'));
  // The theme reads the year from the heading and counts up when the months wrap.
  const year = new Date(Date.now() - 20 * DAY).getFullYear();
  return fs.readFileSync(path.join(ROOT, 'scripts/fixtures/chorus-page.html'), 'utf8')
    .replace('{{HEAD}}', () => (member ? MEMBER_HEAD : VISITOR_HEAD))
    .replace('{{CARD}}', () => card)
    .replace('{{YEAR}}', () => String(year))
    .replace('{{TYPED}}', () => typed.join(''));
}

// The real page, with the card where it will sit. For a member, the parts Ghost leaves out
// or swaps for a signed-in reader are taken out or stood in for.
function liveWith(html, member, opts) {
  let h = html.replace('<h2 id="autumn-2026">', card + '<h2 id="autumn-2026">');
  if (!h.includes('id="mm-chorus"')) throw new Error('the live page has no "Autumn 2026" heading to put the card above');
  if (opts.moved) h = h.replace(/<li>(?:Wed|Thu|Fri|Sat) Dec 1[6-9],.*?<\/li>/g, '');
  if (member) {
    h = h.replace(/<a class="mm-login mm-login--nav"[^>]*>.*?<\/a>/s, '')
      .replace(/<a class="mm-login mm-login--head"[^>]*>.*?<\/a>\s*<a class="mm-sub"[^>]*>.*?<\/a>/s, MEMBER_HEAD)
      .replace(/<div class="kg-card kg-signup-card.*?<\/form>.*?<\/div>\s*<\/div>\s*<\/div>/s, '')
      .replace(/<section class="mm-band">.*?<\/section>/s, '');
  }
  return h;
}

async function open(browser, b, { who = null, width = 1280, height = 900, typedFuture = false, liveHtml = null, moved = true, keep = null } = {}) {
  const context = keep || await browser.newContext({ viewport: { width, height }, ignoreHTTPSErrors: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message)));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR/.test(m.text())) errors.push(m.text()); });
  const member = who ? { uuid: UUID[who], email: PEOPLE[who].email, name: PEOPLE[who].name, firstname: PEOPLE[who].name.split(' ')[0],
    avatar_image: null, subscribed: true, paid: false, status: 'free', subscriptions: [], enable_comment_notifications: true,
    newsletters: [{ id: 'n1', name: "Bennett's Songbook" }] } : null;
  const state = { member, workerDown: false };

  await context.unroute('**/*').catch(() => {});
  await context.route('**/*', async (route) => {
    const req = route.request();
    const url = req.url();
    try {
      if (url === PAGE) {
        return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: liveHtml ? liveWith(liveHtml, !!state.member, { moved }) : standIn(!!state.member, typedFuture) });
      }
      if (url.startsWith(SITE + '/members/api/member')) {
        return state.member ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(state.member) }) : route.fulfill({ status: 204, body: '' });
      }
      if (url.startsWith(SITE + '/members/api/entitlements')) {
        if (!state.member) return route.fulfill({ status: 204, body: '' });
        const t = await entitlementToken(b.keys, SITE, { sub: state.member.email, member_uuid: state.member.uuid });
        return route.fulfill({ status: 200, contentType: 'text/plain', body: t });
      }
      if (url.startsWith(WORKER + '/chorus/')) {
        if (state.workerDown) return route.abort();
        const headers = await req.allHeaders();
        const r = await chorus(new Request(url, { method: req.method(), headers, body: req.postData() || undefined }), b.env, { waitUntil: (p) => b.after.push(p) });
        const out = {};
        r.headers.forEach((v, k) => { out[k] = v; });
        return route.fulfill({ status: r.status, headers: out, body: await r.text() });
      }
      if (/cdn\.jsdelivr\.net\/gh\/bennett-hue\/moving-music-player@[^/]+\/chorus\.js/.test(url)) {
        return route.fulfill({ status: 200, contentType: 'application/javascript', body: script });
      }
      if (!liveHtml) return route.abort();
      // The real page: never count this visit, and keep the songbook picker out of the pictures.
      if (/ghost-stats|member-attribution|\/\.ghost\/analytics\/|js\.stripe\.com/.test(url)) return route.abort();
      if (state.member && /\/picker\.js/.test(url)) return route.abort();
      if (url.startsWith(WORKER)) return route.abort();
      return route.continue();
    } catch (e) {
      console.log('  route error', url, e && e.message);
      return route.abort();
    }
  });

  await page.goto(PAGE, { waitUntil: liveHtml ? 'networkidle' : 'load', timeout: 60000 });
  await page.waitForFunction(() => !!document.getElementById('mm-chorus') && !!document.getElementById('mm-chorus').getAttribute('data-v'), null, { timeout: 15000 });
  return { context, page, errors, state };
}

const settle = (page, ms = 250) => page.waitForTimeout(ms);
const text = (page, sel) => page.locator(sel).first().innerText().catch(() => '');
const count = (page, sel) => page.locator(sel).count();
const row = (page, title) => page.locator('.mm-ch-coming li.mm-ch-row', { hasText: title }).first();
// Bennett, Dec 6, 2026: the page does not say how many are coming. True when no number
// of people shows anywhere the script draws.
const noCount = (page) => page.evaluate(() => {
  const drawn = [...document.querySelectorAll('.mm-ch-coming, .mm-ch-nextup, #mm-chorus-panel')].map((n) => n.innerText).join(' ');
  return !document.querySelector('.mm-ch-count') && !/\b\d+\s+(?:coming|going|people|singers|members)\b/i.test(drawn);
});

// ---------------------------------------------------------------- the checks

async function checks(browser) {
  let b, v;

  console.log('\nA visitor');
  b = await backend();
  v = await open(browser, b, { typedFuture: true });
  await v.page.waitForSelector('.mm-ch-coming');
  check((await text(v.page, '.mm-ch-nextup .mm-nextup-ttl')) === 'Wood stacking', 'Next up shows the first event, as its title');
  check((await text(v.page, '.mm-ch-nextup .mm-nextup-where')) === "Quill's End Farm, Penobscot", 'and its place');
  check(await v.page.locator('.mm-nextup:not(.mm-ch-nextup)').evaluate((n) => n.hidden), 'the theme\'s own Next up, from the typed list, steps aside');
  check((await count(v.page, '.mm-ch-coming li.mm-ch-row')) === 5, 'Coming up lists the five events');
  check((await count(v.page, '.mm-ch-coming li.mm-ev-month')) === 2 || (await count(v.page, '.mm-ch-coming li.mm-ev-month')) === 3, 'under month headings');
  check((await row(v.page, 'Wood stacking').locator('.mm-ch-btn').innerText()) === 'I’m coming', 'an event that takes RSVPs has "I\'m coming"');
  check((await row(v.page, 'Wood stacking').locator('.mm-ch-note').innerText()) === 'Bring gloves.', 'and its note');
  check((await text(v.page, '.mm-ch-coming .mm-ch-how')) === 'Tap I’m coming on an event. Only Bennett sees who is coming.', 'the list says who sees a tap');
  check((await row(v.page, 'Workshop').locator('a.mm-ch-out').getAttribute('href')) === 'https://bagaducemusic.org/', 'a sign-up event links out');
  check((await row(v.page, 'Workshop').locator('.mm-ch-btn').count()) === 0, 'and has no "I\'m coming"');
  check((await row(v.page, 'Class row').locator('.mm-ch-go').count()) === 0, 'a No RSVP event has neither');
  check(await v.page.locator('.mm-chorus-side').evaluate((n) => n.hidden), 'no member panel for a visitor');
  await row(v.page, 'Song walk').locator('.mm-ch-btn').click();
  await settle(v.page);
  check((await row(v.page, 'Song walk').locator('.mm-ch-msg').innerText()).startsWith('Sign up free or log in'), 'a visitor\'s tap asks them to sign up');
  check((await v.page.evaluate(() => location.hash)) === '#/portal/signup', 'and opens the sign-up window');
  const kept = await v.page.evaluate(() => JSON.parse(localStorage.getItem('mm_chorus_intent') || 'null'));
  check(kept && /^ev_/.test(kept.event), 'the tap is kept in the browser');
  await v.page.locator('.gh-content > p a[href$="#/portal/signup"]').click();
  check((await v.page.evaluate(() => JSON.parse(localStorage.getItem('mm_chorus_intent')).event)) === kept.event, 'the page\'s Sign up link does not replace it');
  check(b.rsvps().length === 0 && b.ghost.puts === 0, 'nothing is saved for a visitor');
  check(v.errors.length === 0, 'no script errors' + (v.errors.length ? ': ' + v.errors.join(' | ') : ''));

  console.log('\nThe same browser, back and signed in');
  await v.page.close();
  let m = await open(browser, b, { who: 'bo', keep: v.context });
  await m.page.waitForSelector('#mm-chorus-panel');
  await m.page.waitForFunction(() => { const x = document.querySelector('.mm-ch-coming'); return x && /You’re coming/.test(x.innerText); }, null, { timeout: 8000 }).catch(() => {});
  check((await row(m.page, 'Song walk').locator('.mm-ch-btn').innerText()) === 'You\u2019re coming', 'the kept tap is finished: "You\'re coming"');
  check(await noCount(m.page), 'and the page does not say how many are coming');
  check(b.labels('bo').includes('Chorus'), 'the member has the Chorus label in Ghost');
  check((await text(m.page, '#mm-chorus-panel')).includes('You’re in the chorus.'), 'the panel says they are in');
  check((await m.page.evaluate(() => localStorage.getItem('mm_chorus_intent'))) === null, 'the kept tap is used up');
  await m.page.waitForSelector('.mm-ch-coming .mm-ch-said', { timeout: 5000 }).catch(() => {});
  check((await row(m.page, 'Song walk').locator('.mm-ch-said').innerText().catch(() => '')).startsWith('From your tap before you signed in.'), 'and the page says what it did');
  check(m.errors.length === 0, 'no script errors' + (m.errors.length ? ': ' + m.errors.join(' | ') : ''));
  await m.context.close();

  console.log('\nA tap kept too long');
  // Three hours on, someone signs in on that browser. The old tap is not theirs to inherit.
  v = await open(browser, b);
  await v.page.waitForSelector('.mm-ch-coming');
  const balsam = await row(v.page, 'Balsam tipping').locator('.mm-ch-btn').getAttribute('data-go');
  await v.page.evaluate((key) => localStorage.setItem('mm_chorus_intent', JSON.stringify({ event: key, at: Date.now() - 3 * 3600 * 1000 })), balsam);
  await v.page.close();
  m = await open(browser, b, { who: 'ann', keep: v.context });
  await m.page.waitForSelector('#mm-chorus-panel');
  await settle(m.page, 600);
  check(b.rsvps().filter((k) => k.endsWith(UUID.ann)).length === 0 && !b.labels('ann').includes('Chorus'), 'is dropped: no RSVP and no joining');
  await m.context.close();

  console.log('\nA member who has not joined');
  m = await open(browser, b, { who: 'ann' });
  await m.page.waitForSelector('#mm-chorus-panel');
  check(!(await m.page.locator('.mm-chorus-side').evaluate((n) => n.hidden)), 'the side panel shows');
  check((await count(m.page, '#mm-chorus-panel [data-act="join"]')) === 1, 'with Join the chorus');
  await m.page.locator('#mm-chorus-panel [data-act="join"]').click();
  await m.page.waitForFunction(() => /You’re in the chorus/.test(document.getElementById('mm-chorus-panel').innerText));
  check(JSON.stringify(b.labels('ann')) === JSON.stringify(['pick:rowing', 'Chorus']), 'Join adds the Chorus label and keeps the others');
  check((await m.page.locator('#mm-chorus-panel a', { hasText: 'Chorus board' }).getAttribute('href')) === '/chorus-board/', 'the panel links to the board');
  check((await m.page.locator('#mm-chorus-panel a', { hasText: 'Google' }).getAttribute('href')).startsWith('https://calendar.google.com/calendar/render?cid='), 'and to the calendar for Google');
  check((await m.page.locator('#mm-chorus-panel a', { hasText: 'Apple or Outlook' }).getAttribute('href')).startsWith('webcal://calendar.google.com/calendar/ical/'), 'and for Apple or Outlook');
  await row(m.page, 'Wood stacking').locator('.mm-ch-btn').click();
  await m.page.waitForFunction(() => document.querySelectorAll('.mm-ch-coming .mm-ch-btn[data-going]:not([aria-disabled])').length === 1);
  check((await row(m.page, 'Wood stacking').locator('.mm-ch-btn').innerText()) === 'You’re coming', '"I\'m coming" turns to "You\'re coming"');
  check(await noCount(m.page), 'with no count beside it');
  check((await text(m.page, '.mm-ch-nextup .mm-ch-btn')) === 'You’re coming', 'Next up shows the same answer');
  check(await m.page.evaluate(() => document.activeElement && document.activeElement.getAttribute('data-go') !== null), 'the button keeps the keyboard focus');
  await row(m.page, 'Wood stacking').locator('.mm-ch-btn').click();
  await m.page.waitForFunction(() => document.querySelectorAll('.mm-ch-coming .mm-ch-btn[data-going]').length === 0 && !document.querySelector('.mm-ch-coming .mm-ch-btn[aria-disabled]'));
  check(b.rsvps().filter((k) => k.endsWith(UUID.ann)).length === 0, 'a second tap takes it back');
  await row(m.page, 'Balsam tipping').locator('.mm-ch-btn').click();
  await m.page.waitForFunction(() => document.querySelectorAll('.mm-ch-coming .mm-ch-btn[data-going]:not([aria-disabled])').length === 1);
  await m.page.locator('#mm-chorus-panel [data-act="ask-leave"]').click();
  check((await text(m.page, '#mm-chorus-panel .mm-ch-leave')).startsWith('Leave the chorus and take back your RSVPs?'), 'Leave asks first');
  check(b.labels('ann').includes('Chorus'), 'and changes nothing yet');
  await m.page.locator('#mm-chorus-panel [data-act="stay"]').click();
  check((await count(m.page, '#mm-chorus-panel [data-act="ask-leave"]')) === 1, 'No, stay puts the link back');
  await m.page.locator('#mm-chorus-panel [data-act="ask-leave"]').click();
  await m.page.locator('#mm-chorus-panel [data-act="leave"]').click();
  await m.page.waitForSelector('#mm-chorus-panel [data-act="join"]');
  check(!b.labels('ann').includes('Chorus') && b.labels('ann').includes('pick:rowing'), 'Yes, leave takes the Chorus label off and keeps the others');
  check(b.rsvps().filter((k) => k.endsWith(UUID.ann)).length === 0, 'and drops the member\'s RSVPs');
  check((await count(m.page, '.mm-ch-coming .mm-ch-btn[data-going]')) === 0, 'and every button goes back to "I\'m coming"');

  console.log('\nWhen Ghost is down');
  b.ghost.down = true;
  await row(m.page, 'Wood stacking').locator('.mm-ch-btn').click();
  await m.page.waitForSelector('.mm-ch-coming .mm-ch-msg');
  check((await row(m.page, 'Wood stacking').locator('.mm-ch-msg').innerText()) === 'That did not work. Try again in a minute.', 'the row says so');
  check((await row(m.page, 'Wood stacking').locator('.mm-ch-btn').innerText()) === 'I\u2019m coming', 'and the button goes back');
  b.ghost.down = false;
  check(m.errors.length === 0, 'no script errors' + (m.errors.length ? ': ' + m.errors.join(' | ') : ''));
  await m.context.close();

  console.log('\nA leader');
  m = await open(browser, b, { who: 'lead' });
  await m.page.waitForSelector('.mm-ch-who');
  check((await count(m.page, '.mm-ch-who')) === 1, 'sees Who\'s coming on the event with an RSVP');
  await m.page.locator('.mm-ch-who summary').click();
  check((await m.page.locator('.mm-ch-who li a').first().getAttribute('href')) === 'mailto:bo@example.com', 'with the name, linked to the email');
  check((await text(m.page, '.mm-ch-who li')) === 'Bo Stacker', 'by name');
  check((await text(m.page, '.mm-ch-who summary')) === 'Who’s coming' && (await noCount(m.page)), 'and no number, for a leader either');
  await m.context.close();
  m = await open(browser, b, { who: 'ann' });
  await m.page.waitForSelector('#mm-chorus-panel');
  await settle(m.page, 400);
  check((await count(m.page, '.mm-ch-who')) === 0 && (await noCount(m.page)), 'another member sees no names and no count');
  await m.context.close();

  console.log('\nOn a phone');
  m = await open(browser, b, { who: 'bo', width: 390, height: 844 });
  await m.page.waitForSelector('#mm-chorus-panel');
  check(await m.page.evaluate(() => { const c = document.querySelector('.mm-ch-coming'); return !!c && c.nextElementSibling === document.getElementById('mm-chorus-panel'); }), 'the member\'s panel sits right under the list');
  check(await m.page.locator('.mm-chorus-side').evaluate((n) => n.hidden), 'and the empty side column stays hidden');
  await m.page.setViewportSize({ width: 1280, height: 900 });
  await settle(m.page);
  check(await m.page.evaluate(() => !!document.querySelector('.mm-chorus-panel > #mm-chorus-panel')), 'on a wide window it moves to the side column');
  check(!(await m.page.locator('.mm-chorus-side').evaluate((n) => n.hidden)), 'which then shows');
  await m.context.close();

  console.log('\nThe calendar');
  b = await backend();
  b.ics = calendar([vevent({ uid: 'x@sample', title: '<img src=x onerror="document.title=1"> & <b>bold</b>', where: 'Here',
    lines: ['DTSTART:' + stamp(at(2)), 'DTEND:' + stamp(at(2, 11))], desc: 'Sign up: javascript:alert(1)' })]);
  v = await open(browser, b);
  await v.page.waitForSelector('.mm-ch-coming li.mm-ch-row');
  check((await count(v.page, '.mm-ch-coming img, .mm-ch-coming b:not(.mm-ev-when b), .mm-ch-nextup img')) === 0, 'words from the calendar stay words: no tags are drawn');
  check((await text(v.page, '.mm-ch-nextup .mm-nextup-ttl')).includes('<img src=x'), 'the title shows as typed');
  check((await count(v.page, '.mm-ch-coming a[href^="javascript"], .mm-ch-nextup a[href^="javascript"]')) === 0, 'a link that is not a web address is not a link');
  await v.context.close();

  b = await backend();
  b.ics = calendar([]);
  v = await open(browser, b, { typedFuture: true });
  await settle(v.page, 600);
  check((await count(v.page, '.mm-ch-coming')) === 0, 'an empty calendar draws nothing while the typed list has an event coming');
  check(!(await v.page.locator('.mm-nextup:not(.mm-ch-nextup)').evaluate((n) => n.hidden)), 'and leaves the theme\'s Next up alone');
  await v.context.close();
  v = await open(browser, b);
  await v.page.waitForSelector('.mm-ch-coming');
  check(/^We're on break! .+ in April or May 2027\.$|^Nothing on the calendar right now\.$/.test(await text(v.page, '.mm-ch-coming p')), 'with no typed event coming either, it says so');
  await v.context.close();

  // A copy six minutes old: the page shows it, the worker reads Google again, and the page
  // asks once more and shows the new event.
  b = await backend();
  v = await open(browser, b);
  await v.page.waitForSelector('.mm-ch-coming');
  await v.context.close();
  const saved = JSON.parse(b.kv.m.get('chorus:events').v);
  saved.at -= 6 * 60000;
  await b.kv.put('chorus:events', JSON.stringify(saved));
  forget();
  b.ics = calendar([vevent({ uid: 'new@sample', title: 'Garlic planting', where: 'Duckback Farm\\, Belfast', lines: ['DTSTART:' + stamp(at(4)), 'DTEND:' + stamp(at(4, 13))] })]);
  v = await open(browser, b);
  await v.page.waitForSelector('.mm-ch-coming');
  check((await count(v.page, '.mm-ch-coming li.mm-ch-row')) === 5, 'a visitor after a quiet spell sees the last copy at once');
  await v.page.waitForFunction(() => /Garlic planting/.test(document.querySelector('.mm-ch-coming').innerText), null, { timeout: 8000 }).catch(() => {});
  check((await text(v.page, '.mm-ch-nextup .mm-nextup-ttl')) === 'Garlic planting', 'and the event Bennett just added a moment later');
  await v.context.close();

  console.log('\nWhen the worker is not answering');
  b = await backend();
  b.icsStatus = 404;
  v = await open(browser, b, { typedFuture: true });
  await settle(v.page, 800);
  check((await count(v.page, '.mm-ch-coming, .mm-ch-nextup')) === 0, 'the page stays as Ghost made it');
  check(!(await v.page.locator('.mm-nextup').evaluate((n) => n.hidden)), 'with the theme\'s Next up in place');
  check(v.errors.length === 0, 'and no script errors' + (v.errors.length ? ': ' + v.errors.join(' | ') : ''));
  await v.context.close();
}

// ---------------------------------------------------------------- pictures on the real page

async function shots(browser) {
  fs.mkdirSync(SHOTS, { recursive: true });
  const fetcher = await browser.newContext({ ignoreHTTPSErrors: true });
  const res = await fetcher.request.get(PAGE);
  if (!res.ok()) throw new Error('could not fetch ' + PAGE + ': ' + res.status());
  const liveHtml = await res.text();
  await fetcher.close();

  // Bennett's real December events, as they would sit on the calendar, and three made-up
  // ones that take RSVPs, so the pictures show both kinds of row.
  const real = (uid, title, where, day, hour, minutes, hours) => vevent({ uid, title, where,
    lines: ['DTSTART;TZID=America/New_York:202612' + day + 'T' + String(hour).padStart(2, '0') + String(minutes).padStart(2, '0') + '00',
      'DTEND;TZID=America/New_York:202612' + day + 'T' + String(hour + hours).padStart(2, '0') + String(minutes).padStart(2, '0') + '00'],
    desc: 'Sign up: https://bagaducemusic.org/' });
  const sample = (uid, title, where, stampText, desc) => vevent({ uid, title, where, desc,
    lines: ['DTSTART;TZID=America/New_York:' + stampText, 'DTEND;TZID=America/New_York:' + stampText.replace(/T(\d\d)/, (all, h) => 'T' + String(+h + 2).padStart(2, '0'))] });
  const ics = calendar([
    sample('s1@sample', 'Wood stacking', "Quill's End Farm\\, Penobscot", '20261212T140000', 'Bring gloves.'),
    real('n1', "North Atlantic Song Convention Maine workshop: Swedish FolkA'ppella Singing", 'Bagaduce Music\\, Blue Hill', '16', 15, 0, 2),
    real('n2', 'North Atlantic Song Convention Maine song circle', 'Bagaduce Music\\, Blue Hill', '16', 20, 0, 2),
    real('n3', "North Atlantic Song Convention Maine workshop: Swedish FolkA'ppella Singing", 'Belfast', '17', 15, 0, 2),
    real('n4', 'North Atlantic Song Convention Maine song circle', 'Belfast', '17', 20, 0, 2),
    real('n5', 'Singing walk', 'meet at the base of Bridge Street\\, Bar Harbor', '18', 10, 0, 1),
    real('n6', 'Welcome Sing song circle', 'Criterion Theatre\\, Bar Harbor', '18', 13, 0, 2),
    real('n7', 'Workshop: Quebecois Tavern Songs & Sea Shanties with Nicholas Williams', 'McKay Public House\\, Bar Harbor', '18', 15, 0, 2),
    real('n8', 'Song circle: Songs of Courage', 'Criterion Theatre\\, Bar Harbor', '19', 13, 0, 2),
    real('n9', 'Pub Sing', 'Finback Alehouse\\, Bar Harbor', '19', 21, 0, 2),
    sample('s2@sample', 'Song walk', 'Footbridge\\, Belfast', '20270109T100000', ''),
    sample('s3@sample', 'Balsam tipping', 'Mount Desert Island', '20270113T153000', 'Dress for the woods.'),
  ]);

  const sizes = [['laptop', 1440, 900], ['small-laptop', 1024, 768], ['phone', 390, 844]];
  const going = async (b, who, title) => {
    const key = JSON.parse(b.kv.m.get('chorus:events').v).events.find((e) => e.title === title).key;
    const t = await entitlementToken(b.keys, SITE, { sub: PEOPLE[who].email, member_uuid: UUID[who] });
    await chorus(new Request(WORKER + '/chorus/rsvp', { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json', Origin: SITE },
      body: JSON.stringify({ event: key, going: true }) }), b.env, null);
  };
  const views = [
    ['1-visitor', null, async () => {}],
    ['2-member-not-joined', 'ann', async () => {}],
    ['3-member-joined', 'ann', async (b) => { await going(b, 'ann', 'Wood stacking'); }],
    ['4-leader', 'lead', async () => {}],
  ];
  for (const [name, w, h] of sizes) {
    const b = await backend();
    b.ics = ics;
    // Read the calendar once, then give the made-up events a few RSVPs.
    await chorus(new Request(WORKER + '/chorus/events', { headers: { Origin: SITE } }), b.env, null);
    await going(b, 'bo', 'Wood stacking');
    await going(b, 'lead', 'Wood stacking');
    await going(b, 'bo', 'Song walk');
    for (const [view, who, before] of views) {
      await before(b);
      const v = await open(browser, b, { who, width: w, height: h, liveHtml });
      await v.page.waitForSelector('.mm-ch-coming');
      if (who) await v.page.waitForSelector('#mm-chorus-panel');
      if (view === '4-leader') {
        await v.page.waitForSelector('.mm-ch-who');
        await v.page.locator('.mm-ch-who summary').first().click();
      }
      await settle(v.page, 900);
      const file = path.join(SHOTS, view + '-' + name + '.png');
      await v.page.screenshot({ path: file, fullPage: true });
      // The top of the page alone, for a closer look.
      await v.page.screenshot({ path: file.replace('.png', '-top.png'), clip: { x: 0, y: 0, width: w, height: Math.min(1500, await v.page.evaluate(() => document.documentElement.scrollHeight)) } });
      const cols = await v.page.locator('.mm-ch-coming li.mm-ch-row').first().evaluate((n) => getComputedStyle(n).gridTemplateColumns.split(' ').length);
      // The narrowest "what" column on the page: words squeezed into a sliver are a broken row.
      const what = await v.page.locator('.mm-ch-coming li.mm-ch-row .mm-ev-what').evaluateAll((ns) => Math.min(...ns.map((n) => n.getBoundingClientRect().width)));
      if (name === 'laptop') {
        check(cols === 3, view + ': on a wide laptop a row has three columns (when, what, the button)');
      } else if (name === 'small-laptop') {
        check(cols === 2, view + ': beside the side panel on a small laptop the button sits under the words');
      } else {
        check(cols === 1, view + ': on a phone a row is one column');
      }
      check(what >= 200, view + ' ' + name + ': the words of an event have room (' + Math.round(what) + ' px)');
      const wide = await v.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      check(!wide, view + ' ' + name + ': nothing runs off the side');
      check(v.errors.length === 0, view + ' ' + name + ': no script errors' + (v.errors.length ? ': ' + v.errors.join(' | ') : ''));
      console.log('  wrote ' + file);
      await v.context.close();
    }
  }
}

// The card must name a commit, and that commit should hold this chorus.js. The page check
// itself serves the working copy whatever the card says, so it would not notice.
function checkPin() {
  console.log('\nThe card');
  const ref = (card.match(/moving-music-player@([^/]+)\/chorus\.js/) || [])[1] || '';
  const pinned = /^[0-9a-f]{7,40}$/.test(ref);
  check(pinned, 'ghost/chorus.card.html is pinned to a commit' + (pinned ? ' (' + ref + ')' : ': it says "' + ref + '". See "Publish a change" in docs/chorus.md'));
  if (!pinned) return;
  try {
    const then = execFileSync('git', ['show', ref + ':chorus.js'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    if (then !== script) console.log('  note  chorus.js has changed since ' + ref + '. Pin the card again before it goes to Ghost.');
  } catch (e) {
    console.log('  note  could not read chorus.js at ' + ref + ' from git, so the pin is not compared.');
  }
}

const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
// A request made as a page goes away can slip past Playwright's routes. Unless this run is
// meant to look at the live page, the browser finds
// no host but this machine and uses no proxy, so such a request reaches no one.
const SEALED = LIVE ? [] : ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'];
const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', ...SEALED], proxy: LIVE && proxy ? { server: proxy } : undefined });
try {
  if (LIVE && SHOTS) await shots(browser);
  else {
    await checks(browser);
    checkPin();
  }
} finally {
  await browser.close();
}
console.log(failures ? '\n' + failures + ' check(s) failed.' : '\nAll checks passed.');
process.exit(failures ? 1 : 0);
