#!/usr/bin/env node
// Fills a local Ghost with what a theme test needs: an owner, the theme from this repo made
// active, the menus, the four paid tiers with the live site's names and prices, the pages
// the menus open, the songbook tags and the open tags, one test song for each kind of
// locked song, and two members (one free, one with a complimentary membership).
//
// It talks only to the local Ghost at http://127.0.0.1:2368. It never touches movingmusic.works.
// docs/theme.md, "Test a theme change on a local Ghost", has the steps that come before this one.
//
//     node scripts/local_ghost_setup.mjs                 # the menus theme 2.5.0 is built for
//     node scripts/local_ghost_setup.mjs --menu=today    # the live menus of Dec 21, 2026
//
// Run it once after the local Ghost first starts. It is safe to run again: it adds only what
// is missing, sets the menus again, and makes fresh sign-in links for the two members. Ghost
// lets a link work for 24 hours until its first use, then for ten minutes and seven uses, so
// run this again before a check that signs in.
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

// The menus (Settings > Navigation). "new" is what theme 2.5.0, the simpler front page, is built
// for: Songbooks first, Chorus left of About, and three more footer links for what left the
// front page. "today" is the live site's menus as they stood on Dec 21, 2026; the theme has to
// read well with those too, in case it goes live before the menus change.
const FOOT = [['Chorus', '/chorus/'], ['Index', '/tag/library/'], ['About', '/about/'], ['Media', '/tag/media/'], ['Instagram', 'https://www.instagram.com/work_songs/']];
const MENUS = {
  new: {
    navigation: [['Songbooks', '/songbooks/'], ['Albums', '/albums/'], ['Atlas', '/atlas/'], ['Index', '/tag/library/'], ['Chorus', '/chorus/'], ['About', '/about/']],
    secondary_navigation: [...FOOT.slice(0, 4), ["Teachers' Kit", '/teachers/'], ['Garlic', '/garlic/'], ['Papercuttings', 'http://www.duckbackfarm.com/art'], FOOT[4]],
  },
  today: {
    navigation: [['Chorus', '/chorus/'], ['Songbooks', '/songbooks/'], ['Albums', '/albums/'], ['Atlas', '/atlas/'], ['Index', '/tag/library/'], ['About', '/about/']],
    secondary_navigation: FOOT,
  },
};
const menuArg = process.argv.find((a) => a.startsWith('--menu='));
const menu = menuArg ? menuArg.slice(7) : 'new';
if (!MENUS[menu]) throw new Error(`--menu takes "new" or "today", not "${menu}".`);
const links = (list) => JSON.stringify(list.map(([label, url]) => ({ label, url })));
await api('PUT', '/settings/', { settings: [
  { key: 'title', value: "Bennett's Songbook" },
  { key: 'navigation', value: links(MENUS[menu].navigation) },
  { key: 'secondary_navigation', value: links(MENUS[menu].secondary_navigation) },
] });
console.log(`menus: ${menu} (${MENUS[menu].navigation.map((x) => x[0]).join(', ')})`);

// The four paid tiers, with the live site's names and prices in cents. A fresh Ghost has one
// paid tier; it becomes Friend, as on the live site. The other three are added dearest first,
// so the front page's price table has to put them in order itself.
const TIERS = [['Friend', 1000, 9600], ['Patron', 10000, 96000], ['Supporter', 2500, 24000], ['Shipmate', 500, 4800]];
const paidNow = (await api('GET', '/tiers/?limit=all')).tiers.filter((x) => x.type === 'paid');
if (!paidNow.find((x) => x.name === 'Friend')) {
  const [name, monthly_price, yearly_price] = TIERS[0];
  await api('PUT', `/tiers/${paidNow[0].id}/`, { tiers: [{ name, monthly_price, yearly_price, currency: 'usd' }] });
}
for (const [name, monthly_price, yearly_price] of TIERS.slice(1)) {
  if (paidNow.find((x) => x.name === name)) continue;
  await api('POST', '/tiers/', { tiers: [{ name, type: 'paid', active: true, visibility: 'public', currency: 'usd', monthly_price, yearly_price }] });
}

