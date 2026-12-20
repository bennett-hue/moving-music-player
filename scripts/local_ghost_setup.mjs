#!/usr/bin/env node
// Fills a local Ghost with what a theme test needs: an owner, the theme from this repo made
// active, the six songbook tags and the open tags, one test song for each kind of locked
// song, and two members (one free, one with a complimentary membership).
//
// It talks only to the local Ghost at http://127.0.0.1:2368. It never touches movingmusic.works.
// docs/theme.md, "Test a theme change on a local Ghost", has the steps that come before this one.
//
//     node scripts/local_ghost_setup.mjs
//
// Run it once after the local Ghost first starts. It is safe to run again: it adds only what
// is missing, and it makes fresh sign-in links for the two members (they last 24 hours).
//
// The owner's password is made up here at random and kept, with the members' sign-in links,
// in $GHOST_LOCAL_DIR/test-site.json (default ~/ghost-local), readable by you alone. Nothing
// secret is printed or written inside the repo. Every address ends in example.com.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const BASE = 'http://127.0.0.1:2368';
const ORIGIN = 'http://localhost:2368';
const DIR = process.env.GHOST_LOCAL_DIR || path.join(os.homedir(), 'ghost-local');
const STATE = path.join(DIR, 'test-site.json');
const THEME = 'movingmusic'; // the folder under content/themes that holds a copy of theme/

let state = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : {};
const save = () => fs.writeFileSync(STATE, JSON.stringify(state), { mode: 0o600 });

let cookie = '';
async function api(method, route, body, { raw = false } = {}) {
  const res = await fetch(BASE + '/ghost/api/admin' + route, {
    method,
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN, 'Accept-Version': 'v6.0', ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'manual',
  });
  const set = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ');
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (!res.ok && !raw) throw new Error(`${method} ${route} answered ${res.status}: ${text.slice(0, 400)}`);
  return raw ? { status: res.status, json, text } : json;
}

