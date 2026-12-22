/* The six songbooks on the Songbooks page, drawn like the books on the front page: hand-cut boards and pages, no fan.
   Without this script the covers are the plain painted cards. player.js sends DOMContentLoaded again after it puts a
   page in place, so it runs on that too; a cover that is already drawn is left alone. */
(function () {
  'use strict';
  function start() {
    var draw = window.mmBookDrawing && window.mmBookDrawing(23);
    if (!draw) return;
    [].forEach.call(document.querySelectorAll('.mm-books .mm-card:not(.is-cut)'), function (card) {
      card.insertAdjacentHTML('afterbegin', '<span class="mm-cut" aria-hidden="true"><span class="mm-cut-sh"></span>' + draw.pages('var(--paint)') + draw.front('var(--paint)') + '</span>');
      card.classList.add('is-cut');
    });
  }
  document.addEventListener('DOMContentLoaded', start);
  start();
})();
