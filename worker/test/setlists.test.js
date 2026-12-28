// Tests for the saved-setlist routes (worker/setlists.js, wired in worker.js) and for the
// merge the player runs on them (mergeSetlistDocs in player.js, lifted out between its
// two marks). Run: cd worker && npm test
//
// Nothing here touches the network. KV is the Map in fakes.js.

import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import worker from '../worker.js';
import { setlistsKey, SETLISTS_MAX_BYTES, SETLISTS_MAX_LISTS } from '../setlists.js';
import { forget } from '../chorus.js';
import { fakeKV, makeKeys, entitlementToken } from './fakes.js';
import { restoreSetlist } from '../../scripts/restore_setlist.mjs';

const WORKER = 'https://worker.test';
const SITE = 'https://movingmusic.works';
const TOKEN = 'backup-token-for-tests';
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
  env = { MMP_KV: kv, SETLISTS_ADMIN_TOKEN: TOKEN, CHORUS_SITE: SITE, PLAYLIST_TOKEN: 'optional' };
  keysDown = false;
  // The one thing the Worker itself fetches here: the site's public keys.
  globalThis.fetch = (url) => {
    if (String(url) === SITE + '/members/.well-known/jwks.json' && !keysDown) return Promise.resolve(Response.json({ keys: [keys.jwk] }));
    return Promise.reject(new Error('unexpected fetch ' + url));
  };
});

// Ghost's signed token for a member, as the player sends it.
const tokenFor = (uuid, claims = {}, opts) => entitlementToken(keys, SITE, { sub: 'member@example.com', member_uuid: uuid, ...claims }, opts);

// A request to the Worker. For /setlists/<uuid> it carries that member's own token,
// unless `as` names another member, or is null for no token at all.
async function call(method, path, { body, headers = {}, as } = {}) {
  const init = { method, headers: { Origin: SITE, ...headers } };
  const own = (path.match(/^\/setlists\/([A-Za-z0-9_-]{8,64})$/) || [])[1];
  const who = as === undefined ? own : as;
  if (who && !init.headers.Authorization) init.headers.Authorization = 'Bearer ' + (await tokenFor(who));
  if (body !== undefined) {
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
    init.headers['Content-Type'] = 'application/json';
  }
  return worker.fetch(new Request(WORKER + path, init), env, ctx);
}

const song = (slug) => ({ slug, title: slug.replace(/-/g, ' '), isPaid: false, isMembers: false, audioUrl: null, youtubeId: null, ytStart: 0, ytEnd: null });
const setlist = (id, name, slugs, at = 1000, more = {}) => ({
  id, name, songs: slugs.map(song), owner_name: 'Ann Rower', collaborators: [], created_at: at, updated_at: at, ...more,
});
const docOf = (lists, deleted = {}) => ({
  v: 1, lists: Object.fromEntries(lists.map((s) => [s.id, s])), deleted, savedAt: 1766900000000,
});

// ---------------------------------------------------------------- /setlists/:uuid

test('setlistsKey: a member path gives the KV key, anything else gives null', () => {
  assert.equal(setlistsKey('/setlists/' + ANN), 'setlists:' + ANN);
  assert.equal(setlistsKey('/setlists/abcd1234'), 'setlists:abcd1234');
  assert.equal(setlistsKey('/setlists/short'), null);
  assert.equal(setlistsKey('/setlists/'), null);
  assert.equal(setlistsKey('/setlists/' + ANN + '/more'), null);
  assert.equal(setlistsKey('/setlists/has space'), null);
  assert.equal(setlistsKey('/playlist/' + ANN), null);
  assert.equal(setlistsKey('/admin/setlists'), null);
});

test('GET: a member with nothing stored gets "null", readable from the site', async () => {
  const r = await call('GET', '/setlists/' + ANN);
  assert.equal(r.status, 200);
  assert.equal(await r.text(), 'null');
  assert.equal(r.headers.get('Access-Control-Allow-Origin'), SITE);
  assert.equal(r.headers.get('Content-Type'), 'application/json');
  assert.equal(r.headers.get('Cache-Control'), 'no-store');
});

