/* The six songbooks on the front page, in a fan (Dec 22, 2026).
   home.hbs prints each book as a cover (a link) over a first page of songs. This script draws the
   books (book-drawing.js), picks the songs each one shows, lays the books out, and opens them.
   Open the fan: every cover shows. Tap a book: it comes forward, its cover swings open. Tap the cover, the
   space around it, "Close the book" or Escape: it closes.
   It runs right after the books, before they are painted. player.js puts pages in place without a reload and
   sends DOMContentLoaded again, so it also starts on that event; a fan that is already set up is left alone. */
(function () {
  'use strict';
  if (window.mmFan) { window.mmFan(); return; }

  function start() {
    var stage = document.querySelector('main.mm-home .fan');
    if (!stage || stage.getAttribute('data-ready')) return;
    var toggle = document.querySelector('main.mm-home .fan-toggle');
    var els = [].slice.call(stage.querySelectorAll('.fan-book'));
    if (!toggle || els.length !== 6 || !window.mmBookDrawing) return;
    stage.setAttribute('data-ready', '1');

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
        var lis = [].slice.call(e.querySelectorAll('li')), leaf = e.querySelector('.fan-leaf');
        lis.forEach(function (l, k) { l.hidden = k >= fit; });
        // A long title takes two rows: leave out the last songs until the page holds the rest.
        for (var k = Math.min(fit, lis.length) - 1; k > 0 && leaf.scrollHeight > leaf.clientHeight; k--) lis[k].hidden = true;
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
