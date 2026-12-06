/*
 * Moving Music: the chorus page (Dec 2026)
 *
 * Bennett chose on Dec 6, 2026: a member joins the chorus once and says "I'm coming"
 * event by event, and the events come from The Worksong Project Google Calendar.
 *
 * This script runs on movingmusic.works/chorus/. The page's HTML card loads it
 * (ghost/chorus.card.html). It asks the mmp-sync worker (worker/chorus.js) for the
 * coming events and draws, in the theme's own boxes:
 *
 *   Next up     the first event that has not ended, under the pink tape
 *   Coming up   every coming event, month by month, with "I'm coming" and a count
 *   Chorus      for a signed-in member, in the side panel: Join the chorus, or the
 *               member's links (the board, the calendar, Leave)
 *   Who's coming  for a chorus leader, the names behind each count
 *
 * A visitor who taps "I'm coming" gets the sign-up window. The tap is kept in this
 * browser for two hours and finished when they come back signed in, with a line that
 * says so. The same goes for a visitor who taps the page's own Sign up link: they join
 * the chorus on their return. Two hours, not longer: the browser cannot tell who
 * tapped, and the next person to sign in on it should not inherit an old tap.
 *
 * Who is asking. The page fetches Ghost's entitlement token (five minutes, read-only,
 * signed by the site for the signed-in member) and sends it to the worker. The
 * identity token from /members/api/session can act as the member, so this script
 * never asks for it.
 *
 * Words from the calendar reach the page as text only (textContent), and a link only
 * as an http or https address.
 *
 * When the worker or the calendar is not answering, the script draws nothing and the
 * page stays as Ghost made it.
 */
