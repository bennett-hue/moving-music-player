// Bennett's check of his picks (Nov 27, 2026). Every pick in tv/finds.json has
// fields Claude guessed (its check list). This page shows one pick at a time with
// its video playing in place, and Bennett marks it Correct, Fix, or Hide.
//
//   GET  /check.html        The review page. It asks for the inbox key once.
//   GET  /checks            Every verdict so far, { checks: { <find id>: record } }.
//                           Public: a verdict holds only what goes on the public
//                           card anyway, and the filing reads it without the key.
//   POST /checks/<find id>  One verdict. Needs the inbox key.
//                           { verdict: "ok" | "fix" | "hide" | "clear",
//                             fix: { label, place, tradition, uses, shows },  (fix: changed fields only)
//                             why: "...",                                     (hide: required; fix: optional)
//                             seen: { the fields as the page showed them } }
//                           "clear" deletes the verdict (undo).
//
//   POST /qfix              Instant fixes: when Bennett fixes a label, the page offers
//                           the same word change for other picks still in his queue.
//                           { source: <find id>, items: [{ id, before, label }] }.
//                           Needs the inbox key. Stored as qfix:<id>; GET /checks
//                           returns them as qfixes. The page shows them at once.
//
// scripts/tv_intake.py checks applies the instant fixes, then the verdicts.

import { safeEqual } from './tv.js';

const PREFIX = 'check:';
const QPREFIX = 'qfix:';
const FIND_ID = /^(?:yt|ig|fb|tt|file)-[\w-]{4,40}$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const USES = ['hauling', 'rowing', 'pounding', 'carrying', 'walking', 'solo-pacing', 'signaling', 'animal-directed', 'communal-work-party', 'devotional'];
const SHOWS = ['at-work', 'shared', 'concert', ''];

function json(status, obj) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' },
  });
}

function authorized(request, env) {
  const m = (request.headers.get('authorization') || '').match(/^Bearer\s+(.+)$/i);
  return !!(env.TV_INBOX_KEY && m && safeEqual(m[1].trim(), env.TV_INBOX_KEY));
}

// One line of text: no control characters, no em dash or double hyphen, trimmed, capped.
function line(s, max) {
  s = String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  s = s.replace(/\s*(?:\u2014|-{2,})\s*/g, ', ');
  return s.slice(0, max);
}

function fields(o) {
  o = o && typeof o === 'object' ? o : {};
  const out = {};
  if ('label' in o) out.label = line(o.label, 240);
  if ('place' in o) out.place = line(o.place, 140);
  if ('tradition' in o) {
    const t = line(o.tradition, 80);
    if (t && !SLUG.test(t)) return null;
    out.tradition = t;
  }
  if ('uses' in o) {
    if (!Array.isArray(o.uses) || o.uses.some((u) => !USES.includes(u))) return null;
    out.uses = Array.from(new Set(o.uses));
  }
  if ('shows' in o) {
    if (!SHOWS.includes(o.shows)) return null;
    out.shows = o.shows;
  }
  return out;
}

async function readAll(env, prefix) {
  const out = {};
  let cursor;
  do {
    const page = await env.MMP_KV.list({ prefix, cursor, limit: 1000 });
    const vals = await Promise.all(page.keys.map((k) => env.MMP_KV.get(k.name)));
    page.keys.forEach((k, i) => {
      try { if (vals[i]) out[k.name.slice(prefix.length)] = JSON.parse(vals[i]); } catch (e) {}
    });
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);
  return out;
}

export async function checksGet(env) {
  const [checks, qfixes] = await Promise.all([readAll(env, PREFIX), readAll(env, QPREFIX)]);
  return json(200, { ok: true, checks, qfixes });
}

