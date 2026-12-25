/* The front page's eight things to click (Bennett, Dec 23, 2026: "Think of this as a carousel"): the songbooks, the albums,
   the Chorus, the Teachers' Kit, Art, the Atlas, the garlic and About. The first two are piles that open here; the others
   go below what is open. Those six are links that go to their own pages.
   Tap the songbooks and they open into a fan; tap a book and it comes forward and its cover swings open. Tap the albums
   and they come off the pile one at a time and stand up on a shelf (album-shelf.js). What is open starts right under the
   header. A clear button lies over each pile, with its name below it. The space around gathers a pile up again; so does
   Escape. An open book or album goes back first.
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
    if (!fan || els.length < 4 || !names.books || !names.albums || stage.querySelectorAll('.thing').length !== 6 || !window.mmBookDrawing || !window.mmAlbumShelf) return;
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

    // ---- The song buttons (Bennett, Dec 25, 2026: "1 click load the whole books into the player", and "each one should have a
    // little play arrow beside it"). Each song has a play arrow and the + of the other lists, and the book a button that
    // plays all of it: the songs on the page first, then the rest. They work through player.js (window.MMP) and show once it is there.
    // A song this reader can't open has a lock instead, and "Play all" leaves it out. A visitor opens the public songs. A free
    // member also opens the members' songs of the songbook they picked, which picker.js marks on its cover, and of Songs of Courage.
    var head = document.querySelector('.mm-head'), free = !!head && head.classList.contains('mm-head--free'), visitor = !!document.querySelector('.mm-head [data-portal=signin]');
    var slugOf = function (li) { return li.querySelector('a').pathname.replace(/^\/|\/$/g, ''); };
    var songOf = function (li) { return { slug: slugOf(li), title: li.querySelector('a').textContent.trim() }; };
    var allowed = function (li) {
      if (isOpen(li) || (!free && !visitor)) return true;
      if (visitor || li.getAttribute('data-access') !== 'members') return false;
      return pools.some(function (pool, i) {
        return els[i].querySelector('.card--courage, .mm-free-burst') && pool.all.some(function (other) { return link(other) === link(li); });
      });
    };
    var button = function (cls) { var b = document.createElement('button'); b.type = 'button'; b.className = cls; return b; };
    // Writes only what changed: player.js watches the page for changes.
    var face = function (b, icon, label) {
      if (b.getAttribute('data-icon') !== icon) { b.setAttribute('data-icon', icon); b.innerHTML = window.MMP.icons[icon]; }
      if (b.getAttribute('aria-label') !== label) { b.setAttribute('aria-label', label); b.title = label.replace(/:.*/, ''); }
    };
    var askToJoin = function () { var b = document.querySelector('.mm-head .mm-sub'); if (b) b.click(); }; // Sign up, or Support the songbook
    var player = function () { return window.MMP && window.MMP.playList ? window.MMP : null; };
    var queueOf = function (pool) { return pool.picks.concat(pool.all.filter(function (li) { return pool.picks.indexOf(li) < 0; })).filter(allowed); };
    pools.forEach(function (pool, i) {
      var leaf = els[i].querySelector('.fan-leaf'), n = leaf.querySelector('.n'), bar = document.createElement('div');
      bar.className = 'leaf-bar'; n.parentNode.insertBefore(bar, n); bar.appendChild(n);
      pool.go = button('leaf-all'); pool.go.innerHTML = '<i></i><span></span>'; bar.appendChild(pool.go);
      pool.go.addEventListener('click', function () { var P = player(); if (P) P.playList(leaf.querySelector('h2').textContent.trim(), queueOf(pool).map(songOf)); });
      pool.picks.forEach(function (li) {
        li.play = button('leaf-play'); li.add = button('leaf-add');
        li.insertBefore(li.play, li.firstChild); li.appendChild(li.add);
        li.play.addEventListener('click', function () { var P = player(); if (!P) return; if (allowed(li)) P.playSong(songOf(li)); else askToJoin(); });
        li.add.addEventListener('click', function () { var P = player(); if (P && allowed(li)) P.toggleSong(songOf(li)); });
      });
    });
    function songButtons() {
      var P = player(); if (!P || !stage.isConnected) return;
      pools.forEach(function (pool) {
        var can = queueOf(pool).length, words = can === pool.all.length ? 'Play all' : 'Play ' + can + (can === 1 ? ' song' : ' songs'), text = pool.go.querySelector('span'), i = pool.go.querySelector('i');
        if (text.textContent !== words) text.textContent = words;
        if (!i.firstChild) i.innerHTML = P.icons.play;
        pool.go.hidden = !can;
        pool.picks.forEach(function (li) {
          var song = songOf(li), ok = allowed(li), on = ok && P.isPlaying(song.slug), added = ok && P.inPlaylist(song.slug);
          face(li.play, ok ? (on ? 'pause' : 'play') : 'lock', (ok ? (on ? 'Pause: ' : 'Play: ') : (visitor ? 'Sign up to play: ' : 'Join to play: ')) + song.title);
          li.play.classList.toggle('is-locked', !ok); li.add.hidden = !ok;
          if (ok) face(li.add, added ? 'check' : 'plus', (added ? 'Remove from playlist: ' : 'Add to playlist: ') + song.title);
          li.classList.toggle('is-on', on);
        });
      });
      if (!fan.classList.contains('has-player')) { fan.classList.add('has-player'); if (W) fit(); }
    }
    document.addEventListener('mmp:change', songButtons);
    // picker.js marks the free member's songbook a moment after the page loads.
    if (free && window.MutationObserver) new MutationObserver(function (list) { if (list.some(function (m) { return [].some.call(m.addedNodes, function (x) { return x.classList && x.classList.contains('mm-free-burst'); }); })) songButtons(); }).observe(fan, { childList: true, subtree: true });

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
    // The Atlas is a closed book in the songbooks' make.
    stage.querySelector('.ab').insertAdjacentHTML('afterbegin', '<span class="ab-sh"></span>' + draw.pages('var(--paint)') + '<span class="ab-front">' + draw.front('var(--paint)') + '</span>');
    fan.classList.add('is-on');
    names.books.hidden = names.albums.hidden = false;

    // ---- The books. O is a book's width when it is open, s when it is not. Any number of books from four up works.
    // On a wide screen they open into fans, one above the other: two on a computer, or three where two would make the books
    // small. Each book shows nine tenths of its cover. On a phone they lie two across. ROW is the fan a book is in and AT its
    // place there, in steps of `wide` from the middle; a fan as wide as the page runs from -2.5 to 2.5. SMALL is the width of
    // a book that waits, in one row, under an open one.
    // TALL is each book's height over its width. A cover ends a little below its title, so none has a stretch of bare cloth
    // (Bennett, Dec 23, 2026: "the books are too tall... they should be cut off"). In the fans every book takes the height
    // that the longest title needs; on a phone, the two side by side do. Where the longest title starts (TITLE) and the cloth
    // under every title (UNDER) are parts of the width: home.css places the picture and the titles from --tall.
    var TITLE = 0.942, UNDER = 0.085, TALL = [], ROW = [], AT = [], SMALL;
    var hot = -1, open = -1, O, s, step, wide, pitch, rows, N = els.length;

    function sizeBooks() {
      TOP = down ? 4 : -6;
      var per = 2, fits = function (n) { return Math.min(225, W / (0.9 * (n - 1) + 1.34)); };
      if (down) { O = Math.min(400, W - 14); s = Math.min(250, W * 0.455); step = wide = 1; }
      else {
        per = Math.ceil(N / 2); if (fits(per) < 190) per = Math.ceil(N / 3);
        // In a low window the books are a little smaller, so the row below them shows too. 235 is that row and the player's bar.
        var room = innerHeight - stage.getBoundingClientRect().top - scrollY - 235;
        s = Math.min(fits(per), Math.max(172, room / (1.5 * Math.ceil(N / per) + 0.15)));
        O = Math.min(360, (W - 50) / 2); wide = (W - s * 1.34) / 5; step = Math.min(wide * 5 / (per - 1), s * 0.93);
      }
      rows = Math.ceil(N / per); SMALL = down ? W * 0.3 : Math.min(124, s * 0.6);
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
      pitch = s * (TALL[0] + 0.1); things.books.h = 0.9 * TALL[N - 1];
    }

    // What is open starts at TOP: right under the header (Bennett, Dec 23, 2026: "They should almost reach the header").
    // On a phone, tops is where each pair of books starts.
    var TOP, tops;
    var rowTop = function (row) { return TOP + row * pitch; };
    // Where a book waits under an open one, in places from the middle. The books either side of the open one close up.
    var waits = function (i) { return (i > open ? i - 1 : i) - (N - 2) / 2; };
    var apart = function () { return down ? W * 0.68 / (N - 2) : Math.min(SMALL * 1.03, (W - SMALL * 1.3) / (N - 2)); };
    // How far below its own top a book reaches that is w wide, leans `deg` degrees and lies `drop` lower.
    var reach = function (w, deg, drop) { var a = deg * Math.PI / 180; return drop + w * (TALL[0] * (1 + Math.cos(a)) + Math.sin(a)) / 2; };

    // Puts the books in their places. With a pile ({x, y, w}: its middle, its top, and the width of a book in it) they lie in
    // it; without one they are open, and it returns the foot of them all.
    function placeBooks(pile) {
      var Oh = open > -1 ? O * TALL[open] : 0, last = AT[ROW.indexOf(rows - 1)];
      if (down) { tops = [TOP]; for (var q = 0; q < rows; q++) tops.push(tops[q] + s * TALL[q * 2] + 18); }
      els.forEach(function (e, i) {
        var d, x, y, r, z = i + 1, sc = s / O;
        if (pile) { var f = pile.w / 230; d = -2.5 + 5 * i / (N - 1); sc = pile.w / O; x = pile.x + d * 7 * f; y = pile.y + d * 3 * f; r = [2, -1, 6, -3, 4, -7, 3, -5, 5][(N - 1 - i) % 9]; }
        else if (i === open) { sc = 1; r = down ? 0 : -0.6; x = down ? 0 : O / 2; y = TOP + 4; z = 20; }
        else if (open > -1) { d = waits(i); sc = SMALL / O; x = d * apart(); y = TOP + Oh + 30 + d * d * (down ? 0.7 : 0.9) - (i === hot ? 16 : 0); r = d * (down ? 1.4 : 1.1); }
        else if (down) { x = N % 2 && i === N - 1 ? 0 : (i % 2 ? 1 : -1) * W * 0.247 + [-1, 1, 2, -1, -2, 1][i % 6]; y = tops[ROW[i]] + [0, 4, 2, -2, 3, 0][i % 6]; r = [-1.5, 1.1, 0.9, -1.2, -0.8, 1.4][i % 6]; } // two across, dealt by hand
        else {
          d = AT[i]; x = d * wide; y = rowTop(ROW[i]) + d * d * s * 0.035; r = d * 5.6;
          // The book under the pointer rises, but not into the words of the header.
          if (hot > -1) { if (i === hot) { y = Math.max(y - s * 0.13, TOP - 22); r *= 0.25; sc *= 1.07; z = 10; } else if (ROW[i] === ROW[hot]) x += (i > hot ? 1 : -1) * s * 0.06; }
        }
        e.style.transform = 'translate(' + x.toFixed(1) + 'px,' + (y - O * TALL[i] * (1 - sc) / 2).toFixed(1) + 'px) rotate(' + r.toFixed(2) + 'deg) scale(' + sc.toFixed(4) + ')';
        e.style.zIndex = z;
        e.classList.toggle('is-open', i === open);
        covers[i].setAttribute('aria-expanded', String(i === open));
        covers[i].tabIndex = pile ? -1 : 0; // a pile is reached by its button
      });
      if (open > -1) return TOP + Oh + 30 + (down ? SMALL * Math.max.apply(null, TALL) + 8 : reach(SMALL, 4, 11));
      // The books at the ends of a row lean furthest: their low corners are the foot of it all.
      return down ? tops[rows] - 14 : rowTop(rows - 1) + reach(s, Math.abs(last) * 5.6, last * last * s * 0.035);
    }

    // ---- The eight things, in the order they take below an open pile. w and h are a thing's width and height; l and r are how far it reaches
    // to the left and the right of its middle, with the edges that stick out. All are in widths of an album in its pile.
    var things = {
      books: { el: names.books, w: 0.9, h: 1.2, l: 0.58, r: 0.61 }, // h follows its top book: sizeBooks
      albums: { el: names.albums, w: 1, h: 1, l: 0.5, r: 0.57 },
      chorus: { el: stage.querySelector('.chorus-bill'), w: 1.03, h: 1.262, l: 0.53, r: 0.54 },
      teach: { el: stage.querySelector('.teach-burgee'), w: 1.5, h: 0.927, l: 0.76, r: 0.76 }, // its name is on it, so none stands under it
      art: { el: stage.querySelector('.art-frame'), w: 0.86, h: 1.048, l: 0.45, r: 0.45 }, // his framed papercut A Is for Axe
      atlas: { el: stage.querySelector('.atlas-book'), w: 1.36, h: 0.88, l: 0.69, r: 0.78 }, // 17 by 11
      garlic: { el: stage.querySelector('.garlic-bulb'), w: 1.026, h: 0.862, l: 0.52, r: 0.52, n: 0.19 }, // n: its name stands under the bulb, not under the stalk
      about: { el: stage.querySelector('.about-stamp'), w: 1.01, h: 1.095, l: 0.62, r: 0.53, mark: 0.83 } // mark: the postmark's reach to the left
    };
    var RING = Object.keys(things), FULL, albumsAt; // FULL: the links are drawn twice as big and scaled down, as the books are, so the cloth is as fine and they move smoothly

    // How far below a thing its name starts. b is the width of an album in its pile.
    var under = function (b) { return down ? 0.07 * b + 9 : 0.1 * b + 10; };

    // Stands a thing on the line y with its middle at x (0 is the middle of the page). b is the width of an album in its pile.
    // Returns the foot of its name.
    function put(k, x, y, b) {
      var t = things[k], w = t.w * b, h = t.h * b, it = t.el.querySelector('.it'), name = t.el.querySelector('.thing-name'), low = y + (name ? under(b) + 20 + (k === 'books' && mode === 'piles' ? 0.03 * b : 0) : 0); // the pile's low corners hang below its line
      t.el.style.width = w + 'px'; t.el.style.height = low - y + h + 'px';
      t.el.style.transform = 'translate(' + (W / 2 + x - w / 2).toFixed(1) + 'px,' + (y - h).toFixed(1) + 'px)';
      if (name) name.style.transform = 'translate(calc(-50% + ' + ((t.n || 0) * b).toFixed(1) + 'px),' + (low - 20 - y + h).toFixed(1) + 'px)';
      if (k === 'books') placeBooks({ x: x, y: y - h, w: w });
      else if (k === 'albums') albumsAt = { x: W / 2 + x, y: y - h, size: b };
      else { it.style.width = t.w * FULL + 'px'; it.style.transform = 'scale(' + (b / FULL).toFixed(4) + ')'; }
      return low;
    }

    // On arrival: three big and five small (Dec 25, 2026; Bennett: "now this looks too busy", then "the three biggies ... then we
    // keep the icons in a small row of 5 of them below the big 3"). Before that all eight stood in a ring, about one size.
    // On a computer the songbooks stand in the middle, the largest, with the albums and the Atlas beside them, their names on one
    // line. On a phone the songbooks stand above those two. The five are in one row below, on both. All eight show on the first
    // screen, above the player's bar, so the window's height sets the size. B is the size of the songbooks, b of the albums and
    // the Atlas, c of the five, each as the width of an album. Returns the foot of it.
    function arrive() {
      var T = things, room = innerHeight - stage.getBoundingClientRect().top - scrollY - 62, hb = T.books.h, B, b, c, low = 0;
      var set = function (k, x, y, size) { low = Math.max(low, put(k, x, y, size)); };
      // The five small ones: evenly spread over the width w, their feet on the line y.
      var row = function (y, w) {
        var five = ['about', 'chorus', 'teach', 'art', 'garlic'], sum = five.reduce(function (a, k) { return a + T[k].l + T[k].r; }, 0) * c, gap = (w - sum) / 4, x = -w / 2;
        five.forEach(function (k) { x += T[k].l * c; set(k, x, y - (k === 'teach' ? 0.14 * c : 0), c); x += T[k].r * c + gap; });
      };
      if (down) {
        c = Math.min(76, (W - 28) / 5.72);
        B = Math.max(110, Math.min(250, W * 0.6, (room - 1.34 * c - 144) / (hb + 0.81))); b = Math.min(B * 0.66, (W - 34) / 2.54); FULL = 2 * b;
        var y = 12 + hb * B, g = Math.min(34, (W - 2.54 * b) / 3), l = -(2.54 * b + g) / 2;
        set('books', 0, y, B); y += under(B) + 0.03 * B + 20 + 18 + b;
        set('albums', l + 0.5 * b, y, b); set('atlas', l + 1.07 * b + g + 0.69 * b, y, b);
        row(y + under(b) + 20 + 18 + 1.27 * c, Math.min(W - 4, 5.72 * c + 70));
      } else {
        B = Math.max(170, Math.min(280, (room - 230) / (hb + 0.41), (W - 100) / 2.98)); b = B * 0.7; c = B * 0.32; FULL = 2 * b;
        var gap = Math.min(96, (W - 1.19 * B - 2.54 * b) / 2), total = 1.19 * B + 2.54 * b + 2 * gap, left = -total / 2, foot = 22 + hb * B;
        set('albums', left + 0.5 * b, foot, b); left += 1.07 * b + gap;
        set('books', left + 0.58 * B, foot - 0.1 * (B - b) - 0.03 * B, B); left += 1.19 * B + gap;
        set('atlas', left + 0.69 * b, foot, b);
        row(foot + under(b) + 20 + 38 + 1.27 * c, Math.min(total * 0.86, 5.72 * c + 4 * 70));
      }
      return low + 10;
    }

    // With a pile open, the other seven go below it, from y down. On a computer they lie in an arc: the
    // next one clockwise at the right, and past it the burgee, which always ends the row (Bennett, Dec 23, 2026: "move the teachers'
    // kit to the far right of the bottom"). A phone is too narrow for that, so there they lie four above three:
    // About, the other pile, Art and the Chorus, then the garlic, the Atlas and the burgee. Returns the foot of them.
    function bottom(y) {
      var o = RING.indexOf(mode), low = 0;
      // One row of them, evenly spread over the width w, their feet on one line but for a lift at the ends.
      var line = function (row, b, w, lift) {
        var sum = row.reduce(function (a, k) { return a + things[k].l + things[k].r; }, 0) * b, gap = (w - sum) / (row.length - 1), x = -w / 2, m = (row.length - 1) / 2;
        var up = row.map(function (_, i) { return lift * Math.pow((i - m) / m, 2); });
        y += Math.max.apply(null, row.map(function (k, i) { return things[k].h * b + up[i]; }));
        row.forEach(function (k, i) { x += things[k].l * b; low = Math.max(low, put(k, x, y - up[i], b)); x += things[k].r * b + gap; });
        y = low + 10;
      };
      if (down) { var b = Math.min(112, (W - 24) / 4.03); line(['about', mode === 'books' ? 'albums' : 'books', 'art', 'chorus'], b * 0.82, Math.min(W - 24, 3.9 * b), 0); line(['garlic', 'atlas', 'teach'], b, Math.min(W - 8, 4.03 * b + 40), 0); }
      else { var w = Math.min(W - 10, 860); line([7, 6, 5, 4, 3, 2, 1].map(function (n) { return RING[(o + n) % 8]; }).filter(function (k) { return k !== 'teach'; }).concat('teach'), Math.min(96, (w - 90) / 8.4), w, 18); }
      return low + 14;
    }

    function layout() {
      var H = mode === 'piles' ? arrive() : bottom(mode === 'books' ? placeBooks() + 24 : shelf.place({ width: W, phone: down, closed: 4, opened: down ? 6 : 0 }) + 2);
      if (mode !== 'albums') shelf.place({ width: W, phone: down, pile: albumsAt });
      stage.style.height = H + 'px';
      stage.setAttribute('data-mode', mode);
      ['books', 'albums'].forEach(function (k) {
        var n = names[k], here = mode === k;
        n.classList.toggle('is-here', here); n.setAttribute('aria-expanded', String(here));
        // The button of the pile in use frames the whole stage, for the keyboard only.
        if (here) { n.style.width = n.style.height = '100%'; n.style.transform = 'none'; }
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
      if (mode !== 'piles' && !e.target.closest('.fan-cover,.fan-leaf,.mm-lp,.mm-lp-notes,.pile-name,.thing')) back();
    });
    stage.addEventListener('pointermove', function (e) {
      if (e.pointerType !== 'mouse' || down || mode !== 'books') return;
      var r = stage.getBoundingClientRect(), y = e.clientY - r.top - TOP, h = -1;
      var shut = open < 0, x = e.clientX - r.left - W / 2, at = x / wide, i = -1, near = shut ? Math.max(step * 0.55, s * 0.5) : SMALL * 0.6;
      var row = Math.max(0, Math.min(rows - 1, Math.floor((y - s * at * at * 0.035) / pitch)));
      els.forEach(function (_, k) { var d = Math.abs((shut ? AT[k] * wide : waits(k) * apart()) - x); if ((shut ? ROW[k] === row : k !== open) && d < near) { near = d; i = k; } });
      if (shut ? y > -s * 0.13 && y < (rows - 1) * pitch + s * (TALL[0] + 0.37) : y > O * TALL[open] + 14 && y < O * TALL[open] + 40 + SMALL * TALL[0]) h = i;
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
    songButtons();
    if (window.ResizeObserver) new ResizeObserver(function () { if (stage.clientWidth !== W) fit(); }).observe(stage);
    else addEventListener('resize', fit);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
  }

  window.mmPiles = start;
  document.addEventListener('DOMContentLoaded', start);
  start();
})();
