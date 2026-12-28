// Tests for who may read and change a member's playlist (GET and PUT /playlist/:uuid in
// worker.js). The route takes Ghost's signed member token, as the setlists routes do, and
// asks for it once PLAYLIST_TOKEN is 'required'. Run: cd worker && npm test
//
// Nothing here touches the network. KV is the Map in fakes.js.

import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import worker from '../worker.js';
import { forget } from '../chorus.js';
import { fakeKV, makeKeys, entitlementToken } from './fakes.js';

const WORKER = 'https://worker.test';
const SITE = 'https://movingmusic.works';
const ANN = '11111111-1111-4111-8111-111111111111';
const BO = '22222222-2222-4222-8222-222222222222';

let kv, env, keys, keysDown;
const ctx = { waitUntil() {} };

before(async () => {
  keys = await makeKeys();
});

beforeEach(() => {
  forget();
  kv = fakeKV();
  // Each test sets the switch it is about. This way the tests hold whichever way the
  // switch line in worker.js is set (scripts/check_step_c.mjs rehearses that).
  env = { MMP_KV: kv, CHORUS_SITE: SITE, PLAYLIST_TOKEN: 'optional' };
  keysDown = false;
  // The one thing the Worker itself fetches here: the site's public keys.
  globalThis.fetch = (url) => {
    if (String(url) === SITE + '/members/.well-known/jwks.json' && !keysDown) return Promise.resolve(Response.json({ keys: [keys.jwk] }));
    return Promise.reject(new Error('unexpected fetch ' + url));
  };
});

const tokenFor = (uuid, claims = {}, opts) => entitlementToken(keys, SITE, { sub: 'member@example.com', member_uuid: uuid, ...claims }, opts);

// A request to the Worker. as: the member whose token it carries, or nothing for none.
// auth: an Authorization header to send as it is.
async function call(method, path, { body, as, auth } = {}) {
  const init = { method, headers: { Origin: SITE } };
  if (auth) init.headers.Authorization = auth;
  else if (as) init.headers.Authorization = 'Bearer ' + (await tokenFor(as));
  if (body !== undefined) {
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
    init.headers['Content-Type'] = 'application/json';
  }
  return worker.fetch(new Request(WORKER + path, init), env, ctx);
}

const playlist = (...slugs) => ({ linkedSetlistId: null, queue: slugs.map((slug) => ({ slug, title: slug })), savedAt: 1 });
const storedSlugs = (uuid) => (kv.m.has('playlist:' + uuid) ? JSON.parse(kv.m.get('playlist:' + uuid).v).queue.map((q) => q.slug) : null);

// ---------------------------------------------------------------- the preflight

test('preflight: the browser may send the token and a JSON body to the playlist route', async () => {
  const pre = await call('OPTIONS', '/playlist/' + ANN);
  assert.equal(pre.status, 204);
  const allowed = pre.headers.get('Access-Control-Allow-Headers').toLowerCase().split(',').map((h) => h.trim());
  assert.ok(allowed.includes('authorization'));
  assert.ok(allowed.includes('content-type'));
  assert.match(pre.headers.get('Access-Control-Allow-Methods'), /GET/);
  assert.match(pre.headers.get('Access-Control-Allow-Methods'), /PUT/);
  assert.equal(pre.headers.get('Access-Control-Allow-Origin'), SITE);
});

test('preflight: the shared-setlist route is as it was', async () => {
  const pre = await call('OPTIONS', '/shared/abcd1234');
  assert.equal(pre.headers.get('Access-Control-Allow-Headers'), 'Content-Type');
});

// ---------------------------------------------------------------- the switch as shipped

test('the switch ships as optional, so a deploy of this code turns no one away', () => {
  const source = readFileSync(new URL('../worker.js', import.meta.url), 'utf8');
  assert.match(source, /^const PLAYLIST_TOKEN = 'optional';$/m);
});