// The pages the menus open, so each link lands on a page and the header can be read there.
// About has a "Support the work" section, which page-about.hbs moves to the side.
const PAGES = [['songbooks', 'Songbooks'], ['albums', 'Albums'], ['atlas', 'Worksong Atlas'], ['chorus', 'Chorus'], ['about', 'About', '<h3>Support the work</h3><p>A test line that stands in for the words about tips.</p>'], ['teachers', "Teachers' Kit"], ['garlic', 'Garlic']];
const havePages = (await api('GET', '/pages/?limit=all&formats=html')).pages;
for (const [slug, title, more = ''] of PAGES) {
  const have = havePages.find((x) => x.slug === slug), html = `<p>A test page that stands in for ${title}.</p>${more}`;
  if (!have) await api('POST', '/pages/?source=html', { pages: [{ slug, title, html, status: 'published' }] });
  else if (more && !(have.html || '').includes('Support the work')) await api('PUT', `/pages/${have.id}/?source=html`, { pages: [{ html, updated_at: have.updated_at }] }); // made before Dec 23, 2026
}

// Tags, with the live site's slugs and names.
const TAGS = [
  ['walking', 'Walking & Jogging'], ['rowing', 'Shanties/Chanties for Rowing, Paddling & Sailing'], ['gathering', 'Home, Gathering & Lullabies'],
  ['field-forest', 'Field & Forest'], ['originals', 'Original Worksongs, Bluegrass & Country'], ['dance-instrumentals', 'Dance & Instrumentals'],
  ['free', 'Free'], ['courage', 'Songs of Courage'], ['love', 'Love Songs'], ['maine', 'The Maine Course'], ['nasc', 'NASC'], ['library', 'All Songs & Tunes'],
];
// The four albums, with a song count each. The Albums page prints a tag's description.
const ALBUMS = [['album-mountain-mover', 'Mountain Mover (2026)', 10], ['album-in-the-field', 'In The Field, In The Dusk, In The Summer (2015)', 10], ['album-edith-and-bennett', 'The Edith & Bennett Album (2011)', 10], ['album-uncommon-kinship', 'Uncommon Kinship - Free Seedlings (2007)', 14]];
const haveTags = (await api('GET', '/tags/?limit=all')).tags;
for (const [slug, name] of TAGS) if (!haveTags.find((x) => x.slug === slug)) await api('POST', '/tags/', { tags: [{ slug, name }] });
// A tag that was renamed since the last run: the name changes, the slug stays, as in Ghost Admin.
for (const [slug, name] of TAGS) { const t = haveTags.find((x) => x.slug === slug); if (t && t.name !== name) await api('PUT', `/tags/${t.id}/`, { tags: [{ name, updated_at: t.updated_at }] }); }
for (const [slug, name] of ALBUMS) if (!haveTags.find((x) => x.slug === slug)) await api('POST', '/tags/', { tags: [{ slug, name, description: 'A test description that stands in for the notes on this album. It runs to two or three lines, as the real ones do, so the page has words to lay out.\n\nIt has a second paragraph too.' }] });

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
  ['t-love', 'Test: Love', 'members', ['love']],
  ['t-maine', 'Test: Maine', 'members', ['maine']],
  ['t-maine-love', 'Test: Maine and Love', 'members', ['maine', 'love']],
  ['t-love-two', 'Test: Love and Originals', 'members', ['love', 'originals']],
  ['t-courage-public', 'Test: a public song of courage', 'public', ['courage', 'gathering']],
  ['t-none', 'Test: in no songbook', 'members', ['library']],
  ['t-paid', 'Test: paid song', 'paid', ['walking']],
  ['t-public', 'Test: public song', 'public', ['walking']],
  ['t-preview', 'Test: a preview above the cut', 'members', ['gathering'], PREVIEW],
];
for (const [slug, , n] of ALBUMS) for (let i = 1; i <= n; i++) POSTS.push([`t-${slug}-${i}`, i === 3 ? 'Test: a song with a much longer name (Trollet i skäkten)' : `Test: album song ${i}`, i % 3 ? 'members' : 'public', [slug]]);
const havePosts = (await api('GET', '/posts/?limit=all&fields=id,slug')).posts;
let made = 0;
for (const [slug, title, visibility, tags, body] of POSTS) {
  if (havePosts.find((p) => p.slug === slug)) continue;
  await api('POST', '/posts/?source=html', { posts: [{ slug, title, html: body || BODY, status: 'published', visibility, tags: tags.map((s) => ({ slug: s })) }] });
  made++;
}
console.log(`test songs: ${POSTS.length} (${made} new)`);

