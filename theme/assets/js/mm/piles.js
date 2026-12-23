/* The front page's two piles (Dec 22, 2026): the songbooks and the albums, side by side. Bennett: "an albums pile next
   to the books pile and if you click on it, it expands them (not a fan, some other way)", and no open or close words.
   Tap the songbooks and they open into a fan; tap a book and it comes forward and its cover swings open. Tap the albums
   and they come off the pile one at a time and stand up on a shelf (album-shelf.js). The pile not in use waits, small,
   in the corner. A clear button lies over each pile, with its name below it. The name goes while its pile is
   in use. The space around gathers a pile up again; so does Escape. An open book or
   album goes back first.
   home.hbs prints each book as a cover (a link) over a first page of songs, and the albums as a plain list. This runs
   right after them, before they are painted. player.js puts pages in place without a reload and sends DOMContentLoaded
   again, so it also starts on that event; piles that are already set up are left alone. */
(function () {
  'use strict';
  if (window.mmPiles) { window.mmPiles(); return; }

  function start() {
    var stage = document.querySelector('main.mm-home .piles');
    if (!stage || stage.getAttribute('data-mode')) return;
    var fan = stage.querySelector('.fan'), els = [].slice.call(stage.querySelectorAll('.fan-book'));
    var names = { books: stage.querySelector('[data-pile=books]'), albums: stage.querySelector('[data-pile=albums]') };
    if (!fan || els.length < 4 || !names.books || !names.albums || !window.mmBookDrawing || !window.mmAlbumShelf) return;
    var still = matchMedia('(prefers-reduced-motion:reduce)').matches;
    var mode = 'piles', W = 0, down = false; // mode: piles, books or albums. Under 720px the fan runs down the page.
    var albumOpen = false;
    var shelf = window.mmAlbumShelf(stage.querySelector('.mm-albums'), function (pile, opened) {
      albumOpen = opened;
      if (pile) show('albums');
      else { layout(); if (opened) toTop(); }
    });
    if (!shelf) return;
    var draw = window.mmBookDrawing(7);   // book-drawing.js; the same seed draws the same books on every visit

    // ---- The songs. home.hbs prints every song of a songbook. Each visit shows up to seven of each, at random (Bennett,
    // Dec 22, 2026), first one that opens for anyone when the book has one. No song shows in two books at once.
    var shuffle = function (list) {
      for (var i = list.length - 1; i > 0; i--) { var k = Math.floor(Math.random() * (i + 1)), t = list[i]; list[i] = list[k]; list[k] = t; }
      return list;
    };
    var used = {}, pools = els.map(function (e) {
      return { ul: e.querySelector('.fan-leaf ul'), all: shuffle([].slice.call(e.querySelectorAll('.fan-leaf li'))), picks: [] };
    });
    var link = function (li) { return li.querySelector('a').getAttribute('href'); };
    var isOpen = function (li) { return li.getAttribute('data-access') === 'public'; };
    var take = function (pool, test, upTo) {
      pool.all.forEach(function (li) {
        if (pool.picks.length >= upTo || used[link(li)] || !test(li)) return;
        used[link(li)] = 1; pool.picks.push(li);
      });
    };
    var opens = function (pool) { return pool.all.filter(isOpen).length; };
    // The books with the fewest to choose from pick first, so none is left short.
    pools.slice().sort(function (x, y) { return opens(x) - opens(y); }).forEach(function (pool) { take(pool, isOpen, 1); });
    pools.slice().sort(function (x, y) { return x.all.length - y.all.length; }).forEach(function (pool) { take(pool, function () { return true; }, 7); });
    pools.forEach(function (pool) { pool.ul.textContent = ''; pool.picks.forEach(function (li) { pool.ul.appendChild(li); }); });

    var covers = els.map(function (e) {
      var c = e.querySelector('.fan-cover');
      e.insertAdjacentHTML('afterbegin', '<div class="sh"></div>' + draw.pages('var(--paint)'));
      e.style.setProperty('--paint', getComputedStyle(c).getPropertyValue('--paint').trim() || '#54748D');
      c.querySelector('.front').insertAdjacentHTML('afterbegin', draw.front('var(--paint)'));
      c.querySelector('.in').insertAdjacentHTML('afterbegin', draw.lining('var(--paint)'));
      // Now a button, not a link: while music plays, player.js turns every click on a link into a page change.
      // The songbook's page is the "See all" link inside the book.
      c.removeAttribute('href'); c.setAttribute('role', 'button');
      c.setAttribute('aria-label', c.querySelector('.name').textContent + ', ' + e.querySelector('.n').textContent.trim());
      return c;
    });
    fan.classList.add('is-on');
    names.books.hidden = names.albums.hidden = false;

    // ---- The books. O is a book's width when it is open, s when it is not. Any number of books from four up works.
    // On a wide screen they open into fans, one above the other: two on a computer, or three where two would make the books
    // small (nine books, Dec 23, 2026). Each book shows nine tenths of its cover. On a phone they lie two across. ROW is the
    // fan a book is in and AT its place there, in steps of `wide` from the middle; a fan as wide as the page runs from -2.5
    // to 2.5. STRIP is where it waits, in one row, under a book that is open.
    // TALL is each book's height over its width. A cover ends a little below its title, so none has a stretch of bare cloth
    // (Bennett, Dec 23, 2026: "the books are too tall... they should be cut off"). In the fans every book takes the height
    // that the longest title needs; on a phone, the two side by side do. Where the title starts (TITLE) and the cloth under it
    // (UNDER) are parts of the width: home.css places the picture and the title from --tall, so they stay put.
    var TITLE = 0.942, UNDER = 0.085, TALL = [], ROW = [], AT = [];
    var hot = -1, open = -1, O, s, step, wide, pitch, rows, N = els.length;
    var STRIP = els.map(function (e, i) { return -2.5 + 5 * i / (N - 1); });

    function sizeBooks() {
      var per = 2, fits = function (n) { return Math.min(225, W / (0.9 * (n - 1) + 1.34)); };
      if (down) { O = Math.min(400, W - 14); s = Math.min(250, W * 0.455); step = wide = 1; }
      else {
        per = Math.ceil(N / 2); if (fits(per) < 190) per = Math.ceil(N / 3);
        s = fits(per); O = Math.min(360, (W - 50) / 2); wide = (W - s * 1.34) / 5; step = Math.min(wide * 5 / (per - 1), s * 0.93);
      }
      rows = Math.ceil(N / per);
      els.forEach(function (e, i) { ROW[i] = Math.floor(i / per); AT[i] = (i % per - (Math.min(per, N - ROW[i] * per) - 1) / 2) * step / wide; });
      fan.classList.toggle('is-down', down);
      stage.style.setProperty('--mark', O * (down ? 0.27 : 0.32) * 0.13 + 'px');
      var size = down ? Math.max(0.094, 13.1 / s) : Math.max(0.068, 13.1 / s);
      var titles = els.map(function (e, i) {
        e.style.width = O + 'px'; e.style.marginLeft = -O / 2 + 'px';
        var n = e.querySelector('.name');
        n.style.fontSize = O * size + 'px';
        n.style.setProperty('--pre', O * Math.max(size * 0.7, 10.4 / s) + 'px');
        n.style.width = down || ROW[i + 1] !== ROW[i] ? '83%' : Math.min(83, step / s * 100 - 13.5) + '%';
        return n;
      });
      var need = titles.map(function (n) { return Math.max(1.2, TITLE + n.offsetHeight / O + UNDER); });
      els.forEach(function (e, i) {
        TALL[i] = down ? Math.max(need[i], need[i ^ 1] || 0) : Math.max.apply(null, need);
        e.style.setProperty('--tall', TALL[i].toFixed(4)); e.style.height = O * TALL[i] + 'px';
        var fit = 7;
        var lis = [].slice.call(e.querySelectorAll('li')), leaf = e.querySelector('.fan-leaf');
        lis.forEach(function (l, k) { l.hidden = k >= fit; });
        // A long title takes two rows: leave out the last songs until the page holds the rest.
        for (var k = Math.min(fit, lis.length) - 1; k > 0 && leaf.scrollHeight > leaf.clientHeight; k--) lis[k].hidden = true;
      });
      pitch = s * (TALL[0] + 0.1);
    }

    // Puts the books in their places and returns the height they take. T is the height of the row with the waiting pile.
    // On a wide screen the fan rises RISE into that row, because its corner falls away under the pile.
    var RISE = 62;
    function placeBooks(T, pile) {
      var k = s / O, small = W * 0.3; // small: a waiting book under the open one, on a phone
      var Oh = open > -1 ? O * TALL[open] : 0, tops = [T + 4], H;
      for (var q = 0; down && q < rows; q++) tops.push(tops[q] + s * TALL[q * 2] + 18); // where each pair of books starts, on a phone
      if (down) H = open > -1 ? T + Oh + 58 + small * Math.max.apply(null, TALL) : tops[rows] + 6;
      else H = T + (open > -1 ? Oh + 130 : (rows - 1) * pitch + s * (TALL[0] + 0.66) - 30);
      els.forEach(function (e, i) {
        var d = STRIP[i], x, y, r, z = i + 1, sc = k;
        if (mode !== 'books') { var f = pile.w / 230; sc = pile.w / O; x = pile.x + d * 7 * f; y = pile.y + d * 3 * f; r = [2, -1, 6, -3, 4, -7, 3, -5, 5][(N - 1 - i) % 9]; }
        else if (i === open) { sc = 1; r = down ? 0 : -0.6; x = down ? 0 : O / 2; y = T + 4; z = 20; }
        else if (open > -1) {
          if (down) { var m = (i > open ? i - 1 : i) - (N - 2) / 2; m *= 4 / (N - 2); sc = small / O; x = m * W * 0.17; y = T + Oh + 34 + Math.abs(m) * 3; r = m * 2.4; }
          else { x = d * wide; y = T + Oh + 18 + Math.abs(d) * 6 - (i === hot ? 26 : 0); r = d * 4; }
        }
        else if (down) { x = N % 2 && i === N - 1 ? 0 : (i % 2 ? 1 : -1) * W * 0.247 + [-1, 1, 2, -1, -2, 1][i % 6]; y = tops[ROW[i]] + [0, 4, 2, -2, 3, 0][i % 6]; r = [-1.5, 1.1, 0.9, -1.2, -0.8, 1.4][i % 6]; } // two across, dealt by hand
        else {
          d = AT[i]; x = d * wide; y = T - RISE + ROW[i] * pitch + s * 0.2 + d * d * s * 0.035; r = d * 5.6;
          if (hot > -1) { if (i === hot) { y -= s * 0.13; r *= 0.25; sc = k * 1.07; z = 10; } else if (ROW[i] === ROW[hot]) x += (i > hot ? 1 : -1) * s * 0.06; }
        }
        e.style.transform = 'translate(' + x.toFixed(1) + 'px,' + (y - O * TALL[i] * (1 - sc) / 2).toFixed(1) + 'px) rotate(' + r.toFixed(2) + 'deg) scale(' + sc.toFixed(4) + ')';
        e.style.zIndex = z;
        e.classList.toggle('is-open', i === open);
        covers[i].setAttribute('aria-expanded', String(i === open));
        covers[i].tabIndex = mode === 'books' ? 0 : -1; // a pile is reached by its button
      });
      return H;
    }

    // ---- The two piles, their buttons, and the height of it all.
    function layout() {
      var T = down ? 100 : 126, size = down ? 58 : 84, big = down ? Math.min(230, W * 0.4) : Math.min(275, W * 0.26), off = down ? W * 0.262 : Math.min(230, W * 0.21);
      // A book in the pile is nine tenths as wide as an album, and taller; both piles end on one line. The last book is on top.
      var HIGH = 0.9 * TALL[N - 1], top = down ? 26 : 34, foot = top + big * (HIGH + 0.07), low = top + big * (HIGH - 1), piles = mode === 'piles', corner = { x: W / 2 - size / 2 - 8, y: 12, size: size };
      var a = placeBooks(T, piles ? { x: -off, y: top, w: big * 0.9 } : { x: corner.x, y: 12, w: size / TALL[N - 1] });
      var at = { width: W, phone: down, closed: T + (down ? 4 : 14), opened: T };
      if (mode !== 'albums') at.pile = piles ? { x: W / 2 + off, y: low, size: big } : { x: W / 2 + corner.x, y: 12, size: size };
      var b = shelf.place(at);
      stage.style.height = (piles ? foot + (down ? 40 : 48) : mode === 'books' ? a : b) + 'px';
      stage.setAttribute('data-mode', mode);
      Object.keys(names).forEach(function (k) {
        var n = names[k], here = mode === k;
        n.classList.toggle('is-here', here); n.classList.toggle('is-waiting', !piles && !here);
        n.setAttribute('aria-expanded', String(here));
        // Over its pile. The button of the pile in use frames the whole stage, for the keyboard only.
        var box = piles ? { x: W / 2 + (k === 'books' ? -off : off), y: top, size: big } : { x: W / 2 + corner.x, y: 12, size: size };
        n.style.width = here ? '100%' : box.size + 'px'; n.style.height = here ? '100%' : piles ? foot - top + (down ? 28 : 36) + 'px' : size + (down ? 25 : 29) + 'px';
        n.style.transform = here ? 'none' : 'translate(' + (box.x - box.size / 2).toFixed(1) + 'px,' + box.y + 'px)';
      });
    }

    function toTop() { if (stage.getBoundingClientRect().top < 0) stage.scrollIntoView({ block: 'start', behavior: still ? 'auto' : 'smooth' }); }
    function show(next) {
      if (next === mode) return;
      var albums = next === 'albums', were = mode === 'albums';
      mode = next; open = hot = -1; albumOpen = false; shelf.reset();
      if (albums || were) shelf.deal(albums);
      layout(); toTop();
      if (albums) shelf.peek(1000);
    }
    // One step back: an open book or album first, then everything into its pile.
    function back() {
      if (albumOpen) shelf.shut();
      else if (open > -1) { var o = open, mine = fan.contains(document.activeElement); open = hot = -1; layout(); if (mine) covers[o].focus(); }
      else show('piles');
    }
    function press(i) { open = open === i ? -1 : i; hot = -1; layout(); if (open > -1) toTop(); }

    Object.keys(names).forEach(function (k) { names[k].addEventListener('click', function (e) {
      if (mode === k) back(); else show(k);
      if (e.detail) stage.focus({ preventScroll: true }); // a click, not a key: no outline when the next key is pressed
    }); });
    fan.addEventListener('click', function (e) {
      var c = e.target.closest('.fan-cover');
      if (c) { if (mode === 'books') press(covers.indexOf(c)); else show('books'); }
    });
    stage.addEventListener('click', function (e) {
      if (mode !== 'piles' && !e.target.closest('.fan-cover,.fan-leaf,.mm-lp,.mm-lp-notes,.pile-name')) back();
    });
    stage.addEventListener('pointermove', function (e) {
      if (e.pointerType !== 'mouse' || down || mode !== 'books') return;
      var r = stage.getBoundingClientRect(), y = e.clientY - r.top - 126 + (open > -1 ? 0 : RISE), h = -1;
      var shut = open < 0, at = (e.clientX - r.left - W / 2) / wide, i = -1, near = shut ? Math.max(step * 0.55, s * 0.5) / wide : 1;
      var row = Math.max(0, Math.min(rows - 1, Math.floor((y - s * (0.2 + at * at * 0.035)) / pitch)));
      (shut ? AT : STRIP).forEach(function (a, k) { if ((!shut || ROW[k] === row) && Math.abs(a - at) < near) { near = Math.abs(a - at); i = k; } });
      if (shut ? y > 0 && y < (rows - 1) * pitch + s * (TALL[0] + 0.57) : y > O * TALL[open] + 16) h = i;
      if (h !== hot) { hot = h; layout(); }
    });
    stage.addEventListener('pointerleave', function () { if (hot > -1) { hot = -1; layout(); } });
    fan.addEventListener('focusin', function (e) {
      var i = covers.indexOf(e.target);
      if (i > -1 && open < 0 && mode === 'books' && e.target.matches(':focus-visible')) { hot = i; layout(); }
    });
    stage.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && mode !== 'piles') {
        var was = mode; back();
        if (mode === 'piles') names[was].focus();
        return;
      }
      var i = covers.indexOf(e.target); if (i < 0) return;
      var step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (step) { e.preventDefault(); covers[(i + step + N) % N].focus(); }
      else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); press(i); }
    });

    function fit() { W = stage.clientWidth; if (!W) return; down = W < 720; sizeBooks(); shelf.resized(); layout(); }
    // Put everything in its place without moving there, then let it move.
    stage.tabIndex = -1; // so Escape works after a click
    stage.classList.add('is-on', 'is-new'); fit(); void stage.offsetHeight; stage.classList.remove('is-new');
    if (window.ResizeObserver) new ResizeObserver(function () { if (stage.clientWidth !== W) fit(); }).observe(stage);
    else addEventListener('resize', fit);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
  }

  window.mmPiles = start;
  document.addEventListener('DOMContentLoaded', start);
  start();
})();
