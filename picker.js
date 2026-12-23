/*
 * Moving Music — Songbook Picker (Nov 2026 rebuild)
 *
 * One pick per free member. Modal shown on page load for a signed-in
 * free member with no pick. On confirm, writes a "pick:<slug>" member
 * label through the mmp-sync Worker and runs gating.
 *
 * Gating replaces the old songbookGate() hide-after-3 behavior. On a
 * post, a song outside the pick (and outside free/courage/nasc) shows
 * only its first two sentences or lines, as plain text, plus a CTA. On the page of a songbook the
 * member did not pick, one CTA goes at the top of the list; songs get no
 * lock mark (Bennett, Nov 9: the mark also landed on songs open through
 * the member's own songbook).
 *
 * "Your free songbook" starburst (Bennett, Nov 11): green #6A744C with
 * cream text and a thin cream ring, on the picked songbook's card
 * (homepage and Songbooks page), on that songbook's page, and on each
 * song in it. Songs in the songbook get the starburst and no line.
 *
 * Locked songs keep only that short teaser, so their audio, video and
 * embedded players go too (Bennett, Nov 11: Dip Pull Swing and Sowing
 * Grain videos still played outside the member's songbook; Nov 12: Dip
 * Pull Swing still showed all of its text, having no headings).
 *
 * Load gated on window.MM_PICKER_ENABLED. Keep the flag false for
 * visitors until the switch-over; pick is final and the dozens of
 * existing free members would see the picker on their next visit.
 *
 * Internal name "pick" maps to visitor-facing "songbook".
 */
