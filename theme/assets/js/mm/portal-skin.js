/* Moving Music: dress Ghost's Portal (sign-up, sign-in, account, notices) in the site's style.
   Portal draws its windows inside same-origin iframes, so the theme's CSS can't reach them.
   This script watches for those iframes and adds the site's fonts and css/mm/portal.css to each.
   If Portal changes its markup, the window falls back to Ghost's own look with the red accent color;
   nothing breaks. The stylesheet's URL comes from this script tag's data-css attribute. */
(function () {
  'use strict';
  var me = document.currentScript;
  var CSS_HREF = me && me.getAttribute('data-css');
  if (!CSS_HREF) return;
  var FONTS_HREF = 'https://fonts.googleapis.com/css2?family=EB+Garamond:ital,wght@0,400;0,500;0,600;1,400&family=Work+Sans:wght@400;500;600&display=swap';

  function addLink(doc, id, href) {
    if (doc.getElementById(id)) return;
    var l = doc.createElement('link');
    l.id = id;
    l.rel = 'stylesheet';
    l.href = href;
    doc.head.appendChild(l);
  }

  function dress(frame) {
    var doc;
    try { doc = frame.contentDocument; } catch (e) { return; }
    if (!doc || !doc.head) return;
    addLink(doc, 'mm-portal-fonts', FONTS_HREF);
    addLink(doc, 'mm-portal-skin', CSS_HREF);
    if (doc.documentElement) doc.documentElement.classList.add('mm-portal');
  }

  function scan() {
    var frames = document.querySelectorAll('iframe[title^="portal-"]');
    for (var i = 0; i < frames.length; i++) {
      var f = frames[i];
      dress(f);
      if (!f.__mmDressed) {
        f.__mmDressed = true;
        f.addEventListener('load', function (ev) { dress(ev.target); });
      }
    }
  }

  function start() {
    scan();
    new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