test('PUT then GET: the document comes back as it was sent', async () => {
  const doc = docOf([setlist('sl_a', 'Friday row', ['haul-on-the-bowline', 'south-australia']), setlist('sl_b', 'Wood day', ['oak-tree'])], { sl_old: 900 });
  const sent = JSON.stringify(doc);
  const put = await call('PUT', '/setlists/' + ANN, { body: sent });
  assert.equal(put.status, 200);
  assert.equal(await put.text(), 'ok');
  assert.equal(put.headers.get('Access-Control-Allow-Origin'), SITE);

  const got = await call('GET', '/setlists/' + ANN);
  assert.equal(await got.text(), sent);

  // One key, named for the member, with the counts beside it.
  assert.deepEqual([...kv.m.keys()], ['setlists:' + ANN]);
  const meta = kv.m.get('setlists:' + ANN).o.metadata;
  assert.equal(meta.n, 2);
  assert.equal(meta.songs, 3);
  assert.match(meta.at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
});

test('PUT: an empty set of setlists is a document too', async () => {
  const put = await call('PUT', '/setlists/' + ANN, { body: { v: 1, lists: {}, deleted: { sl_a: 5 } } });
  assert.equal(put.status, 200);
  assert.deepEqual(JSON.parse(await (await call('GET', '/setlists/' + ANN)).text()).deleted, { sl_a: 5 });
});

test('PUT: one member\'s setlists do not touch another member\'s, or anyone\'s playlist', async () => {
  await call('PUT', '/playlist/' + ANN, { body: { queue: [song('oak-tree')], savedAt: 1 } });
  await call('PUT', '/setlists/' + ANN, { body: docOf([setlist('sl_a', 'Ann one', ['oak-tree'])]) });
  await call('PUT', '/setlists/' + BO, { body: docOf([setlist('sl_b', 'Bo one', ['south-australia'])]) });
  assert.deepEqual(Object.keys(JSON.parse(await (await call('GET', '/setlists/' + ANN)).text()).lists), ['sl_a']);
  assert.deepEqual(Object.keys(JSON.parse(await (await call('GET', '/setlists/' + BO)).text()).lists), ['sl_b']);
  assert.equal(JSON.parse(await (await call('GET', '/playlist/' + ANN)).text()).queue[0].slug, 'oak-tree');
  assert.deepEqual([...kv.m.keys()].sort(), ['playlist:' + ANN, 'setlists:' + ANN, 'setlists:' + BO]);
});

test('PUT: refuses what is not a set of setlists, and stores nothing', async () => {
  const bad = [
    ['{not json', 'invalid json'],
    ['[]', 'invalid setlists'],
    ['null', 'invalid setlists'],
    ['"text"', 'invalid setlists'],
    [JSON.stringify({ v: 1 }), 'invalid setlists'],
    [JSON.stringify({ lists: [] }), 'invalid setlists'],
    [JSON.stringify({ lists: { sl_a: null } }), 'invalid setlists'],
    [JSON.stringify({ lists: { sl_a: { songs: [] } } }), 'invalid setlists'],
    [JSON.stringify({ lists: { sl_a: { name: 'No songs field' } } }), 'invalid setlists'],
    [JSON.stringify({ lists: { sl_a: { name: 'Songs as text', songs: 'oak-tree' } } }), 'invalid setlists'],
    [JSON.stringify({ queue: [song('oak-tree')], savedAt: 1 }), 'invalid setlists'],
  ];
  for (const [body, message] of bad) {
    const r = await call('PUT', '/setlists/' + ANN, { body });
    assert.equal(r.status, 400, body);
    assert.equal(await r.text(), message, body);
    assert.equal(r.headers.get('Access-Control-Allow-Origin'), SITE);
  }
  assert.equal(kv.m.size, 0);
});

test('PUT: refuses a document that is too big or holds too many setlists', async () => {
  const big = docOf([setlist('sl_a', 'x'.repeat(SETLISTS_MAX_BYTES), ['oak-tree'])]);
  const tooBig = await call('PUT', '/setlists/' + ANN, { body: big });
  assert.equal(tooBig.status, 413);
  assert.equal(await tooBig.text(), 'payload too large');

  const many = [];
  for (let i = 0; i <= SETLISTS_MAX_LISTS; i++) many.push(setlist('sl_' + i, 'List ' + i, []));
  const tooMany = await call('PUT', '/setlists/' + ANN, { body: docOf(many) });
  assert.equal(tooMany.status, 413);
  assert.equal(await tooMany.text(), 'too many setlists');

  // Right at the limit goes through.
  const ok = await call('PUT', '/setlists/' + ANN, { body: docOf(many.slice(0, SETLISTS_MAX_LISTS)) });
  assert.equal(ok.status, 200);
  assert.equal(kv.m.get('setlists:' + ANN).o.metadata.n, SETLISTS_MAX_LISTS);
});

test('a hundred setlists of twenty songs fit', async () => {
  const lists = [];
  for (let i = 0; i < 100; i++) {
    lists.push(setlist('sl_' + i, 'A setlist with a middling name ' + i,
      Array.from({ length: 20 }, (_, j) => 'a-song-with-a-fairly-long-slug-' + i + '-' + j)));
  }
  const r = await call('PUT', '/setlists/' + ANN, { body: docOf(lists) });
  assert.equal(r.status, 200);
  assert.equal(kv.m.get('setlists:' + ANN).o.metadata.songs, 2000);
});

test('other methods and other paths', async () => {
  assert.equal((await call('DELETE', '/setlists/' + ANN)).status, 405);
  assert.equal((await call('POST', '/setlists/' + ANN, { body: {} })).status, 405);
  assert.equal((await call('GET', '/setlists/short')).status, 404);
  assert.equal((await call('GET', '/setlists/')).status, 404);
  assert.equal((await call('GET', '/setlists')).status, 404);
  const pre = await call('OPTIONS', '/setlists/' + ANN);
  assert.equal(pre.status, 204);
  assert.match(pre.headers.get('Access-Control-Allow-Methods'), /PUT/);
  assert.equal(pre.headers.get('Access-Control-Allow-Origin'), SITE);
});

// ---------------------------------------------------------------- who is asking

test('only the member reads and writes their setlists', async () => {
  const doc = docOf([setlist('sl_a', 'Friday row', ['oak-tree'])]);
  assert.equal((await call('PUT', '/setlists/' + ANN, { body: doc })).status, 200);
  const before = kv.m.get('setlists:' + ANN).v;

  // No token: the UUID alone opens nothing.
  for (const method of ['GET', 'PUT']) {
    const r = await call(method, '/setlists/' + ANN, { as: null, body: method === 'PUT' ? docOf([]) : undefined });
    assert.equal(r.status, 401, method);
    assert.ok(!(await r.text()).includes('Friday row'));
    assert.equal(r.headers.get('Access-Control-Allow-Origin'), SITE);
  }
  // Another member's token.
  for (const method of ['GET', 'PUT']) {
    const r = await call(method, '/setlists/' + ANN, { as: BO, body: method === 'PUT' ? docOf([]) : undefined });
    assert.equal(r.status, 403, method);
    assert.ok(!(await r.text()).includes('Friday row'));
  }
  assert.equal(kv.m.get('setlists:' + ANN).v, before);
  assert.equal(kv.m.has('setlists:' + BO), false);
});

test('a token that is stale, forged or of the wrong kind opens nothing', async () => {
  await call('PUT', '/setlists/' + ANN, { body: docOf([setlist('sl_a', 'Friday row', ['oak-tree'])]) });
  const now = Math.floor(Date.now() / 1000);
  const other = await makeKeys();
  const bad = {
    expired: await tokenFor(ANN, { exp: now - 120 }),
    'identity token': await tokenFor(ANN, { scope: 'members:identity' }),
    'another site': await tokenFor(ANN, { iss: 'https://evil.test/members/api', aud: 'https://evil.test/members/api' }),
    'signed by another key': await entitlementToken(other, SITE, { sub: 'member@example.com', member_uuid: ANN }, { kid: keys.jwk.kid }),
    'not a token': 'abc',
    'the backup token': TOKEN,
  };
  for (const [what, t] of Object.entries(bad)) {
    const r = await call('GET', '/setlists/' + ANN, { headers: { Authorization: 'Bearer ' + t } });
    assert.equal(r.status, 401, what);
    assert.ok(!(await r.text()).includes('Friday row'), what);
  }
});

test('if the site\'s keys cannot be read, the Worker says so and gives nothing out', async () => {
  await call('PUT', '/setlists/' + ANN, { body: docOf([setlist('sl_a', 'Friday row', ['oak-tree'])]) });
  forget();
  keysDown = true;
  const r = await call('GET', '/setlists/' + ANN);
  assert.equal(r.status, 503);
  assert.ok(!(await r.text()).includes('Friday row'));
});

test('the browser may send the token: the preflight allows it, here and on the playlist route only', async () => {
  const pre = await call('OPTIONS', '/setlists/' + ANN, { as: null });
  assert.equal(pre.status, 204);
  assert.match(pre.headers.get('Access-Control-Allow-Headers'), /Authorization/);
  assert.match(pre.headers.get('Access-Control-Allow-Methods'), /PUT/);
  assert.equal(pre.headers.get('Access-Control-Allow-Origin'), SITE);
  // The playlist route takes the token too since Dec 28, 2026 (test/playlist.test.js).
  const playlist = await call('OPTIONS', '/playlist/' + ANN);
  assert.equal(playlist.headers.get('Access-Control-Allow-Headers'), 'Authorization, Content-Type');
  const shared = await call('OPTIONS', '/shared/abcd1234');
  assert.equal(shared.headers.get('Access-Control-Allow-Headers'), 'Content-Type');
});

test('the playlist route asks for no token while PLAYLIST_TOKEN is optional', async () => {
  assert.equal((await call('PUT', '/playlist/' + ANN, { body: { queue: [song('oak-tree')], savedAt: 1 } })).status, 200);
  assert.equal(JSON.parse(await (await call('GET', '/playlist/' + ANN)).text()).queue[0].slug, 'oak-tree');
});

test('PUT: before the first change of a day lands, the document as it stood is kept', async () => {
  const day = new Date().toISOString().slice(0, 10);
  const was = 'setlists-was:' + ANN + ':' + day;
  const v1 = JSON.stringify(docOf([setlist('sl_a', 'Friday row', ['oak-tree'])]));
  const v2 = JSON.stringify(docOf([setlist('sl_a', 'Friday row', ['oak-tree']), setlist('sl_b', 'Wood day', [])]));
  const v3 = JSON.stringify(docOf([]));

  await call('PUT', '/setlists/' + ANN, { body: v1 });
  assert.deepEqual([...kv.m.keys()], ['setlists:' + ANN], 'nothing to keep on the first save');

  await call('PUT', '/setlists/' + ANN, { body: v2 });
  assert.equal(kv.m.get(was).v, v1);
  assert.equal(kv.m.get(was).o.expirationTtl, 35 * 24 * 60 * 60);
  assert.equal(kv.m.get('setlists:' + ANN).v, v2);

  // Later changes the same day leave the kept copy alone: it is the start of the day.
  await call('PUT', '/setlists/' + ANN, { body: v3 });
  assert.equal(kv.m.get(was).v, v1);
  assert.equal(kv.m.get('setlists:' + ANN).v, v3);
  assert.deepEqual([...kv.m.keys()].sort(), ['setlists-was:' + ANN + ':' + day, 'setlists:' + ANN]);

  // The same document sent twice keeps nothing new.
  await call('PUT', '/setlists/' + BO, { body: v1 });
  await call('PUT', '/setlists/' + BO, { body: v1 });
  assert.equal(kv.m.has('setlists-was:' + BO + ':' + day), false);
});

test('PUT: a kept copy that cannot be written does not stop the save', async () => {
  const day = new Date().toISOString().slice(0, 10);
  const was = 'setlists-was:' + ANN + ':' + day;
  await call('PUT', '/setlists/' + ANN, { body: docOf([setlist('sl_a', 'One', [])]) });
  kv.refuse.add(was);
  const next = JSON.stringify(docOf([setlist('sl_a', 'One', []), setlist('sl_b', 'Two', [])]));
  const r = await call('PUT', '/setlists/' + ANN, { body: next });
  assert.equal(r.status, 200);
  assert.deepEqual(kv.refused, [was]);
  assert.equal(kv.m.get('setlists:' + ANN).v, next);
});

test('PUT: an address that writes too fast is told to wait, and nothing is stored', async () => {
  const seen = [];
  env.TV_INBOX_LIMIT = { async limit({ key }) { seen.push(key); return { success: false }; } };
  const r = await call('PUT', '/setlists/' + ANN, { body: docOf([setlist('sl_a', 'One', [])]), headers: { 'cf-connecting-ip': '203.0.113.9' } });
  assert.equal(r.status, 429);
  assert.equal(r.headers.get('Retry-After'), '60');
  assert.equal(r.headers.get('Access-Control-Allow-Origin'), SITE);
  assert.deepEqual(seen, ['setlists:203.0.113.9']);
  assert.equal(kv.m.size, 0);
  // Reading is not limited.
  assert.equal((await call('GET', '/setlists/' + ANN, { headers: { 'cf-connecting-ip': '203.0.113.9' } })).status, 200);
});

// ---------------------------------------------------------------- /admin/setlists

const admin = (query = '', headers = { Authorization: 'Bearer ' + TOKEN }) => call('GET', '/admin/setlists' + query, { headers });

async function seed() {
  await call('PUT', '/setlists/' + ANN, { body: docOf([
    setlist('sl_a', 'Friday row', ['haul-on-the-bowline', 'south-australia'], 1766000000000, { shareId: 'abc123defxyz' }),
    setlist('sl_b', 'Wood, "day"', ['oak-tree'], 1766100000000),
  ], { sl_gone: 1765000000000 }) });
  await call('PUT', '/setlists/' + BO, { body: docOf([setlist('sl_c', 'Bo one', [], 1766200000000)]) });
  await call('PUT', '/shared/abc123defxyz', { body: { shareId: 'abc123defxyz', name: 'Friday row', songs: [song('haul-on-the-bowline')], owner_name: 'Ann Rower', shared_at: 1766050000000 } });
  await call('PUT', '/playlist/' + ANN, { body: { queue: [song('oak-tree')], savedAt: 1 } });
}

test('admin: closed until the token is set, and to anyone without it', async () => {
  await seed();
  delete env.SETLISTS_ADMIN_TOKEN;
  const unset = await admin();
  assert.equal(unset.status, 503);
  assert.equal((await unset.json()).ok, false);

  env.SETLISTS_ADMIN_TOKEN = TOKEN;
  for (const headers of [{}, { Authorization: 'Bearer wrong' }, { Authorization: 'Bearer ' + TOKEN + 'x' }, { Authorization: 'Bearer ' + TOKEN.slice(0, -1) }, { Authorization: TOKEN }]) {
    const r = await admin('', headers);
    assert.equal(r.status, 401, JSON.stringify(headers));
    const text = await r.text();
    assert.equal(JSON.parse(text).ok, false);
    assert.ok(!text.includes('Friday row'));
  }
  assert.equal((await admin('?token=wrong', {})).status, 401);
  assert.equal((await admin('?token=', {})).status, 401);
});

test('admin: the token opens it, as a header or in the address', async () => {
  await seed();
  const byHeader = await admin();
  assert.equal(byHeader.status, 200);
  assert.equal(byHeader.headers.get('Cache-Control'), 'no-store');
  assert.equal(byHeader.headers.get('X-Robots-Tag'), 'noindex');
  // No other site's page may read it.
  assert.equal(byHeader.headers.get('Access-Control-Allow-Origin'), null);
  const byAddress = await admin('?token=' + TOKEN, {});
  assert.equal(byAddress.status, 200);
  assert.deepEqual((await byAddress.json()).items.map((i) => i.uuid), (await byHeader.json()).items.map((i) => i.uuid));
});

test('admin: lists every member\'s setlists, and only setlists', async () => {
  await seed();
  const data = await (await admin()).json();
  assert.equal(data.ok, true);
  assert.equal(data.kind, 'members');
  assert.equal(data.count, 2);
  assert.equal(data.next, null);
  assert.deepEqual(data.unreadable, []);
  assert.match(data.at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);

  const ann = data.items.find((i) => i.uuid === ANN);
  assert.equal(ann.saved_at, 1766900000000);
  assert.equal(ann.deleted, 1);
  assert.equal(ann.doc, undefined);
  assert.deepEqual(ann.setlists.map((s) => s.name), ['Friday row', 'Wood, "day"']);
  assert.deepEqual(ann.setlists[0], {
    id: 'sl_a', name: 'Friday row', song_count: 2, songs: ['haul-on-the-bowline', 'south-australia'],
    created_at: 1766000000000, updated_at: 1766000000000, share_id: 'abc123defxyz', owner_name: 'Ann Rower',
  });
  const bo = data.items.find((i) => i.uuid === BO);
  assert.equal(bo.setlists[0].song_count, 0);
  assert.equal(bo.setlists[0].share_id, null);
});

test('admin: full=1 adds each stored document whole, for putting one back', async () => {
  await seed();
  const data = await (await admin('?full=1')).json();
  const ann = data.items.find((i) => i.uuid === ANN);
  assert.deepEqual(ann.doc, JSON.parse(kv.m.get('setlists:' + ANN).v));
  // Sent back to the member's own address, it is the same document again.
  const before = kv.m.get('setlists:' + ANN).v;
  kv.m.delete('setlists:' + ANN);
  assert.equal((await call('PUT', '/setlists/' + ANN, { body: ann.doc })).status, 200);
  assert.deepEqual(JSON.parse(kv.m.get('setlists:' + ANN).v), JSON.parse(before));
});

test('admin: pages through many members without missing or repeating one', async () => {
  const uuids = [];
  for (let i = 0; i < 7; i++) {
    const u = 'member-' + i + '-0000-0000';
    uuids.push(u);
    await call('PUT', '/setlists/' + u, { body: docOf([setlist('sl_' + i, 'List ' + i, ['oak-tree'])]) });
  }
  const seen = [];
  let query = '?limit=3';
  let pages = 0;
  for (;;) {
    const data = await (await admin(query)).json();
    pages++;
    assert.ok(data.count <= 3);
    seen.push(...data.items.map((i) => i.uuid));
    if (!data.next) break;
    query = '?limit=3&cursor=' + encodeURIComponent(data.next);
  }
  assert.equal(pages, 3);
  assert.deepEqual(seen.sort(), uuids.sort());
});

test('admin: limit is held between 1 and 500', async () => {
  await seed();
  assert.equal((await (await admin('?limit=0')).json()).count, 2);
  assert.equal((await (await admin('?limit=-5')).json()).count, 1);
  assert.equal((await (await admin('?limit=abc')).json()).count, 2);
  assert.equal((await (await admin('?limit=99999')).json()).count, 2);
  assert.equal((await (await admin('?limit=1')).json()).count, 1);
});

test('admin: kind=shared lists the shared setlists', async () => {
  await seed();
  const data = await (await admin('?kind=shared')).json();
  assert.equal(data.kind, 'shared');
  assert.equal(data.count, 1);
  assert.deepEqual(data.items[0], {
    share_id: 'abc123defxyz', name: 'Friday row', owner_name: 'Ann Rower', shared_at: 1766050000000,
    song_count: 1, songs: ['haul-on-the-bowline'],
  });
});

test('admin: kind=was lists the copies kept from earlier days, for all members or one', async () => {
  await seed();
  // Stand in for two earlier days.
  kv.m.set('setlists-was:' + ANN + ':2026-12-20', { v: JSON.stringify(docOf([setlist('sl_old', 'Lost later', ['oak-tree'], 1766000000000)])), o: {} });
  kv.m.set('setlists-was:' + ANN + ':2026-12-24', { v: JSON.stringify(docOf([setlist('sl_a', 'Friday row', [], 1766000000000)])), o: {} });
  kv.m.set('setlists-was:' + BO + ':2026-12-24', { v: JSON.stringify(docOf([])), o: {} });

  const all = await (await admin('?kind=was')).json();
  assert.equal(all.kind, 'was');
  assert.deepEqual(all.items.map((i) => i.uuid + ' ' + i.day), [ANN + ' 2026-12-20', ANN + ' 2026-12-24', BO + ' 2026-12-24']);
  assert.deepEqual(all.items[0].setlists.map((s) => s.name), ['Lost later']);
  assert.equal(all.items[0].doc, undefined);

  const hers = await (await admin('?kind=was&full=1&uuid=' + ANN)).json();
  assert.deepEqual(hers.items.map((i) => i.day), ['2026-12-20', '2026-12-24']);
  assert.equal(hers.items[0].doc.lists.sl_old.name, 'Lost later');
  // A uuid that is not one narrows nothing.
  assert.equal((await (await admin('?kind=was&uuid=bad uuid')).json()).count, 3);

  const csv = (await (await admin('?kind=was&format=csv')).text()).trim().split('\n');
  assert.equal(csv[1], 'was 2026-12-20,' + ANN + ',sl_old,Lost later,1,2025-12-17T19:33:20Z,,oak-tree');

  // The members' list does not count the kept copies as members.
  const members = await (await admin()).json();
  assert.deepEqual(members.items.map((i) => i.uuid).sort(), [ANN, BO].sort());
  assert.ok(members.items.every((i) => i.day === undefined));
});

test('admin: format=csv gives one row per setlist', async () => {
  await seed();
  const r = await admin('?format=csv');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('Content-Type'), /^text\/csv/);
  assert.equal(r.headers.get('X-Next-Cursor'), '');
  const rows = (await r.text()).trim().split('\n');
  assert.equal(rows[0], 'kind,owner,setlist_id,name,song_count,updated_at,share_id,songs');
  assert.equal(rows.length, 4);
  assert.equal(rows[1], 'member,' + ANN + ',sl_a,Friday row,2,2025-12-17T19:33:20Z,abc123defxyz,haul-on-the-bowline south-australia');
  // A name with a comma and quotes is quoted, quotes doubled.
  assert.equal(rows[2], 'member,' + ANN + ',sl_b,"Wood, ""day""",1,2025-12-18T23:20:00Z,,oak-tree');
  assert.equal(rows[3], 'member,' + BO + ',sl_c,Bo one,0,2025-12-20T03:06:40Z,,');

  const shared = (await (await admin('?kind=shared&format=csv')).text()).trim().split('\n');
  assert.equal(shared.length, 2);
  assert.equal(shared[1], 'shared,Ann Rower,abc123defxyz,Friday row,1,2025-12-18T09:26:40Z,abc123defxyz,haul-on-the-bowline');

  const paged = await admin('?format=csv&limit=1');
  assert.notEqual(paged.headers.get('X-Next-Cursor'), '');
});