test('with no PLAYLIST_TOKEN variable set, the switch line in worker.js decides', async () => {
  const [, line] = readFileSync(new URL('../worker.js', import.meta.url), 'utf8').match(/^const PLAYLIST_TOKEN = '(\w+)';$/m);
  delete env.PLAYLIST_TOKEN;
  assert.equal((await call('GET', '/playlist/' + ANN)).status, line === 'required' ? 401 : 200);
  assert.equal((await call('GET', '/playlist/' + ANN, { as: ANN })).status, 200);
});

// ---------------------------------------------------------------- optional: nobody is turned away

test('optional: a player that sends no token reads and writes as before', async () => {
  const put = await call('PUT', '/playlist/' + ANN, { body: playlist('oak-tree') });
  assert.equal(put.status, 200);
  assert.equal(await put.text(), 'ok');
  assert.equal(put.headers.get('Access-Control-Allow-Origin'), SITE);
  const got = await call('GET', '/playlist/' + ANN);
  assert.equal(got.status, 200);
  assert.equal(got.headers.get('Content-Type'), 'application/json');
  assert.equal(JSON.parse(await got.text()).queue[0].slug, 'oak-tree');
  assert.equal(got.headers.get('X-Playlist-Asker'), 'none');
});

test('optional: a member with nothing stored gets "null"', async () => {
  const got = await call('GET', '/playlist/' + ANN, { as: ANN });
  assert.equal(got.status, 200);
  assert.equal(await got.text(), 'null');
});

test('optional: a token is checked and the answer says what was found, readable by the page', async () => {
  await call('PUT', '/playlist/' + ANN, { body: playlist('oak-tree') });
  const own = await call('GET', '/playlist/' + ANN, { as: ANN });
  assert.equal(own.status, 200);
  assert.equal(own.headers.get('X-Playlist-Asker'), 'own');
  assert.match(own.headers.get('Access-Control-Expose-Headers'), /X-Playlist-Asker/);
  const other = await call('GET', '/playlist/' + ANN, { as: BO });
  assert.equal(other.status, 200);
  assert.equal(other.headers.get('X-Playlist-Asker'), 'other');
  const bad = await call('GET', '/playlist/' + ANN, { auth: 'Bearer not.a.token' });
  assert.equal(bad.status, 200);
  assert.equal(bad.headers.get('X-Playlist-Asker'), 'bad');
  const put = await call('PUT', '/playlist/' + ANN, { as: ANN, body: playlist('south-australia') });
  assert.equal(put.status, 200);
  assert.equal(put.headers.get('X-Playlist-Asker'), 'own');
  assert.deepEqual(storedSlugs(ANN), ['south-australia']);
});

test('optional: the site\'s keys out of reach turn no one away', async () => {
  await call('PUT', '/playlist/' + ANN, { body: playlist('oak-tree') });
  keysDown = true;
  const got = await call('GET', '/playlist/' + ANN, { as: ANN });
  assert.equal(got.status, 200);
  assert.equal(got.headers.get('X-Playlist-Asker'), 'unknown');
});

// ---------------------------------------------------------------- required: only the member

test('required: the member, with their own token, reads and writes', async () => {
  env.PLAYLIST_TOKEN = 'required';
  const put = await call('PUT', '/playlist/' + ANN, { as: ANN, body: playlist('oak-tree', 'south-australia') });
  assert.equal(put.status, 200);
  const got = await call('GET', '/playlist/' + ANN, { as: ANN });
  assert.equal(got.status, 200);
  assert.deepEqual(JSON.parse(await got.text()).queue.map((q) => q.slug), ['oak-tree', 'south-australia']);
  assert.equal(got.headers.get('X-Playlist-Asker'), 'own');
});

test('required: with no token the answer is 401, nothing is given out and nothing is stored', async () => {
  await call('PUT', '/playlist/' + ANN, { body: playlist('oak-tree') });
  env.PLAYLIST_TOKEN = 'required';
  const got = await call('GET', '/playlist/' + ANN);
  assert.equal(got.status, 401);
  assert.ok(!(await got.text()).includes('oak-tree'));
  const put = await call('PUT', '/playlist/' + ANN, { body: playlist('other-song') });
  assert.equal(put.status, 401);
  assert.deepEqual(storedSlugs(ANN), ['oak-tree']);
  // The page can read the refusal: it carries the site's CORS headers.
  assert.equal(got.headers.get('Access-Control-Allow-Origin'), SITE);
  assert.equal(put.headers.get('Access-Control-Allow-Origin'), SITE);
});