(function () {
  'use strict';

  if (!window.MM_PICKER_ENABLED) return;

  var VERSION = '1.4.0';
  var SYNC_URL = 'https://mmp-sync.bennett-727.workers.dev';
  var CONTENT_KEY = '4bb24d5f52e1f7397cb4fe24a5';
  var CONTENT_HOST = 'https://moving-music.ghost.io';

  // Visitor-facing name on left, internal slug (Ghost tag slug) on
  // right. Order matches the homepage grid.
  var PICKABLE = [
    { slug: 'walking',             name: 'Walking & Jogging' },
    { slug: 'rowing',              name: 'Shanties and Chanteys for Rowing, Paddling & Sailing' },
    { slug: 'gathering',           name: 'Home, Gathering & Lullabies' },
    { slug: 'field-forest',        name: 'Field & Forest' },
    { slug: 'originals',           name: 'Original Worksongs, Bluegrass & Country' },
    { slug: 'dance-instrumentals', name: 'Dance & Instrumentals' },
    { slug: 'love',                name: 'Love Songs' },
    { slug: 'maine',               name: 'The Maine Course' }
  ];
  var PICKABLE_SLUGS = PICKABLE.map(function (p) { return p.slug; });

  // Open to every visitor regardless of pick.
  var OPEN_TAGS = ['free', 'courage', 'nasc'];

  var MODAL_ID = 'mm-picker-modal';
  var STYLE_ID = 'mm-picker-style';
  var CTA_CLASS = 'mm-picker-cta';
  var LOCK_CLASS = 'mm-picker-lock';
  var BURST_CLASS = 'mm-free-burst';

  // The same 32-point starburst as the homepage sign-up sticker.
  var BURST_POINTS = '100.0,2.0 116.8,15.7 137.5,9.5 147.8,28.5 ' +
    '169.3,30.7 171.5,52.2 190.5,62.5 184.3,83.2 198.0,100.0 ' +
    '184.3,116.8 190.5,137.5 171.5,147.8 169.3,169.3 147.8,171.5 ' +
    '137.5,190.5 116.8,184.3 100.0,198.0 83.2,184.3 62.5,190.5 ' +
    '52.2,171.5 30.7,169.3 28.5,147.8 9.5,137.5 15.7,116.8 2.0,100.0 ' +
    '15.7,83.2 9.5,62.5 28.5,52.2 30.7,30.7 52.2,28.5 62.5,9.5 83.2,15.7';

  function cacheKey(uuid) { return 'mm_pick_' + uuid; }

  // ------------------------------------------------------------
  // Member + pick state
  // ------------------------------------------------------------

  var memberCache = null;
  var memberFetched = false;

  function fetchMember() {
    if (memberFetched) return Promise.resolve(memberCache);
    memberFetched = true;
    return fetch('/members/api/member/', { credentials: 'same-origin' })
      .then(function (r) {
        if (r.status === 204 || !r.ok) return null;
        return r.json();
      })
      .then(function (d) { memberCache = d || null; return memberCache; })
      .catch(function () { memberCache = null; return null; });
  }

  function hasFullAccess(member) {
    if (!member) return false;
    if (member.paid === true) return true;
    if (member.status === 'paid' || member.status === 'comped') return true;
    var subs = member.subscriptions || [];
    for (var i = 0; i < subs.length; i++) {
      var st = subs[i] && subs[i].status;
      if (st === 'active' || st === 'trialing') return true;
    }
    return false;
  }

  function cachedPick(uuid) {
    try { return localStorage.getItem(cacheKey(uuid)) || null; }
    catch (e) { return null; }
  }

  function setCachedPick(uuid, slug) {
    try { localStorage.setItem(cacheKey(uuid), slug); }
    catch (e) { /* noop */ }
  }

  function remotePick(uuid) {
    return fetch(SYNC_URL + '/pick?uuid=' + encodeURIComponent(uuid))
      .then(function (r) {
        if (r.status === 404) return { pick: null };
        if (!r.ok) throw new Error('pick GET ' + r.status);
        return r.json();
      });
  }

  function writePick(uuid, slug) {
    return fetch(SYNC_URL + '/pick', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uuid: uuid, pick: slug })
    }).then(function (r) {
      return r.json().then(function (d) { return { status: r.status, body: d }; });
    });
  }

  // ------------------------------------------------------------
  // Count fetch: tag post counts from the Content API.
  // ------------------------------------------------------------

  var countsPromise = null;

  function fetchCounts() {
    if (countsPromise) return countsPromise;
    var filter = encodeURIComponent(
      'slug:[' + PICKABLE_SLUGS.join(',') + ']'
    );
    var url = CONTENT_HOST +
      '/ghost/api/content/tags/?key=' + CONTENT_KEY +
      '&filter=' + filter +
      '&include=count.posts&limit=all';
    countsPromise = fetch(url)
      .then(function (r) { return r.ok ? r.json() : { tags: [] }; })
      .then(function (d) {
        var out = {};
        (d.tags || []).forEach(function (t) {
          out[t.slug] = (t.count && t.count.posts) || 0;
        });
        return out;
      })
      .catch(function () { return {}; });
    return countsPromise;
  }

  // ------------------------------------------------------------
  // Styles
  // ------------------------------------------------------------

  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var s = document.createElement('style');
    s.id = STYLE_ID;
    s.textContent = [
      '#' + MODAL_ID + '{',
      '  position:fixed;inset:0;z-index:99999;',
      '  background:rgba(35,31,27,.55);',
      '  display:flex;align-items:flex-start;justify-content:center;',
      '  padding:2rem;overflow-y:auto;box-sizing:border-box;',
      '  font-family:"Work Sans",system-ui,sans-serif;',
      '}',
      '#' + MODAL_ID + ' *{box-sizing:border-box;}',
      '#' + MODAL_ID + ' .mm-picker-card{',
      // margin:auto centers the box, and when it is taller than the screen it starts at the top, so
      // no part of it is out of reach.
      '  background:#fbf8f2;max-width:560px;width:100%;margin:auto;',
      '  padding:2.2rem 2rem 1.8rem;',
      '  box-shadow:0 20px 60px rgba(35,31,27,.3);',
      '}',
      '#' + MODAL_ID + ' .mm-picker-opt{min-width:0;}',
      '#' + MODAL_ID + ' .mm-picker-eyebrow{',
      '  font-family:"EB Garamond",Garamond,serif;',
      '  font-style:italic;font-size:1rem;color:#5a5248;',
      '  margin:0 0 .35rem;',
      '}',
      '#' + MODAL_ID + ' h2{',
      '  font-family:"EB Garamond",Garamond,serif;',
      '  font-weight:500;margin:0 0 1.2rem;',
      '  font-size:1.9rem;line-height:1.15;color:#231f1b;',
      '}',
      '#' + MODAL_ID + ' .mm-picker-grid{',
      '  display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);',
      '  gap:.6rem;margin:0 0 1rem;',
      '}',
      '#' + MODAL_ID + ' .mm-picker-opt{',
      '  background:#f3ede1;border:1.5px solid #cbbfa6;',
      '  padding:.95rem 1rem;text-align:left;',
      '  cursor:pointer;font:inherit;color:#231f1b;',
      '  display:flex;align-items:baseline;justify-content:space-between;',
      '  gap:.6rem;touch-action:manipulation;',
      '  transition:border-color 120ms,background 120ms;',
      '}',
      '#' + MODAL_ID + ' .mm-picker-opt:hover,',
      '#' + MODAL_ID + ' .mm-picker-opt:focus{',
      '  border-color:#231f1b;background:#fbf8f2;outline:none;',
      '}',
      '#' + MODAL_ID + ' .mm-picker-opt[aria-selected="true"]{',
      '  border-color:#8a2f22;background:#fbf8f2;',
      '}',
      '#' + MODAL_ID + ' .mm-picker-opt-name{',
      '  font-weight:500;font-size:1rem;line-height:1.25;',
      '}',
      '#' + MODAL_ID + ' .mm-picker-opt-count{',
      '  font-family:"EB Garamond",Garamond,serif;',
      '  font-style:italic;font-size:.9rem;color:#5a5248;',
      '  white-space:nowrap;',
      '}',
      '#' + MODAL_ID + ' .mm-picker-one{',
      '  margin:.2rem 0 1.2rem;font-size:.9rem;color:#5a5248;',
      '}',
      '#' + MODAL_ID + ' .mm-picker-actions{',
      '  display:flex;justify-content:flex-end;align-items:center;',
      '  gap:1rem;flex-wrap:wrap;',
      '}',
      '#' + MODAL_ID + ' .mm-picker-confirm{',
      '  background:#8a2f22;color:#fbf8f2;border:0;',
      '  padding:.85rem 1.8rem;font:inherit;font-weight:500;',
      '  font-size:.95rem;cursor:pointer;',
      '  touch-action:manipulation;min-width:160px;',
      '}',
      '#' + MODAL_ID + ' .mm-picker-confirm:hover,',
      '#' + MODAL_ID + ' .mm-picker-confirm:focus{',
      '  background:#6f2419;outline:none;',
      '}',
      '#' + MODAL_ID + ' .mm-picker-confirm:disabled{',
      '  opacity:.45;cursor:not-allowed;',
      '}',
      '#' + MODAL_ID + ' .mm-picker-err{',
      '  margin:0;color:#8a2f22;font-size:.9rem;flex:1 1 12rem;',
      '}',
      // After the pick, the box hugs its one line (Bennett, Nov 11).
      '#' + MODAL_ID + ' .mm-picker-card.mm-picker-card--done{',
      '  padding:1.1rem 1.4rem;',
      '}',
      '#' + MODAL_ID + ' .mm-picker-done{',
      '  margin:0;font-size:1.1rem;line-height:1.4;color:#231f1b;',
      '  font-family:"EB Garamond",Garamond,serif;',
      '}',
      '@media(max-width:600px){',
      '  #' + MODAL_ID + '{padding:1rem;}',
      '  #' + MODAL_ID + ' .mm-picker-grid{grid-template-columns:minmax(0,1fr);gap:.45rem;}',
      '  #' + MODAL_ID + ' .mm-picker-opt{padding:.7rem 1rem;}',
      '  #' + MODAL_ID + ' .mm-picker-card{padding:1.6rem 1.4rem;max-width:100%;}',
      '  #' + MODAL_ID + ' h2{font-size:1.65rem;}',
      // The button stays in view while the list of songbooks scrolls.
      '  #' + MODAL_ID + ' .mm-picker-actions{gap:0;position:sticky;bottom:-1rem;background:#fbf8f2;padding:.6rem 0 1.4rem;margin:-.6rem 0 -1.4rem;}',
      '  #' + MODAL_ID + ' .mm-picker-err{flex:1 0 100%;}',
      '  #' + MODAL_ID + ' .mm-picker-err:not(:empty){margin-bottom:.5rem;}',
      '  #' + MODAL_ID + ' .mm-picker-confirm{width:100%;min-width:0;}',
      '  #' + MODAL_ID + ' .mm-picker-card.mm-picker-card--done{padding:1rem 1.2rem;}',
      '}',
      // Gating: CTA block and lock marker on tag/index pages
      '.' + CTA_CLASS + '{',
      '  background:#fbf8f2;border:1px solid #cbbfa6;',
      '  padding:1.2rem 1.4rem;margin:1.2rem 0;',
      '  font-family:"EB Garamond",Garamond,serif;',
      '  color:#231f1b;',
      '}',
      '.' + CTA_CLASS + ' .mm-picker-cta-line{',
      '  margin:0 0 .8rem;line-height:1.45;',
      '}',
      '.' + CTA_CLASS + ' .mm-picker-cta-btn{',
      '  background:#8a2f22;color:#fbf8f2;',
      '  padding:.55rem 1.1rem;text-decoration:none;',
      '  font-family:"Work Sans",system-ui,sans-serif;',
      '  font-size:.9rem;display:inline-block;',
      '}',
      '.' + CTA_CLASS + ' .mm-picker-cta-btn:hover{background:#6f2419;}',
      '.' + LOCK_CLASS + '{',
      '  display:inline-block;margin-left:.35em;',
      '  font-family:"EB Garamond",Garamond,serif;font-style:italic;',
      '  color:#8a5a47;font-size:.85em;',
      '}',
      // "Your free songbook" starburst. --b is its width.
      '.' + BURST_CLASS + '{',
      '  --b:92px;position:absolute;z-index:3;display:block;',
      '  width:var(--b);height:var(--b);top:-16px;right:-14px;',
      '  transform:rotate(-7deg);pointer-events:none;',
      '  filter:drop-shadow(0 1px 1.5px rgba(35,31,27,.22))',
      '    drop-shadow(0 2px 6px rgba(35,31,27,.14));',
      '}',
      // A thin cream ring keeps it visible on the green Field & Forest
      // card and page (Bennett, Nov 11: ring on every starburst).
      '.' + BURST_CLASS + ' svg{',
      '  position:absolute;inset:0;width:100%;height:100%;fill:#6A744C;',
      '  overflow:visible;',
      '}',
      '.' + BURST_CLASS + ' polygon{',
      '  stroke:#fbf8f2;stroke-width:7;stroke-linejoin:round;',
      '}',
      '.' + BURST_CLASS + ' .mm-free-burst-text{',
      '  position:relative;display:flex;align-items:center;',
      '  justify-content:center;width:100%;height:100%;padding:18%;',
      '  box-sizing:border-box;text-align:center;color:#fbf8f2;',
      '  font-family:"Work Sans","Helvetica Neue",Arial,sans-serif;',
      '  font-weight:600;font-size:calc(var(--b) * .13);line-height:1.12;',
      '}',
      '.mm-has-burst{position:relative;}',
      '.card > .' + BURST_CLASS + ',.mm-card > .' + BURST_CLASS + '{',
      '  --b:clamp(60px,7.4vw,92px);top:-12px;right:-10px;',
      '}',
      '.mm-plate > .' + BURST_CLASS + '{',
      '  --b:clamp(76px,8vw,96px);top:-24px;right:-30px;',
      '}',
      '.mm-song-main > .' + BURST_CLASS + '{',
      '  --b:84px;top:-34px;right:-24px;',
      '}',
      '@media(max-width:700px){',
      '  .mm-song-main > .' + BURST_CLASS + '{--b:66px;top:-20px;right:-6px;}',
      '}'
    ].join('\n');
    document.head.appendChild(s);
  }

  // ------------------------------------------------------------
  // Modal
  // ------------------------------------------------------------

  function nameOf(slug) {
    for (var i = 0; i < PICKABLE.length; i++) {
      if (PICKABLE[i].slug === slug) return PICKABLE[i].name;
    }
    return slug;
  }

  function openModal(onConfirmed) {
    injectStyle();
    if (document.getElementById(MODAL_ID)) return;

    var overlay = document.createElement('div');
    overlay.id = MODAL_ID;
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');

    var card = document.createElement('div');
    card.className = 'mm-picker-card';

    var eye = document.createElement('p');
    eye.className = 'mm-picker-eyebrow';
    eye.textContent = 'Welcome aboard';

    var h = document.createElement('h2');
    h.id = 'mm-picker-title';
    h.textContent = 'Pick your free songbook';

    var grid = document.createElement('div');
    grid.className = 'mm-picker-grid';

    var selected = null;
    var optEls = [];

    PICKABLE.forEach(function (p) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'mm-picker-opt';
      b.setAttribute('aria-selected', 'false');
      b.dataset.slug = p.slug;

      var n = document.createElement('span');
      n.className = 'mm-picker-opt-name';
      n.textContent = p.name;

      var c = document.createElement('span');
      c.className = 'mm-picker-opt-count';
      c.textContent = '';
      c.dataset.slug = p.slug;

      b.appendChild(n);
      b.appendChild(c);

      b.addEventListener('click', function () {
        selected = p.slug;
        optEls.forEach(function (o) {
          o.setAttribute('aria-selected',
            o.dataset.slug === selected ? 'true' : 'false');
        });
        confirm.disabled = false;
      });
      grid.appendChild(b);
      optEls.push(b);
    });

    var one = document.createElement('p');
    one.className = 'mm-picker-one';
    one.textContent = 'One pick per free account.';

    var actions = document.createElement('div');
    actions.className = 'mm-picker-actions';

    var confirm = document.createElement('button');
    confirm.type = 'button';
    confirm.className = 'mm-picker-confirm';
    confirm.textContent = 'Keep this songbook';
    confirm.disabled = true;

    var err = document.createElement('p');
    err.className = 'mm-picker-err';
    err.setAttribute('role', 'status');
    err.setAttribute('aria-live', 'polite');

    confirm.addEventListener('click', function () {
      if (!selected || !memberCache || !memberCache.uuid) return;
      confirm.disabled = true;
      err.textContent = '';
      writePick(memberCache.uuid, selected).then(function (res) {
        if (res.status === 200 || res.status === 409) {
          var slug = (res.body && res.body.pick) || selected;
          setCachedPick(memberCache.uuid, slug);
          card.innerHTML = '';
          card.classList.add('mm-picker-card--done');
          var done = document.createElement('p');
          done.className = 'mm-picker-done';
          // Bennett's words, Nov 9.
          done.textContent = 'Okay! ' + nameOf(slug) + ' is all yours. '
            + 'Enjoy and consider supporting the project if you like the site!';
          card.appendChild(done);
          setTimeout(function () {
            overlay.remove();
            if (onConfirmed) onConfirmed(slug);
          }, 4000);
        } else {
          err.textContent = 'Could not save. Please try again.';
          confirm.disabled = false;
        }
      }).catch(function () {
        err.textContent = 'Could not save. Please try again.';
        confirm.disabled = false;
      });
    });

    actions.appendChild(err);
    actions.appendChild(confirm);

    card.appendChild(eye);
    card.appendChild(h);
    card.appendChild(grid);
    card.appendChild(one);
    card.appendChild(actions);
    overlay.appendChild(card);
    document.body.appendChild(overlay);

    // Fill counts asynchronously; names render first.
    fetchCounts().then(function (counts) {
      optEls.forEach(function (o) {
        var slug = o.dataset.slug;
        var n = counts[slug];
        var span = o.querySelector('.mm-picker-opt-count');
        if (span && typeof n === 'number') {
          span.textContent = n + ' ' + (n === 1 ? 'song' : 'songs');
        }
      });
    });

    // Focus the first option for keyboard users.
    if (optEls[0]) optEls[0].focus();
  }

  // ------------------------------------------------------------
  // Gating
  // ------------------------------------------------------------

  function pageTagSlugs() {
    var out = [];
    var cls = document.body && document.body.className;
    if (!cls) return out;
    cls.split(/\s+/).forEach(function (c) {
      if (c.indexOf('tag-') === 0) out.push(c.substring(4));
    });
    return out;
  }

  function pageTypeFromBody() {
    var body = document.body;
    if (!body) return 'other';
    if (body.classList.contains('post-template')) return 'post';
    if (body.classList.contains('tag-template')) return 'tag';
    return 'other';
  }

  function openForAnyone(slugs) {
    for (var i = 0; i < slugs.length; i++) {
      if (OPEN_TAGS.indexOf(slugs[i]) !== -1) return true;
    }
    return false;
  }

  function unlockedForPick(slugs, pick) {
    if (!pick) return false;
    return slugs.indexOf(pick) !== -1;
  }

  // Which pickable category is this post in? If more than one, pick
  // the first match in PICKABLE order.
  function categoryOfPost(slugs) {
    for (var i = 0; i < PICKABLE_SLUGS.length; i++) {
      if (slugs.indexOf(PICKABLE_SLUGS[i]) !== -1) return PICKABLE_SLUGS[i];
    }
    return null;
  }

  function makeCta(line) {
    var box = document.createElement('div');
    box.className = CTA_CLASS;
    // Only signed-in free members see this box, and Portal turns its
    // signup page into the account page for them, so open the plans.
    var a = document.createElement('a');
    a.className = 'mm-picker-cta-btn';
    a.href = '#/portal/account/plans';
    a.setAttribute('data-portal', 'account/plans');
    a.textContent = 'Join Bennett\u2019s Songbook';
    if (line) {
      var p = document.createElement('p');
      p.className = 'mm-picker-cta-line';
      p.textContent = line;
      box.appendChild(p);
    }
    box.appendChild(a);
    return box;
  }

  // A locked song shows its first two sentences or lines as plain text,
  // then the CTA (Bennett, Nov 12). The old rule kept everything above the
  // first heading, so a song with no headings, like Dip Pull Swing, showed
  // all of its text, and intros ran as long as 1,300 characters. Players,
  // cards, headings and a "Video by" credit line are skipped.
  var TEASER_UNITS = 2;
  var TEASER_MAX = 320;
  var CREDIT_RE = /^\s*video\s*(by\b|:|credit)/i;
  var SENTENCE_RE = /(?:[.!?…]["”’)]*)\s+(?=["“‘(]?[A-Z0-9])/;

  // Split a paragraph into lines (its <br>s) and each line into sentences.
  function paragraphUnits(p) {
    var copy = p.cloneNode(true);
    var brs = copy.querySelectorAll('br');
    for (var i = 0; i < brs.length; i++) {
      brs[i].parentNode.replaceChild(document.createTextNode('\n'), brs[i]);
    }
    var out = [];
    copy.textContent.split(/\n+/).forEach(function (line) {
      line = line.replace(/\s+/g, ' ').trim();
      if (!line) return;
      var first = true;
      splitSentences(line).forEach(function (s) {
        out.push({ text: s, newLine: first });
        first = false;
      });
    });
    return out;
  }

  // Sentence ends: . ! ? or an ellipsis, then a space and a capital,
  // digit or opening quote. Keeps the punctuation with its sentence.
  function splitSentences(line) {
    var out = [];
    var rest = line;
    var m;
    while ((m = SENTENCE_RE.exec(rest))) {
      var end = m.index + m[0].length;
      out.push(rest.slice(0, end).trim());
      rest = rest.slice(end);
    }
    if (rest.trim()) out.push(rest.trim());
    return out;
  }

  function teaserUnits(content) {
    var units = [];
    var kids = content.children;
    for (var i = 0; i < kids.length && units.length < TEASER_UNITS; i++) {
      var el = kids[i];
      if (el.tagName !== 'P') continue;       // headings, cards, players
      var text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!text || CREDIT_RE.test(text)) continue;
      var pu = paragraphUnits(el);
      for (var j = 0; j < pu.length && units.length < TEASER_UNITS; j++) {
        units.push({ text: pu[j].text, newLine: pu[j].newLine || j === 0 });
      }
    }
    return units;
  }

  function makeTeaser(units) {
    if (!units.length) return null;
    var p = document.createElement('p');
    p.className = 'mm-picker-teaser';
    var used = 0;
    for (var i = 0; i < units.length; i++) {
      var t = units[i].text;
      var cut = used + t.length > TEASER_MAX;
      if (cut) {
        // Too long: end on a whole word with an ellipsis, and stop.
        t = t.slice(0, Math.max(0, TEASER_MAX - used)).replace(/\s+\S*$/, '');
        t = t ? t.replace(/[\s,;:]+$/, '') + '…' : '';
      }
      if (!t) break;
      if (i > 0) {
        p.appendChild(units[i].newLine ? document.createElement('br')
          : document.createTextNode(' '));
      }
      p.appendChild(document.createTextNode(t));
      used += t.length;
      if (cut) break;
    }
    return p.childNodes.length ? p : null;
  }

  function gatePost(slugs, pick) {
    if (openForAnyone(slugs)) return;
    if (pick && unlockedForPick(slugs, pick)) return;

    injectStyle();

    // Locked: the teaser, then the CTA. Everything else goes, players
    // included: their files are public URLs, so removing the player is
    // the only client-side protection a locked song has.
    var content = document.querySelector('.gh-content');
    if (!content) return;
    var teaser = makeTeaser(teaserUnits(content));
    while (content.firstChild) content.removeChild(content.firstChild);
    if (teaser) content.appendChild(teaser);

    var cat = categoryOfPost(slugs);
    var line;
    if (cat && pick) {
      line = 'This song is in ' + nameOf(cat) + '. Your free songbook is '
        + nameOf(pick) + '.';
    } else if (pick) {
      line = 'Your free songbook is ' + nameOf(pick) + '.';
    } else {
      line = '';
    }
    content.appendChild(makeCta(line));
  }

  function gateTagPage(slugs, pick) {
    // Only act on pickable categories the member did not choose.
    var cat = categoryOfPost(slugs);
    if (!cat) return;                       // non-pickable or open tag
    if (openForAnyone(slugs)) return;
    if (pick && cat === pick) return;

    injectStyle();

    // One CTA at the top of the list.
    var list = document.querySelector('.post-feed, .gh-feed, main .post-card')
      ? document.querySelector('.post-feed, .gh-feed')
      : null;
    if (list && !list.querySelector('.' + CTA_CLASS)) {
      var line = pick ? 'Your free songbook is ' + nameOf(pick) + '.' : '';
      list.insertBefore(makeCta(line), list.firstChild);
    }

  }

  function runGating(pick) {
    var slugs = pageTagSlugs();
    var pt = pageTypeFromBody();
    if (pt === 'post') gatePost(slugs, pick);
    else if (pt === 'tag') gateTagPage(slugs, pick);
  }

  // ------------------------------------------------------------
  // "Your free songbook" starburst
  // ------------------------------------------------------------

  function addBurst(host) {
    if (!host || host.getAttribute('data-mm-burst')) return;
    host.setAttribute('data-mm-burst', '1');
    host.classList.add('mm-has-burst');
    var b = document.createElement('span');
    b.className = BURST_CLASS;
    b.setAttribute('role', 'img');
    b.setAttribute('aria-label', 'Your free songbook');
    b.innerHTML = '<svg viewBox="0 0 200 200" aria-hidden="true" ' +
      'focusable="false"><polygon points="' + BURST_POINTS + '"/></svg>' +
      '<span class="mm-free-burst-text" aria-hidden="true">' +
      'Your free songbook</span>';
    host.appendChild(b);
  }

  function markFreeSongbook(pick) {
    if (!pick || PICKABLE_SLUGS.indexOf(pick) === -1) return;
    injectStyle();

    // The picked songbook's card, on the homepage and the Songbooks page.
    var cards = document.querySelectorAll(
      'a.card--' + pick + ', a.mm-card--' + pick);
    for (var i = 0; i < cards.length; i++) addBurst(cards[i]);

    var slugs = pageTagSlugs();
    if (slugs.indexOf(pick) === -1) return;
    var pt = pageTypeFromBody();
    // That songbook's own page: on the papercut plate.
    if (pt === 'tag') addBurst(document.querySelector('.mm-cover .mm-plate'));
    // Each song in it: on the corner of the song's card, and no line.
    if (pt === 'post') addBurst(document.querySelector('.mm-song-main'));
  }

  // ------------------------------------------------------------
  // Entry
  // ------------------------------------------------------------

  function resolvePick(member) {
    if (!member || !member.uuid) return Promise.resolve(null);
    var cached = cachedPick(member.uuid);
    if (cached) return Promise.resolve(cached);
    return remotePick(member.uuid).then(function (d) {
      if (d && d.pick) setCachedPick(member.uuid, d.pick);
      return (d && d.pick) || null;
    }).catch(function () { return null; });
  }

  function start() {
    fetchMember().then(function (member) {
      if (!member || !member.uuid) return;        // logged out
      if (hasFullAccess(member)) return;          // paid or comped
      resolvePick(member).then(function (pick) {
        if (!pick) {
          openModal(function (picked) {
            runGating(picked);
            markFreeSongbook(picked);
          });
        } else {
          runGating(pick);
          markFreeSongbook(pick);
        }
      });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }

  // Export for the test harness.
  window.MM_PICKER = { version: VERSION, PICKABLE: PICKABLE };
})();