// Stories in the press (the tag Media), which get the newspaper page: one with a photo, one with a video, one with a picture of the
// whole page (a papercut stands in for it) as the first thing in its text, one with neither and an
// outlet's name as long as the longest on the live site, and one whose title names no outlet. A papercut stands in for the photo.
const STORY = '<blockquote>\u201cA short quote that stands in for a line of the story.\u201d<br><em>Test Speaker</em></blockquote><p>A test paragraph that stands in for what Bennett wrote about the story. It runs over a few lines, as the real ones do, so that the page has words to lay out.</p><h3>Read it</h3><ul><li><a href="https://example.com/story">The whole story</a></li></ul>';
const VIDEO = '<figure class="kg-card kg-embed-card"><iframe width="560" height="315" src="https://www.youtube.com/embed/test" title="YouTube video" frameborder="0" allowfullscreen=""></iframe><figcaption>A test caption beside the video. <em>Video: Test Name</em></figcaption></figure>';
const PRESS = [
  ['t-press-photo', 'The Test Times: Walkers Take to the Road, With Song', 'By Test Reporter', '2010-05-27T17:00:00.000Z', STORY, 'A test caption that runs to two lines beside the photo. <em>Photo: Test Name</em>'],
  ['t-press-video', 'TEDxTest: Turning a Test Into a Tune', 'With Test Singer', '2011-10-14T17:00:00.000Z', VIDEO + STORY],
  ['t-press-long', 'Spirit of Leadership Podcast: A Long Headline About Bringing Some Joy into Work and Life', 'With Test Host', '2025-12-01T17:00:00.000Z', STORY],
  ['t-press-page', 'The Test Herald: A Story Shown as a Picture of Its Page', 'By Test Reporter', '2012-03-04T17:00:00.000Z', 'PAGE' + STORY],
  ['t-press-plain', 'A story with no outlet in its title', '', '2019-05-20T17:00:00.000Z', STORY],
];
if (!haveTags.find((x) => x.slug === 'media')) await api('POST', '/tags/', { tags: [{ slug: 'media', name: 'Media' }] });
for (const [slug, title, custom_excerpt, published_at, html, feature_image_caption] of PRESS) {
  if (havePosts.find((x) => x.slug === slug)) continue;
  let feature_image = null, text = html;
  if (feature_image_caption || html.startsWith('PAGE')) {
    const form = new FormData();
    form.append('file', new Blob([fs.readFileSync(new URL('../theme/assets/images/mm/pc-maine.jpg', import.meta.url))], { type: 'image/jpeg' }), 'test-photo.jpg');
    form.append('purpose', 'image');
    const res = await fetch(BASE + '/ghost/api/admin/images/upload/', { method: 'POST', headers: { Origin: ORIGIN, Cookie: cookie, 'Accept-Version': 'v6.0' }, body: form });
    const url = (await res.json()).images[0].url;
    if (feature_image_caption) feature_image = url;
    else text = html.replace('PAGE', `<figure class="kg-card kg-image-card"><img src="${url}" class="kg-image" alt="The page as it ran" width="1000" height="1000"></figure>`);
  }
  await api('POST', '/posts/?source=html', { posts: [{ slug, title, html: text, status: 'published', visibility: 'public', tags: [{ slug: 'media' }], published_at, ...(custom_excerpt ? { custom_excerpt } : {}), ...(feature_image ? { feature_image, feature_image_alt: 'A papercut that stands in for a photo', feature_image_caption } : {}) }] });
}
console.log(`test stories in the press: ${PRESS.length}`);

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