export async function qfixPost(request, env) {
  if (!env.TV_INBOX_KEY) return json(503, { ok: false, message: 'The inbox key is not set up yet.' });
  if (!authorized(request, env)) return json(401, { ok: false, message: 'Wrong key.' });
  let body;
  try { body = await request.json(); } catch (e) { return json(400, { ok: false, message: 'Could not read that.' }); }
  const source = String((body && body.source) || '');
  const items = Array.isArray(body && body.items) ? body.items.slice(0, 300) : [];
  if (!FIND_ID.test(source) || !items.length) return json(400, { ok: false, message: 'Nothing to change.' });
  const at = new Date().toISOString();
  let n = 0;
  for (const it of items) {
    const id = String((it && it.id) || '');
    const label = line(it && it.label, 240), before = line(it && it.before, 240);
    if (!FIND_ID.test(id) || !label || !before) continue;
    await env.MMP_KV.put(QPREFIX + id, JSON.stringify({ label, before, source, at }));
    n++;
  }
  return json(200, { ok: true, message: n + ' changed.', n });
}

export async function checkPost(request, env, id) {
  if (!env.TV_INBOX_KEY) return json(503, { ok: false, message: 'The inbox key is not set up yet.' });
  if (!authorized(request, env)) return json(401, { ok: false, message: 'Wrong key.' });
  if (!FIND_ID.test(id)) return json(400, { ok: false, message: 'No such pick.' });
  let body;
  try { body = await request.json(); } catch (e) { return json(400, { ok: false, message: 'Could not read that.' }); }
  const verdict = body && body.verdict;
  if (verdict === 'clear') {
    await env.MMP_KV.delete(PREFIX + id);
    return json(200, { ok: true, message: 'Cleared.' });
  }
  if (!['ok', 'fix', 'hide'].includes(verdict)) return json(400, { ok: false, message: 'Unknown verdict.' });
  const seen = fields(body.seen);
  if (!seen) return json(400, { ok: false, message: 'Could not read the fields shown.' });
  const rec = { verdict, seen, at: new Date().toISOString() };
  if (verdict === 'fix') {
    const fix = fields(body.fix);
    if (!fix) return json(400, { ok: false, message: 'A fixed field is not valid.' });
    if ('label' in fix && !fix.label) return json(400, { ok: false, message: 'A label cannot be empty.' });
    if (!Object.keys(fix).length) return json(400, { ok: false, message: 'Nothing changed. Mark it Correct instead.' });
    rec.fix = fix;
    const why = line(body.why, 300);
    if (why) rec.why = why;  // optional: why the guess was wrong, so Claude can learn from it
  }
  if (verdict === 'hide') {
    rec.why = line(body.why, 200);
    if (!rec.why) return json(400, { ok: false, message: 'Say why it comes off.' });
  }
  await env.MMP_KV.put(PREFIX + id, JSON.stringify(rec));
  return json(200, { ok: true, message: 'Saved.' });
}

export function checkPage() {
  return new Response(CHECK_HTML, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex',
      'Referrer-Policy': 'no-referrer',
    },
  });
}