test('required: another member\'s token is 403, read and write', async () => {
  await call('PUT', '/playlist/' + ANN, { body: playlist('oak-tree') });
  env.PLAYLIST_TOKEN = 'required';
  const got = await call('GET', '/playlist/' + ANN, { as: BO });
  assert.equal(got.status, 403);
  assert.ok(!(await got.text()).includes('oak-tree'));
  assert.equal((await call('PUT', '/playlist/' + ANN, { as: BO, body: playlist('other-song') })).status, 403);
  assert.deepEqual(storedSlugs(ANN), ['oak-tree']);
  assert.equal(storedSlugs(BO), null);
});

test('required: a stale token, a token signed with another key and a token of the wrong kind are 401', async () => {
  await call('PUT', '/playlist/' + ANN, { body: playlist('oak-tree') });
  env.PLAYLIST_TOKEN = 'required';
  const now = Math.floor(Date.now() / 1000);
  const stale = await tokenFor(ANN, { iat: now - 900, exp: now - 600 });
  const otherKeys = await makeKeys('test-key');
  const forged = await tokenFor(ANN, {}, { key: otherKeys.pair });
  const wrongKind = await tokenFor(ANN, { scope: 'something:else' });
  for (const t of [stale, forged, wrongKind, 'not.a.token']) {
    assert.equal((await call('GET', '/playlist/' + ANN, { auth: 'Bearer ' + t })).status, 401);
    assert.equal((await call('PUT', '/playlist/' + ANN, { auth: 'Bearer ' + t, body: playlist('other-song') })).status, 401);
  }
  assert.deepEqual(storedSlugs(ANN), ['oak-tree']);
});

test('required: if the site\'s keys cannot be read the answer is 503, and nothing is given out', async () => {
  await call('PUT', '/playlist/' + ANN, { body: playlist('oak-tree') });
  env.PLAYLIST_TOKEN = 'required';
  keysDown = true;
  const got = await call('GET', '/playlist/' + ANN, { as: ANN });
  assert.equal(got.status, 503);
  assert.ok(!(await got.text()).includes('oak-tree'));
  assert.equal((await call('PUT', '/playlist/' + ANN, { as: ANN, body: playlist('other-song') })).status, 503);
  assert.deepEqual(storedSlugs(ANN), ['oak-tree']);
});

test('required: the limits on what is stored are as before', async () => {
  env.PLAYLIST_TOKEN = 'required';
  assert.equal((await call('PUT', '/playlist/' + ANN, { as: ANN, body: '{not json' })).status, 400);
  assert.equal((await call('PUT', '/playlist/' + ANN, { as: ANN, body: JSON.stringify({ pad: 'x'.repeat(101 * 1024) }) })).status, 413);
  assert.equal(storedSlugs(ANN), null);
});

test('required: a shared setlist is still open to whoever holds its link', async () => {
  env.PLAYLIST_TOKEN = 'required';
  const put = await call('PUT', '/shared/abcd1234', { body: { shareId: 'abcd1234', name: 'From a friend', songs: [] } });
  assert.equal(put.status, 200);
  const got = await call('GET', '/shared/abcd1234');
  assert.equal(got.status, 200);
  assert.equal(JSON.parse(await got.text()).name, 'From a friend');
  assert.equal(got.headers.get('X-Playlist-Asker'), null);
});

test('required: the setlists routes are untouched by the switch', async () => {
  env.PLAYLIST_TOKEN = 'required';
  assert.equal((await call('GET', '/setlists/' + ANN)).status, 401);
  assert.equal((await call('GET', '/setlists/' + ANN, { as: ANN })).status, 200);
});
