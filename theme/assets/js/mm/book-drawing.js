/* Draws a book as if its boards and pages were cut by hand: slightly crooked, no two alike (Dec 22, 2026; Bennett:
   the ruled page lines on the covers felt "stiff, computer generated"). Used by the fan on the front page (piles.js)
   and by the covers on the Songbooks page (songbook-covers.js).
   mmBookDrawing(seed) gives three drawings, each an <svg> to lay behind a book's own words and picture:
   pages(paint): the back board and the page block, front(paint): the front board, lining(paint): its inside.
   Each is drawn in a 100 by 100 box and stretches to the book. The same seed draws the same books.
   spine(): the crooked outline of a book seen from its back, as the points of a clip-path. */
window.mmBookDrawing = function (seed) {
  'use strict';
  var DARK = '#1c1612', PAPER = '#fbf8f2';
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
  var svg = function (inner) { return '<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">' + inner + '</svg>'; };
  // Pages are one block, trimmed together and set in from the boards. Every sheet turns the same corner.
  var pages = function (paint) {
    var TL = [-1.3, 0.8], TR = [99.2 + j(0.15), 0.8], BR = [99.2 + j(0.15), 99.2 + j(0.15)], BL = [-1.3, 99.2 + j(0.15)];
    var at = function (q, t, w) { return [q[0] + 1.3 + 2.6 * t + (w || 0), q[1] + 1.5 + 2.5 * t + (w || 0)]; };
    return svg('<g transform="translate(3.9 4)">' + board(paint, 0.2, 1, 1.2) + '</g>' +
      '<polygon points="' + pts([at(TR, 0), at(TR, 1), at(BR, 1), at(BR, 0)]) + '" fill="#f8f2e4"/>' +
      '<polygon points="' + pts([at(BL, 0), at(BL, 1), at(BR, 1), at(BR, 0)]) + '" fill="#e3d6ba"/>' +
      [1, 0.8, 0.6, 0.4, 0.2].map(function (t) {
        var w = t < 1 ? j(0.05) : 0;
        return '<polyline points="' + pts([at(TR, t, w), at(BR, t, w), at(BL, t, w)]) + '" fill="none" stroke="#7d6c50" stroke-width=".2"/>';
      }).join('') +
      '<polygon points="-.5,98.5 3.4,98.5 7.6,105 3.8,105.1 -.5,101" style="fill:' + mix(paint, 50, DARK) + '"/>' +
      '<polygon points="' + pts([at(TL, 0), at(TR, 0), at(BR, 0), at(BL, 0)]) + '" fill="' + PAPER + '" stroke="#7d6c50" stroke-width=".2"/>' +
      '<g fill="#5a4630" fill-opacity=".1" transform="translate(0 1.8) scale(1 .99)"><path d="M0 .5H1.4V99.5H0z"/><path d="M0 .5H3V99.5H0z"/><path d="M0 .5H5V99.5H0z"/></g>');
  };
  // The front board is covered in cloth: .mm-cloth, a picture laid over the drawing (chrome.css).
  var front = function (paint) {
    return svg(board(paint, 0.4, 1.3, 1.5) + '<polygon points="-.7,-.5 4.7,-.3 4.9,50 4.6,100.4 -.6,100.7 -.8,48" style="fill:' + mix(paint, 74, DARK) + '"/>' +
      '<path d="M1.3 .2L1.2 99.9" stroke="#fff" stroke-opacity=".13" stroke-width="1.3"/><path d="M5.2 .3L5.4 50L5.1 99.9" fill="none" stroke="' + DARK + '" stroke-opacity=".2" stroke-width=".8"/>') + '<span class="mm-cloth" aria-hidden="true"></span>';
  };
  var lining = function (paint) {
    return svg(board(paint, 0.4, 0, 1.5) + '<polygon points="' + pts(sheet(0.6)) + '" transform="translate(2.4 2.4) scale(.952)" fill="' + PAPER + '"/>');
  };
  var spine = function () {
    var slope = j(0.5), at = function (x, y) { return 'calc(' + x + '% + ' + j(0.45).toFixed(2) + 'px) ' + y.toFixed(2) + '%'; };
    return 'polygon(' + [at(1, 0.6 + slope), at(48, 0.2), at(99, 0.6 - slope), at(99, 46), at(99, 100), at(1, 100), at(1, 54)].join(',') + ')';
  };
  return { pages: pages, front: front, lining: lining, spine: spine };
};