test('admin: a name a spreadsheet would run as a formula gets a leading apostrophe in the CSV', async () => {
  await call('PUT', '/setlists/' + ANN, { body: docOf([
    setlist('sl_a', '=HYPERLINK("http://evil.test","x")', ['oak-tree'], 1766000000000),
    setlist('sl_b', '+1', [], 1766000000000),
    setlist('sl_c', '@me', [], 1766000000000),
    setlist('sl_d', '-x', [], 1766000000000),
  ]) });
  const rows = (await (await admin('?format=csv')).text()).trim().split('\n');
  assert.equal(rows[1], 'member,' + ANN + ',sl_a,"\'=HYPERLINK(""http://evil.test"",""x"")",1,2025-12-17T19:33:20Z,,oak-tree');
  assert.match(rows[2], /,sl_b,'\+1,0,/);
  assert.match(rows[3], /,sl_c,'@me,0,/);
  assert.match(rows[4], /,sl_d,'-x,0,/);
});

test('admin: a value it cannot read is named and does not stop the rest', async () => {
  await seed();
  kv.m.set('setlists:broken-0000', { v: '{not json', o: {} });
  kv.m.set('setlists:array-00000', { v: '[1,2]', o: {} });
  const data = await (await admin()).json();
  assert.equal(data.count, 2);
  assert.deepEqual(data.unreadable.sort(), ['setlists:array-00000', 'setlists:broken-0000']);
});

test('admin: only reads', async () => {
  await seed();
  const before = JSON.stringify([...kv.m.entries()]);
  const puts = kv.puts.length;
  await admin('?full=1');
  await admin('?kind=shared&format=csv');
  assert.equal(JSON.stringify([...kv.m.entries()]), before);
  assert.equal(kv.puts.length, puts);
  // Nothing but GET reaches it.
  for (const method of ['POST', 'PUT', 'DELETE']) {
    const r = await call(method, '/admin/setlists', { headers: { Authorization: 'Bearer ' + TOKEN } });
    assert.equal(r.status, 404, method);
  }
  assert.equal(JSON.stringify([...kv.m.entries()]), before);
});

test('admin: an address that asks too fast is told to wait', async () => {
  await seed();
  const seen = [];
  env.TV_INBOX_LIMIT = { async limit({ key }) { seen.push(key); return { success: false }; } };
  const r = await admin('', { Authorization: 'Bearer ' + TOKEN, 'cf-connecting-ip': '203.0.113.9' });
  assert.equal(r.status, 429);
  assert.deepEqual(seen, ['setlists-admin:203.0.113.9']);
});

// ---------------------------------------------------------------- the merge in player.js

const playerSource = readFileSync(new URL('../../player.js', import.meta.url), 'utf8');
const mergeSource = playerSource.split('/* merge:start */')[1].split('/* merge:end */')[0];
const mergeSetlistDocs = new Function(mergeSource + '\nreturn mergeSetlistDocs;')();

const NOW = 1766900000000;
const DAY = 24 * 60 * 60 * 1000;
const side = (lists, deleted = {}) => ({ lists: Object.fromEntries(lists.map((s) => [s.id, s])), deleted });
const names = (doc) => Object.values(doc.lists).map((s) => s.name).sort();

test('merge: the player source carries exactly one marked merge', () => {
  assert.equal(playerSource.split('/* merge:start */').length, 2);
  assert.equal(playerSource.split('/* merge:end */').length, 2);
  assert.equal(typeof mergeSetlistDocs, 'function');
});

test('merge: each side keeps what the other has not seen', () => {
  const phone = side([setlist('sl_a', 'Made on the phone', ['oak-tree'], 100)]);
  const laptop = side([setlist('sl_b', 'Made on the laptop', ['south-australia'], 200)]);
  const m = mergeSetlistDocs(phone, laptop, NOW);
  assert.deepEqual(names(m), ['Made on the laptop', 'Made on the phone']);
  assert.deepEqual(m.deleted, {});
  assert.deepEqual(names(mergeSetlistDocs(laptop, phone, NOW)), names(m));
});

test('merge: for a setlist on both sides the later change wins, whichever side holds it', () => {
  const older = setlist('sl_a', 'Friday row', ['oak-tree'], 100);
  const newer = { ...setlist('sl_a', 'Friday row, with one more', ['oak-tree', 'south-australia'], 100), updated_at: 500 };
  assert.equal(mergeSetlistDocs(side([older]), side([newer]), NOW).lists.sl_a.name, 'Friday row, with one more');
  assert.equal(mergeSetlistDocs(side([newer]), side([older]), NOW).lists.sl_a.name, 'Friday row, with one more');
  assert.equal(mergeSetlistDocs(side([newer]), side([older]), NOW).lists.sl_a.songs.length, 2);
});

test('merge: a setlist with no updated_at is dated by created_at', () => {
  const plain = { id: 'sl_a', name: 'Old style', songs: [], created_at: 300 };
  const newer = setlist('sl_a', 'Newer', [], 400);
  const olderStill = setlist('sl_a', 'Older', [], 200);
  assert.equal(mergeSetlistDocs(side([plain]), side([newer]), NOW).lists.sl_a.name, 'Newer');
  assert.equal(mergeSetlistDocs(side([plain]), side([olderStill]), NOW).lists.sl_a.name, 'Old style');
});

test('merge: two copies with the same time settle the same way on both devices', () => {
  const one = setlist('sl_a', 'Alpha', ['oak-tree'], 100);
  const two = setlist('sl_a', 'Beta', ['oak-tree'], 100);
  const here = mergeSetlistDocs(side([one]), side([two]), NOW).lists.sl_a.name;
  const there = mergeSetlistDocs(side([two]), side([one]), NOW).lists.sl_a.name;
  assert.equal(here, there);
  // The same copy on both sides is simply kept.
  assert.deepEqual(mergeSetlistDocs(side([one]), side([{ ...one }]), NOW).lists.sl_a, one);
});

test('merge: a deleted setlist stays deleted, and the mark is kept for the next device', () => {
  const stillThere = side([setlist('sl_a', 'Deleted on the phone', ['oak-tree'], 100), setlist('sl_b', 'Kept', [], 100)]);
  const deletedHere = side([setlist('sl_b', 'Kept', [], 100)], { sl_a: NOW - DAY });
  for (const m of [mergeSetlistDocs(deletedHere, stillThere, NOW), mergeSetlistDocs(stillThere, deletedHere, NOW)]) {
    assert.deepEqual(names(m), ['Kept']);
    assert.deepEqual(m.deleted, { sl_a: NOW - DAY });
  }
  // A delete at the very moment of the last change counts as a delete.
  const sameMoment = mergeSetlistDocs(side([setlist('sl_a', 'x', [], 700)]), side([], { sl_a: 700 }), 800);
  assert.deepEqual(sameMoment.lists, {});
});

test('merge: a change made after the delete brings the setlist back and drops the mark', () => {
  const edited = side([{ ...setlist('sl_a', 'Edited later', ['oak-tree'], 100), updated_at: NOW - DAY }]);
  const deleted = side([], { sl_a: NOW - 2 * DAY });
  for (const m of [mergeSetlistDocs(edited, deleted, NOW), mergeSetlistDocs(deleted, edited, NOW)]) {
    assert.deepEqual(names(m), ['Edited later']);
    assert.deepEqual(m.deleted, {});
  }
});

test('merge: of two marks for one setlist the later is kept', () => {
  const m = mergeSetlistDocs(side([], { sl_a: NOW - 3 * DAY }), side([], { sl_a: NOW - DAY }), NOW);
  assert.deepEqual(m.deleted, { sl_a: NOW - DAY });
});

test('merge: marks older than 180 days are dropped, younger ones kept', () => {
  const m = mergeSetlistDocs(side([], { sl_old: NOW - 181 * DAY, sl_young: NOW - 179 * DAY }), side([], { sl_other: NOW - 400 * DAY }), NOW);
  assert.deepEqual(m.deleted, { sl_young: NOW - 179 * DAY });
});

test('merge: a broken setlist or a broken side is passed over, not copied', () => {
  const good = setlist('sl_a', 'Good', ['oak-tree'], 100);
  const broken = { lists: { sl_a: null, sl_b: 'text', sl_c: { name: 'No songs' }, sl_d: { songs: [] }, sl_e: [] }, deleted: 'nope' };
  assert.deepEqual(mergeSetlistDocs(side([good]), broken, NOW), { lists: { sl_a: good }, deleted: {} });
  assert.deepEqual(mergeSetlistDocs(broken, side([good]), NOW), { lists: { sl_a: good }, deleted: {} });
  for (const nothing of [null, undefined, 'text', 5, [], {}, { lists: [] }, { lists: null }]) {
    assert.deepEqual(mergeSetlistDocs(side([good]), nothing, NOW), { lists: { sl_a: good }, deleted: {} });
    assert.deepEqual(mergeSetlistDocs(nothing, side([good]), NOW), { lists: { sl_a: good }, deleted: {} });
  }
  assert.deepEqual(mergeSetlistDocs(null, undefined, NOW), { lists: {}, deleted: {} });
});

test('merge: merging again changes nothing, and neither side is altered', () => {
  const a = side([setlist('sl_a', 'A', ['oak-tree'], 100), setlist('sl_b', 'B old', [], 100), setlist('sl_x', 'Gone', [], 50)], { sl_y: NOW - DAY });
  const b = side([{ ...setlist('sl_b', 'B new', ['south-australia'], 100), updated_at: 900 }, setlist('sl_c', 'C', [], 300)], { sl_x: NOW - 2 * DAY });
  const aBefore = JSON.stringify(a);
  const bBefore = JSON.stringify(b);
  const m = mergeSetlistDocs(a, b, NOW);
  assert.deepEqual(names(m), ['A', 'B new', 'C']);
  assert.deepEqual(m.deleted, { sl_x: NOW - 2 * DAY, sl_y: NOW - DAY });
  assert.equal(JSON.stringify(a), aBefore);
  assert.equal(JSON.stringify(b), bBefore);
  assert.deepEqual(mergeSetlistDocs(m, m, NOW), m);
  assert.deepEqual(mergeSetlistDocs(m, a, NOW), m);
  assert.deepEqual(mergeSetlistDocs(b, m, NOW), m);
  const other = mergeSetlistDocs(b, a, NOW);
  assert.deepEqual(other.lists, m.lists);
  assert.deepEqual(other.deleted, m.deleted);
});

test('merge: three devices reach the same setlists in any order', () => {
  const one = side([setlist('sl_a', 'A', [], 100), setlist('sl_b', 'B v1', [], 100)], { sl_d: NOW - DAY });
  const two = side([{ ...setlist('sl_b', 'B v2', ['oak-tree'], 100), updated_at: 200 }, setlist('sl_c', 'C', [], 150), setlist('sl_d', 'D', [], 100)]);
  const three = side([{ ...setlist('sl_b', 'B v3', [], 100), updated_at: 300 }], { sl_a: NOW - DAY });
  const orders = [[one, two, three], [one, three, two], [two, one, three], [two, three, one], [three, one, two], [three, two, one]];
  const results = orders.map(([x, y, z]) => mergeSetlistDocs(mergeSetlistDocs(x, y, NOW), z, NOW));
  for (const r of results) {
    assert.deepEqual(names(r), ['B v3', 'C']);
    assert.deepEqual(r.deleted, { sl_a: NOW - DAY, sl_d: NOW - DAY });
  }
});

// ---------------------------------------------------------------- putting a setlist back

test('restore: a setlist put back outlives the delete mark on every device', () => {
  const lost = setlist('sl_a', 'Deleted by mistake', ['oak-tree'], NOW - 30 * DAY);
  const atWorker = { v: 1, lists: { sl_b: setlist('sl_b', 'Kept', [], NOW - DAY) }, deleted: { sl_a: NOW - DAY }, savedAt: NOW - DAY };
  const before = JSON.stringify(atWorker);
  const back = restoreSetlist(atWorker, lost, NOW);
  assert.equal(JSON.stringify(atWorker), before, 'the document read from the Worker is not altered');
  assert.deepEqual(Object.keys(back.lists).sort(), ['sl_a', 'sl_b']);
  assert.equal(back.lists.sl_a.updated_at, NOW);
  assert.deepEqual(back.deleted, {});
  assert.equal(back.savedAt, NOW);

  // A device that still holds the setlist's delete mark merges with it and keeps the setlist.
  const device = side([setlist('sl_b', 'Kept', [], NOW - DAY)], { sl_a: NOW - DAY });
  const merged = mergeSetlistDocs(device, back, NOW + 1000);
  assert.deepEqual(names(merged), ['Deleted by mistake', 'Kept']);
  assert.deepEqual(merged.deleted, {});
});

test('restore: works for a member with nothing stored, and refuses what is not a setlist', () => {
  const lost = setlist('sl_a', 'Only one', ['oak-tree'], 100);
  for (const nothing of [null, undefined, [], 'text']) {
    const back = restoreSetlist(nothing, lost, NOW);
    assert.deepEqual(Object.keys(back.lists), ['sl_a']);
    assert.equal(back.v, 1);
  }
  for (const bad of [null, {}, { id: 'sl_a', name: 'No songs' }, { name: 'No id', songs: [] }, { id: '', name: 'Empty id', songs: [] }, [lost]]) {
    assert.throws(() => restoreSetlist({ lists: {} }, bad, NOW), /not a setlist/);
  }
});

test('restore: what it writes is a document the Worker takes', async () => {
  const back = restoreSetlist(null, setlist('sl_a', 'Back again', ['oak-tree'], 100), NOW);
  const r = await call('PUT', '/setlists/' + ANN, { body: back });
  assert.equal(r.status, 200);
});