(function () {
  'use strict';

  var VERSION = '1.0.0';
  var SYNC_URL = 'https://mmp-sync.bennett-727.workers.dev';
  var INTENT_KEY = 'mm_chorus_intent';
  var INTENT_MS = 2 * 3600 * 1000;
  var STYLE_ID = 'mm-chorus-style';
  var FAILED = 'That did not work. Try again in a minute.';

  var mount = document.getElementById('mm-chorus');
  if (!mount || mount.getAttribute('data-v')) return;
  mount.setAttribute('data-v', VERSION);
  var content = mount.parentNode;

  // data-board="/chorus-board/" on the card turns on the link to the board. A path on
  // this site only.
  var boardUrl = mount.getAttribute('data-board') || '';
  if (!/^\/[a-z0-9\-\/]*$/i.test(boardUrl)) boardUrl = '';

  var S = {
    cal: null,          // { tz, events, subscribe, stale } from the worker
    member: undefined,  // undefined: not known yet. null: a visitor. Else Ghost's member.
    me: null,           // { joined, leader, rsvps: { key: true } }
    meFailed: false,
    roster: null,       // for a leader: { key: [{ name, email }] }
    busy: {},           // an event key, or 'panel', while a request is out
    notes: {},          // an event key, or 'panel': a line to show there when a tap failed
    said: {},           // an event key, or 'panel': a plain line, such as what a kept tap did
    open: {},           // an event key whose "Who's coming" is open
    leaving: false      // the member tapped Leave and is being asked to confirm
  };

  // ---------------------------------------------------------------- small helpers

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function webLink(s) {
    return typeof s === 'string' && /^https?:\/\/[^\s]+$/i.test(s) ? s : '';
  }

  function eventByKey(key) {
    var list = (S.cal && S.cal.events) || [];
    for (var i = 0; i < list.length; i++) if (list[i].key === key) return list[i];
    return null;
  }

  // ---------------------------------------------------------------- dates

  // Times show on the calendar's own clock (Eastern), wherever the reader is.
  var formats = {};
  function format(tz, name, opts) {
    var id = tz + '|' + name;
    if (!formats[id]) {
      try {
        opts.timeZone = tz;
        formats[id] = new Intl.DateTimeFormat('en-US', opts);
      } catch (e) {
        delete opts.timeZone;
        formats[id] = new Intl.DateTimeFormat('en-US', opts);
      }
    }
    return formats[id];
  }

  function partsOf(f, ms) {
    var out = {};
    f.formatToParts(new Date(ms)).forEach(function (p) { out[p.type] = p.value; });
    return out;
  }

  // { day: 'Wed Dec 16', month: 'December', year: '2026', ym: '2026-December' }
  function dayOf(ms, tz) {
    var p = partsOf(format(tz, 'day', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }), ms);
    var m = partsOf(format(tz, 'month', { month: 'long' }), ms);
    return { day: p.weekday + ' ' + p.month + ' ' + p.day, month: m.month, year: p.year, ym: p.year + '-' + m.month };
  }

  // '3pm', '2:35pm'
  function clockOf(ms, tz) {
    var p = partsOf(format(tz, 'clock', { hour: 'numeric', minute: '2-digit', hour12: true }), ms);
    return p.hour + (p.minute === '00' ? '' : ':' + p.minute) + String(p.dayPeriod || '').toLowerCase();
  }

  // ---------------------------------------------------------------- the worker

  function readReply(r) {
    return r.json().catch(function () { return null; }).then(function (d) {
      if (!r.ok || !d || d.ok === false) {
        var err = new Error((d && d.message) || FAILED);
        err.status = r.status;
        throw err;
      }
      return d;
    });
  }

  // Ghost's entitlement token for the signed-in member. Good for five minutes; asked
  // for again after four.
  var token = { value: '', at: 0 };
  function getToken() {
    if (token.value && Date.now() - token.at < 4 * 60000) return Promise.resolve(token.value);
    return fetch('/members/api/entitlements/', { credentials: 'same-origin' }).then(function (r) {
      if (r.status !== 200) throw new Error('Log in first.');
      return r.text();
    }).then(function (t) {
      t = String(t).trim();
      if (t.split('.').length !== 3) throw new Error(FAILED);
      token = { value: t, at: Date.now() };
      return t;
    });
  }

  function send(method, path, body, again) {
    return getToken().then(function (t) {
      var headers = { Authorization: 'Bearer ' + t };
      if (body) headers['Content-Type'] = 'application/json';
      return fetch(SYNC_URL + path, { method: method, headers: headers, body: body ? JSON.stringify(body) : undefined });
    }).then(readReply).catch(function (e) {
      // The token ran out between the page loading and the tap: fetch a new one, once.
      if (e && e.status === 401 && !again) {
        token = { value: '', at: 0 };
        return send(method, path, body, true);
      }
      if (!e || !e.status) throw new Error((e && e.message === 'Log in first.') ? e.message : FAILED);
      throw e;
    });
  }

  // ---------------------------------------------------------------- a visitor's tap, kept

  function readIntent() {
    try {
      var v = JSON.parse(localStorage.getItem(INTENT_KEY) || 'null');
      return v && Date.now() - v.at < INTENT_MS ? v : null;
    } catch (e) {
      return null;
    }
  }

  function saveIntent(v) {
    try {
      // "I'm coming" says more than Sign up: a later Sign up tap does not replace it.
      var had = readIntent();
      if (had && had.event && !v.event) v = had;
      v.at = Date.now();
      localStorage.setItem(INTENT_KEY, JSON.stringify(v));
    } catch (e) { /* private window: they tap again after signing in */ }
  }

  function takeIntent() {
    var v = readIntent();
    try {
      localStorage.removeItem(INTENT_KEY);
    } catch (e) { /* nothing was kept */ }
    return v;
  }

  function openSignup() {
    var link = document.querySelector('[data-portal="signup"]');
    if (link) link.click();
    else location.hash = '#/portal/signup';
  }

  // ---------------------------------------------------------------- loading

  var memberReady = fetch('/members/api/member/', { credentials: 'same-origin' })
    .then(function (r) { return r.status === 200 ? r.json() : null; })
    .catch(function () { return null; })
    .then(function (m) {
      S.member = m && m.uuid ? m : null;
      return S.member;
    });

  function loadEvents(second) {
    return fetch(SYNC_URL + '/chorus/events').then(readReply).then(function (d) {
      var was = S.cal ? JSON.stringify([S.cal.events, S.cal.stale]) : '';
      // A reading is under way at the worker: show this copy now and ask once more.
      var waiting = !!d.refreshing && !second;
      S.cal = { tz: d.tz || 'America/New_York', events: d.events || [], subscribe: d.subscribe || {}, stale: !!d.stale && !waiting };
      if (JSON.stringify([S.cal.events, S.cal.stale]) !== was) draw();
      if (waiting) setTimeout(function () { loadEvents(true); }, 2500);
    }).catch(function (e) {
      if (window.console) console.warn('[chorus]', e && e.message);
    });
  }

  function loadMe() {
    return send('GET', '/chorus/me').then(function (d) {
      var rsvps = {};
      (d.rsvps || []).forEach(function (k) { rsvps[k] = true; });
      S.me = { joined: !!d.joined, leader: !!d.leader, rsvps: rsvps };
      S.meFailed = false;
      if (S.me.leader) loadRoster();
    }).catch(function () {
      S.meFailed = true;
    });
  }

  function loadRoster() {
    return send('GET', '/chorus/roster').then(function (d) {
      S.roster = d.events || {};
      draw();
    }).catch(function () { /* the counts still show */ });
  }

  // ---------------------------------------------------------------- what a tap does

  function going(key) {
    return !!(S.me && S.me.rsvps[key]);
  }

  function setGoing(key, yes) {
    var ev = eventByKey(key);
    if (!ev || S.busy[key]) return Promise.resolve();
    var before = { had: going(key), count: ev.count || 0, joined: !!(S.me && S.me.joined) };
    // The list can be read again while the request is out, so the event is looked up
    // by its key each time.
    var count = function (n) {
      var now = eventByKey(key);
      // The worker leaves the count out when it could not read its tally.
      if (now && typeof n === 'number') now.count = n;
    };
    if (!S.me) S.me = { joined: false, leader: false, rsvps: {} };
    // Show the answer at once; put it back if the worker says no.
    if (yes) S.me.rsvps[key] = true;
    else delete S.me.rsvps[key];
    if (yes !== before.had) count(Math.max(0, before.count + (yes ? 1 : -1)));
    S.busy[key] = true;
    delete S.notes[key];
    delete S.said[key];
    draw();
    return send('POST', '/chorus/rsvp', { event: key, going: yes }).then(function (d) {
      count(d.count);
      if (d.joined) S.me.joined = true;
      S.meFailed = false;
      if (S.me.leader) loadRoster();
    }).catch(function (e) {
      if (before.had) S.me.rsvps[key] = true;
      else delete S.me.rsvps[key];
      count(before.count);
      S.me.joined = before.joined;
      S.notes[key] = (e && e.message) || FAILED;
    }).then(function () {
      delete S.busy[key];
      draw();
    });
  }

  function onGo(key) {
    memberReady.then(function (member) {
      if (!member) {
        saveIntent({ event: key });
        S.notes[key] = 'Sign up free or log in to say you’re coming.';
        draw();
        openSignup();
        return;
      }
      setGoing(key, !going(key));
    });
  }

  function setJoined(yes) {
    if (S.busy.panel) return Promise.resolve();
    S.busy.panel = true;
    S.leaving = false;
    delete S.notes.panel;
    delete S.said.panel;
    draw();
    return send('POST', yes ? '/chorus/join' : '/chorus/leave').then(function () {
      if (!S.me) S.me = { joined: false, leader: false, rsvps: {} };
      S.me.joined = yes;
      S.meFailed = false;
      if (!yes) {
        // Leaving takes the member's RSVPs back, so the counts change too.
        S.me.rsvps = {};
        return loadEvents(true);
      }
    }).catch(function (e) {
      S.notes.panel = (e && e.message) || FAILED;
    }).then(function () {
      delete S.busy.panel;
      draw();
    });
  }

  // A tap a visitor made before signing up, finished now that they are signed in.
  function finishIntent() {
    // Not while the worker is silent: the tap stays kept for the next visit.
    if (!S.me) return;
    var v = takeIntent();
    if (!v) return;
    var ev = v.event && eventByKey(v.event);
    // Never silent: the page says what the kept tap did, and how to undo it.
    if (ev && ev.rsvp && Date.parse(ev.end) > Date.now()) {
      if (going(ev.key)) return;
      setGoing(ev.key, true).then(function () {
        if (!going(ev.key)) return;
        S.said[ev.key] = 'From your tap before you signed in. Tap the button to take it back.';
        draw();
      });
    } else if (!S.me.joined) {
      setJoined(true).then(function () {
        if (!S.me.joined) return;
        S.said.panel = 'From your tap on Sign up before you signed in.';
        draw();
      });
    }
  }

  // ---------------------------------------------------------------- drawing: an event

  function whenOf(e, tz) {
    var when = el('span', 'mm-ev-when');
    when.appendChild(el('b', '', dayOf(Date.parse(e.start), tz).day));
    if (!e.allDay) when.appendChild(document.createTextNode(' ' + clockOf(Date.parse(e.start), tz)));
    return when;
  }

  function titleOf(e) {
    var link = webLink(e.link);
    if (!link) return document.createTextNode(e.title);
    var a = el('a', '', e.title);
    a.href = link;
    a.rel = 'noopener';
    return a;
  }

  // A day-long event that runs past its first day says where it ends.
  function throughOf(e, tz) {
    if (!e.allDay) return '';
    var last = dayOf(Date.parse(e.end) - 1000, tz).day;
    return last === dayOf(Date.parse(e.start), tz).day ? '' : 'Through ' + last + '.';
  }

  // "I'm coming" and the count, or the sign-up link, or nothing.
  function goOf(e, now) {
    var over = Date.parse(e.end) <= now;
    var link = webLink(e.link);
    var box = el('span', 'mm-ch-go');
    if (link && !over) {
      var out = el('a', 'mm-ch-out', 'Sign up');
      out.href = link;
      out.rel = 'noopener';
      box.appendChild(out);
      return box;
    }
    if (!e.rsvp) return null;
    if (e.count) box.appendChild(el('span', 'mm-ch-count', e.count + ' coming'));
    if (!over) {
      var yes = going(e.key);
      var b = el('button', 'mm-ch-btn', yes ? 'You’re coming' : 'I’m coming');
      b.type = 'button';
      b.setAttribute('data-go', e.key);
      // The words carry the state, so the button is not also marked as a toggle. A screen
      // reader hears what a second tap does.
      if (yes) {
        b.setAttribute('data-going', 'true');
        b.setAttribute('aria-label', 'You’re coming. Tap to take it back.');
        b.title = 'Tap to take it back';
      }
      // Marked busy, not disabled: a disabled button would drop the keyboard focus.
      if (S.busy[e.key]) b.setAttribute('aria-disabled', 'true');
      box.appendChild(b);
    }
    return box.firstChild ? box : null;
  }

  function noteOf(key) {
    if (!S.notes[key] && !S.said[key]) return null;
    var p = el('p', S.notes[key] ? 'mm-ch-msg' : 'mm-ch-msg mm-ch-said', S.notes[key] || S.said[key]);
    p.setAttribute('role', 'status');
    return p;
  }

  function whoOf(e) {
    var people = S.me && S.me.leader && S.roster && S.roster[e.key];
    if (!people || !people.length) return null;
    var d = el('details', 'mm-ch-who');
    d.setAttribute('data-who', e.key);
    if (S.open[e.key]) d.open = true;
    d.appendChild(el('summary', '', 'Who’s coming'));
    var ul = el('ul');
    people.forEach(function (p) {
      var li = el('li');
      var name = p.name || p.email || '';
      if (p.email && /^[^\s@<>"']+@[^\s@<>"']+$/.test(p.email)) {
        var a = el('a', '', name);
        a.href = 'mailto:' + encodeURIComponent(p.email).replace(/%40/g, '@');
        li.appendChild(a);
      } else {
        li.textContent = name;
      }
      ul.appendChild(li);
    });
    d.appendChild(ul);
    return d;
  }

  function rowOf(e, tz, now) {
    var li = el('li', 'mm-ev-row mm-ch-row');
    if (Date.parse(e.end) <= now) li.classList.add('mm-past');
    li.appendChild(whenOf(e, tz));
    var what = el('span', 'mm-ev-what');
    what.appendChild(titleOf(e));
    if (e.where) what.appendChild(document.createTextNode(', ' + e.where));
    var note = [e.note, throughOf(e, tz)].filter(Boolean).join(' ');
    if (note) what.appendChild(el('span', 'mm-ch-note', note));
    li.appendChild(what);
    var go = goOf(e, now);
    if (go) li.appendChild(go);
    var who = whoOf(e);
    if (who) li.appendChild(who);
    var msg = noteOf(e.key);
    if (msg) li.appendChild(msg);
    return li;
  }

  // ---------------------------------------------------------------- drawing: the boxes

  function nextUp(e, tz, now) {
    var box = el('div', 'mm-island mm-nextup mm-ch-nextup');
    box.appendChild(el('span', 'mm-tape', 'Next up'));
    var slot = el('div', 'mm-nextup-slot');
    slot.appendChild(whenOf(e, tz));
    var ttl = el('span', 'mm-nextup-ttl');
    ttl.appendChild(titleOf(e));
    slot.appendChild(ttl);
    if (e.where) slot.appendChild(el('span', 'mm-nextup-where', e.where));
    var go = goOf(e, now);
    if (go) slot.appendChild(go);
    box.appendChild(slot);
    return box;
  }

  function comingUp(cal, now) {
    var card = el('div', 'mm-island mm-season mm-ch-coming');
    var h = el('h2', '', 'Coming up');
    h.id = 'coming-up';
    card.appendChild(h);
    if (!cal.events.length) {
      card.appendChild(el('p', 'mm-ch-how', 'Nothing on the calendar right now.'));
      return card;
    }
    if (cal.events.some(function (e) { return e.rsvp && Date.parse(e.end) > now; })) {
      card.appendChild(el('p', 'mm-ch-how', 'Tap I’m coming on an event. Bennett sees your name. Everyone else sees a count.'));
    }
    var ul = el('ul', 'mm-ev');
    var thisYear = dayOf(now, cal.tz).year;
    var last = '';
    cal.events.forEach(function (e) {
      var d = dayOf(Date.parse(e.start), cal.tz);
      if (d.ym !== last) {
        ul.appendChild(el('li', 'mm-ev-month', d.month + (d.year === thisYear ? '' : ' ' + d.year)));
        last = d.ym;
      }
      ul.appendChild(rowOf(e, cal.tz, now));
    });
    card.appendChild(ul);
    if (cal.stale) card.appendChild(el('p', 'mm-ch-stale', 'The calendar may be out of date.'));
    return card;
  }

  function linkButton(text, act) {
    var b = el('button', 'mm-ch-link', text);
    b.type = 'button';
    b.setAttribute('data-act', act);
    return b;
  }

  function panelBlock() {
    var box = el('div', 'mm-ch-panel');
    box.id = 'mm-chorus-panel';
    box.appendChild(el('p', 'mm-label', 'Chorus'));
    var busy = !!S.busy.panel;

    if (!S.me) {
      // Still loading, or the worker did not answer.
      if (S.meFailed) box.appendChild(el('p', '', 'The chorus list is not answering. Reload the page to try again.'));
      return S.meFailed ? box : null;
    }

    if (!S.me.joined) {
      box.appendChild(el('p', '', 'Join to get word of new events by email.'));
      var p = el('p');
      var join = el('button', 'mm-btn mm-btn--red', 'Join the chorus');
      join.type = 'button';
      join.setAttribute('data-act', 'join');
      if (busy) join.setAttribute('aria-disabled', 'true');
      p.appendChild(join);
      box.appendChild(p);
    } else {
      box.appendChild(el('p', '', 'You’re in the chorus.'));
      var news = S.member && S.member.newsletters;
      if (Array.isArray(news) && !news.length) {
        var off = el('p', 'mm-ch-off', 'Email from this site is off for you, so word of new events will not reach you. ');
        var acct = el('a', '', 'Turn it on in your account.');
        acct.href = '#/portal/account/newsletters';
        off.appendChild(acct);
        box.appendChild(off);
      }
      if (boardUrl) {
        var bp = el('p');
        var board = el('a', '', 'Chorus board');
        board.href = boardUrl;
        bp.appendChild(board);
        box.appendChild(bp);
      }
      var sub = (S.cal && S.cal.subscribe) || {};
      var g = webLink(sub.google);
      var ical = typeof sub.ical === 'string' && /^webcal:\/\/calendar\.google\.com\/[^\s]+$/i.test(sub.ical) ? sub.ical : '';
      if (g || ical) {
        var cp = el('p', '', 'Add the events to your calendar: ');
        if (g) {
          var ga = el('a', '', 'Google');
          ga.href = g;
          ga.target = '_blank';
          ga.rel = 'noopener';
          cp.appendChild(ga);
        }
        if (g && ical) cp.appendChild(document.createTextNode(', '));
        if (ical) {
          var ia = el('a', '', 'Apple or Outlook');
          ia.href = ical;
          cp.appendChild(ia);
        }
        cp.appendChild(document.createTextNode('.'));
        box.appendChild(cp);
      }
      var lp = el('p', 'mm-ch-leave');
      if (S.leaving) {
        lp.appendChild(document.createTextNode('Leave the chorus and take back your RSVPs? '));
        lp.appendChild(linkButton('Yes, leave', 'leave'));
        lp.appendChild(document.createTextNode(' '));
        lp.appendChild(linkButton('No, stay', 'stay'));
      } else {
        var leave = linkButton('Leave the chorus', 'ask-leave');
        if (busy) leave.setAttribute('aria-disabled', 'true');
        lp.appendChild(leave);
      }
      box.appendChild(lp);
    }

    var msg = noteOf('panel');
    if (msg) box.appendChild(msg);
    return box;
  }

  // ---------------------------------------------------------------- drawing: the page

  var scrolled = false;
  // The width at which the theme stacks the side column under the page (inner.css).
  var narrow = window.matchMedia('(max-width:700px)');

  function clear(sel) {
    Array.prototype.forEach.call(document.querySelectorAll(sel), function (n) { n.parentNode.removeChild(n); });
  }

  function draw() {
    // Keep the reader's place: the button they tapped is drawn again and gets focus back.
    var at = document.activeElement;
    var mine = at && at.closest && at.closest('.mm-ch-nextup, .mm-ch-coming, #mm-chorus-panel');
    var mark = mine && (
      (at.getAttribute('data-go') && '[data-go="' + at.getAttribute('data-go') + '"]') ||
      (at.getAttribute('data-act') && '[data-act="' + at.getAttribute('data-act') + '"]') ||
      (at.tagName === 'SUMMARY' && at.parentNode.getAttribute('data-who') && '[data-who="' + at.parentNode.getAttribute('data-who') + '"] > summary'));
    // A link has no name of its own: find it again by where it goes and what it says.
    var link = mine && !mark && at.tagName === 'A' ? { href: at.getAttribute('href'), text: at.textContent } : null;
    var inNext = !!(at && at.closest && at.closest('.mm-ch-nextup'));
    var inPanel = !!(at && at.closest && at.closest('#mm-chorus-panel'));

    var now = Date.now();
    var cal = S.cal;
    clear('.mm-ch-nextup, .mm-ch-coming');
    if (cal) {
      var first = null;
      cal.events.forEach(function (e) { if (!first && Date.parse(e.end) > now) first = e; });
      // The theme makes its own Next up from the hand-typed list. The calendar's wins.
      var typed = content.querySelectorAll('.mm-nextup');
      Array.prototype.forEach.call(typed, function (n) { n.hidden = !!first; });
      // With nothing on the calendar, say so only when the typed list has nothing coming.
      var typedComing = content.querySelector('li.mm-ev-row:not(.mm-past)');
      var after = mount;
      if (first) {
        after = content.insertBefore(nextUp(first, cal.tz, now), after.nextSibling);
      }
      if (cal.events.length || !typedComing) {
        content.insertBefore(comingUp(cal, now), after.nextSibling);
      }
    }

    // The member's panel. On a wide window it sits in the theme's side column. On a
    // phone that column drops below the whole page, so the panel goes under the list.
    clear('#mm-chorus-panel');
    var panel = document.querySelector('.mm-chorus-panel');
    var block = S.member ? panelBlock() : null;
    var coming = content.querySelector('.mm-ch-coming');
    if (block && panel && !narrow.matches) {
      panel.insertBefore(block, panel.firstChild);
    } else if (block) {
      block.className += ' mm-panel mm-ch-panel--inline';
      var under = coming || content.querySelector('.mm-ch-nextup') || mount;
      content.insertBefore(block, under.nextSibling);
    }
    // The theme hides the side column while it is empty.
    if (panel && panel.parentNode) panel.parentNode.hidden = !panel.children.length;

    var scope = document.querySelector(inNext ? '.mm-ch-nextup' : inPanel ? '#mm-chorus-panel' : '.mm-ch-coming');
    if (mark) {
      var again = (scope && scope.querySelector(mark)) || document.querySelector(mark) ||
        document.querySelector('#mm-chorus-panel [data-act="stay"], #mm-chorus-panel [data-act="ask-leave"]');
      if (again && again.focus) again.focus();
    } else if (link && scope) {
      Array.prototype.some.call(scope.querySelectorAll('a'), function (a) {
        if (a.getAttribute('href') !== link.href || a.textContent !== link.text) return false;
        a.focus();
        return true;
      });
    }

    // A link to /chorus/#coming-up lands on the list, which is drawn after the page loads.
    if (!scrolled && cal && location.hash === '#coming-up') {
      var target = document.getElementById('coming-up');
      if (target) {
        scrolled = true;
        target.scrollIntoView();
      }
    }
  }

  // ---------------------------------------------------------------- taps

  document.addEventListener('click', function (ev) {
    var t = ev.target;
    if (!t || !t.closest) return;
    var go = t.closest('[data-go]');
    if (go && go.closest('.mm-ch-nextup, .mm-ch-coming')) {
      ev.preventDefault();
      onGo(go.getAttribute('data-go'));
      return;
    }
    var act = t.closest('#mm-chorus-panel [data-act]');
    if (act) {
      ev.preventDefault();
      var what = act.getAttribute('data-act');
      if (S.busy.panel) return;
      if (what === 'join') setJoined(true);
      else if (what === 'leave') setJoined(false);
      else if (what === 'ask-leave' || what === 'stay') {
        S.leaving = what === 'ask-leave';
        draw();
      }
      return;
    }
    // The page's own Sign up link, in the badge under the intro: a visitor who uses it
    // joins the chorus when they come back signed in.
    var signup = t.closest('a[href*="#/portal/signup"]');
    if (signup && content.contains(signup) && S.member === null) saveIntent({ join: true });
  });

  if (narrow.addEventListener) narrow.addEventListener('change', function () { draw(); });

  document.addEventListener('toggle', function (ev) {
    var d = ev.target;
    var key = d && d.getAttribute && d.getAttribute('data-who');
    if (key) S.open[key] = !!d.open;
  }, true);

  // ---------------------------------------------------------------- looks

  function addStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var P = 'body.mm-inner.mm-chorus';
    var css = [
      // The Chorus page keeps to four text sizes (Bennett, Nov 11, 2026; the block is in the
      // site's code injection). Everything here is one of two of them: text, 18.4px serif,
      // and small, 14.4px sans. The buttons in the panel stay 16px, as the theme's are.
      // A row is when, what, and the button. The button sits under the words unless the
      // list is wide enough to give it a column of its own, at the right. The list's own
      // width decides, not the window's: beside the side panel the list is narrow.
      P + ' .mm-ch-coming{container-type:inline-size;container-name:mm-ch-list}',
      P + ' .mm-ch-go{display:inline-flex;align-items:center;gap:10px;white-space:nowrap}',
      P + ' .mm-ch-row .mm-ch-go{grid-column:2;justify-self:start;margin:6px 0 2px}',
      '@container mm-ch-list (min-width:620px){',
      P + ' .mm-season>ul.mm-ev>li.mm-ev-row.mm-ch-row{grid-template-columns:137.6px minmax(0,1fr) auto}',
      P + ' .mm-ch-row .mm-ch-go{grid-column:auto;justify-self:end;margin:0}',
      '}',
      P + ' .mm-nextup .mm-ch-go{align-self:flex-start;margin-top:10px}',
      P + ' .mm-ch-btn{appearance:none;-webkit-appearance:none;margin:0;padding:7px 12px;border:1px solid var(--mm-ink);border-radius:2px;background:transparent;color:var(--mm-ink);font-family:var(--mm-sans);font-size:14.4px;font-weight:600;line-height:1.1;cursor:pointer}',
      P + ' .mm-ch-btn:hover{background:var(--mm-ink);border-color:var(--mm-ink);color:var(--mm-paper)}',
      P + ' .mm-ch-btn[data-going]{background:#6A744C;border-color:#6A744C;color:var(--mm-card)}',
      P + ' .mm-ch-btn[data-going]::before{content:"\\2713\\00a0"}',
      P + ' .mm-ch-btn[aria-disabled="true"]{opacity:.6;cursor:default}',
      P + ' .mm-ch-count{font-family:var(--mm-sans);font-size:14.4px;color:var(--mm-ink-2);font-variant-numeric:tabular-nums}',
      P + ' .mm-pagewrap .gh-content.mm-prose a.mm-ch-out{font-family:var(--mm-sans);font-size:14.4px;font-weight:600;color:var(--mm-red);text-decoration:underline;text-underline-offset:2px;text-decoration-thickness:1px}',
      P + ' .mm-ch-note{display:block;margin-top:2px;font-family:var(--mm-sans);font-size:14.4px;line-height:1.4;color:var(--mm-ink-2)}',
      P + ' .mm-ch-msg{grid-column:1/-1;margin:4px 0 0;font-family:var(--mm-sans);font-size:14.4px;line-height:1.4;color:var(--mm-red)}',
      P + ' .mm-ch-msg.mm-ch-said{color:var(--mm-ink-2)}',
      P + ' .mm-season>p.mm-ch-how{margin:0 0 16px;max-width:none;font-family:var(--mm-serif);font-size:18.4px;line-height:1.45;color:var(--mm-ink-2)}',
      P + ' .mm-season>p.mm-ch-stale{margin:14px 0 0;max-width:none;font-family:var(--mm-sans);font-size:14.4px;line-height:1.45;color:var(--mm-ink-2)}',
      P + ' .mm-ch-who{grid-column:1/-1;margin-top:4px;font-family:var(--mm-sans);font-size:14.4px;line-height:1.5;color:var(--mm-ink-2)}',
      P + ' .mm-ch-who summary{cursor:pointer;width:fit-content}',
      P + ' .mm-ch-who ul{list-style:none;margin:4px 0 2px;padding:0;columns:2 180px}',
      P + ' .mm-ch-who li{margin:0;padding:1px 0;break-inside:avoid}',
      P + ' .mm-pagewrap .gh-content.mm-prose .mm-ch-who a{color:var(--mm-ink);text-decoration:underline;text-underline-offset:2px;text-decoration-thickness:1px}',
      P + ' .mm-ch-panel p:not(.mm-label){margin:0 0 12.8px;max-width:none;font-family:var(--mm-serif);font-size:18.4px;line-height:1.45;color:var(--mm-ink-2);text-wrap:pretty}',
      P + ' .mm-ch-panel p:last-child{margin-bottom:0}',
      P + ' .mm-ch-panel a{color:var(--mm-red);text-decoration:underline;text-underline-offset:2px;text-decoration-thickness:1px}',
      P + ' .mm-ch-panel .mm-btn{font-family:var(--mm-sans)}',
      P + ' .mm-ch-panel .mm-btn[aria-disabled="true"]{opacity:.6;cursor:default}',
      P + ' .mm-ch-link{appearance:none;-webkit-appearance:none;margin:0;padding:0;border:0;background:none;font:inherit;color:var(--mm-red);text-decoration:underline;text-underline-offset:2px;text-decoration-thickness:1px;cursor:pointer}',
      P + ' .mm-ch-link[aria-disabled="true"]{opacity:.6;cursor:default}',
      P + ' .mm-ch-panel p.mm-ch-leave{margin-top:18px;font-family:var(--mm-sans);font-size:14.4px}',
      P + ' .mm-ch-panel p.mm-ch-off{font-family:var(--mm-sans);font-size:14.4px}',
      P + ' .mm-ch-panel p.mm-ch-msg{font-family:var(--mm-sans);font-size:14.4px;color:var(--mm-red)}',
      P + ' .mm-ch-panel p.mm-ch-msg.mm-ch-said{color:var(--mm-ink-2)}',
      P + ' .mm-chorus-panel .mm-ch-panel+*{margin-top:18px}',
      P + ' .mm-chorus-main .gh-content.mm-prose>.mm-ch-panel--inline{margin-top:24px}',
      // On a phone the theme stacks a row into one column.
      '@media (max-width:480px){',
      P + ' .mm-ch-row .mm-ch-go{grid-column:1}',
      '}'
    ].join('\n');
    var st = el('style');
    st.id = STYLE_ID;
    st.textContent = css;
    document.head.appendChild(st);
  }

  // ---------------------------------------------------------------- start

  addStyle();
  var eventsReady = loadEvents(false);
  memberReady.then(function (member) {
    if (!member) return;
    return loadMe().then(function () {
      draw();
      return eventsReady;
    }).then(finishIntent);
  });
})();
