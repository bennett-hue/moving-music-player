// Tests for how two copies of a member's playlist are joined (joinPlaylists, the same
// lines in player.js and worker/playlist.js), and for what the Worker stores when one
// comes in (playlistToStore). docs/setlists.md, "The playlist's merge", has the table.
// Run: cd worker && npm test. Nothing here touches the network.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import worker from '../worker.js';
import { fakeKV } from './fakes.js';

const lift = (file) => readFileSync(new URL(file, import.meta.url), 'utf8').match(/\/\* playlist-merge:start \*\/([\s\S]*?)\/\* playlist-merge:end \*\//)[1];
const joinPlaylists = new Function(lift('../../player.js') + '; return joinPlaylists;')();

test('player.js and the Worker hold the same merge', () => {
  assert.equal(lift('../../player.js'), lift('../playlist.js'));
});

// 'a1' is song a with the mark a~1.
const q = (s) => (s ? s.split(' ').map((x) => ({ slug: x[0], put: x[0] + '~' + x[1] })) : []);
const g = (s) => (s ? s.split(' ').map((x) => x[0] + '~' + x[1]) : []);
const side = (queue, gone = '', link = null) => ({ queue: q(queue), gone: g(gone), link });
const base = (ids, link = null) => ({ ids: g(ids), link });
const songs = (r) => r.queue.map((e) => e.slug).join('');

const B = 'a1 b1';
const page = {
  'no change': side(B),
  'songs added': side(B + ' x1'),
  'songs removed': side('b1', 'a1'),
  reordered: side('b1 a1'),
  cleared: side('', B),
  'another opened': side('s1 t1', B, 'S'),
};
const there = {
  'no change': side(B),
  'songs added': side(B + ' p1'),
  replaced: side('m1 n1', B, 'M'),
  empty: side('', B),
};
const table = {
  'no change': ['ab', 'abp', 'mn', ''],
  'songs added': ['abx', 'abpx', 'mnx', 'x'],
  'songs removed': ['b', 'bp', 'mn', ''],
  reordered: ['ba', 'bap', 'mn', ''],
  cleared: ['', 'p', 'mn', ''],
  'another opened': ['st', 'stp', 'stmn', 'st'],
};
for (const [here, row] of Object.entries(table)) {
  Object.keys(there).forEach((elsewhere, i) => {
    test('page: ' + here + ', Worker: ' + elsewhere, () => {
      const r = joinPlaylists(page[here], there[elsewhere], base(B));
      assert.equal(songs(r), row[i]);
      assert.equal(new Set(r.queue.map((e) => e.slug)).size, r.queue.length);
    });
  });
}

test('the link goes with the list', () => {
  const at = (mine, theirs, b) => joinPlaylists(mine, theirs, b).link;
  assert.equal(at(side(B + ' x1', '', 'L'), side(B, '', 'L'), base(B, 'L')), 'L');
  assert.equal(at(side(B, '', 'L'), side('m1', B, 'M'), base(B, 'L')), 'M');
  assert.equal(at(side('s1', B, 'S'), side(B, '', 'L'), base(B, 'L')), 'S');
  assert.equal(at(side(B + ' x1', '', 'L'), side(B + ' p1', '', 'L'), base(B, 'L')), 'L');
  assert.equal(at(side('s1', B, 'S'), side(B + ' p1', '', 'L'), base(B, 'L')), null);
  assert.equal(at(side(B + ' x1', '', 'L'), side('m1', B, 'M'), base(B, 'L')), null);
  // Both changed, and the list is still one side's own.
  assert.equal(at(side('s1', B, 'S'), side('a1', 'b1', 'L'), base(B, 'L')), 'S');
  assert.equal(at(side(B + ' x1', '', 'L'), side(B, '', 'C'), base(B, 'L')), 'L');
  assert.equal(at(side('b1', 'a1', 'L'), side('m1', B, 'M'), base(B, 'L')), 'M');
  // The same songs under two names: the one this page saved. If only the other saved: that.
  assert.equal(at(side(B, '', 'N'), side(B, '', 'C'), base(B, 'L')), 'N');
  assert.equal(at(side(B, '', 'L'), side(B, '', 'C'), base(B, 'L')), 'C');
  // Saved as N here, and a song of it was taken out there: N does not hold this list.
  assert.equal(at(side(B, '', 'N'), side('a1', 'b1', 'L'), base(B, 'L')), null);
});

test('a song put in again stands over the removal of the earlier one, either way round', () => {
  assert.equal(songs(joinPlaylists(side('b1', 'a1'), side('b1 a2', 'a1'), base(B))), 'ba');
  assert.equal(songs(joinPlaylists(side('b1 a2', 'a1'), side('b1', 'a1'), base(B))), 'ba');
});

test('the same song put in on both sides is in once, under the mark of the one just put in here', () => {
  const r = joinPlaylists(side('b2', '', null), side(B), base(''));
  assert.equal(songs(r), 'ab');
  assert.deepEqual(r.queue.map((e) => e.put), ['a~1', 'b~2']);
  // So a removal of the earlier one, on a device that has not seen this, does not take it out.
  assert.equal(songs(joinPlaylists(side('a1', 'b1'), { ...side(''), queue: r.queue }, base(B))), 'ab');
});

test('a song missing from the Worker\'s copy, with nothing written down, stays where it was', () => {
  assert.equal(songs(joinPlaylists(side('a1 x1 b1'), side(B), base('a1 x1 b1'))), 'axb');
});

test('a copy from the player before the marks: songs are known by name', () => {
  const plain = (s) => ({ queue: s.split('').map((slug) => ({ slug })), gone: [], link: null });
  const r = joinPlaylists(side(B + ' x1'), plain('abp'), base(B));
  assert.equal(songs(r), 'abpx');
  assert.deepEqual(r.queue.map((e) => e.put), ['a~1', 'b~1', 'p', 'x~1']);
  assert.equal(songs(joinPlaylists(side('b1', 'a1'), plain('abp'), base(B))), 'bp');
  // Taken out under its plain name, and put in again by that player.
  assert.equal(songs(joinPlaylists({ queue: [], gone: ['p'], link: null }, plain('p'), base(''))), 'p');
});

// ---------------------------------------------------------------- what the Worker stores

const UUID = '11111111-1111-4111-8111-111111111111';
const doc = (queue, gone, link = null) => ({ linkedSetlistId: link, queue: q(queue).map((e) => ({ ...e, title: e.slug })), ...(gone === null ? {} : { gone: g(gone) }), savedAt: 1 });
async function store(first, second) {
  const kv = fakeKV();
  const env = { MMP_KV: kv, PLAYLIST_TOKEN: 'optional' };
  for (const body of [first, second]) {
    const r = await worker.fetch(new Request('https://worker.test/playlist/' + UUID, { method: 'PUT', body: JSON.stringify(body) }), env, { waitUntil() {} });
    assert.equal(r.status, 200);
  }
  return JSON.parse(kv.m.get('playlist:' + UUID).v);
}
const named = (d) => d.queue.map((e) => e.slug).join('');

test('the Worker joins a marked playlist to a marked one', async () => {
  const d = await store(doc(B + ' p1', '', 'L'), doc(B + ' x1', '', 'L'));
  assert.equal(named(d), 'abxp');
  assert.equal(d.linkedSetlistId, 'L');
  assert.deepEqual(d.queue[3], { slug: 'p', put: 'p~1', title: 'p' });
  assert.equal(named(await store(doc(B + ' p1', ''), doc('', B))), 'p');
  assert.equal(named(await store(doc('b1', 'a1'), doc(B + ' x1', ''))), 'bx');
});

test('the link that was sent stands if nothing is joined to it, and goes if the two differ', async () => {
  assert.equal((await store(doc(B, '', 'L'), doc('s1 t1', B, 'S'))).linkedSetlistId, 'S');
  assert.equal((await store(doc(B + ' p1', '', 'L'), doc('s1 t1', B, 'S'))).linkedSetlistId, null);
});

test('the player before the marks is served as before: what it sends is stored as sent', async () => {
  const plain = { linkedSetlistId: null, queue: [{ slug: 'z', title: 'z' }], savedAt: 2 };
  assert.deepEqual(await store(doc(B, ''), plain), plain);
  assert.deepEqual(await store(plain, doc(B, '')), doc(B, ''));
});

test('a joined playlist never grows past what the Worker takes', async () => {
  const many = (n, c) => Array.from({ length: n }, (_, i) => c + i + '~' + 'z'.repeat(60));
  const d = await store({ ...doc(B, ''), gone: many(900, 'm') }, { ...doc('x1', ''), gone: many(900, 'n') });
  assert.ok(JSON.stringify(d).length <= 100 * 1024);
  assert.equal(named(d), 'xab');
});
