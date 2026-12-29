// The member's playlist, when it is stored.
//
// A player from v0.17.0 on gives every song in the playlist a mark (put) and writes down
// the marks of the songs taken out (gone). When such a playlist comes in over one that has
// marks too, the two are joined, so a song that another device stored a moment ago is not
// lost. A playlist with no marks, from the player before that, is stored as it is, as
// always. docs/setlists.md, "The playlist's merge", has the rule.

// The same lines as in player.js. test/playlist-merge.test.js checks that they are.
  /* playlist-merge:start */
  function joinPlaylists(mine, theirs, base) {
    var idsOf = function (q) { return q.map(function (e) { return e.put; }); };
    var same = function (a, b) { return a.length === b.length && a.every(function (x, i) { return x === b[i]; }); };
    var out = {};
    var gone = [];
    (theirs.gone || []).concat(mine.gone || []).forEach(function (id) {
      if (typeof id === 'string' && !out['$' + id]) { out['$' + id] = true; gone.push(id); }
    });
    // A song from a player that gives no marks takes the mark this side knows it by.
    var known = {};
    mine.queue.forEach(function (e) { known['$' + e.slug] = e.put; });
    (base ? base.ids : []).forEach(function (id) { known['$' + id.split('~')[0]] = id; });
    var marked = function (e) {
      if (typeof e.put === 'string' && e.put) return e;
      var id = known['$' + e.slug];
      if (!id) for (id = e.slug; out['$' + id];) id += '~again';
      return Object.assign({}, e, { put: id });
    };
    var there = theirs.queue.map(marked);
    var stays = function (e) { return !out['$' + e.put]; };
    var a = mine.queue.filter(stays);
    var b = there.filter(stays);
    var idsHere = idsOf(mine.queue);
    var idsThere = idsOf(there);
    var baseIds = base ? base.ids : [];
    // Whose order stands? The Worker's, if this side only added songs. Not if the Worker's
    // copy has lost a song it held at the base, with nothing written down: it is then an
    // old copy, or one that another device wrote at the same moment.
    var onlyAdded = !!base && same(idsHere.filter(function (id) { return baseIds.indexOf(id) >= 0; }), baseIds);
    var theirsIsOld = a.some(function (e) { return baseIds.indexOf(e.put) >= 0 && idsThere.indexOf(e.put) < 0; });
    var first = onlyAdded && !theirsIsOld ? b : a;
    // A song that is on both sides under two marks: the mark of a song just put in here
    // stands, so that no one's removal of the earlier one takes it out.
    var mark = {};
    b.concat(a.filter(function (e) { return baseIds.indexOf(e.put) < 0; })).forEach(function (e) { mark['$' + e.slug] = e.put; });
    var seen = {};
    var queue = [];
    first.concat(first === b ? a : b).forEach(function (e) {
      if (seen['$' + e.slug]) return;
      seen['$' + e.slug] = true;
      var id = mark['$' + e.slug] || e.put;
      queue.push(id === e.put ? e : Object.assign({}, e, { put: id }));
    });
    var pageSame = !!base && same(idsHere, baseIds) && mine.link === base.link;
    var workerSame = !!base && same(idsThere, baseIds) && theirs.link === base.link;
    var link = mine.link === theirs.link || workerSame ? mine.link : pageSame ? theirs.link : null;
    return { queue: queue, gone: gone, link: link, idsThere: idsThere, both: !pageSame && !workerSame };
  }
  /* playlist-merge:end */

// What to store when `body` arrives and `stored` is there. Both are JSON text; `stored`
// may be null. `body` has been parsed once already, so it is good JSON.
export function playlistToStore(body, stored, maxLength) {
  const sent = JSON.parse(body);
  const marked = (d) => !!d && Array.isArray(d.queue) && Array.isArray(d.gone);
  if (!marked(sent) || !stored) return body;
  let held;
  try { held = JSON.parse(stored); } catch (e) { return body; }
  if (!marked(held)) return body;
  const side = (d) => ({
    queue: d.queue.filter((e) => !!e && typeof e.slug === 'string' && !!e.slug),
    gone: d.gone,
    link: d.linkedSetlistId || null,
  });
  const mine = side(sent);
  const joined = joinPlaylists(mine, side(held), null);
  // The same songs as were sent: the link that was sent stands. Otherwise only a link that
  // both name.
  const asSent = joined.queue.length === mine.queue.length && joined.queue.every((e, i) => e.slug === mine.queue[i].slug);
  const doc = { ...sent, queue: joined.queue, gone: joined.gone.slice(-1000), linkedSetlistId: asSent ? mine.link : joined.link };
  // The oldest marks go first if the whole is too long to store.
  while (doc.gone.length && JSON.stringify(doc).length > maxLength) doc.gone.splice(0, 50);
  return JSON.stringify(doc);
}