// String.raw keeps the page's backslashes as written. The page has no backticks and no ${.
export const CHECK_HTML = String.raw`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Check your picks</title>
<style>
  :root { --ink: #231f1b; --brick: #8a2f22; --teal: #2a8c82; --paper: #f3ede1; --line: #d9ccb6; --muted: #6b6157; --guess: #fff1c9; }
  * { box-sizing: border-box; min-width: 0; }
  body { margin: 0; background: var(--paper); color: var(--ink); font: 16px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; }
  main { max-width: 1100px; margin: 0 auto; padding: 14px 16px 60px; }
  header { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 16px; }
  h1 { font: 600 24px/1.2 Georgia, serif; margin: 0; }
  .muted { color: var(--muted); font-size: 14px; }
  .bar { height: 6px; background: #e6dccb; border-radius: 3px; margin: 10px 0 14px; overflow: hidden; }
  .bar i { display: block; height: 100%; background: var(--teal); width: 0; }
  .card { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.1fr); gap: 18px; background: #fff; border: 1px solid var(--line); border-radius: 8px; padding: 14px; }
  @media (max-width: 760px) { .card { grid-template-columns: minmax(0, 1fr); } }
  .vid { background: #111; border-radius: 6px; display: flex; justify-content: center; align-items: center; min-height: 260px; }
  .vid iframe { border: 0; width: 100%; height: min(72vh, 640px); display: block; border-radius: 6px; background: #000; }
  .vid.h iframe { height: auto; aspect-ratio: 16 / 9; }
  .links { font-size: 13px; margin-top: 6px; display: flex; gap: 12px; flex-wrap: wrap; }
  .links a { color: var(--brick); }
  .row { padding: 7px 0; border-bottom: 1px solid #efe7d8; }
  .row:last-child { border-bottom: 0; }
  .k { font-size: 12px; font-weight: 700; color: var(--muted); display: flex; gap: 8px; align-items: center; }
  .g { font-weight: 600; font-size: 11px; background: var(--guess); color: #7a5a00; padding: 1px 6px; border-radius: 9px; }
  .v { margin-top: 2px; overflow-wrap: anywhere; }
  .line { font: italic 14px/1.4 Georgia, serif; color: #4a423a; margin-top: 4px; }
  .label .v { font: 600 18px/1.3 Georgia, serif; }
  input[type=text], input[type=password], select { font: inherit; font-size: 16px; width: 100%; padding: 8px; border: 1px solid var(--line); border-radius: 5px; background: #fff; color: var(--ink); }
  .uses { display: flex; flex-wrap: wrap; gap: 4px 12px; font-size: 14px; }
  .uses label { display: inline-flex; gap: 4px; align-items: center; }
  .acts { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 12px; }
  button { font: 700 13px/1 system-ui, sans-serif; padding: 12px 14px; min-height: 44px; border-radius: 6px; border: 1px solid var(--ink); background: transparent; color: var(--ink); cursor: pointer; }
  button.ok { background: var(--teal); border-color: var(--teal); color: #fff; }
  button.primary { background: var(--ink); color: var(--paper); }
  button:disabled { opacity: .5; cursor: default; }
  button:focus-visible, input:focus-visible, select:focus-visible { outline: 3px solid var(--teal); outline-offset: 2px; }
  kbd { font: 11px/1 ui-monospace, monospace; border: 1px solid currentColor; border-radius: 3px; padding: 1px 4px; margin-left: 6px; opacity: .7; }
  .msg { margin-top: 10px; font-size: 14px; color: var(--brick); min-height: 1.2em; }
  .done { margin-top: 10px; font-size: 14px; color: var(--teal); }
  .nav { display: flex; gap: 8px; align-items: center; margin: 12px 0 0; flex-wrap: wrap; }
  form.key { background: #fff; border: 1px solid var(--line); border-radius: 8px; padding: 14px; max-width: 520px; }
  form.key input { margin: 6px 0 10px; }
  .help { font-size: 13px; color: var(--muted); margin-top: 14px; }
</style>
</head>
<body>
<main>
  <header>
    <h1>Check your picks</h1>
    <span class="muted" id="count">Loading.</span>
  </header>
  <div class="bar"><i id="bar"></i></div>
  <form class="key" id="unlock" hidden>
    <label class="k" for="key">Inbox key, the one in your Send button shortcut</label>
    <input id="key" type="password" autocomplete="current-password" required>
    <button class="primary" type="submit">Open</button>
  </form>
  <div id="view"></div>
  <p class="help">Fields marked <span class="g">guessed</span> are Claude's guesses. Correct confirms everything on the card. Fix lets you change any field and, if you like, say why it was wrong, so Claude learns from it. Hide takes the video off the Atlas and the Scroll. Keys: <kbd>Y</kbd> correct, <kbd>F</kbd> fix, <kbd>H</kbd> hide, <kbd>J</kbd> next, <kbd>K</kbd> back. Claude applies your verdicts to the site when you ask.</p>
</main>
<script>
{
  const API = location.origin;
  const RAW = 'https://raw.githubusercontent.com/bennett-hue/moving-music-player/main/';
  const KEY_NAME = 'mmp-inbox-key';
  const USES = ['hauling', 'rowing', 'pounding', 'carrying', 'walking', 'solo-pacing', 'signaling', 'animal-directed', 'communal-work-party', 'devotional'];
  const SHOWS = { 'at-work': 'Working and singing', 'shared': 'Worksongs shared out of context', 'concert': 'Worksongs shared in concert settings', '': 'Not set' };
  const PLAT = { instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', youtube: 'YouTube', file: 'Video' };
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let key = '';
  try { key = localStorage.getItem(KEY_NAME) || ''; } catch (e) {}
  let picks = [], trad = {}, tradList = [], verdicts = {}, qfixes = {}, i = 0, mode = 'view', busy = false, offer = null;

  const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  function parseAtlas(html) {
    html.split('\n').forEach((ln) => {
      if (ln.slice(0, 4) !== '{n:"') return;
      const n = ln.match(/^\{n:"((?:[^"\\]|\\.)*)"/), s = ln.match(/,s:"((?:[^"\\]|\\.)*)"/);
      if (!n) return;
      let name, line = '';
      try { name = JSON.parse('"' + n[1] + '"'); line = s ? JSON.parse('"' + s[1] + '"') : ''; } catch (e) { return; }
      trad[slugify(name)] = { name, line };
    });
    tradList = Object.keys(trad).sort((a, b) => trad[a].name.localeCompare(trad[b].name));
  }
  function embed(f) {
    const u = f.url;
    let m;
    if (f.platform === 'youtube' && (m = u.match(/(?:v=|youtu\.be\/|shorts\/)([\w-]{11})/))) return 'https://www.youtube-nocookie.com/embed/' + m[1];
    if (f.platform === 'facebook') return 'https://www.facebook.com/plugins/video.php?show_text=false&href=' + encodeURIComponent(u);
    if (f.platform === 'instagram' && (m = u.match(/instagram\.com\/(reel|p|tv)\/([\w-]+)/))) return 'https://www.instagram.com/' + (m[1] === 'tv' ? 'p' : m[1]) + '/' + m[2] + '/embed/';
    if (f.platform === 'tiktok' && (m = u.match(/video\/(\d+)/))) return 'https://www.tiktok.com/embed/v2/' + m[1];
    return '';
  }
  // Instant fixes: the phrase that changed between two labels, word by word.
  function delta(a, b) {
    const A = a.split(' '), B = b.split(' ');
    let p = 0; while (p < A.length && p < B.length && A[p] === B[p]) p++;
    let q = 0; while (q < A.length - p && q < B.length - p && A[A.length - 1 - q] === B[B.length - 1 - q]) q++;
    const from = A.slice(p, A.length - q).join(' '), to = B.slice(p, B.length - q).join(' ');
    const words = from.toLowerCase().replace(/[^a-z0-9' ]/g, ' ').split(' ').filter((w) => w.length > 1 && !['a', 'an', 'the', 'and', 'of', 'in', 'on', 'at', 'to', 'its', 'their'].includes(w));
    return from && words.length ? { from, to } : null;
  }
  const reEsc = (s) => s.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
  function applyDelta(label, d) {
    const re = new RegExp('(^|[^A-Za-z0-9])(' + reEsc(d.from) + ')(?![A-Za-z0-9])', 'i');
    const m = label.match(re);
    if (!m) return null;
    const start = m.index + m[1].length;
    let to = d.to;
    if (to) to = start === 0 ? to.charAt(0).toUpperCase() + to.slice(1) : (m[2].charAt(0) === m[2].charAt(0).toLowerCase() ? to.charAt(0).toLowerCase() + to.slice(1) : to);
    let out = label.slice(0, start) + to + label.slice(start + m[2].length);
    out = out.replace(/\s+/g, ' ').replace(/\s+([,)])/g, '$1').replace(/\(\s+/g, '(').replace(/^[\s,]+|[\s,]+$/g, '');
    if (start === 0 && !to) out = out.charAt(0).toUpperCase() + out.slice(1);
    return out !== label ? out : null;
  }
  function buildOffer(f, oldLabel, newLabel) {
    const d = delta(oldLabel, newLabel);
    if (!d) return null;
    const items = picks.filter((p) => p.id !== f.id && !verdicts[p.id]).map((p) => ({ id: p.id, before: p.label, label: applyDelta(p.label, d) })).filter((x) => x.label);
    return items.length ? { d, items, source: f.id } : null;
  }
  const seenOf = (f) => ({ label: f.label || '', place: f.place || '', tradition: f.tradition || '', uses: f.uses || [], shows: f.shows || '' });
  const todo = () => picks.filter((f) => !verdicts[f.id]);

  function progress() {
    const n = picks.filter((f) => verdicts[f.id]).length;
    $('count').textContent = n + ' of ' + picks.length + ' checked';
    $('bar').style.width = (picks.length ? 100 * n / picks.length : 0) + '%';
  }
  function row(k, guessed, body, cls) {
    return '<div class="row ' + (cls || '') + '"><div class="k">' + k + (guessed ? '<span class="g">guessed</span>' : '') + '</div>' + body + '</div>';
  }
  function render(msg) {
    progress();
    const f = picks[i];
    if (!f) { $('view').innerHTML = '<p>Nothing left to check. Tell Claude to apply your checks.</p>'; return; }
    const ck = new Set(f.check || []), v = verdicts[f.id], t = trad[f.tradition];
    const src = embed(f), edit = mode === 'fix', hide = mode === 'hide';
    let fieldsHtml;
    if (edit) {
      fieldsHtml =
        row('Label', ck.has('label'), '<input type="text" id="f-label" value="' + esc(f.label) + '">', 'label') +
        row('Place', ck.has('place') || ck.has('la'), '<input type="text" id="f-place" value="' + esc(f.place) + '"><div class="muted">If you change the place, Claude finds its new map spot.</div>') +
        row('Atlas tradition', ck.has('tradition'), '<select id="f-tradition"><option value="">None, a pick of its own</option>' + tradList.map((s) => '<option value="' + esc(s) + '"' + (s === f.tradition ? ' selected' : '') + '>' + esc(trad[s].name) + '</option>').join('') + '</select><div class="line" id="f-line"></div>') +
        row('Use', ck.has('uses'), '<div class="uses">' + USES.map((u) => '<label><input type="checkbox" value="' + u + '"' + ((f.uses || []).includes(u) ? ' checked' : '') + '>' + u + '</label>').join('') + '</div>') +
        row('Video shows', ck.has('shows'), '<select id="f-shows">' + Object.keys(SHOWS).map((s) => '<option value="' + s + '"' + (s === (f.shows || '') ? ' selected' : '') + '>' + SHOWS[s] + '</option>').join('') + '</select>');
    } else {
      const place = f.place ? esc(f.place) + (f.la != null ? ' <a class="muted" target="_blank" rel="noopener" href="https://www.openstreetmap.org/?mlat=' + f.la + '&mlon=' + f.lo + '#map=7/' + f.la + '/' + f.lo + '">map spot</a>' : ' <span class="muted">(no map spot)</span>') : '<span class="muted">No place</span>';
      fieldsHtml =
        row('Label', ck.has('label'), '<div class="v">' + esc(f.label) + '</div>', 'label') +
        row('Place', ck.has('place') || ck.has('la'), '<div class="v">' + place + '</div>') +
        row('Atlas tradition', ck.has('tradition'), f.tradition ? '<div class="v">' + esc(t ? t.name : f.tradition) + '</div>' + (t && t.line ? '<div class="line">Prints under the video: ' + esc(t.line) + '</div>' : '') : '<div class="v muted">None, a pick of its own</div>') +
        row('Use', ck.has('uses'), '<div class="v">' + esc((f.uses || []).join(', ') || 'None') + '</div>') +
        row('Video shows', ck.has('shows'), '<div class="v">' + esc(SHOWS[f.shows || '']) + '</div>') +
        (f.note ? row('Your line', false, '<div class="v">' + esc(f.note) + '</div>') : '');
    }
    let acts;
    if (edit) acts = '<input type="text" id="f-whyfix" placeholder="Optional: why was it wrong? Such as: a purse seine, not a beach seine"><button class="primary" id="b-save">Save fix</button><button id="b-cancel">Cancel</button>';
    else if (hide) acts = '<input type="text" id="f-why" placeholder="Why it comes off, such as: the singing may be an overdub"><button class="primary" id="b-hide2">Hide it</button><button id="b-cancel">Cancel</button>';
    else acts = '<button class="ok" id="b-ok">Correct<kbd>Y</kbd></button><button id="b-fix">Fix<kbd>F</kbd></button><button id="b-hide">Hide<kbd>H</kbd></button>' + (v ? '<button id="b-undo">Undo verdict</button>' : '');
    const vtxt = v ? (v.verdict === 'ok' ? 'You marked it correct.' : v.verdict === 'fix' ? 'You fixed: ' + Object.keys(v.fix || {}).join(', ') + '.' + (v.why ? ' Why: ' + v.why : '') : 'You hid it: ' + v.why) : '';
    $('view').innerHTML =
      '<div class="card"><div><div class="vid' + (f.orient === 'h' ? ' h' : '') + '">' + (src ? '<iframe src="' + esc(src) + '" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen loading="lazy"></iframe>' : '<p style="color:#fff">No player for this link.</p>') + '</div>' +
      '<div class="links"><a target="_blank" rel="noopener" href="' + esc(f.url) + '">Open on ' + esc(PLAT[f.platform] || 'the site') + '</a><a target="_blank" rel="noopener" href="https://movingmusic.works/atlas/#v=' + encodeURIComponent(f.id) + '">Open in the Scroll</a><span class="muted">' + esc(f.by || '') + '</span></div></div>' +
      '<div>' + fieldsHtml + '<div class="acts">' + acts + '</div>' + (vtxt ? '<div class="done">' + esc(vtxt) + '</div>' : '') + '<div class="msg" id="msg">' + esc(msg || '') + '</div></div></div>' +
      '<div class="nav"><button id="b-prev">Back<kbd>K</kbd></button><button id="b-next">Next to check<kbd>J</kbd></button><span class="muted">Pick ' + (i + 1) + ' of ' + picks.length + '</span></div>';
    bind();
  }
  function showLine() {
    const s = $('f-tradition'); if (!s) return;
    const t = trad[s.value];
    $('f-line').textContent = t && t.line ? 'Prints under the video: ' + t.line : '';
  }
  function bind() {
    const on = (id, fn) => { const el = $(id); if (el) el.addEventListener('click', fn); };
    on('b-ok', () => save({ verdict: 'ok' }));
    on('b-fix', () => { mode = 'fix'; render(); showLine(); const el = $('f-label'); if (el) el.focus(); });
    on('b-hide', () => { mode = 'hide'; render(); $('f-why').focus(); });
    on('b-cancel', () => { mode = 'view'; render(); });
    on('b-undo', () => save({ verdict: 'clear' }, true));
    on('b-prev', () => go(-1));
    on('b-next', () => next());
    on('b-save', () => {
      const f = picks[i], fix = {};
      const label = $('f-label').value.trim(), place = $('f-place').value.trim(), tr = $('f-tradition').value, shows = $('f-shows').value;
      const uses = Array.from(document.querySelectorAll('.uses input:checked')).map((x) => x.value);
      if (label !== (f.label || '')) fix.label = label;
      if (place !== (f.place || '')) fix.place = place;
      if (tr !== (f.tradition || '')) fix.tradition = tr;
      if (shows !== (f.shows || '')) fix.shows = shows;
      if (uses.slice().sort().join() !== (f.uses || []).slice().sort().join()) fix.uses = uses;
      if (!Object.keys(fix).length) return save({ verdict: 'ok' });
      const why = $('f-whyfix').value.trim();
      save(why ? { verdict: 'fix', fix, why } : { verdict: 'fix', fix });
    });
    on('b-hide2', () => {
      const why = $('f-why').value.trim();
      if (!why) { $('msg').textContent = 'Say why it comes off.'; return; }
      save({ verdict: 'hide', why });
    });
    const s = $('f-tradition'); if (s) s.addEventListener('change', showLine);
    const w = $('f-why'); if (w) w.addEventListener('keydown', (e) => { if (e.key === 'Enter') $('b-hide2').click(); });
  }
  function go(d) { i = Math.max(0, Math.min(picks.length - 1, i + d)); mode = 'view'; render(); }
  function next() {
    for (let k = 1; k <= picks.length; k++) { const j = (i + k) % picks.length; if (!verdicts[picks[j].id]) { i = j; mode = 'view'; render(); return; } }
    mode = 'view'; render('Every pick is checked.');
  }
  function save(body, stay) {
    if (busy) return;
    if (!key) return askKey('');
    const f = picks[i];
    body.seen = seenOf(f);
    busy = true;
    fetch(API + '/checks/' + encodeURIComponent(f.id), { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then((r) => r.json().then((j) => ({ status: r.status, j })))
      .then(({ status, j }) => {
        busy = false;
        if (status === 401) { try { localStorage.removeItem(KEY_NAME); } catch (e) {} key = ''; return askKey('Wrong key. Try again.'); }
        if (!j.ok) return render(j.message || 'Could not save.');
        if (body.verdict === 'clear') delete verdicts[f.id];
        else verdicts[f.id] = { verdict: body.verdict, fix: body.fix, why: body.why };
        mode = 'view';
        offer = body.verdict === 'fix' && body.fix && body.fix.label ? buildOffer(f, body.seen.label, body.fix.label) : null;
        if (offer) return showOffer();
        if (stay) render('Verdict cleared.'); else next();
      })
      .catch(() => { busy = false; render('Could not reach the server. Try again.'); });
  }
  function showOffer() {
    const o = offer;
    $('view').innerHTML = '<div class="card" style="display:block"><h2 style="font:600 19px/1.3 Georgia,serif;margin:0 0 6px">Fix the same thing in your queue?</h2>' +
      '<p class="muted" style="margin:0 0 10px">You changed "' + esc(o.d.from) + '"' + (o.d.to ? ' to "' + esc(o.d.to) + '"' : ' (removed)') + '. These picks you have not checked have it too.</p>' +
      o.items.map((x, k) => '<label class="row" style="display:flex;gap:10px;align-items:flex-start"><input type="checkbox" checked data-k="' + k + '" style="margin-top:5px"><span><span class="muted" style="text-decoration:line-through">' + esc(x.before) + '</span><br>' + esc(x.label) + '</span></label>').join('') +
      '<div class="acts"><button class="ok" id="b-qapply">Change the checked ones</button><button id="b-qskip">Skip</button></div><div class="msg" id="msg"></div></div>';
    $('b-qskip').addEventListener('click', () => { offer = null; next(); });
    $('b-qapply').addEventListener('click', () => {
      const items = Array.from(document.querySelectorAll('[data-k]')).filter((c) => c.checked).map((c) => o.items[+c.dataset.k]);
      if (!items.length) { offer = null; return next(); }
      $('b-qapply').disabled = true;
      fetch(API + '/qfix', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify({ source: o.source, items }) })
        .then((r) => r.json()).then((j) => {
          if (!j.ok) { $('b-qapply').disabled = false; $('msg').textContent = j.message || 'Could not save.'; return; }
          items.forEach((x) => { qfixes[x.id] = { label: x.label, before: x.before }; const p = picks.find((q) => q.id === x.id); if (p) p.label = x.label; });
          offer = null; next();
        }).catch(() => { $('b-qapply').disabled = false; $('msg').textContent = 'Could not reach the server. Try again.'; });
    });
  }
  function askKey(msg) {
    if (picks.length) progress();
    $('unlock').hidden = false;
    $('view').innerHTML = msg ? '<p class="msg">' + esc(msg) + '</p>' : '';
    $('key').focus();
  }
  $('unlock').addEventListener('submit', (e) => {
    e.preventDefault();
    key = $('key').value.trim();
    try { localStorage.setItem(KEY_NAME, key); } catch (err) {}
    $('unlock').hidden = true;
    render();
  });
  document.addEventListener('keydown', (e) => {
    if (e.target.closest && e.target.closest('input, select, textarea') || e.metaKey || e.ctrlKey || e.altKey || mode !== 'view' || !$('unlock').hidden) return;
    const k = e.key.toLowerCase();
    if (k === 'y') $('b-ok') && $('b-ok').click();
    else if (k === 'f') $('b-fix') && $('b-fix').click();
    else if (k === 'h') { e.preventDefault(); $('b-hide') && $('b-hide').click(); }
    else if (k === 'j' || e.key === 'ArrowRight') next();
    else if (k === 'k' || e.key === 'ArrowLeft') go(-1);
  });

  // The hourly learning pass rewrites labels still in the queue. Fetch the picks again
  // every two minutes and take the new fields for picks with no verdict, except the one
  // on screen, which only changes when Bennett moves on.
  setInterval(() => {
    fetch(RAW + 'tv/finds.json?t=' + Date.now(), { cache: 'no-store' }).then((r) => r.json()).then((doc) => {
      const fresh = {};
      (doc.finds || []).forEach((f) => { fresh[f.id] = f; });
      const hidden = new Set((doc.hide || []).map((h) => h.id));
      const cur = picks[i] && picks[i].id;
      picks = picks.filter((f) => !hidden.has(f.id) || verdicts[f.id]).map((f) => {
        if (f.id === cur || verdicts[f.id] || !fresh[f.id]) return f;
        const n = Object.assign({}, fresh[f.id]), q = qfixes[f.id];
        if (q && n.label === q.before) n.label = q.label;
        return n;
      });
      i = Math.max(0, picks.findIndex((f) => f.id === cur));
      progress();
    }).catch(() => {});
  }, 120000);

  Promise.all([
    fetch(RAW + 'tv/finds.json', { cache: 'no-store' }).then((r) => r.json()),
    fetch(RAW + 'atlas-map.html', { cache: 'no-store' }).then((r) => r.text()),
    fetch(API + '/checks', { cache: 'no-store' }).then((r) => r.json()),
  ]).then(([doc, atlas, ch]) => {
    parseAtlas(atlas);
    verdicts = (ch && ch.checks) || {};
    qfixes = (ch && ch.qfixes) || {};
    const hidden = new Set((doc.hide || []).map((h) => h.id));
    picks = (doc.finds || []).filter((f) => !hidden.has(f.id) && ((f.check || []).length || verdicts[f.id]));
    // An instant fix shows at once, until it is written into the picks.
    picks.forEach((f) => { const q = qfixes[f.id]; if (q && !verdicts[f.id] && f.label === q.before) f.label = q.label; });
    // Picks tied to an Atlas tradition first: their card prints that tradition's line.
    picks.sort((a, b) => (a.tradition ? 0 : 1) - (b.tradition ? 0 : 1) || (a.tradition || '').localeCompare(b.tradition || '') || String(a.by || '').localeCompare(String(b.by || '')) || a.id.localeCompare(b.id));
    const first = picks.findIndex((f) => !verdicts[f.id]);
    i = first < 0 ? 0 : first;
    if (!key) askKey(''); else render();
  }).catch(() => { $('count').textContent = 'Could not load the picks. Reload the page.'; });
}
</script>
</body>
</html>
`;
