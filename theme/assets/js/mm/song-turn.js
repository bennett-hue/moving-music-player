/* Paging through a songbook (Bennett, Dec 23, 2026: "some sort of easy way to page through the book"). On a song, the
   bent corner of the page and the words at the end of it open the next song of the songbook or album the reader came
   from, in the order of that book's own list. The page never names the book: most songs are in more than one, and he
   does not want people to think about that. A reader who came from anywhere else gets the song's first songbook. */
(function () {
  var BOOKS = ['walking', 'rowing', 'gathering', 'field-forest', 'originals', 'dance-instrumentals', 'love', 'courage', 'maine'], KEY = 'mm_from_book';
  var slugOf = function (path) {
    var m = /\/tag\/([^\/]+)\/?$/.exec(path || '');
    return m && (BOOKS.indexOf(m[1]) > -1 || m[1].indexOf('album-') === 0) ? m[1] : '';
  };

  // Everywhere but on a song: a link remembers the book it was in.
  if (!document.body.classList.contains('mm-song')) {
    document.addEventListener('click', function (e) {
      if (!e.target.closest || !e.target.closest('a[href]')) return;
      var box = e.target.closest('.fan-book,.mm-lp-notes'), all = box && box.querySelector('a.all,.go a');
      try { localStorage.setItem(KEY, slugOf(all ? all.pathname : location.pathname)); } catch (err) {}
    }, true);
    return;
  }

  var corner = document.querySelector('.mm-turn'), row = document.querySelector('.mm-turns');
  if (!corner || !row) return;
  var lists = {}, from = '';
  [].forEach.call(document.querySelectorAll('.mm-turn-list'), function (t) {
    lists[t.getAttribute('data-book')] = [].slice.call(t.content.querySelectorAll('a')).sort(function (a, b) {
      return a.textContent.trim().localeCompare(b.textContent.trim()); // as the book's own page sorts them
    });
  });
  try { from = localStorage.getItem(KEY) || ''; } catch (err) {}
  var songs = lists[from] || lists[BOOKS.filter(function (b) { return lists[b]; })[0]] || lists[Object.keys(lists)[0]] || [];
  var path = function (a) { return new URL(a.getAttribute('href'), location.href).pathname; };
  var at = songs.map(path).indexOf(location.pathname), n = songs.length;
  if (at < 0 || n < 2) return;
  var next = songs[(at + 1) % n], prev = songs[(at + n - 1) % n]; // after the last song comes the first
  var fill = function (a, song) { a.setAttribute('href', path(song)); a.querySelector('span').textContent = song.textContent.trim(); };
  fill(row.querySelector('.mm-next'), next); fill(row.querySelector('.mm-prev'), prev);
  corner.setAttribute('href', path(next));
  corner.setAttribute('aria-label', 'Next song: ' + next.textContent.trim());
  corner.title = 'Next song: ' + next.textContent.trim();
  row.hidden = corner.hidden = false;
  // The two slips behind the top of the page
  var slips = document.querySelector('.mm-slips');
  if (slips) {
    [['.mm-slip--prev', prev, 'Previous'], ['.mm-slip--next', next, 'Next']].forEach(function (s) {
      var a = slips.querySelector(s[0]), t = s[1].textContent.trim();
      a.setAttribute('href', path(s[1])); a.querySelector('.t').textContent = t; a.title = s[2] + ' song: ' + t;
    });
    slips.hidden = false;
  }

  // A click on the corner, or on the next song's slip, turns the page over, then opens the song.
  var still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var turn = function (e) {
    if (still || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    corner.classList.add('is-turning');
    setTimeout(function () { location.href = corner.href; }, 300);
  };
  corner.addEventListener('click', turn);
  if (slips) slips.querySelector('.mm-slip--next').addEventListener('click', turn);
  window.addEventListener('pageshow', function () { corner.classList.remove('is-turning'); });
})();
