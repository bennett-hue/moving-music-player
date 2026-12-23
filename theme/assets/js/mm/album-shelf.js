/* The albums as a shelf (Bennett, Dec 22, 2026): each album's sleeve sits in a groove behind the shelf's lip and leans
   back on the wall. A tap brings a sleeve forward, its record or CD slides out, and the album's notes and songs show
   beside it while the others wait on a small shelf below. Everything it shows is read from the plain list of albums
   that partials/mm-album-list.hbs prints, and without this script that list is what shows.
   mmAlbumShelf(list, changed) builds it and hides the list. The Albums page starts it at the end of this file. The
   front page (piles.js) starts it as a pile, one of two, and calls changed when a tap opens or closes something. */
window.mmAlbumShelf = function (list, changed) {
  'use strict';

  var LEAN = 6; // degrees
  // These came out on CD only (Bennett, Dec 22, 2026). Any other album shows a vinyl record.
  var CDS = ['album-in-the-field', 'album-edith-and-bennett', 'album-uncommon-kinship'];
  // The paper label on a record: its color and the ink on it. An album not named here gets the plain one.
  var LABELS = {
    'album-mountain-mover': ['#54748D', '#fbf8f2']
  };
  var PLAIN = ['#e8dec9', '#231f1b'];

  var seed;
  function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
  function j(n) { return (rnd() * 2 - 1) * n; }
  function pts(p) { return p.map(function (q) { return q[0].toFixed(2) + ',' + q[1].toFixed(2); }).join(' '); }
  function esc(s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'); }

  // A square cut by hand, 100 on a side, with a straight foot so it stands flat.
  function square(n) {
    var c = [[0, 0], [100, 0], [100, 100], [0, 100]].map(function (q) { return [q[0] + j(n), q[1] + j(n)]; }), out = [];
    c.forEach(function (a, i) {
      var b = c[(i + 1) % 4];
      out.push(a);
      [1 / 3, 2 / 3].forEach(function (t) { out.push([a[0] + (b[0] - a[0]) * t + j(n / 2), a[1] + (b[1] - a[1]) * t + j(n / 2)]); });
    });
    return out.map(function (q, i) { return i > 5 && i < 10 ? [q[0], 100] : q; });
  }

  // A record: black, fine grooves, two streaks of light, and a paper label.
  function record(label) {
    var paper = [], grooves = '', i, t, r;
    for (i = 0; i < 26; i++) { t = i / 26 * Math.PI * 2; r = 17.5 + j(0.45); paper.push([50 + Math.cos(t) * r, 50 + Math.sin(t) * r]); }
    for (i = 0; i < 13; i++) grooves += '<circle cx="50" cy="50" r="' + (21 + i * 2.15).toFixed(2) + '" fill="none" stroke="#fff" stroke-opacity="' + (i % 4 === 3 ? 0.2 : 0.07) + '" stroke-width=".3"/>';
    return '<svg class="mm-rec" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="50" fill="#1b1815"/>' + grooves +
      '<path d="M50 50L82 11.6A50 50 0 0 1 93 24.5Z" fill="#fff" opacity=".1"/><path d="M50 50L18 88.4A50 50 0 0 1 7 75.5Z" fill="#fff" opacity=".1"/>' +
      '<polygon points="' + pts(paper) + '" fill="' + label[0] + '"/><path d="M38 44.5H62M41 58H59" stroke="' + label[1] + '" stroke-width="1.1" opacity=".75"/><circle cx="50" cy="50" r="1.7" fill="#f3ede1"/></svg>';
  }

  // The shelf: a back ledge, a dark groove, and a lip in front that covers the foot of each sleeve.
  function plank() {
    function svg(c, p) { return '<svg class="' + c + '" viewBox="0 0 100 100" preserveAspectRatio="none">' + p + '</svg>'; }
    return '<div class="mm-plank" aria-hidden="true">' +
      svg('mm-ledge', '<polygon points=".5,0 99.5,0 99.9,40 .1,40" fill="#c39a6b"/><polygon points=".4,10 99.6,10 99.7,24 .3,24" fill="#4f361f"/>') +
      svg('mm-lip', '<polygon points="0,26 100,26 100,97 0,97" fill="#7d5a38"/><polygon points=".2,16 99.8,16 100,28 0,28" fill="#cfa777"/>') + '</div>';
  }

  function read(card) {
    function words(c) { var e = card.querySelector(c); return e ? e.textContent.trim() : ''; }
    var next = card.nextElementSibling, slug = card.getAttribute('data-album'), name = words('.mm-album-name'), year = name.match(/^(.*?) \((\d{4})\)$/);
    return {
      slug: slug, url: card.href, name: name, title: year ? year[1] : name, year: year ? year[2] : '', count: words('.mm-album-count'), desc: words('.mm-album-desc'),
      cover: card.getAttribute('data-cover'), order: card.getAttribute('data-order'), label: LABELS[slug] || PLAIN, cd: CDS.indexOf(slug) > -1,
      songs: next && next.matches('template.mm-album-songs') ? next.innerHTML : ''
    };
  }

  function sleeve(a, i) {
    var cut = square(0.55), clip = cut.map(function (q) { return q.map(function (v) { return Math.min(100, Math.max(0, v)).toFixed(2) + '%'; }).join(' '); }).join(',');
    return '<div class="mm-lp"><svg class="mm-lp-shade" viewBox="0 0 100 100" aria-hidden="true"><polygon points="3,8 98,6 105.5,99 0,99" fill="#231f1b" opacity=".34"/></svg>' +
      '<div class="mm-lp-in"><div class="mm-lp-sh"></div>' + (a.cd ? '<div class="mm-rec mm-cd" aria-hidden="true"><i></i></div>' : record(a.label)) +
      '<button type="button" class="mm-sleeve" aria-expanded="false" aria-controls="mm-lp-notes-' + i + '" aria-label="' + esc(a.name + (a.count ? ', ' + a.count : '')) + '">' +
      '<svg viewBox="0 0 100 100" aria-hidden="true"><polygon points="' + pts(square(0.5)) + '" transform="translate(.9 0)" fill="#e6dcc6" stroke="#7d6c50" stroke-width=".25"/></svg>' +
      (a.cover ? '<img src="' + esc(a.cover) + '" alt="" style="clip-path:polygon(' + clip + ')">' : '') +
      '<span class="mm-worn' + (a.cd ? '' : ' mm-worn--ring') + '" aria-hidden="true" style="clip-path:polygon(' + clip + ')"><i style="transform:rotate(' + i % 4 * 90 + 'deg)"></i></span></button></div></div>';
  }

  function notes(a, i) {
    return '<section class="mm-lp-notes" id="mm-lp-notes-' + i + '"><h2>' + esc(a.name) + '</h2>' + (a.count ? '<p class="n">' + esc(a.count) + '</p>' : '') +
      (a.desc ? '<p class="d">' + esc(a.desc) + '</p>' : '') + a.songs + '<p class="go"><a href="' + esc(a.url) + '">Go to the album</a>' +
      (a.order ? '<a href="' + esc(a.url) + '">' + esc(a.order) + '</a>' : '') + '</p></section>';
  }

  var albums = [].map.call(list.querySelectorAll('a.mm-album'), read), n = albums.length, open = -1, pile = null, timers = [], last = {};
  if (!n) return null;
  seed = 11;
  var el = document.createElement('div');
  el.className = 'mm-shelf';
  el.innerHTML = new Array(Math.ceil(n / 2) + 2).join(plank()) + albums.map(sleeve).join('') +
    albums.map(function (a) { return '<div class="mm-lp-tag" aria-hidden="true">' + esc(a.title) + (a.year ? '<i>' + a.year + '</i>' : '') + '</div>'; }).join('') + albums.map(notes).join('');
  list.parentNode.insertBefore(el, list);
  list.hidden = true;

  function all(s) { return [].slice.call(el.querySelectorAll(s)); }
  var E = all('.mm-lp'), I = all('.mm-lp-in'), G = all('.mm-lp-tag'), N = all('.mm-lp-notes'), P = all('.mm-plank'), B = all('.mm-sleeve');
  var still = window.matchMedia('(prefers-reduced-motion:reduce)').matches;

  // Puts everything in its place and returns the height it takes. at: {width, phone, closed: where the sleeves start on
  // the shelf, opened: where an open album starts, pile: {x, y, size} to lie in a pile instead (x is its middle), more:
  // the height of what stands on one more shelf below (the front page's songbooks, on a phone)}.
  function place(at) {
    var W = at.width, S = at.phone ? W * 0.64 : Math.min(400, W * 0.37), H = 0, used = 0;
    pile = at.pile || null;
    function put(i, x, y, s, lean, turn, z) {
      E[i].style.width = E[i].style.height = S + 'px';
      E[i].style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + s / S + ')';
      E[i].style.zIndex = z || 2;
      I[i].style.transform = 'perspective(' + S * 3 + 'px) rotateX(' + lean + 'deg) rotate(' + (turn || 0) + 'deg)';
    }
    // The foot of the sleeves stands a third of the way down the board, behind the lip.
    function shelf(y, h, size) { var p = P[used++].style; last = { foot: y, size: size }; p.top = y - h * 0.34 + 'px'; p.height = h + 'px'; p.opacity = 1; }
    if (pile) {
      // The first album on top, each one under it pushed a little out of line.
      var f = pile.size / 300;
      E.forEach(function (e, i) { put(i, pile.x - pile.size / 2 + [0, 13, -11, 8][i % 4] * f, pile.y + [6, -3, -9, -16][i % 4] * f, pile.size, 0, [1.2, -4, 3.2, -2][i % 4], 20 + n - i); });
    } else if (open < 0) {
      var c = at.phone ? 2 : 4, gap = at.phone ? 26 : Math.min(44, W * 0.04), s = Math.min(at.phone ? 300 : 240, (W - gap * (c - 1)) / c),
        x0 = (W - s * c - gap * (c - 1)) / 2, y = at.closed, r, i, tall;
      for (r = 0; r * c < n; r++) {
        tall = 0;
        for (i = r * c; i < Math.min(n, r * c + c); i++) {
          var x = x0 + (i % c) * (s + gap), g = G[i];
          put(i, x, y, s, LEAN);
          g.style.left = x - 6 + 'px'; g.style.top = y + s + 32 + 'px'; g.style.width = s + 12 + 'px';
          tall = Math.max(tall, g.offsetHeight);
        }
        shelf(y + s, 36, s);
        y += s + 32 + tall + 26;
      }
      H = y;
    } else {
      var top = at.opened, nx = at.phone ? 0 : S * 1.56, ny = at.phone ? top + S + 24 : top - 6, v = N[open], k = 0;
      v.style.left = nx + 'px'; v.style.top = ny + 'px'; v.style.width = W - nx + 'px';
      var m = Math.max(3, n - 1), small = Math.min(130, (W - 24 * (m - 1)) / m), h = Math.max(top + S + 24, ny + v.offsetHeight) + 34;
      put(open, at.phone ? 0 : 4, top, S, 0, 0, 5);
      E.forEach(function (e, i) { if (i !== open) put(i, (k++) * (small + 24) + 4, h, small, LEAN); });
      if (n > 1) shelf(h + small, 24, small);
      H = h + small + 40;
    }
    if (at.more && !pile) { shelf(H + at.more, 36, at.more); H += at.more + 80; }
    for (; used < P.length; used++) { P[used].style.opacity = 0; if (pile) P[used].style.top = 420 + used * 200 + 'px'; }
    G.forEach(function (t) { t.classList.toggle('is-on', !pile && open < 0); });
    E.forEach(function (e, i) {
      e.classList.toggle('is-open', i === open); e.classList.toggle('is-flat', !!pile); N[i].classList.toggle('is-on', i === open);
      B[i].setAttribute('aria-expanded', i === open); B[i].tabIndex = pile ? -1 : 0; // a pile is reached by its name
    });
    return H;
  }
  function calm() { E.forEach(function (e) { e.classList.remove('is-peek'); }); }
  function reset() { open = -1; calm(); }

  B.forEach(function (b, i) {
    b.addEventListener('click', function () {
      if (!pile) { open = open === i ? -1 : i; calm(); }
      changed(!!pile, open > -1);
    });
    b.addEventListener('focus', function () { if (!pile && b.matches(':focus-visible')) E[i].classList.add('is-peek'); });
    b.addEventListener('blur', function () { E[i].classList.remove('is-peek'); });
    E[i].addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse' && !pile) E[i].classList.add('is-peek'); });
    E[i].addEventListener('pointerleave', function () { E[i].classList.remove('is-peek'); });
  });

  return {
    el: el, place: place, reset: reset,
    // The last shelf: foot, where things stand on it, and size, how tall they are.
    last: function () { return last; },
    // Puts an open album back. False when none is open.
    shut: function () {
      if (open < 0) return false;
      var o = open, mine = el.contains(document.activeElement);
      reset(); changed(false, false);
      if (mine) B[o].focus();
      return true;
    },
    // Hidden notes and names keep the places they had at the old width, where they can stick out of the page.
    resized: function () { N.forEach(function (v) { v.style.left = 0; v.style.width = '100%'; }); G.forEach(function (t) { t.style.left = 0; }); },
    // Off the pile one at a time, or back onto it.
    deal: function (out) {
      timers.forEach(clearTimeout); timers = [];
      if (still) return;
      E.forEach(function (e, i) { e.style.transitionDelay = (out ? i : n - 1 - i) * 90 + 'ms'; });
      timers.push(setTimeout(function () { E.forEach(function (e) { e.style.transitionDelay = ''; }); }, 1100));
    },
    // Each record or CD peeks out of its sleeve in turn, once.
    peek: function (wait) {
      if (!still) E.forEach(function (e, i) {
        timers.push(setTimeout(function () { if (open < 0 && !pile) e.classList.add('is-peek'); }, wait + i * 170),
          setTimeout(function () { if (!e.matches(':hover')) e.classList.remove('is-peek'); }, wait + 750 + i * 170));
      });
    }
  };
};

// The Albums page: the shelf by itself, with a way back from an open album.
(function () {
  'use strict';
  var list = document.querySelector('.mm-albums-page .mm-albums');
  if (!list) return;
  var W = 0, shelf = window.mmAlbumShelf(list, function (pile, opened) {
    place(opened);
    if (opened && shelf.el.getBoundingClientRect().top < 0) (document.querySelector('.mm-title') || shelf.el).scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
  });
  if (!shelf) return;
  var el = shelf.el, back = document.createElement('button');
  back.type = 'button'; back.className = 'mm-shelf-back'; back.textContent = 'Back to the shelf'; back.hidden = true;
  el.insertBefore(back, el.querySelector('.mm-lp'));
  function place(opened) {
    W = el.clientWidth;
    if (W) el.style.height = shelf.place({ width: W, phone: W < 700, closed: 16, opened: 46 }) + 'px';
    if (opened !== undefined) back.hidden = !opened;
  }
  back.addEventListener('click', shelf.shut);
  el.addEventListener('keydown', function (e) { if (e.key === 'Escape') shelf.shut(); });
  // Put everything in its place without moving there, then let it move.
  el.classList.add('is-new'); place(); void el.offsetHeight; el.classList.remove('is-new');
  if (window.ResizeObserver) new ResizeObserver(function () { if (el.clientWidth !== W) { shelf.resized(); place(); } }).observe(el);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { place(); });
  shelf.peek(500);
})();
