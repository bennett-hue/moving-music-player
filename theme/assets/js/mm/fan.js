/* The six songbooks on the front page, in a fan (Dec 22, 2026).
   home.hbs prints each book as a cover (a link) over a first page of songs. This script draws the boards and
   the page block as slightly crooked cuts, no two books alike, lays the books out, and opens them.
   Open the fan: every cover shows. Tap a book: it comes forward, its cover swings open. Tap the cover, the
   space around it, "Close the book" or Escape: it closes.
   It runs right after the books, before they are painted. player.js puts pages in place without a reload and
   sends DOMContentLoaded again, so it also starts on that event; a fan that is already set up is left alone. */
(function () {
  'use strict';
  if (window.mmFan) { window.mmFan(); return; }

  var DARK = '#1c1612', PAPER = '#fbf8f2';

  function start() {
    var stage = document.querySelector('main.mm-home .fan');
    if (!stage || stage.getAttribute('data-ready')) return;
    var toggle = document.querySelector('main.mm-home .fan-toggle');
    var els = [].slice.call(stage.querySelectorAll('.fan-book'));
    if (!toggle || els.length !== 6) return;
    stage.setAttribute('data-ready', '1');

    // ---- Drawing. Each book is drawn in a 100 by 100 box. The numbers repeat, so a book looks the same on every visit.
    var seed = 7;
    var rnd = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    var j = function (n) { return (rnd() * 2 - 1) * n; };
    var pts = function (list) { return list.map(function (q) { return q[0].toFixed(2) + ',' + q[1].toFixed(2); }).join(' '); };
    var mix = function (paint, k, c) { return 'color-mix(in srgb,' + paint + ' ' + k + '%,' + c + ')'; };
    // A sheet cut with a knife: long, nearly straight strokes that never quite meet at a right angle.
    var sheet = function (n) {
      var c = [[0, 0], [100, 0], [100, 100], [0, 100]].map(function (q) { return [q[0] + j(n), q[1] + j(n)]; }), p = [];
      c.forEach(function (a, i) {
        var b = c[(i + 1) % 4]; p.push(a);
        [0.3 + j(0.12), 0.68 + j(0.1)].forEach(function (t) { p.push([a[0] + (b[0] - a[0]) * t + j(n * 0.45), a[1] + (b[1] - a[1]) * t + j(n * 0.45)]); });
      });
      return p;
    };
    // A board has a cut side: the same outline stacked in a darker shade, with a worn, lighter rim on top.
    // Its bottom side is in more shade than its right side, so the two meet in a corner.
    var board = function (paint, n, dx, dy) {
      var s = sheet(n), low = s.slice(6, 10);
      var under = low.concat(low.map(function (q) { return [q[0] + dx, q[1] + dy]; }).reverse());
      return [1, 0.8, 0.6, 0.4, 0.2].map(function (t) {
        return '<polygon points="' + pts(s) + '" transform="translate(' + (dx * t).toFixed(2) + ' ' + (dy * t).toFixed(2) + ')" style="fill:' + mix(paint, 60, DARK) + '"/>';
      }).join('') + '<polygon points="' + pts(under) + '" style="fill:' + mix(paint, 46, DARK) + '"/>' +
        '<polygon points="' + pts(s) + '" stroke-width=".35" style="fill:' + paint + ';stroke:' + mix(paint, 72, '#fff') + '"/>';
    };
    // Pages are one block, trimmed together and set in from the boards. Every sheet turns the same corner.
    var pages = function (paint) {
      var TL = [-1.3, 0.8], TR = [99.2 + j(0.15), 0.8], BR = [99.2 + j(0.15), 99.2 + j(0.15)], BL = [-1.3, 99.2 + j(0.15)];
      var at = function (q, t, w) { return [q[0] + 1.3 + 2.6 * t + (w || 0), q[1] + 1.5 + 2.5 * t + (w || 0)]; };
      return '<g transform="translate(3.9 4)">' + board(paint, 0.2, 1, 1.2) + '</g>' +
        '<polygon points="' + pts([at(TR, 0), at(TR, 1), at(BR, 1), at(BR, 0)]) + '" fill="#f8f2e4"/>' +
        '<polygon points="' + pts([at(BL, 0), at(BL, 1), at(BR, 1), at(BR, 0)]) + '" fill="#e3d6ba"/>' +
        [1, 0.8, 0.6, 0.4, 0.2].map(function (t) {
          var w = t < 1 ? j(0.05) : 0;
          return '<polyline points="' + pts([at(TR, t, w), at(BR, t, w), at(BL, t, w)]) + '" fill="none" stroke="#7d6c50" stroke-width=".2"/>';
        }).join('') +
        '<polygon points="-.5,98.5 3.4,98.5 7.6,105 3.8,105.1 -.5,101" style="fill:' + mix(paint, 50, DARK) + '"/>' +
        '<polygon points="' + pts([at(TL, 0), at(TR, 0), at(BR, 0), at(BL, 0)]) + '" fill="' + PAPER + '" stroke="#7d6c50" stroke-width=".2"/>' +
        '<g fill="#5a4630" fill-opacity=".1" transform="translate(0 1.8) scale(1 .99)"><path d="M0 .5H1.4V99.5H0z"/><path d="M0 .5H3V99.5H0z"/><path d="M0 .5H5V99.5H0z"/></g>';
    };
    var svg = function (inner) { return '<svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">' + inner + '</svg>'; };
    var front = function (paint) {
      return svg(board(paint, 0.4, 1.3, 1.5) + '<polygon points="-.7,-.5 4.7,-.3 4.9,50 4.6,100.4 -.6,100.7 -.8,48" style="fill:' + mix(paint, 74, DARK) + '"/>' +
        '<path d="M1.3 .2L1.2 99.9" stroke="#fff" stroke-opacity=".13" stroke-width="1.3"/><path d="M5.2 .3L5.4 50L5.1 99.9" fill="none" stroke="' + DARK + '" stroke-opacity=".2" stroke-width=".8"/>');
    };
    var lining = function (paint) {
      return svg(board(paint, 0.4, 0, 1.5) + '<polygon points="' + pts(sheet(0.6)) + '" transform="translate(2.4 2.4) scale(.952)" fill="' + PAPER + '"/>');
    };

    var covers = els.map(function (e) {
      var c = e.querySelector('.fan-cover');
      e.insertAdjacentHTML('afterbegin', '<div class="sh"></div>' + svg(pages('var(--paint)')));
      e.style.setProperty('--paint', getComputedStyle(c).getPropertyValue('--paint').trim() || '#54748D');
      c.querySelector('.front').insertAdjacentHTML('afterbegin', front('var(--paint)'));
      c.querySelector('.in').insertAdjacentHTML('afterbegin', lining('var(--paint)'));
      // Now a button, not a link: while music plays, player.js turns every click on a link into a page change.
      // The songbook's page is the "See all" link inside the book.
      c.removeAttribute('href'); c.setAttribute('role', 'button'); c.setAttribute('tabindex', '0');
      c.setAttribute('aria-label', c.querySelector('.name').textContent + ', ' + e.querySelector('.n').textContent.trim());
      return c;
    });
    stage.classList.add('is-on');
    toggle.hidden = false;

    // ---- Where each book sits. O is a book's size when it is open, s its size in the fan. Under 720px the fan runs down the page.
    var fan = false, hot = -1, open = -1, g = {};

    function size() {
      var W = stage.clientWidth, down = W < 720, O, s;
      if (down) { O = Math.min(470, W - 14); s = Math.min(340, W * 0.74); g = { W: W, down: down, O: O, s: s, gap: s * 0.33, H: Math.max(s * 2.8, O + 34 + s * 1.3) }; }
      else { s = Math.min(292, W * 0.26); O = Math.min(470, (W - 50) / 2); g = { W: W, down: down, O: O, s: s, gap: (W - s * 1.22) / 5, H: Math.max(O + 130, s * 1.75) }; }
      stage.style.height = g.H + 'px';
      stage.classList.toggle('is-down', down);
      stage.style.setProperty('--mark', O * (down ? 0.27 : 0.32) * 0.13 + 'px');
      els.forEach(function (e, i) {
        e.style.width = e.style.height = O + 'px'; e.style.marginLeft = -O / 2 + 'px';
        var n = e.querySelector('.name');
        n.style.fontSize = O * (down ? 0.084 : 0.069) + 'px';
        n.style.width = down || i === 5 ? '86%' : (g.gap / s * 100 - 8) + '%';
        var fit = O < 300 ? 3 : O < 340 ? 4 : O < 400 ? 5 : O < 440 ? 6 : 7;
        [].forEach.call(e.querySelectorAll('li'), function (l, k) { l.hidden = k >= fit; });
      });
      place();
    }

    function place() {
      var W = g.W, O = g.O, s = g.s, gap = g.gap, H = g.H, k = s / O;
      els.forEach(function (e, i) {
        var d = i - 2.5, x, y, r, z = i + 1, sc = k;
        if (i === open) { sc = 1; r = g.down ? 0 : -0.6; x = g.down ? 0 : O / 2; y = 8; z = 20; }
        else if (open > -1) {
          if (g.down) { var m = i > open ? i - 1 : i; x = [-8, 8, -5, 9, -6][m]; y = O + 34 + m * (H - O - 34 - s * 0.5) / 4; r = [-2.4, 1.8, -1.4, 2.2, -1.8][m]; }
          else { x = d * gap; y = O + 22 + Math.abs(d) * 6 - (i === hot ? 26 : 0); r = d * 4; }
        }
        else if (!fan) { x = g.down ? d * 3 : d * 7; y = g.down ? s * 0.5 + d * 4 : H * 0.5 - s * 0.55 + d * 3; r = [-7, 4, -3, 6, -1, 2][i]; }
        else if (g.down) { x = [-10, 8, -6, 10, -8, 6][i]; y = 14 + i * gap; r = [-3.2, 2.2, -1.6, 2.8, -2.4, 1.4][i]; }
        else {
          x = d * gap; y = H * 0.5 - s * 0.62 + d * d * s * 0.035; r = d * 5.6;
          if (hot > -1) { if (i === hot) { y -= s * 0.13; r *= 0.25; sc = k * 1.07; z = 10; } else x += (i > hot ? 1 : -1) * s * 0.06; }
        }
        e.style.transform = 'translate(' + x.toFixed(1) + 'px,' + (y - O * (1 - sc) / 2).toFixed(1) + 'px) rotate(' + r.toFixed(2) + 'deg) scale(' + sc.toFixed(4) + ')';
        e.style.zIndex = z;
        e.classList.toggle('is-open', i === open);
        covers[i].setAttribute('aria-expanded', String(i === open));
      });
      toggle.textContent = open > -1 ? 'Close the book' : fan ? 'Close the fan' : 'Open the fan';
    }

    function press(i) {
      if (!fan) fan = true;
      else {
        open = open === i ? -1 : i;
        // On a phone the opened book goes to the top of the fan: bring it into view if it is above the screen.
        if (open > -1 && toggle.getBoundingClientRect().top < 0) {
          toggle.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
        }
      }
      hot = -1; place();
    }

    stage.addEventListener('click', function (e) {
      var c = e.target.closest('.fan-cover');
      if (c) { press(covers.indexOf(c)); return; }
      if (open > -1 && !e.target.closest('.fan-leaf')) { open = -1; place(); }
    });
    stage.addEventListener('pointermove', function (e) {
      if (e.pointerType !== 'mouse' || g.down || !fan) return;
      var r = stage.getBoundingClientRect(), y = e.clientY - r.top, h = -1;
      var i = Math.round((e.clientX - r.left - g.W / 2) / g.gap + 2.5);
      if (open > -1 ? y > g.O + 20 : y > g.H * 0.5 - g.s * 0.8 && y < g.H * 0.5 + g.s * 0.75) h = i < 0 || i > 5 ? -1 : i;
      if (h !== hot) { hot = h; place(); }
    });
    stage.addEventListener('pointerleave', function () { if (hot > -1) { hot = -1; place(); } });
    stage.addEventListener('focusin', function (e) {
      var i = covers.indexOf(e.target);
      if (i > -1 && open < 0 && fan && e.target.matches(':focus-visible')) { hot = i; place(); }
    });
    stage.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && open > -1) { covers[open].focus(); open = -1; place(); return; }
      var i = covers.indexOf(e.target); if (i < 0) return;
      var step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (step) { e.preventDefault(); covers[(i + step + 6) % 6].focus(); }
      else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); press(i); }
    });
    toggle.addEventListener('click', function () { if (open > -1) open = -1; else fan = !fan; hot = -1; place(); });

    size();
    if (window.ResizeObserver) new ResizeObserver(function () { if (stage.clientWidth !== g.W) size(); }).observe(stage);
    else addEventListener('resize', size);
    // The books start in a loose pile, then the fan opens.
    if (matchMedia('(prefers-reduced-motion:reduce)').matches) { fan = true; place(); }
    else setTimeout(function () { if (!fan) { fan = true; place(); } }, 650);
  }

  window.mmFan = start;
  document.addEventListener('DOMContentLoaded', start);
  start();
})();