// A Ghost that has just started answers "We'll be right back" until its database is ready.
async function ready() {
  for (let i = 0; i < 90; i++) {
    try {
      const res = await fetch(BASE + '/ghost/api/admin/site/');
      if (res.ok) return (await res.json()).site.version;
    } catch { /* not listening yet */ }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error(`No Ghost answered at ${BASE} within three minutes. Is it running? See docs/theme.md.`);
}
console.log(`Ghost ${await ready()} at ${BASE}`);

// The owner. A fresh Ghost has none; this makes one and signs in as it.
const setup = await api('GET', '/authentication/setup/');
if (!setup.setup[0].status) {
  state.owner = { name: 'Local Tester', email: 'owner@example.com', password: crypto.randomBytes(18).toString('base64url') };
  save();
  await api('POST', '/authentication/setup/', { setup: [{ ...state.owner, blogTitle: "Bennett's Songbook" }] });
  console.log('made the owner');
}
if (!state.owner) throw new Error(`This Ghost already has an owner and ${STATE} does not hold it. Start from an empty content/data folder.`);
await api('POST', '/session/', { username: state.owner.email, password: state.owner.password });

// The theme. Ghost checks it as it switches; errors stop here.
const act = await api('PUT', `/themes/${THEME}/activate/`, null, { raw: true });
if (act.status !== 200) throw new Error(`Ghost would not switch to the theme: ${act.text.slice(0, 600)}`);
const t = act.json.themes[0];
console.log(`theme ${t.name} is active: ${(t.errors || []).length} errors, ${(t.warnings || []).length} warnings`);
for (const w of t.warnings || []) console.log(`  warning: ${w.rule || w.code}${w.failures ? ' (' + w.failures.map((f) => f.ref).join(', ') + ')' : ''}`);

// The live site's menus, so the header and footer read like the real ones.
await api('PUT', '/settings/', { settings: [
  { key: 'title', value: "Bennett's Songbook" },
  { key: 'navigation', value: JSON.stringify([['Chorus', '/chorus/'], ['Songbooks', '/songbooks/'], ['Albums', '/albums/'], ['Atlas', '/atlas/'], ['Index', '/tag/library/'], ['About', '/about/']].map(([label, url]) => ({ label, url }))) },
  { key: 'secondary_navigation', value: JSON.stringify([['Chorus', '/chorus/'], ['Index', '/tag/library/'], ['About', '/about/'], ['Media', '/tag/media/'], ['Instagram', 'https://www.instagram.com/work_songs/']].map(([label, url]) => ({ label, url }))) },
] });

// Tags, with the live site's slugs and names.
const TAGS = [
  ['walking', 'Walking & Jogging'], ['rowing', 'Rowing, Paddling & Sailing'], ['gathering', 'Home, Gathering & Lullabies'],
  ['field-forest', 'Field & Forest'], ['originals', 'Original Worksongs, Bluegrass & Country'], ['dance-instrumentals', 'Dance & Instrumentals'],
  ['free', 'Free'], ['courage', 'Songs of Courage'], ['nasc', 'NASC'], ['library', 'All Songs & Tunes'],
];
const haveTags = (await api('GET', '/tags/?limit=all')).tags;
for (const [slug, name] of TAGS) if (!haveTags.find((x) => x.slug === slug)) await api('POST', '/tags/', { tags: [{ slug, name }] });

// One test song for each case. Tags are listed in the order Ghost stores them.
const BODY = '<p>A test song. This first part stands in for the note at the top of a song page.</p><h2>Lyrics</h2><p>Well we walked out along the bay<br><strong>Walk along, talk along</strong></p><h2>Notes</h2><p>Lead it slow the first time through.</p>';
const PREVIEW = '<p>This paragraph is above the cut, so every visitor can read it.</p><!--members-only-->' + BODY;
const POSTS = [
  ['t-walking', 'Test: Walking', 'members', ['library', 'walking']],
  ['t-rowing', 'Test: Rowing', 'members', ['rowing']],
  ['t-gathering', 'Test: Gathering', 'members', ['gathering']],
  ['t-field', 'Test: Field and Forest', 'members', ['field-forest']],
  ['t-originals', 'Test: Originals', 'members', ['originals']],
  ['t-dance', 'Test: Dance', 'members', ['dance-instrumentals']],
  ['t-two', 'Test: two songbooks, Originals first', 'members', ['originals', 'walking']],
  ['t-three', 'Test: three songbooks', 'members', ['dance-instrumentals', 'field-forest', 'rowing']],
  ['t-open-courage', 'Test: open tag courage', 'members', ['courage', 'walking']],
  ['t-open-nasc', 'Test: open tag nasc', 'members', ['nasc']],
  ['t-open-free', 'Test: open tag free', 'members', ['rowing', 'free']],
  ['t-none', 'Test: in no songbook', 'members', ['library']],
  ['t-paid', 'Test: paid song', 'paid', ['walking']],
  ['t-public', 'Test: public song', 'public', ['walking']],
  ['t-preview', 'Test: a preview above the cut', 'members', ['gathering'], PREVIEW],
];
const havePosts = (await api('GET', '/posts/?limit=all&fields=id,slug')).posts;
let made = 0;
for (const [slug, title, visibility, tags, body] of POSTS) {
  if (havePosts.find((p) => p.slug === slug)) continue;
  await api('POST', '/posts/?source=html', { posts: [{ slug, title, html: body || BODY, status: 'published', visibility, tags: tags.map((s) => ({ slug: s })) }] });
  made++;
}
console.log(`test songs: ${POSTS.length} (${made} new)`);

// Two members, and a sign-in link for each.
const tiers = (await api('GET', '/tiers/?limit=all')).tiers;
const paidTier = tiers.find((x) => x.type === 'paid');
const haveMembers = (await api('GET', '/members/?limit=all')).members;
state.members = {};
for (const [key, email, comped] of [['free', 'free-member@example.com', false], ['paid', 'paid-member@example.com', true]]) {
  let m = haveMembers.find((x) => x.email === email);
  if (!m) m = (await api('POST', '/members/', { members: [{ email, name: key === 'free' ? 'Free Member' : 'Paid Member', ...(comped && paidTier ? { tiers: [{ id: paidTier.id }] } : {}) }] })).members[0];
  const link = await api('GET', `/members/${m.id}/signin_urls/`);
  state.members[key] = { status: m.status, url: link.member_signin_urls[0].url };
}
save();
console.log(`members: free is ${state.members.free.status}, paid is ${state.members.paid.status}`);
console.log(`ready: ${BASE}/t-walking/`);
