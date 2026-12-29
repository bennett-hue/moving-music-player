/*!
 * Moving Music Player v0.18.0
 * Fixed-bottom playlist audio player for movingmusic.works
 * https://github.com/bennett-hue/moving-music-player
 *
 * v0.18.0: two devices no longer write over each other's playlist and setlists. The page
 * notes each change. When the Worker's copy of the playlist comes in, at the start of a
 * page, when the member comes back to it, or just before the page sends its own, the noted
 * changes are made again on top of it. So a song added in a page's first second stays, and
 * a page that stood open shows what was done on the phone. Each stored playlist and each
 * saved setlist also says which ones it was made from (`line`). So a page can tell a list
 * that was made with its own in view, which it takes, from one that was not, which it
 * joins to its own. Two windows of one browser with the same setlist open stay in step. If
 * no other device is in play, all works as in v0.15.1, but that Back shows the list as it
 * is now, and not as it was when the page was left. The Worker is
 * as it was. (0.15.2 to 0.17.1 were tried on branches and never went live.) What is left:
 * "Follow-ups", number 2, in docs/setlists.md.
 *
 * v0.15.1: the playlist's link to a saved setlist is checked when the setlists arrive
 * from the Worker too, and not only when a playlist arrives. If the linked setlist no
 * longer holds the songs of the playlist on the page, because another device changed or
 * deleted it, the playlist is linked to nothing ("Custom playlist") and a change to it
 * goes into no setlist. See "The playlist's link to a setlist" in docs/setlists.md.
 *
 * v0.15.0: every row of a song list (the Index and the songbook pages) has a play arrow
 * beside its + (Bennett, Dec 28, 2026). The arrow plays the song at once and keeps the
 * rest of the playlist; the + only adds it. The arrow sits where the + sat, left of the
 * title, and the + moves to the right end of the row, as in the books on the front page.
 * A song the reader cannot open shows one lock, in the arrow's place.
 *
 * v0.14.0: a signed-in member's saved setlists follow them from device to device. The
 * Worker keeps one document per member at /setlists/{uuid}, and gives it only to that
 * member: the player sends Ghost's signed member token with each request. The browser's
 * setlists and the Worker's are merged one setlist at a time, the newer copy of each
 * winning, so a setlist made on one device is never lost to another. The playlist now
 * carries which saved setlist it is linked to, and a playlist that arrives from the
 * Worker stays linked only to a setlist that holds the same songs, so a playlist is
 * never written into a setlist it did not come from. See docs/setlists.md.
 *
 * v0.13.0: window.MMP can play, add and queue songs for a list the theme draws itself
 * (the songbooks on the front page): playSong, toggleSong, playList. The document gets
 * an "mmp:change" event whenever a play or + button may need another icon.
 *
 * v0.2.0 model: cards have a `+` button that ADDS songs to a user-curated
 * playlist (persists in localStorage across pages). Once added, the icon
 * flips to ✓ — click again to remove. The bar plays through the playlist;
 * skip/prev navigates it. The first add auto-starts playback.
 *
 * v0.4.0: signed-in members' playlists sync across devices via a Cloudflare
 * Worker keyed by Ghost member UUID. Signed-out users get localStorage only.
 *
 * v0.5.0: drag-to-reorder the queue (SortableJS lazy-loaded) + Save/Load
 * named setlists. The queue IS the setlist — Save snapshots it under a
 * name, Load swaps the queue back in. localStorage-only for now; Worker
 * KV sync for named setlists is the next step.
 *
 * v0.6.0: share named setlists via a public link. Owner taps Share on a
 * saved setlist → Worker stores the snapshot under a random shareId →
 * URL is `?setlist={shareId}`. Anyone who opens that URL sees an import
 * banner with "Save to my setlists" / "Play now" / dismiss. Worker route
 * /shared/:shareId is open-read, open-write — shareId is the secret.
 *
 * v0.7.0: shared setlists are LIVE (Google-Doc-style read-only). Loading
 * or saving a setlist "links" the queue to that saved setlist via
 * state.linkedSetlistId. Every queue mutation (add, remove, reorder)
 * flows back to the saved setlist, and — if it has a shareId — pushes
 * a debounced update to the Worker. Recipients always see the latest
 * version on next page load. Save button becomes "Save as new" while
 * editing a linked setlist, so forking is one click away.
 *
 * v0.10.0: starter setlists — six built-in, tag-driven setlists pinned to
 * the top of Saved Setlists for every visitor. Virtual: songs are pulled
 * live from the Content API for each tag and cached for 6h, so the lists
 * auto-update as tag membership changes. Built-ins have no delete/share
 * buttons; users who want to edit one tap it then Save as a copy.
 */
(() => {
  'use strict';

  const SCRIPT_SRC = (document.currentScript && document.currentScript.src) || '';
  const ASSET_BASE = SCRIPT_SRC.replace(/\/player\.js.*$/, '');

  const CONFIG = {
    contentApiKey: '4bb24d5f52e1f7397cb4fe24a5',
    apiBase: 'https://moving-music.ghost.io/ghost/api/content',
    storageKey: 'mmp-state-v1',
    accentColor: '#2A8C82',
    panelBg: '#f3f1ec',
    syncUrl: 'https://mmp-sync.bennett-727.workers.dev',
    sortableCdn: 'https://cdn.jsdelivr.net/npm/sortablejs@1.15.7/Sortable.min.js',
    namedSetlistsKey: 'mm-named-setlists-v1',
    waitingKey: 'mm-playlist-waiting-v1',
    deletedSetlistsKey: 'mm-named-setlists-deleted-v1',
    setlistsOwnerKey: 'mm-named-setlists-owner-v1',
    starterCacheKey: 'mm-starter-setlists-v3',
    starterCacheTtl: 6 * 60 * 60 * 1000,
    starterSetlists: [
      { id: '_starter_intro', name: 'Intro Songs', songs: [
        { slug: 'mountain-mover', title: 'Mountain Mover' },
        { slug: 'one-more-day', title: 'One More Day' },
        { slug: 'barnyard-polska', title: 'Barnyard Polska' },
        { slug: 'embers-in-the-dark', title: 'Embers in the Dark' },
        { slug: 'huckleberry-hunting', title: 'Huckleberry Hunting' },
        { slug: 'i-love-you-simply', title: 'I Love You Simply' },
        { slug: 'may-o', title: 'May-o' },
        { slug: 'the-senses', title: 'The Senses' },
      ] },
      { id: '_starter_peace', name: 'Songs of Peace', tag: 'peace' },
      { id: '_starter_animals', name: 'Songs With Animals In Them', tag: 'animals' },
      { id: '_starter_courage', name: 'Songs of Courage', tag: 'courage' },
      { id: '_starter_sea', name: 'Sea Songs & Shanties', tag: 'sea-shanties' },
      { id: '_starter_honk', name: 'More Honk, More Tonk', tag: 'honk-tonk' },
      { id: '_starter_field', name: 'In The Field, In The Dusk, In The Summer (2015)', tag: 'album-in-the-field' },
      { id: '_starter_mm', name: 'Mountain Mover (2026)', songs: [
        { slug: 'i-love-you-simply', title: 'I Love You Simply' },
        { slug: 'love-is-so-short', title: 'Love Is So Short' },
        { slug: 'mountain-mover', title: 'Mountain Mover' },
        { slug: 'embers-in-the-dark', title: 'Embers in the Dark' },
        { slug: 'adam-in-the-garden-forbidden-fruit', title: 'Forbidden Fruit' },
        { slug: 'waves-upon-the-sand', title: 'Waves Upon the Sand' },
        { slug: 'death-of-a-dream', title: 'Death of a Dream' },
        { slug: 'bare-bones-of-winter', title: 'Bare Bones of Winter' },
        { slug: 'sanding-the-floor', title: 'Sanding the Floor' },
        { slug: 'ghost-thunderbird', title: 'Ghost Thunderbird' },
      ] },
    ],
  };

  const CSS = `
    .mmp-bar {
      position: fixed; left: 0; right: 0; bottom: 0;
      z-index: 99999;
      background: #fff;
      border-top: 1px solid #d8d4cc;
      box-shadow: 0 -4px 20px rgba(0,0,0,0.08);
      font-family: inherit;
      transform: translateY(110%);
      transition: transform 0.25s ease;
      max-height: 80vh;
      display: flex; flex-direction: column;
    }
    .mmp-bar.is-visible { transform: translateY(0); }
    /* Reserve space at the bottom of the page so the footer isn't
       obscured by the mini transport. Mirrors the bar's 0.25s
       transform transition so padding animates in sync. */
    body { transition: padding-bottom 0.25s ease; }
    body.mmp-visible { padding-bottom: 76px; }
    @media (max-width: 520px) {
      body.mmp-visible { padding-bottom: 72px; }
    }
    .mmp-bar.is-fullscreen { top: 0; max-height: none; }
    .mmp-bar.is-fullscreen .mmp-expanded { max-height: none; }
    /* Ghost's audio card has a custom JS-rendered player UI (scrubber,
       speed, volume) that competes with our bar at the bottom. On post
       pages we hide the whole .kg-audio-card and insert a clean
       single-button replacement in its place. */
    body.mmp-active .kg-audio-card[data-mmp-simplified="1"] {
      display: none !important;
    }
    .mmp-simple-audio-wrapper { margin: 1.2em 0; }
    .mmp-simple-audio {
      display: flex; align-items: center; gap: 14px;
      width: 100%;
      padding: 10px 12px 10px 12px;
      background: ${CONFIG.panelBg};
      border: 1px solid #d8d4cc;
      border-radius: 8px;
      transition: background 0.15s, border-color 0.15s;
    }
    .mmp-simple-audio.is-current {
      border-color: ${CONFIG.accentColor};
      background: rgba(42, 140, 130, 0.06);
    }
    .mmp-simple-audio-play {
      flex: 0 0 auto;
      display: inline-flex; align-items: center; justify-content: center;
      width: 44px; height: 44px;
      padding: 0;
      background: transparent;
      border: 0;
      border-radius: 50%;
      cursor: pointer;
      touch-action: manipulation;
      transition: transform 0.1s;
    }
    .mmp-simple-audio-play:hover { transform: scale(1.05); }
    .mmp-simple-audio-play:active { transform: scale(0.95); }
    .mmp-simple-audio-icon {
      pointer-events: none;
      width: 36px; height: 36px;
      border-radius: 50%;
      background: ${CONFIG.accentColor};
      color: #fff;
      display: inline-flex; align-items: center; justify-content: center;
    }
    .mmp-simple-audio-icon svg { width: 20px; height: 20px; fill: currentColor; }
    .mmp-simple-audio-title {
      flex: 1 1 auto; min-width: 0;
      font-family: inherit;
      font-weight: 600; font-size: 15px; color: #222;
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    .mmp-simple-audio-add {
      flex: 0 0 auto;
      display: inline-flex; align-items: center; gap: 6px;
      padding: 8px 16px;
      background: ${CONFIG.accentColor};
      color: #fff;
      border: 1px solid ${CONFIG.accentColor};
      border-radius: 999px;
      font-family: inherit;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
      touch-action: manipulation;
      transition: opacity 0.15s, background 0.15s;
      white-space: nowrap;
    }
    .mmp-simple-audio-add:hover { opacity: 0.88; }
    .mmp-simple-audio-add.is-in-playlist {
      background: rgba(42, 140, 130, 0.15);
      color: ${CONFIG.accentColor};
      cursor: default;
    }
    .mmp-simple-audio-add-icon {
      display: inline-flex; align-items: center; justify-content: center;
      width: 16px; height: 16px;
      font-size: 18px; line-height: 1;
    }
    @media (max-width: 520px) {
      .mmp-simple-audio { padding: 10px 10px 10px 14px; gap: 8px; }
      .mmp-simple-audio-add-label { display: none; }
      .mmp-simple-audio-add { padding: 8px 12px; }
    }
    .mmp-progress {
      position: absolute; top: 0; left: 0; right: 0;
      height: 3px; background: rgba(0,0,0,0.08);
      cursor: pointer;
      touch-action: none;
    }
    .mmp-progress-fill {
      height: 100%; background: ${CONFIG.accentColor};
      width: 0%;
    }
    .mmp-progress-thumb {
      position: absolute; top: 50%; left: 0;
      width: 12px; height: 12px;
      margin-left: -6px;
      transform: translateY(-50%);
      background: ${CONFIG.accentColor};
      border: 2px solid #fff;
      border-radius: 50%;
      box-shadow: 0 1px 3px rgba(0,0,0,0.25);
      pointer-events: none;
      transition: opacity 0.15s ease;
    }
    .mmp-mini {
      position: relative;
      display: flex; align-items: center; gap: 10px;
      padding: 10px 12px;
      min-height: 56px;
      /* New layout: mini stays pinned to the bottom of the bar.
         The expanded panel grows upward above it. */
      flex: 0 0 auto;
    }
    .mmp-thumb {
      width: 40px; height: 40px; flex: 0 0 40px;
      border-radius: 4px;
      background: ${CONFIG.panelBg};
      display: flex; align-items: center; justify-content: center;
      font-size: 18px; color: #999;
      overflow: hidden;
    }
    .mmp-title {
      flex: 1 1 auto; min-width: 0;
      font-size: 14px; font-weight: 500;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      color: #333;
    }
    .mmp-title-empty { color: #999; font-style: italic; }
    .mmp-title a.mmp-title-link {
      color: inherit;
      text-decoration: none;
      transition: color 0.15s;
    }
    .mmp-title a.mmp-title-link:hover { color: ${CONFIG.accentColor}; }
    .mmp-title .mmp-title-idle {
      background: transparent;
      border: 0;
      padding: 0;
      margin: 0;
      font: inherit;
      color: inherit;
      cursor: pointer;
      text-align: left;
      touch-action: manipulation;
      width: 100%;
    }
    .mmp-title .mmp-title-idle:hover { color: ${CONFIG.accentColor}; }
    .mmp-controls {
      display: flex; align-items: center; gap: 2px;
      flex: 0 0 auto;
    }
    .mmp-btn {
      background: transparent; border: 0; padding: 8px;
      cursor: pointer; color: #333;
      width: 36px; height: 36px;
      display: inline-flex; align-items: center; justify-content: center;
      border-radius: 50%;
      transition: background 0.15s;
      touch-action: manipulation;
    }
    .mmp-btn:hover { background: rgba(0,0,0,0.06); }
    .mmp-btn svg { width: 20px; height: 20px; fill: currentColor; }
    .mmp-btn-play svg { width: 24px; height: 24px; }
    .mmp-btn-play { background: ${CONFIG.accentColor}; color: #fff; }
    .mmp-btn-play:hover { background: ${CONFIG.accentColor}; opacity: 0.9; }
    .mmp-btn:disabled { opacity: 0.3; cursor: not-allowed; }
    .mmp-expanded {
      flex: 1 1 auto; overflow-y: auto;
      border-top: 1px solid #e8e4dc;
      padding: 8px 0;
      max-height: 50vh;
      display: none;
    }
    .mmp-bar.is-open .mmp-expanded { display: block; }
    .mmp-queue-header {
      padding: 6px 16px;
      font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em;
      color: #777; font-weight: 600;
      display: flex; align-items: center; justify-content: space-between;
    }
    .mmp-queue-clear {
      background: transparent;
      border: 1px solid #d8d4cc;
      color: #777;
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 11px;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      font-weight: 600;
      cursor: pointer;
      font-family: inherit;
      transition: color 0.15s, border-color 0.15s;
    }
    .mmp-queue-clear:hover { color: #b8451f; border-color: #b8451f; }
    .mmp-queue-clear:disabled { opacity: 0.35; cursor: default; }
    .mmp-add-all-wrap {
      margin: 0 0 16px;
      display: flex;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
    }
    .mmp-show-tags {
      display: inline-block;
      margin-left: auto;
      padding: 5px 12px;
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      border: 1px solid #d8d4cc;
      border-radius: 999px;
      background: transparent;
      color: #777;
      cursor: pointer;
      font-family: inherit;
      transition: color 0.15s, border-color 0.15s;
    }
    .mmp-show-tags:hover { color: #222; border-color: #999; }
    .mmp-add-all {
      display: inline-flex; align-items: center; gap: 6px;
      padding: 5px 12px;
      margin: 0;
      background: transparent;
      color: ${CONFIG.accentColor};
      border: 1px solid ${CONFIG.accentColor};
      border-radius: 999px;
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      cursor: pointer;
      font-family: inherit;
      transition: background 0.15s, transform 0.1s;
    }
    .mmp-add-all:hover { background: rgba(42, 140, 130, 0.1); }
    .mmp-add-all:active { transform: scale(0.97); }
    .mmp-add-all svg { width: 14px; height: 14px; fill: currentColor; }
    .mmp-queue-item {
      display: flex; align-items: center; gap: 8px;
      padding: 4px 14px;
      cursor: pointer;
      transition: background 0.12s;
    }
    .mmp-queue-item:hover { background: rgba(0,0,0,0.04); }
    .mmp-queue-item.is-current {
      background: ${CONFIG.panelBg};
      font-weight: 600;
    }
    .mmp-queue-item.is-current .mmp-queue-title { color: ${CONFIG.accentColor}; }
    .mmp-queue-item.is-locked { opacity: 0.55; }
    .mmp-queue-play {
      flex: 0 0 24px;
      width: 24px; height: 24px;
      background: transparent; border: 0; padding: 0;
      color: ${CONFIG.accentColor};
      cursor: pointer;
      display: inline-flex; align-items: center; justify-content: center;
      border-radius: 50%;
      touch-action: manipulation;
    }
    .mmp-queue-play svg { width: 14px; height: 14px; fill: currentColor; }
    .mmp-queue-play:hover { background: rgba(0,0,0,0.06); }
    .mmp-queue-title {
      flex: 1 1 auto; min-width: 0;
      font-size: 14px; color: #333;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      text-decoration: none;
    }
    .mmp-queue-title:hover { color: ${CONFIG.accentColor}; }
    .mmp-queue-item.is-current .mmp-queue-title { color: ${CONFIG.accentColor}; }
    .mmp-queue-icon {
      flex: 0 0 auto; font-size: 12px; color: #999;
    }
    .mmp-time {
      font-size: 11px; color: #777;
      font-variant-numeric: tabular-nums;
      padding: 0 6px;
    }
    .mmp-time-display {
      font-size: 11px; color: #777;
      font-variant-numeric: tabular-nums;
      margin-left: auto;
      padding-right: 8px;
    }
    /* Source theme gives .feed-title { opacity: 0.8 }, which creates a
       stacking context that traps our button's z-index — without an
       explicit z-index on .feed-title, our button can't actually beat
       .u-permalink (z:50). So we raise .feed-title to z:60 AND make it
       pointer-events: none so title-text clicks fall through to the
       overlay link (post navigation), while the button re-enables
       pointer-events: auto so it still receives its own clicks. */
    body.mmp-active .feed-title { position: relative; z-index: 60; pointer-events: none; }
    body.mmp-active .feed-title a { pointer-events: auto; }
    .mmp-card-play {
      display: inline-flex; align-items: center; justify-content: center;
      width: 26px; height: 26px;
      background: transparent;
      color: #111;
      border: 0; padding: 4px;
      margin: 0 6px 0 0;
      vertical-align: middle;
      cursor: pointer;
      touch-action: manipulation;
      position: relative;
      z-index: 100;
      pointer-events: auto;
      border-radius: 50%;
      transition: background 0.15s, transform 0.1s;
      flex: 0 0 26px;
    }
    body.mm-signed-in .mmp-card-play { color: ${CONFIG.accentColor}; }
    .mmp-card-play.is-added { color: ${CONFIG.accentColor}; }
    .mmp-card-play.is-locked { color: #999; }
    .mmp-card-play:hover { background: rgba(42, 140, 130, 0.14); }
    .mmp-card-play:active { transform: scale(0.92); }
    .mmp-card-play, body.mmp-active .feed-title .mmp-card-play { pointer-events: auto; }
    .mmp-card-play svg { width: 18px; height: 18px; fill: currentColor; vertical-align: middle; pointer-events: none; }
    @media (max-width: 600px) {
      .mmp-card-play { width: 34px; height: 34px; padding: 7px; flex: 0 0 34px; }
      .mmp-card-play svg { width: 20px; height: 20px; }
    }
    /* The play arrow on each list row (v0.15.0). It takes the place the + had, at the left of
       the title, and the + goes to the right end of the row. The colors are the site's own
       (theme/assets/css/mm/player.css), written out because that file's variables are not
       set on this button. */
    .mmp-card-go {
      display: inline-flex; align-items: center; justify-content: center;
      width: 26px; height: 26px; flex: 0 0 26px;
      background: transparent; color: #8a2f22;
      border: 0; padding: 4px; margin: 0 6px 0 0;
      vertical-align: middle; text-indent: 0;
      cursor: pointer; touch-action: manipulation;
      position: relative; z-index: 100; pointer-events: auto;
      border-radius: 50%;
      transition: background 0.15s, transform 0.1s;
    }
    .mmp-card-go, body.mmp-active .feed-title .mmp-card-go { pointer-events: auto; }
    .mmp-card-go.is-locked { color: #8d8068; }
    .mmp-card-go:hover { background: #e8dec9; }
    .mmp-card-go:active { transform: scale(0.92); }
    .mmp-card-go:focus-visible, .mmp-card-play:focus-visible { outline: 2px solid #231f1b; outline-offset: 1px; }
    .mmp-card-go svg { width: 18px; height: 18px; fill: currentColor; vertical-align: middle; pointer-events: none; }
    .mmp-has-go > .mmp-card-play { position: absolute; right: 0; top: 1px; margin: 0; }
    .mmp-card-play[hidden] { display: none !important; }
    html body.mmp-active .mmp-has-go,
    html body.mm-inner.mmp-active .post-feed.mm-rows > article.feed .feed-title.mmp-has-go { padding-right: 32px; }
    html body.mm-inner .post-feed.mm-rows .feed-title.mmp-has-go .album-tier-badge { right: 34px; }
    @media (max-width: 600px) {
      .mmp-card-go { width: 34px; height: 34px; padding: 7px; flex: 0 0 34px; }
      .mmp-card-go svg { width: 20px; height: 20px; }
      .mmp-has-go > .mmp-card-play { top: 0; }
      html body.mmp-active .mmp-has-go,
      html body.mm-inner.mmp-active .post-feed.mm-rows > article.feed .feed-title.mmp-has-go { padding-right: 40px; }
    }
    .mmp-queue-empty {
      padding: 18px 16px; color: #777; font-size: 13px; font-style: italic;
    }
    .mmp-queue-remove {
      flex: 0 0 auto;
      width: 24px; height: 24px;
      background: transparent; border: 0; padding: 0;
      color: #999; cursor: pointer; border-radius: 50%;
      display: inline-flex; align-items: center; justify-content: center;
    }
    .mmp-queue-remove:hover { color: #333; background: rgba(0,0,0,0.06); }
    .mmp-queue-remove svg { width: 14px; height: 14px; fill: currentColor; }
    .mmp-bar.is-loading .mmp-btn-play svg { animation: mmp-spin 1s linear infinite; }
    @keyframes mmp-spin { to { transform: rotate(360deg); } }
    @media (max-width: 600px) {
      .mmp-thumb { width: 28px; height: 28px; flex: 0 0 28px; }
      .mmp-thumb img { width: 24px !important; height: 24px !important; }
      .mmp-mini { padding: 8px 8px; gap: 6px; }
      .mmp-btn { width: 32px; height: 32px; padding: 6px; }
      .mmp-time-display { display: none; }
      .mmp-progress { height: 14px; background: transparent; }
      .mmp-progress::before {
        content: ''; position: absolute;
        left: 0; right: 0; top: 50%;
        height: 4px; transform: translateY(-50%);
        background: rgba(0,0,0,0.12);
        border-radius: 2px;
      }
      .mmp-progress-fill {
        position: absolute; top: 50%;
        height: 4px; transform: translateY(-50%);
        border-radius: 2px;
      }
      .mmp-progress-thumb { width: 16px; height: 16px; margin-left: -8px; }
    }
    /* Hide native Ghost audio card play button — we hijack it */
    body.mmp-active .kg-audio-card .kg-audio-play-icon { display: none; }
    /* Toast: appears briefly when a song is added to the playlist */
    .mmp-toast {
      position: fixed;
      left: 50%;
      bottom: 90px;
      transform: translateX(-50%) translateY(20px);
      background: rgba(20, 20, 20, 0.92);
      color: #fff;
      padding: 11px 20px;
      border-radius: 999px;
      font-size: 14px;
      font-weight: 500;
      box-shadow: 0 6px 24px rgba(0,0,0,0.28);
      z-index: 100000;
      pointer-events: none;
      opacity: 0;
      transition: opacity 0.2s ease, transform 0.2s ease;
      max-width: calc(100vw - 32px);
      text-align: center;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .mmp-toast.is-visible {
      opacity: 1;
      transform: translateX(-50%) translateY(0);
    }
    .mmp-toast.has-action { display: flex; align-items: center; width: max-content; }
    .mmp-toast.has-action span { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
    .mmp-toast-action { flex: 0 0 auto; }
    .mmp-queue-actions {
      display: inline-flex; gap: 6px; align-items: center;
    }
    .mmp-setlist-btn {
      background: transparent; color: #555;
      border: 1px solid #d8d4cc;
      border-radius: 999px;
      padding: 3px 10px;
      font: 600 11px/1.3 inherit;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      cursor: pointer;
      transition: color 0.15s, border-color 0.15s, background 0.15s;
    }
    .mmp-setlist-btn:hover {
      color: ${CONFIG.accentColor};
      border-color: ${CONFIG.accentColor};
    }
    .mmp-setlist-btn-icon {
      padding: 3px 8px;
      display: inline-flex; align-items: center; justify-content: center;
    }
    .mmp-setlist-btn-icon svg {
      width: 14px; height: 14px; fill: currentColor;
      display: block;
    }
    .mmp-bar.is-setlists-mode .mmp-setlist-save,
    .mmp-bar.is-setlists-mode .mmp-setlist-share-toolbar,
    .mmp-bar.is-setlists-mode .mmp-queue-clear { display: none; }
    .mmp-setlist-share-toolbar { display: none; }
    .mmp-bar.is-linked-queue .mmp-setlist-share-toolbar { display: inline-block; }
    .mmp-queue-handle {
      flex: 0 0 22px;
      font-size: 16px; line-height: 1;
      color: #b9b3a8;
      cursor: grab;
      text-align: center;
      touch-action: none;
      user-select: none;
    }
    .mmp-queue-handle:active { cursor: grabbing; }
    .mmp-queue-ghost { opacity: 0.5; background: #f6ffdf; }
    .mmp-setlist-item {
      display: flex; align-items: center; gap: 12px;
      padding: 10px 16px;
      cursor: pointer;
      transition: background 0.12s;
      border-bottom: 1px solid rgba(0,0,0,0.04);
    }
    .mmp-setlist-item:hover { background: rgba(0,0,0,0.04); }
    .mmp-setlist-section {
      display: flex; align-items: center; gap: 8px;
      padding: 10px 16px 4px;
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: #999;
      background: transparent;
      border: 0;
      width: 100%;
      text-align: left;
    }
    button.mmp-setlist-section { cursor: pointer; }
    button.mmp-setlist-section:hover { color: #444; }
    .mmp-setlist-section-caret {
      display: inline-flex; align-items: center; justify-content: center;
      width: 24px; height: 24px;
      transition: transform 0.15s ease;
    }
    .mmp-setlist-section-caret svg {
      width: 24px; height: 24px; fill: currentColor;
    }
    .mmp-setlist-section.is-collapsed .mmp-setlist-section-caret {
      transform: rotate(180deg);
    }
    .mmp-setlist-name {
      flex: 1; min-width: 0;
      font-weight: 600; color: #222;
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    .mmp-setlist-meta {
      flex: 0 1 auto;
      max-width: 55%;
      font-size: 12px;
      color: #888;
      text-align: right;
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    .mmp-setlist-del {
      flex: 0 0 auto;
      width: 28px; height: 28px;
      background: transparent; border: 0; padding: 0;
      color: #999; cursor: pointer; border-radius: 50%;
      display: inline-flex; align-items: center; justify-content: center;
    }
    .mmp-setlist-del:hover { color: #b33; background: rgba(0,0,0,0.06); }
    .mmp-setlist-del svg { width: 14px; height: 14px; fill: currentColor; }
    .mmp-setlist-share {
      flex: 0 0 auto;
      width: 28px; height: 28px;
      background: transparent; border: 0; padding: 0;
      color: #999; cursor: pointer; border-radius: 50%;
      display: inline-flex; align-items: center; justify-content: center;
      margin-right: 2px;
    }
    .mmp-setlist-share:hover { color: ${CONFIG.accentColor}; background: rgba(0,0,0,0.06); }
    .mmp-setlist-share.is-shared { color: ${CONFIG.accentColor}; }
    .mmp-setlist-share svg { width: 14px; height: 14px; fill: currentColor; }
    .mmp-share-overlay {
      position: fixed; inset: 0;
      background: rgba(0,0,0,0.5);
      z-index: 100000;
      display: flex; align-items: center; justify-content: center;
      padding: 16px;
    }
    .mmp-share-modal {
      background: #fff; color: #222;
      border-radius: 12px;
      max-width: 480px; width: 100%;
      padding: 22px;
      box-shadow: 0 8px 32px rgba(0,0,0,0.25);
    }
    .mmp-share-title {
      font-size: 17px; font-weight: 700; margin: 0 0 4px;
    }
    .mmp-share-sub {
      font-size: 13px; color: #666; margin: 0 0 14px;
    }
    .mmp-share-url {
      width: 100%; box-sizing: border-box;
      padding: 10px 12px;
      font-size: 13px; font-family: ui-monospace, Menlo, monospace;
      border: 1px solid #ddd; border-radius: 6px;
      background: #f6f4ee; color: #222;
    }
    .mmp-share-actions {
      display: flex; gap: 8px; margin-top: 14px;
      justify-content: flex-end;
    }
    .mmp-share-btn {
      padding: 8px 16px;
      font: 600 14px/1.2 inherit;
      border: 1px solid #ddd;
      border-radius: 6px;
      background: #fff; color: #333;
      cursor: pointer;
    }
    .mmp-share-btn.is-primary {
      background: ${CONFIG.accentColor};
      border-color: ${CONFIG.accentColor};
      color: #1a1a1a;
    }
    .mmp-import-banner {
      position: fixed; top: 0; left: 0; right: 0;
      background: #fffdf0;
      border-bottom: 1px solid ${CONFIG.accentColor};
      padding: 12px 14px;
      z-index: 99998;
      display: flex; align-items: center; gap: 12px;
      font-size: 14px; color: #222;
      box-shadow: 0 2px 8px rgba(0,0,0,0.08);
      transform: translateY(-110%);
      transition: transform 0.3s ease;
    }
    .mmp-import-banner.is-open { transform: translateY(0); }
    .mmp-import-text { flex: 1; min-width: 0; }
    .mmp-import-name { font-weight: 700; }
    .mmp-import-actions {
      display: inline-flex; gap: 6px; flex-shrink: 0;
    }
    .mmp-import-btn {
      padding: 6px 12px;
      font: 600 13px/1.2 inherit;
      border: 1px solid #ddd;
      border-radius: 999px;
      background: #fff; color: #333;
      cursor: pointer;
    }
    .mmp-import-btn.is-primary {
      background: ${CONFIG.accentColor};
      border-color: ${CONFIG.accentColor};
      color: #1a1a1a;
    }
    .mmp-import-dismiss {
      background: transparent; border: 0; padding: 4px 8px;
      font-size: 18px; cursor: pointer; color: #999;
    }
    @media (max-width: 600px) {
      .mmp-import-banner { flex-wrap: wrap; padding: 10px 12px; }
      .mmp-import-text { flex: 1 0 100%; margin-bottom: 8px; }
    }
  `;

  const ICONS = {
    play: '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>',
    pause: '<svg viewBox="0 0 24 24"><path d="M6 4h4v16H6zm8 0h4v16h-4z"/></svg>',
    prev: '<svg viewBox="0 0 24 24"><path d="M6 6h2v12H6zm3.5 6l8.5 6V6z"/></svg>',
    next: '<svg viewBox="0 0 24 24"><path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z"/></svg>',
    expand: '<svg viewBox="0 0 24 24"><path d="M7 14l5-5 5 5z"/></svg>',
    collapse: '<svg viewBox="0 0 24 24"><path d="M7 10l5 5 5-5z"/></svg>',
    close: '<svg viewBox="0 0 24 24"><path d="M19 6.4L17.6 5 12 10.6 6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12z"/></svg>',
    note: `<img src="${ASSET_BASE}/assets/note.png" alt="" style="width:34px;height:34px;object-fit:contain;display:block;">`,
    lock: '<svg viewBox="0 0 24 24"><path d="M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2z"/></svg>',
    plus: '<svg viewBox="0 0 24 24"><path d="M14 6H2v2h12V6zM14 10H2v2h12v-2zM2 16h8v-2H2v2zM16 12v3h-3v2h3v3h2v-3h3v-2h-3v-3z"/></svg>',
    trash: '<svg viewBox="0 0 24 24"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>',
    check: '<svg viewBox="0 0 24 24"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>',
    remove: '<svg viewBox="0 0 24 24"><path d="M19 13H5v-2h14z"/></svg>',
    share: '<svg viewBox="0 0 24 24"><path d="M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81 1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3c0 .24.04.47.09.7L8.04 9.81C7.5 9.31 6.79 9 6 9c-1.66 0-3 1.34-3 3s1.34 3 3 3c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65 0 1.61 1.31 2.92 2.92 2.92 1.61 0 2.92-1.31 2.92-2.92s-1.31-2.92-2.92-2.92z"/></svg>',
    fullscreenOn: '<svg viewBox="0 0 24 24"><path d="M7 14H5v5h5v-2H7v-3zM5 10h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z"/></svg>',
    fullscreenOff: '<svg viewBox="0 0 24 24"><path d="M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z"/></svg>',
  };

  window.MMP = window.MMP || {};
  window.MMP.icons = ICONS;

  // ----- state -----
  let state = {
    // queue = user-curated playlist (persisted in localStorage)
    queue: [],
    // cardsOnPage = scan of current DOM for rendering the per-card + buttons
    cardsOnPage: [],
    currentIdx: -1,
    expanded: false,
    fullscreen: false,
    // linkedSetlistId = the saved setlist the queue is currently editing.
    // null = ad-hoc queue (no link). When set, mutations to the queue
    // flow back to the saved setlist; if the setlist has a shareId, the
    // change also pushes to the Worker so recipients see live updates.
    linkedSetlistId: null,
    // Display-only label for the queue header. Set when loading a named
    // saved playlist (linked or starter); cleared on any manual mutation
    // so an edited copy reads as "Custom playlist".
    queueLabel: null,
  };
  let audio = null;
  let barEl = null;
  let lastSaveAt = 0;

  // ----- helpers -----
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  // Auth state — checked LAZILY at render time. Ghost portal + Bennett's nav
  // injection add the signal asynchronously; on this site `a.mm-loggedin`
  // (the gold "Logged In" link Bennett swaps in for signed-in members) is
  // the most reliable indicator because his body-class poller times out
  // before Ghost portal finishes initializing.
  function isSignedIn() {
    return document.body.classList.contains('mm-signed-in')
      || !!document.querySelector('a.mm-loggedin')
      || !!document.querySelector('[data-portal="account"]');
  }
  function lockedFor(t) {
    if (!t) return false;
    if (t.lockedFromFetch) return true;
    if (isSignedIn()) return false;
    return !!(t.isPaid || t.isMembers);
  }
  function hasStartedPlayback() {
    return !!audio && audio.played && audio.played.length > 0;
  }

  function slugFromHref(href) {
    if (!href) return null;
    try {
      const u = new URL(href, location.origin);
      return u.pathname.replace(/^\/|\/$/g, '');
    } catch (e) { return null; }
  }

  function fmtTime(sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  }

  // Album-tag pages append a `.album-tier-badge` ("No account needed" /
  // "Full access with membership" / "Free to all this week!") to .feed-title.
  // Read the title without that suffix (and without the visibility-icon block).
  function cleanTitle(titleEl) {
    if (!titleEl) return '';
    const clone = titleEl.cloneNode(true);
    clone.querySelectorAll('.album-tier-badge, .feed-visibility, .mmp-card-play, .mmp-card-go').forEach(b => b.remove());
    return clone.textContent.trim();
  }

  // ----- audio URL resolution -----
  // Fetch the rendered post HTML directly so the member session cookie is
  // honored. The Content API serves only public previews, which means paid
  // posts come back without the <audio> tag even for paying members.
  // Falls back to a YouTube embed if present (played via the IFrame API).
  const audioUrlCache = new Map();
  async function fetchAudioUrl(slug) {
    if (audioUrlCache.has(slug)) return audioUrlCache.get(slug);
    try {
      const r = await fetch(`/${encodeURIComponent(slug)}/`, { credentials: 'same-origin' });
      if (!r.ok) return { error: `http_${r.status}` };
      const html = await r.text();
      const audioMatch = html.match(/<audio[^>]+src=["']([^"']+)["']/i);
      if (audioMatch) {
        const result = { audioUrl: audioMatch[1] };
        audioUrlCache.set(slug, result);
        return result;
      }
      // Comprehensive YouTube ID extraction: embed, watch, shorts, youtu.be.
      // Also captures any trailing URL characters so we can parse `start`,
      // `t`, and `end` parameters (Ghost converts `?t=120` on a YouTube URL
      // into `?start=120` on the embed iframe). Lots of Bennett's posts cue
      // up a specific song inside one long Library of Congress recording.
      const ytMatch = html.match(/(?:(?:m\.|www\.)?youtube(?:-nocookie)?\.com\/(?:embed\/|watch\?[^"'<>]*v=|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})([^"'<> ]*)/i);
      if (ytMatch) {
        // Ghost serves the iframe src with HTML-entity-encoded ampersands
        // (`&amp;start=1650`), so decode before parsing query params.
        const trailing = (ytMatch[2] || '').replace(/&amp;/g, '&');
        const startMatch = trailing.match(/[?&](?:start|t)=(\d+)/);
        const endMatch = trailing.match(/[?&]end=(\d+)/);
        const result = {
          youtubeId: ytMatch[1],
          startSeconds: startMatch ? parseInt(startMatch[1], 10) : 0,
          endSeconds: endMatch ? parseInt(endMatch[1], 10) : null,
        };
        audioUrlCache.set(slug, result);
        return result;
      }
      console.warn('[mmp] no audio or YouTube in', slug);
      const result = { unplayable: true };
      audioUrlCache.set(slug, result);
      return result;
    } catch (e) {
      return { error: e.message || String(e) };
    }
  }

  // ----- state persistence (cross-page) -----
  function saveState() {
    const now = Date.now();
    if (now - lastSaveAt < 700) return;
    lastSaveAt = now;
    persistStateNow();
  }
  function persistStateNow() {
    try {
      const t = state.currentIdx >= 0 ? state.queue[state.currentIdx] : null;
      let position = 0;
      let isPlaying = false;
      if (t && t.youtubeId && !t.audioUrl) {
        if (ytPlayer && ytReady) {
          try { position = ytPlayer.getCurrentTime(); } catch (e) {}
          isPlaying = isYtPlaying();
        }
      } else if (audio) {
        position = audio.currentTime;
        isPlaying = !audio.paused;
      }
      localStorage.setItem(CONFIG.storageKey, JSON.stringify({
        slug: t ? t.slug : null,
        title: t ? t.title : null,
        audioUrl: t ? t.audioUrl : null,
        youtubeId: t ? t.youtubeId : null,
        position,
        isPlaying,
        queue: state.queue.map(q => ({
          slug: q.slug, title: q.title,
          isPaid: !!q.isPaid, isMembers: !!q.isMembers,
          audioUrl: q.audioUrl || null,
          youtubeId: q.youtubeId || null,
          ytStart: q.ytStart || 0,
          ytEnd: q.ytEnd || null,
        })),
        linkedSetlistId: state.linkedSetlistId || null,
        queueLabel: state.queueLabel || null,
        line,
        lineAt,
        unsure: unsent() || unsure,
        inStep: stepTime(),
        expanded: !!state.expanded,
        savedAt: Date.now(),
      }));
    } catch (e) {}
  }

  // The time of the open setlist when this page last had the same songs.
  let inStep = 0;
  function stepTime() {
    const set = state.linkedSetlistId ? loadNamedSetlists()[state.linkedSetlistId] : null;
    if (!set) inStep = 0;
    else if (sameSlugs(set.songs || [], state.queue)) inStep = setlistStamp(set);
    return inStep;
  }

  function loadSavedTrack() {
    try {
      const raw = localStorage.getItem(CONFIG.storageKey);
      if (!raw) return null;
      const s = JSON.parse(raw);
      if (!s || !s.slug) return null;
      if (Date.now() - (s.savedAt || 0) > 1000 * 60 * 60 * 24) return null;
      return s;
    } catch (e) { return null; }
  }

  // ----- cross-device sync (Cloudflare Worker + KV) -----
  // Signed-in members' playlists sync via a tiny KV-backed Worker keyed by
  // Ghost member UUID. Signed-out users get localStorage only.
  let memberUuid = null;
  let memberName = null;
  let pushTimer = null;

  // ----- what the member did here -----
  // A page opens with the playlist this browser kept. The Worker's copy comes a moment
  // later and takes its place. What the member did in that moment used to go with the old
  // list: a song added as the page opened was gone a second later. So every change is
  // noted, and when a copy comes in from the Worker the noted changes are made again on
  // top of it (replay), unless it has them.
  //   put: a song put in, after the song with the slug `after`, or at the end without one
  //   out: the slug of a song taken out
  //   order: every slug in its new place
  //   whole: a whole playlist was chosen here (a setlist opened, a clear). It stands.
  //      over: the slugs of the playlist that it took the place of
  //   saved: the playlist was saved as the setlist with this id
  // And of each: sent, the times of the playlists that went out with it, and held, once the
  // Worker has answered that it has it.
  let noted = [];
  let signedOut = false;
  // Has the Worker told this page what playlist it holds?
  let heard = false;
  // When the read that is on its way began. 0: none is.
  let readingSince = 0;
  let readTurn = 0;
  let readAt = 0;
  let lookedAt = 0;
  const SLEPT_MS = 8 * 1000;
  // The send is waiting for a look at the Worker's copy.
  let sendWaits = false;

  // ----- which playlist was made from which -----
  // Each stored playlist has a time of its own (savedAt) and carries the times of the ones
  // it was made from (`line`, newest last). So a page can tell an old copy (the store can
  // answer with one for up to a minute) from a new one, and whether the device that sent a
  // playlist had this page's list before it. The times are names here: they only have to
  // grow along a line, so one is always later than those before it (laterThan).
  // `line`: the ones that the playlist on this page was made from. It is kept in the browser
  // with the playlist, for the next page.
  let line = [];
  const LINE_MAX = 60;
  // When the newest of them came to this browser, or went out from here.
  let lineAt = 0;
  // Every playlist that this page has shown or sent.
  const known = new Set();
  // The newest one in `line` that the Worker is sure to have had, if all that was done here
  // since is in `noted`. 0: not so. Two lists were joined since, or the page was left before
  // the Worker had answered.
  let agreed = 0;
  // The Worker has had the one of that time. A change that went out with it needs no note
  // from here on, so `agreed` goes along.
  const agree = (at) => { if (agreed > 0 && line.indexOf(at) > line.indexOf(agreed)) agreed = at; };
  const newest = () => line[line.length - 1] || 0;
  // The last playlist that went out from here may not have reached the Worker. The browser
  // keeps this too: a page can be left before the answer.
  let unsure = false;
  const isTime = (t) => typeof t === 'number' && t > 0 && t < 8.64e15;
  const savedTime = (doc) => (isTime(doc.savedAt) ? doc.savedAt : 0);
  const lineOf = (doc) => (Array.isArray(doc.line) ? doc.line.filter(isTime) : []);
  const isOldNews = (doc) => known.has(savedTime(doc)) || line.includes(savedTime(doc));
  const hasTime = (doc, time) => savedTime(doc) === time || lineOf(doc).includes(time);
  function sawThisPage(doc) {
    if (!line.length) return true;
    // So many since then that this page's own has dropped off the end.
    const longAgo = lineOf(doc).length >= LINE_MAX && Math.min(...lineOf(doc)) > newest();
    return hasTime(doc, newest()) || (agreed > 0 && hasTime(doc, agreed)) || longAgo;
  }
  // This page shows or sends that playlist now, or (`joined`) has joined its own to it.
  function remember(doc, joined) {
    const at = savedTime(doc);
    known.add(at);
    line = [...new Set((joined ? line : []).concat(lineOf(doc)))].filter((t) => t !== at).concat(at).slice(-LINE_MAX);
    lineAt = Date.now();
    persistStateNow();
  }
  // A time later than this one. By the clock, unless another device's clock runs ahead:
  // then a random step keeps two devices from choosing the same.
  function laterThan(time) {
    const now = Date.now();
    return now > time ? now : time + 1 + Math.floor(Math.random() * 1000);
  }

  // Does this page show the member's playlist? Not if it opened without one, has not heard
  // from the Worker yet, and the member has chosen no whole one there. Then it sends
  // nothing: that could put one new song over the whole playlist.
  const showsPlaylist = () => heard || line.length > 0 || noted.some((n) => n.whole);
  const maySend = () => !!memberUuid && showsPlaylist();

  // into: the setlist that the playlist was linked to then. The change went into it too.
  // blind: the page did not show the member's playlist yet.
  function noteChange(change) {
    if (signedOut) return;
    change.at = Date.now();
    change.sent = [];
    change.blind = !showsPlaylist();
    noted.push(change);
    if (change.whole || change.out) forgetWaiting(change.out);
    if (change.whole) change.over = slugsKept();
    if (!change.put && !change.out && !change.order) return;
    change.into = loadNamedSetlists()[state.linkedSetlistId] ? state.linkedSetlistId : null;
    if (change.into) noteSetlistChange(change);
  }
  const isFresh = (change) => Date.now() - change.at < 10 * 1000;
  // Does what was done on this page stand over the playlist that came in? If it was done just
  // now, it does. A page that slept, or had no connection, sends late: then the later stands.
  const stands = (change, remote) => isFresh(change) || change.at > savedTime(remote);
  // Is a change that was made here one for the playlist that came in? One made in a setlist
  // is for that setlist only. One made in a list that is no setlist is for no setlist, except
  // a song that was put in
  //   - just now, or on a page that showed nothing yet: there was no time to show the member
  //     that the setlist is open (isForAny), or
  //   - in this very list, which another device has saved as a setlist since (isNamed).
  const isFor = (change, remote) => (change.into ? change.into === linkIn(remote)
    : !linkIn(remote) || (!!change.put && (isForAny(change) || isNamed(remote))));
  const isForAny = (put) => isFresh(put) || !!put.blind;
  const isNamed = (remote) => !state.linkedSetlistId
    && sameSlugs(replay(songsIn(remote), noted.filter((n) => !isIn(remote, n))), state.queue);
  // The playlist as this browser kept it last (persistStateNow comes after noteChange).
  function slugsKept() {
    try { return JSON.parse(localStorage.getItem(CONFIG.storageKey)).queue.map((s) => s.slug); } catch (e) { return []; }
  }
  const unsent = () => noted.some((n) => !n.held);
  const dropHeld = () => { noted = noted.filter((n) => !n.held); };
  const slugsOf = (list) => list.map((s) => s.slug);
  const sameSlugs = (a, b) => a.length === b.length && a.every((s, i) => !!s && !!b[i] && s.slug === b[i].slug);
  const hasSong = (list, slug) => list.some((s) => !!s && s.slug === slug);

  // The songs of `list` with the noted changes made again, in the order they were made.
  function replay(list, changes) {
    const out = list.slice();
    const at = (slug) => out.findIndex((s) => s.slug === slug);
    changes.forEach((c) => {
      if (c.put && at(c.put.slug) < 0) {
        out.splice(c.after === undefined ? out.length : at(c.after) + 1, 0, c.put);
      } else if (c.out && at(c.out) >= 0) {
        out.splice(at(c.out), 1);
      } else if (c.order) {
        const place = (s) => { const i = c.order.indexOf(s.slug); return i < 0 ? c.order.length : i; };
        out.sort((a, b) => place(a) - place(b));
      }
    });
    return out;
  }
  // Two devices changed the same list, and neither had seen what the other did. Every song
  // that either has stays, except those the member took out here: `theirs` with this
  // device's changes made again, and each song that only this device has put back after the
  // song it follows here.
  function joinSongs(theirs, mine, changes) {
    const out = replay(theirs, changes);
    const at = (slug) => out.findIndex((s) => s.slug === slug);
    mine.forEach((s, i) => { if (at(s.slug) < 0) out.splice(i > 0 ? at(mine[i - 1].slug) + 1 : 0, 0, s); });
    return out;
  }

  // null: nobody is signed in. undefined: Ghost did not answer, and the next read asks
  // again. Asked once for a page, and everyone who wants to know waits for the one answer.
  let memberAnswer = null;
  function fetchMemberUuid() {
    if (!memberAnswer) {
      const asked = askWhoIsHere().then((uuid) => {
        if (uuid === undefined && memberAnswer === asked) memberAnswer = null;
        return uuid;
      });
      memberAnswer = asked;
    }
    return memberAnswer;
  }
  async function askWhoIsHere() {
    try {
      const r = await fetch('/members/api/member/', { credentials: 'same-origin' });
      if (r.status >= 500) return undefined;
      if (r.status === 204 || !r.ok) return null;
      const d = await r.json();
      memberUuid = (d && d.uuid) || null;
      memberName = (d && (d.name || d.firstname)) || null;
      return memberUuid;
    } catch (e) { return undefined; }
  }

  // null: the Worker holds no playlist for this member. undefined: it did not answer.
  async function fetchRemotePlaylist(uuid) {
    try {
      const r = await fetch(`${CONFIG.syncUrl}/playlist/${uuid}`);
      if (!r.ok) return undefined;
      const txt = await r.text();
      if (!txt || txt === 'null') return null;
      const doc = JSON.parse(txt);
      return doc && Array.isArray(doc.queue) ? doc : null;
    } catch (e) { return undefined; }
  }

  function buildSyncPayload() {
    return {
      // Which saved setlist this playlist is linked to. See applyRemoteQueue.
      linkedSetlistId: state.linkedSetlistId || null,
      // An intro list, a songbook or a shared list. See joinRemoteQueue.
      ready: (!state.linkedSetlistId && !!state.queueLabel) || undefined,
      queue: state.queue.map(setlistSong),
      line,
      savedAt: laterThan(Math.max(0, ...line)),
    };
  }

  function pushPlaylistNow() {
    if (pushTimer) { clearTimeout(pushTimer); pushTimer = null; }
    sendWaits = false;
    if (!memberUuid) return;
    const doc = buildSyncPayload();
    const sent = noted.slice();
    sent.forEach((n) => { n.sent.push(doc.savedAt); });
    unsure = true;
    remember(doc);
    try {
      fetch(`${CONFIG.syncUrl}/playlist/${memberUuid}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(doc),
        keepalive: true,
      }).then((r) => {
        if (!r.ok) return;
        sent.forEach((n) => { n.held = true; });
        agree(doc.savedAt);
        if (newest() === doc.savedAt) {
          agreed = doc.savedAt;
          unsure = false;
          persistStateNow();
        }
        // An answer that is on its way may be older than this. It needs the notes still.
        if (!readingSince) dropHeld();
      }).catch(() => {});
    } catch (e) {}
  }

  function schedulePush() {
    if (!memberUuid) return;
    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = setTimeout(sendPlaylist, 2000);
  }

  // Looks at the Worker's copy, then sends. Another device may have changed the playlist
  // since this page last looked (takeIn). If a look is on its way already, the send waits
  // for it, eight seconds at most.
  function sendPlaylist() {
    if (isReading()) {
      pushTimer = setTimeout(sendPlaylist, 250);
      return;
    }
    pushTimer = null;
    sendWaits = true;
    syncFromRemote(true);
  }
  const isReading = () => readingSince > 0 && Date.now() - readingSince < 8000;

  // Leaving the page with a change still waiting: there is no time to look first, so the
  // playlist goes as it stands, if it may.
  function sendOnLeaving() {
    if ((pushTimer || sendWaits) && maySend()) pushPlaylistNow();
  }
  // Whether it arrives, this page does not learn. So the songs put in that no setlist has
  // wait in the browser too, with those that an earlier page left and no page has put in yet.
  // The next page puts them in if they never got there.
  function waitingSongs() {
    try {
      const kept = JSON.parse(localStorage.getItem(CONFIG.waitingKey));
      return kept && Array.isArray(kept.songs) ? kept : null;
    } catch (e) { return null; }
  }
  function leaveWaitingSongs() {
    const songs = noted.filter((n) => n.put && !n.held && !n.into && inPlaylist(n.put.slug) >= 0)
      .map((n) => Object.assign(setlistSong(n.put), { sent: n.sent, at: n.at, blind: n.blind }));
    if (!songs.length) return;
    const before = waitingSongs();
    const kept = { uuid: memberUuid || (before && before.uuid) || null, songs: before ? before.songs.concat(songs) : songs };
    try { localStorage.setItem(CONFIG.waitingKey, JSON.stringify(kept)); } catch (e) {}
  }
  // The member took this song out since, or (no slug) chose a whole playlist.
  function forgetWaiting(slug) {
    const kept = waitingSongs();
    if (!kept) return;
    kept.songs = kept.songs.filter((s) => !!slug && s.slug !== slug);
    try { localStorage.setItem(CONFIG.waitingKey, JSON.stringify(kept)); } catch (e) {}
  }
  function putInWaitingSongs(uuid, remote) {
    const kept = waitingSongs();
    try { localStorage.removeItem(CONFIG.waitingKey); } catch (e) {}
    if (!kept || (kept.uuid && kept.uuid !== uuid)) return;
    const missing = kept.songs.filter((s) => Array.isArray(s.sent) && Date.now() - s.at < 24 * 60 * 60 * 1000
      && !(remote && (isIn(remote, s) || (hasSong(songsIn(remote), s.slug) && inPlaylist(s.slug) >= 0)))
      // A setlist that another device has opened since is not the one it was meant for.
      && (!state.linkedSetlistId || !remote || (isForAny(s) && s.at > savedTime(remote))));
    if (!missing.length) return;
    tracksFrom(missing).forEach((t) => {
      if (inPlaylist(t.slug) < 0) state.queue.push(t);
      noteChange({ put: t });
    });
    persistStateNow();
    schedulePush();
    syncLinkedSetlist();
    renderQueue();
    renderCardButtons();
  }

  const linkIn = (doc) => ('linkedSetlistId' in doc ? doc.linkedSetlistId || null : state.linkedSetlistId || null);
  const songsIn = (doc) => doc.queue.filter((q) => !!q && typeof q.slug === 'string' && q.slug);

  // A playlist from the Worker takes the place of the one in this browser. The player
  // writes every change to a linked playlist back into its saved setlist
  // (syncLinkedSetlist), so a playlist must never stay linked to a setlist it did not
  // come from: the next song added would write its songs over that setlist. Two rules
  // see to that.
  //   1. The link comes with the playlist. If the playlist names a setlist, that is the
  //      link. A playlist from a player too old to name one keeps this browser's link.
  //   2. The link holds only if that setlist is in this browser and has the same songs,
  //      in the same order, as the playlist. Otherwise the playlist is linked to nothing.
  //      One more case holds: the setlist came in just now, was changed after the playlist
  //      was sent, and has every song of it. It is ahead (a page can end between storing
  //      the one and the other), and the page shows the setlist.
  // When the link holds, the songs are taken from the setlist itself and not from the
  // playlist, so nothing else a playlist carries (titles, audio addresses) can reach a
  // setlist. The playlist route does not check who is asking, so what arrives here may
  // not be what this member's own browser sent.
  //
  // What the member did here in the meantime is made again on top of it. If that puts the
  // songs of the setlist this page is linked to back in place, the page's link stands: the
  // change is in that setlist already. A change that went into another setlist than the one
  // the Worker's playlist is linked to stays there.
  //
  // cameBack: this page has shown a playlist from the Worker before. It keeps the one it has
  // if it is playing a song that the other lacks, or if the device that sent the other had
  // not seen its songs, and they are in no setlist or in the same one. Then the two are
  // joined, if they can be.
  //
  // Returns whether the Worker needs the result, or null if nothing was taken over.
  function applyRemoteQueue(remote, cameBack) {
    const on = state.queue[state.currentIdx] || null;
    const incoming = songsIn(remote);
    const linkId = linkIn(remote);
    const sets = loadNamedSetlists();
    const setOf = (id) => (typeof id === 'string' && sets[id] && Array.isArray(sets[id].songs) ? sets[id] : null);
    const set = setOf(linkId);
    const isAhead = () => setlistsSyncedAt >= readAt && setlistStamp(set) > savedTime(remote)
      && incoming.every((s) => hasSong(set.songs, s.slug));
    const isThatSetlist = !!set && (sameSlugs(set.songs, incoming) || isAhead());
    const theirs = isThatSetlist ? set.songs : incoming;
    // The playlist this browser already has, linked to the same setlist: leave it be. It
    // holds what this browser has itself learned about each song, such as where its audio
    // is, and a song that is playing goes on across pages.
    if ((isThatSetlist || cameBack) && (state.linkedSetlistId || null) === linkId && sameSlugs(state.queue, theirs)) {
      take(remote);
      return !sameSlugs(theirs, incoming);
    }
    const changes = noted.filter((n) => isFor(n, remote) && !isIn(remote, n));
    const next = replay(tracksFrom(theirs), changes);
    const at = on ? next.findIndex((t) => t.slug === on.slug) : -1;
    if (cameBack) {
      const unseen = !sawThisPage(remote) && state.queue.length > 0 && !state.queueLabel;
      if (unseen && isThatSetlist && state.linkedSetlistId === linkId) {
        showSongs(joinSongs(tracksFrom(theirs), state.queue, changes));
        remember(remote, true);
        agreed = 0;
        syncLinkedSetlist(true);
        return true;
      }
      if ((unseen && !state.linkedSetlistId) || (!!on && at < 0 && isOn())) {
        return joinRemoteQueue(remote, changes) ? unseen && !sameSlugs(state.queue, incoming) : null;
      }
    }
    if (at >= 0) next[at] = on;
    const own = noted.length ? setOf(state.linkedSetlistId) : null;
    if (!sameSlugs(state.queue, next)) state.queueLabel = null;
    state.queue = next;
    state.currentIdx = at;
    if (!(own && sameSlugs(own.songs, next))) {
      state.linkedSetlistId = isThatSetlist ? linkId : null;
      if (isThatSetlist && !sameSlugs(next, theirs)) syncLinkedSetlist(true);
    }
    take(remote);
    renderQueue();
    renderCardButtons();
    if (state.currentIdx < 0) renderTrack();
    return !sameSlugs(next, incoming);
  }
  // The page shows this playlist now, with the changes that it lacks on top.
  function take(remote) {
    agreed = savedTime(remote);
    unsure = false;
    remember(remote);
  }
  // Has this playlist a change that was made here? It has if it was made from one that went
  // out with it. If the change is not to be seen in it, another device undid it.
  const isIn = (doc, change) => change.sent.some((time) => hasTime(doc, time));

  function tracksFrom(songs) {
    const cardBySlug = new Map(state.cardsOnPage.map(c => [c.slug, c]));
    return songs.map(sq => {
      const card = cardBySlug.get(sq.slug);
      const audioUrl = (card && card.audioUrl) || sq.audioUrl || null;
      const youtubeId = sq.youtubeId || null;
      const hasYtTimestamp = youtubeId && (sq.ytStart != null);
      return {
        slug: sq.slug,
        title: sq.title,
        isPaid: !!sq.isPaid,
        isMembers: !!sq.isMembers,
        audioUrl,
        youtubeId,
        ytStart: sq.ytStart || 0,
        ytEnd: sq.ytEnd || null,
        loaded: !!audioUrl || hasYtTimestamp,
        cardEl: card ? card.cardEl : null,
      };
    });
  }

  // Songs in a playlist that is no saved setlist are nowhere else. So if both are of that
  // kind they are joined, and every song stays. A list that was ready made (an intro list, a
  // songbook, a shared one) can be had again, and is not joined.
  function joinRemoteQueue(remote, changes) {
    if (state.linkedSetlistId || linkIn(remote) || remote.ready) return false;
    showSongs(joinSongs(tracksFrom(songsIn(remote)), state.queue, changes));
    agreed = 0;
    unsure = false; // If the joined list has to go out, that sets it again.
    remember(remote, true);
    return true;
  }

  // Puts these songs in the playlist. This page's own copy of a song stands, so the song
  // that is on goes on.
  function showSongs(tracks) {
    const on = state.queue[state.currentIdx] || null;
    const own = new Map(state.queue.concat(on || []).map((t) => [t.slug, t]));
    state.queue = tracks.map((t) => own.get(t.slug) || t);
    state.currentIdx = on ? state.queue.indexOf(on) : -1;
    persistStateNow();
    renderQueue();
    renderCardButtons();
    if (state.currentIdx < 0) renderTrack();
  }

  // The same comparison, made when the setlists arrive from the Worker (exchangeSetlists).
  // Another device may have changed or deleted the setlist this page's playlist is linked
  // to. The playlist on the page is then no longer that setlist, and the next change here
  // would write this page's songs over the other device's. So the page shows the setlist as
  // it is now, if it still holds every song on the page, or if it was made from the copy on
  // the page (`madeFromThis`): then a song that it lacks was taken out. Otherwise, or if the
  // song that is playing was taken out, the playlist is linked to nothing, and a change to
  // it goes into no setlist.
  // `onlyLook`: the setlist may have been changed elsewhere in this browser (keepInStep).
  // Nothing is sent then. And if it is not sure that it was made from the copy on the page,
  // and it lacks a song of the page, all stays as it is.
  function followLinkedSetlist(madeFromThis, onlyLook) {
    const id = state.linkedSetlistId;
    if (!id) return;
    const set = loadNamedSetlists()[id];
    const songs = set && Array.isArray(set.songs) ? set.songs.filter((s) => !!s && !!s.slug) : null;
    if (songs && sameSlugs(songs, state.queue)) return;
    const on = state.queue[state.currentIdx];
    const playsOther = !!on && !!songs && !hasSong(songs, on.slug) && isOn();
    if (songs && !playsOther && (madeFromThis || state.queue.every((t) => hasSong(songs, t.slug)))) {
      unsure = true; // The Worker may still have the playlist as it was.
      showSongs(tracksFrom(songs));
      // While a read is on its way, what the Worker answers decides (takeIn).
      if (!onlyLook && !readingSince) schedulePush();
      return;
    }
    if (onlyLook && !(madeFromThis && playsOther)) return;
    state.linkedSetlistId = null;
    state.queueLabel = null;
    persistStateNow();
    renderQueue();
  }
  // Every change here goes into the open setlist at once. So if it has other songs than this
  // page, it was changed elsewhere in this browser: in another window, or on a page that the
  // member has been to since.
  function keepInStep() {
    const set = loadNamedSetlists()[state.linkedSetlistId];
    followLinkedSetlist(!!set && inStep > 0 && madeFrom(set, inStep), true);
  }
  // Is a song playing, or about to?
  const isOn = () => isCurrentlyPlaying() || barEl.classList.contains('is-loading');

  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  // While the member is moving a song in the list, the list must not change under their
  // hand. Waits until they let go, eight seconds at most.
  async function handsOff() {
    for (let i = 0; i < 40 && window.Sortable && window.Sortable.active; i++) await pause(200);
  }

  // Asks the Worker what it holds: when the page opens, when the member comes back to it,
  // and before each send (`sending`). No answer: once more, three seconds later. An answer
  // that took very long is out of date: the page slept, with the lid shut or the phone
  // locked. Then it asks again too.
  async function syncFromRemote(sending, again) {
    const turn = ++readTurn;
    const uuid = await fetchMemberUuid();
    if (uuid === null) {
      signedOut = true;
      noted = [];
      line = [];
      try { localStorage.removeItem(CONFIG.waitingKey); } catch (e) {}
    }
    if (!uuid || turn !== readTurn) return;
    readingSince = readAt = lookedAt = Date.now();
    const atMost = (ms, answer) => Promise.race([answer, pause(ms)]);
    // The setlists come first, so that a playlist linked to a setlist is compared with
    // that setlist as it stands now (applyRemoteQueue). The wait is capped: a slow
    // exchange must not hold the playlist back.
    const askSetlists = () => syncSetlistsFromRemote(uuid).catch(() => {});
    let setlists = !sending || state.linkedSetlistId || setlistsPushTimer ? askSetlists() : null;
    const asked = fetchRemotePlaylist(uuid);
    const remote = await (sending ? atMost(4000, asked) : heard ? atMost(SLEPT_MS, asked) : asked);
    // Another device has opened a setlist, or saved this list as one.
    if (!setlists && remote && linkIn(remote)) setlists = askSetlists();
    await atMost(3000, setlists);
    await handsOff();
    if (turn !== readTurn) return;
    if (!again && Date.now() - readAt > SLEPT_MS + 3500) return syncFromRemote(sending, true);
    readingSince = 0;
    if (remote === undefined) lookedAt = 0; // The next sign of the member asks again.
    if (remote === undefined && !again && sending) {
      if (pushTimer) clearTimeout(pushTimer);
      pushTimer = setTimeout(() => { pushTimer = null; syncFromRemote(true, true); }, 3000);
      return;
    }
    // A page that opens and got no answer. Or the playlist is a saved setlist, the setlists
    // did not come in, and the member has put a song in already: sent now, the playlist
    // would go without its setlist, and be a custom one on every device. A page that has no
    // playlist to show yet shows its songs meanwhile.
    const noSetlist = !!remote && !!linkIn(remote) && setlistsSyncedAt < readAt && unsent();
    if (!heard && !again && (remote === undefined || noSetlist)) {
      if (remote && !showsPlaylist()) applyRemoteQueue(remote);
      sendWaits = unsent();
      setTimeout(() => { if (!heard && !readingSince) syncFromRemote(false, true); }, 3000);
      return;
    }
    takeIn(remote, sending);
    dropHeld();
    if (remote !== undefined && !sending) putInWaitingSongs(uuid, remote);
  }

  // What to do with the answer. This page's playlist stays as it is if
  //   - the Worker's copy is one it knows, which is so when no other device is in play,
  //   - the page opens, and its playlist was made from the Worker's copy: that is an old copy,
  //     or what was done here since did not arrive, and goes out again,
  //   - the member has just chosen a whole playlist here,
  //   - the page is in use, and a saved setlist is open here or on the other device (one that
  //     is open on both was joined with the setlists a moment ago), or
  //   - the page came back, and the Worker's playlist is a setlist that did not come in.
  // Else it takes the Worker's playlist, and makes the member's own changes again on top.
  function takeIn(remote, sending) {
    const first = !heard;
    if (remote === undefined) {
      // No answer. A change made here still goes, if it may.
      if ((sending || unsent()) && maySend()) pushPlaylistNow();
      else sendWaits = false;
      return;
    }
    heard = true;
    if (!remote) {
      if (sending || state.queue.length > 0) pushPlaylistNow();
      return;
    }
    const linkId = linkIn(remote);
    const at = savedTime(remote);
    // A change that is in the Worker's copy did arrive, also if the answer to it was lost.
    noted.forEach((n) => { if (isIn(remote, n)) n.held = true; });
    agree(line.filter((t) => hasTime(remote, t)).pop());
    // Is the playlist on this page the Worker's very list?
    const isIt = () => (state.linkedSetlistId || null) === linkId && sameSlugs(state.queue, songsIn(remote));
    // Was it made from the Worker's, and is it newer? Then the Worker answered with an old copy,
    // or lacks what was done here. That goes out again if it is not sure to have arrived, or if
    // the Worker has the old one still after two minutes.
    const isNewer = line.includes(at) && (at !== newest() || (unsure && !isIt()));
    const goesAgain = isNewer && (unsure || Date.now() - lineAt > 2 * 60 * 1000);
    if (first ? !isNewer : !isOldNews(remote)) {
      const mine = noted.filter((n) => !isIn(remote, n));
      if (takeInMore(remote, mine)) return;
      const chosen = mine.filter((n) => n.whole || (n.saved && !first));
      const inUse = sending && !first;
      // A change that would go with this page's list. A page in use stands. One that slept, or
      // had no connection, stands if what was done there is later than the other device's list.
      const wouldGo = (n) => !n.held && !n.blind && !n.saved && !(n.put && isNamed(remote))
        && (inUse || (!n.into && !isFresh(n) && n.at > at));
      const stays = chosen.some((n) => stands(n, remote))
        || (!chosen.length && ((state.linkedSetlistId || null) === linkId ? inUse && !!linkId : mine.some(wouldGo)))
        || (!first && !!linkId && setlistsSyncedAt < readAt);
      const result = stays ? null : applyRemoteQueue(remote, !first);
      if (result !== null) {
        if (result || (!isIt() && (sending || unsent()))) pushPlaylistNow();
        else if (isIt()) { // Then there is nothing to send.
          noted = [];
          if (pushTimer) clearTimeout(pushTimer);
          pushTimer = null;
        }
        sendWaits = false;
        return;
      }
      // A list that was chosen over songs that this page had all shown has seen that list too.
      if (chosen.some((n) => n.whole && songsIn(remote).every((s) => n.over.includes(s.slug)))) {
        remember(remote, true);
        agreed = 0;
      }
    }
    if (sending || unsent() || goesAgain) pushPlaylistNow();
  }

  // The list on this page was saved as a setlist just now. Another device had put songs in it
  // that this page had not shown yet. They would be nowhere: they go into the setlist too, if
  // that device had this page's list before it.
  function takeInMore(remote, mine) {
    if (linkIn(remote) || remote.ready || !line.length || !sawThisPage(remote) || mine.some((n) => n.whole)
      || !mine.some((n) => n.saved && n.saved === state.linkedSetlistId)) return false;
    const all = replay(tracksFrom(songsIn(remote)), mine);
    if (all.length <= state.queue.length || !state.queue.every((t) => hasSong(all, t.slug))) return false;
    showSongs(joinSongs(state.queue, all, []));
    remember(remote, true);
    agreed = 0;
    syncLinkedSetlist(true);
    pushPlaylistNow();
    return true;
  }

  // A page that stays open learns nothing from the member's other devices. So it asks again
  // when the member comes back to it: not within 15 seconds of the last time, but always
  // when the Back button brings an old page back (`atOnce`).
  function readOnReturn(atOnce) {
    if (document.visibilityState !== 'visible') return;
    keepInStep();
    if (signedOut || isReading()) return;
    if (!atOnce && Date.now() - lookedAt < 15 * 1000) return;
    syncFromRemote();
  }

  // ----- card scan (separate from the user's playlist) -----
  // Scans the current DOM for song cards so we know where to render the
  // `+` / `✓` buttons. Does NOT populate the playback queue — the user's
  // playlist (state.queue) is curated by clicking those buttons.
  function scanCards() {
    const items = [];
    const seen = new Set();

    // Single-post page: real audio card (already-decoded URL, no fetch needed)
    $$('.kg-audio-card').forEach(card => {
      const a = card.querySelector('audio');
      const t = card.querySelector('.kg-audio-title');
      if (!a || !a.src) return;
      const slug = slugFromHref(location.pathname) || a.src;
      if (seen.has(slug)) return;
      seen.add(slug);
      items.push({
        slug,
        title: (t && t.textContent.trim()) || document.title,
        audioUrl: a.src,
        isPaid: false, isMembers: false,
        loaded: true,
        cardEl: card,
      });
    });

    // Feed pages: article.feed.post (or .feed) cards.
    // `tag-library` is the canonical "all songs" tag on this site — present
    // on every song, regardless of whether the universal `tag-songs` got
    // detached during the duplicate-tag cleanup. Filtering by library is
    // safer than filtering by songs.
    $$('article.feed.post, article.post-card, article.feed').forEach(card => {
      if (!card.matches('.tag-library, .tag-songs, .tag-songs-2')) return;
      // Source theme's `.u-permalink` is the canonical post link covering
      // each card. Using a bare `a[href]` selector grabs the first link in
      // the article, which may be an inline tag link (e.g. /tag/originals/)
      // and gives a wrong slug.
      const link = card.querySelector('a.u-permalink') || card.querySelector('a[href]:not([href*="/tag/"]):not([href*="/author/"])');
      const titleEl = card.querySelector('.feed-title, .post-card-title, h2, h3, .gh-card-title');
      if (!link || !titleEl) return;
      const slug = slugFromHref(link.getAttribute('href'));
      if (!slug || slug.startsWith('tag/') || slug.startsWith('author/') || seen.has(slug)) return;
      seen.add(slug);
      items.push({
        slug,
        title: cleanTitle(titleEl),
        audioUrl: null,
        isPaid: !!card.querySelector('.feed-visibility-paid'),
        isMembers: !!card.querySelector('.feed-visibility-members'),
        loaded: false,
        cardEl: card,
      });
    });

    return items;
  }

  // ----- Replace Ghost's audio card with a clean single-button row.
  // Ghost's audio card has its own JS-rendered transport (scrubber,
  // speed, volume) that fights the bar at the bottom. We hide the
  // whole .kg-audio-card and insert a simpler row that just says
  // "▶ Western Wind w Belfast Bagaduce Community Chorus" — tap to
  // add+play through the bar. Skip-once via data-mmp-simplified.
  function simplifyAudioCards() {
    $$('.kg-audio-card').forEach((card, i) => {
      if (card.dataset.mmpSimplified === '1') return;
      const titleEl = card.querySelector('.kg-audio-title');
      const titleText = (titleEl && titleEl.textContent.trim()) || 'Audio';
      const audio = card.querySelector('audio');
      const audioUrl = (audio && audio.src) || '';
      const slug = slugFromHref(location.pathname) || ('audio-' + i);
      const wrap = document.createElement('div');
      wrap.className = 'mmp-simple-audio-wrapper';
      const box = document.createElement('div');
      box.className = 'mmp-simple-audio';
      box.dataset.slug = slug;
      const playBtn = document.createElement('button');
      playBtn.className = 'mmp-simple-audio-play';
      playBtn.type = 'button';
      playBtn.dataset.slug = slug;
      playBtn.dataset.audioUrl = audioUrl;
      playBtn.dataset.title = titleText;
      playBtn.setAttribute('aria-label', 'Play');
      playBtn.innerHTML = '<span class="mmp-simple-audio-icon">' + ICONS.play + '</span>';
      playBtn.addEventListener('click', handleSimpleAudioClick);
      box.appendChild(playBtn);
      const titleSpan = document.createElement('span');
      titleSpan.className = 'mmp-simple-audio-title';
      titleSpan.textContent = titleText;
      box.appendChild(titleSpan);
      const addBtn = document.createElement('button');
      addBtn.className = 'mmp-simple-audio-add';
      addBtn.type = 'button';
      addBtn.dataset.slug = slug;
      addBtn.dataset.audioUrl = audioUrl;
      addBtn.dataset.title = titleText;
      addBtn.setAttribute('aria-label', 'Add to playlist');
      addBtn.innerHTML = '<span class="mmp-simple-audio-add-icon">+</span>' +
        '<span class="mmp-simple-audio-add-label">Add to playlist</span>';
      addBtn.addEventListener('click', handleSimpleAudioAddClick);
      box.appendChild(addBtn);
      wrap.appendChild(box);
      card.parentNode.insertBefore(wrap, card);
      card.dataset.mmpSimplified = '1';
    });
    refreshSimpleAudioState();
  }

  function cardFromSimpleBtn(btn) {
    const slug = btn.dataset.slug;
    let card = state.cardsOnPage.find(c => c.slug === slug);
    if (!card) {
      card = {
        slug,
        title: btn.dataset.title || 'Audio',
        audioUrl: btn.dataset.audioUrl || null,
        isPaid: false, isMembers: false,
        loaded: !!btn.dataset.audioUrl,
        cardEl: btn.closest('.mmp-simple-audio-wrapper'),
      };
    }
    return card;
  }

  function handleSimpleAudioClick(e) {
    e.preventDefault();
    e.stopPropagation();
    const btn = e.currentTarget;
    const slug = btn.dataset.slug;
    const existingIdx = inPlaylist(slug);
    // If this is the currently playing track, toggle play/pause —
    // matches the bar's behavior so users can pause from either spot.
    if (existingIdx >= 0 && existingIdx === state.currentIdx) {
      flipPlayIconsOptimistic(!isCurrentlyPlaying());
      requestAnimationFrame(togglePlay);
      return;
    }
    if (existingIdx >= 0) {
      flipPlayIconsOptimistic(true);
      const idxCopy = existingIdx;
      requestAnimationFrame(() => playIdx(idxCopy));
      return;
    }
    playNowCutInLine(cardFromSimpleBtn(btn));
  }

  function handleSimpleAudioAddClick(e) {
    e.preventDefault();
    e.stopPropagation();
    const btn = e.currentTarget;
    if (inPlaylist(btn.dataset.slug) >= 0) {
      showToast('Already in playlist');
      return;
    }
    addToPlaylist(cardFromSimpleBtn(btn));
  }

  // "Cut in line" semantics: insert this song right after the currently
  // playing track (or at position 0 if the queue is empty) and start
  // playing immediately. The rest of the queue is preserved and resumes
  // after this song finishes. Distinct from addToPlaylist, which only
  // appends and auto-starts when the queue was empty.
  const noteCutIn = (i) => noteChange({ put: state.queue[i], after: i > 0 ? state.queue[i - 1].slug : null });
  function playNowCutInLine(card) {
    if (!card) return;
    const insertAt = state.currentIdx >= 0
      ? Math.min(state.currentIdx + 1, state.queue.length)
      : 0;
    state.queue.splice(insertAt, 0, {
      slug: card.slug,
      title: card.title,
      isPaid: !!card.isPaid,
      isMembers: !!card.isMembers,
      audioUrl: card.audioUrl || null,
      loaded: !!card.audioUrl,
      cardEl: card.cardEl,
    });
    noteCutIn(insertAt);
    if (state.queueLabel) state.queueLabel = null;
    persistStateNow();
    schedulePush();
    syncLinkedSetlist();
    renderQueue();
    renderCardButtons();
    flipPlayIconsOptimistic(true);
    requestAnimationFrame(() => playIdx(insertAt));
    showToast('Now playing: ' + card.title);
  }

  function refreshSimpleAudioState() {
    const currentSlug = state.currentIdx >= 0 && state.queue[state.currentIdx]
      ? state.queue[state.currentIdx].slug : null;
    const playing = isCurrentlyPlaying();
    $$('.mmp-simple-audio').forEach(box => {
      const slug = box.dataset.slug;
      const isCurrent = !!slug && slug === currentSlug;
      box.classList.toggle('is-current', isCurrent);
    });
    $$('.mmp-simple-audio-play').forEach(btn => {
      const slug = btn.dataset.slug;
      const isCurrent = !!slug && slug === currentSlug;
      const iconEl = btn.querySelector('.mmp-simple-audio-icon');
      if (iconEl) {
        const want = (isCurrent && playing) ? ICONS.pause : ICONS.play;
        // Only write innerHTML if it changed — every SVG swap inside
        // .gh-content otherwise wakes the MutationObserver, which
        // schedules a rebuild, which calls us again. Feedback loop.
        if (iconEl.innerHTML !== want) iconEl.innerHTML = want;
      }
      const label = (isCurrent && playing) ? 'Pause' : 'Play';
      if (btn.getAttribute('aria-label') !== label) {
        btn.setAttribute('aria-label', label);
      }
    });
    $$('.mmp-simple-audio-add').forEach(btn => {
      const slug = btn.dataset.slug;
      const inQueue = !!slug && inPlaylist(slug) >= 0;
      btn.classList.toggle('is-in-playlist', inQueue);
      const labelEl = btn.querySelector('.mmp-simple-audio-add-label');
      const iconEl = btn.querySelector('.mmp-simple-audio-add-icon');
      const wantLabel = inQueue ? 'In playlist' : 'Add to playlist';
      const wantIcon = inQueue ? '\u2713' : '+';
      if (labelEl && labelEl.textContent !== wantLabel) labelEl.textContent = wantLabel;
      if (iconEl && iconEl.textContent !== wantIcon) iconEl.textContent = wantIcon;
      const aria = inQueue ? 'In playlist' : 'Add to playlist';
      if (btn.getAttribute('aria-label') !== aria) btn.setAttribute('aria-label', aria);
    });
  }

  function isCurrentlyPlaying() {
    if (typeof currentSourceIsYt === 'function' && currentSourceIsYt()) {
      return isYtPlaying();
    }
    // Match the bar's main play button check exactly. Earlier
    // versions also required currentTime>0, which left icons stuck
    // on ▶ for the first frame after a fresh play.
    return !!(audio && !audio.paused);
  }

  function refreshQueuePlayIcons() {
    if (!barEl) return;
    const playing = isCurrentlyPlaying();
    $$('.mmp-queue-item .mmp-queue-play', barEl).forEach(btn => {
      const idx = parseInt(btn.dataset.idx, 10);
      const isCurrent = idx === state.currentIdx;
      const want = (isCurrent && playing) ? ICONS.pause : ICONS.play;
      if (btn.innerHTML !== want) btn.innerHTML = want;
      const label = (isCurrent && playing) ? 'Pause' : 'Play';
      if (btn.getAttribute('aria-label') !== label) {
        btn.setAttribute('aria-label', label);
      }
    });
  }

  // Optimistic UI: flip every play/pause icon synchronously to the
  // intended state, before audio.play()'s "play" event round-trips.
  // The audio event handlers will re-run refresh* and reconcile if
  // playback ultimately fails (autoplay block, network error, etc).
  function flipPlayIconsOptimistic(willBePlaying) {
    const currentSlug = state.currentIdx >= 0 && state.queue[state.currentIdx]
      ? state.queue[state.currentIdx].slug : null;
    $$('.mmp-simple-audio').forEach(btn => {
      const slug = btn.dataset.slug;
      const isCurrent = !!slug && slug === currentSlug;
      const iconEl = btn.querySelector('.mmp-simple-audio-icon');
      if (iconEl) {
        const want = (isCurrent && willBePlaying) ? ICONS.pause : ICONS.play;
        if (iconEl.innerHTML !== want) iconEl.innerHTML = want;
      }
    });
    if (barEl) {
      $$('.mmp-queue-item .mmp-queue-play', barEl).forEach(btn => {
        const idx = parseInt(btn.dataset.idx, 10);
        const isCurrent = idx === state.currentIdx;
        const want = (isCurrent && willBePlaying) ? ICONS.pause : ICONS.play;
        if (btn.innerHTML !== want) btn.innerHTML = want;
      });
      const mainBtn = $('.mmp-btn-play', barEl);
      if (mainBtn) {
        const want = willBePlaying ? ICONS.pause : ICONS.play;
        if (mainBtn.innerHTML !== want) mainBtn.innerHTML = want;
      }
    }
  }

  // ----- playlist mutations -----
  function inPlaylist(slug) {
    return state.queue.findIndex(t => t.slug === slug);
  }

  function pushCardToQueue(card) {
    if (!card || inPlaylist(card.slug) >= 0) return false;
    state.queue.push({
      slug: card.slug,
      title: card.title,
      isPaid: !!card.isPaid,
      isMembers: !!card.isMembers,
      audioUrl: card.audioUrl || null,
      loaded: !!card.audioUrl,
      cardEl: card.cardEl,
    });
    noteChange({ put: state.queue[state.queue.length - 1] });
    return true;
  }

  // ---- YouTube injection (Atlas → Player) ----
  // The queue's existing YouTube path (see playIdx) already handles items with
  // youtubeId. These helpers build such items from an external caller — the
  // atlas popups and any other page that wants to hand a video to the
  // transport bar.
  function pushYouTubeToQueue(opts) {
    if (!opts || !opts.videoId) return false;
    const slug = 'yt:' + opts.videoId + (opts.startSec ? ('@' + opts.startSec) : '');
    if (inPlaylist(slug) >= 0) return false;
    state.queue.push({
      slug: slug,
      title: opts.label || ('YouTube: ' + opts.videoId),
      isPaid: false,
      isMembers: false,
      audioUrl: null,
      loaded: true,
      youtubeId: opts.videoId,
      ytStart: opts.startSec || 0,
      ytEnd: opts.endSec || null,
      sourceUrl: opts.sourceUrl || null,
    });
    noteChange({ put: state.queue[state.queue.length - 1] });
    return true;
  }

  function addYouTubeToPlaylist(opts) {
    const wasEmpty = state.queue.length === 0;
    if (!pushYouTubeToQueue(opts)) {
      showToast('Already in playlist');
      return;
    }
    if (state.queueLabel) state.queueLabel = null;
    persistStateNow();
    schedulePush();
    syncLinkedSetlist();
    renderQueue();
    renderCardButtons();
    if (wasEmpty) {
      playIdx(0);
      showToast('Now playing: ' + (opts.label || 'YouTube video'));
    } else {
      showToast('Added: ' + (opts.label || 'YouTube video'));
    }
  }

  function playYouTubeNow(opts) {
    if (!opts || !opts.videoId) return;
    const insertAt = state.currentIdx >= 0
      ? Math.min(state.currentIdx + 1, state.queue.length)
      : 0;
    const slug = 'yt:' + opts.videoId + (opts.startSec ? ('@' + opts.startSec) : '');
    // If already in queue, just jump to it
    const existingIdx = inPlaylist(slug);
    if (existingIdx >= 0) {
      playIdx(existingIdx);
      showToast('Now playing: ' + (opts.label || 'YouTube video'));
      return;
    }
    state.queue.splice(insertAt, 0, {
      slug: slug,
      title: opts.label || ('YouTube: ' + opts.videoId),
      isPaid: false,
      isMembers: false,
      audioUrl: null,
      loaded: true,
      youtubeId: opts.videoId,
      ytStart: opts.startSec || 0,
      ytEnd: opts.endSec || null,
      sourceUrl: opts.sourceUrl || null,
    });
    noteCutIn(insertAt);
    if (state.queueLabel) state.queueLabel = null;
    persistStateNow();
    schedulePush();
    syncLinkedSetlist();
    renderQueue();
    renderCardButtons();
    flipPlayIconsOptimistic(true);
    requestAnimationFrame(() => playIdx(insertAt));
    showToast('Now playing: ' + (opts.label || 'YouTube video'));
  }

  // Public API on window so any page (including cross-origin iframes via
  // postMessage below) can hand videos to the player.
  window.MMP = window.MMP || {};
  window.MMP.playYouTubeNow = playYouTubeNow;
  window.MMP.addYouTubeToQueue = addYouTubeToPlaylist;
  window.MMP.isReady = () => true;

  // ---- Songs from a list the theme draws ----
  // A song is { slug, title }. The caller leaves out songs this reader can't open.
  const songItem = (song, media) => ({
    slug: song.slug, title: song.title, isPaid: false, isMembers: false,
    audioUrl: (media && media.audioUrl) || null,
    youtubeId: (media && media.youtubeId) || null,
    ytStart: (media && media.startSeconds) || 0,
    ytEnd: (media && media.endSeconds) || null,
    loaded: !!(media && (media.audioUrl || media.youtubeId)), cardEl: null,
  });

  // Plays one song now, or pauses it if it is the one playing. The rest of the playlist stays.
  async function playSong(song) {
    const at = inPlaylist(song.slug);
    if (at >= 0 && at === state.currentIdx) { togglePlay(); return; }
    if (at >= 0) { playIdx(at); return; }
    // Look for the recording first: a song without one would skip to whatever comes next.
    const media = await fetchAudioUrl(song.slug);
    if (media.unplayable) { showToast('No recording yet: ' + song.title); return; }
    if (inPlaylist(song.slug) >= 0) { playIdx(inPlaylist(song.slug)); return; } // a second tap while it was loading
    playNowCutInLine(songItem(song, media));
  }

  function toggleSong(song) {
    if (inPlaylist(song.slug) >= 0) removeFromPlaylist(song.slug);
    else addToPlaylist(songItem(song));
  }

  // Puts a whole list in the player in place of what was there, and plays it. Saved
  // setlists are not touched, and Undo in the message brings the old playlist back.
  function playList(name, songs) {
    if (!songs.length) return;
    const before = { queue: state.queue, currentIdx: state.currentIdx, linkedSetlistId: state.linkedSetlistId, queueLabel: state.queueLabel };
    const refresh = () => { noteChange({ whole: true }); persistStateNow(); schedulePush(); renderQueue(); renderTrack(); };
    state.queue = songs.map((song) => songItem(song));
    state.currentIdx = -1;
    state.linkedSetlistId = null;
    state.queueLabel = name;
    refresh();
    playIdx(0);
    const count = songs.length + (songs.length === 1 ? ' song' : ' songs');
    showToast('Playing ' + count + ' from ' + name, before.queue.length ? {
      label: 'Undo',
      run: () => {
        try { audio.pause(); audio.removeAttribute('src'); audio.load(); } catch (e) {}
        try { if (ytPlayer && ytReady) ytPlayer.pauseVideo(); } catch (e) {}
        Object.assign(state, before);
        refresh();
        // Another device may have changed the setlist that it is linked to.
        followLinkedSetlist();
      },
    } : null);
  }

  window.MMP.playSong = playSong;
  window.MMP.toggleSong = toggleSong;
  window.MMP.playList = playList;
  window.MMP.inPlaylist = (slug) => inPlaylist(slug) >= 0;
  window.MMP.isPlaying = (slug) => !!state.queue[state.currentIdx] && state.queue[state.currentIdx].slug === slug && isCurrentlyPlaying();

  // Cross-origin bridge for the atlas map iframe (served from raw.githack.com).
  // Messages: { source:'mmp-atlas', action:'play'|'queue', videoId, label, startSec?, endSec?, sourceUrl? }
  window.addEventListener('message', function (ev) {
    const data = ev && ev.data;
    if (!data || data.source !== 'mmp-atlas') return;
    const opts = {
      videoId: data.videoId,
      label: data.label,
      startSec: data.startSec,
      endSec: data.endSec,
      sourceUrl: data.sourceUrl,
    };
    if (data.action === 'play') playYouTubeNow(opts);
    else if (data.action === 'queue') addYouTubeToPlaylist(opts);
  });

  function addToPlaylist(card) {
    const wasEmpty = state.queue.length === 0;
    if (!pushCardToQueue(card)) return;
    if (state.queueLabel) state.queueLabel = null;
    persistStateNow();
    schedulePush();
    syncLinkedSetlist();
    renderQueue();
    renderCardButtons();
    if (wasEmpty) {
      playIdx(0);
      showToast('Now playing: ' + card.title);
    } else {
      showToast('Added to playlist: ' + card.title);
    }
  }

  function addAllToPlaylist() {
    const wasEmpty = state.queue.length === 0;
    let count = 0;
    state.cardsOnPage.forEach(c => {
      if (lockedFor(c)) return;
      if (pushCardToQueue(c)) count++;
    });
    if (count === 0) {
      showToast('All songs already in playlist');
      return;
    }
    if (state.queueLabel) state.queueLabel = null;
    persistStateNow();
    schedulePush();
    syncLinkedSetlist();
    renderQueue();
    renderCardButtons();
    if (wasEmpty) playIdx(0);
    showToast('Added ' + count + ' ' + (count === 1 ? 'song' : 'songs') + ' to playlist');
  }

  function clearPlaylist() {
    if (state.queue.length === 0) {
      showToast('Playlist is already empty');
      return;
    }
    try { audio.pause(); audio.src = ''; } catch (e) {}
    try { if (ytPlayer && ytReady) ytPlayer.pauseVideo(); } catch (e) {}
    stopYtTimer();
    state.queue = [];
    state.currentIdx = -1;
    state.linkedSetlistId = null;
    state.queueLabel = null;
    setProgressPct(0);
    const titleEl = $('.mmp-title', barEl);
    if (titleEl) {
      titleEl.textContent = 'Tap + on a song to start';
      titleEl.classList.add('mmp-title-empty');
    }
    noteChange({ whole: true });
    persistStateNow();
    schedulePush();
    renderQueue();
    renderCardButtons();
    renderPlayPause();
    showToast('Playlist cleared');
  }

  function ensureAddAllButton() {
    const feed = document.querySelector('.post-feed');
    if (!feed) return;
    // Skip on single-post pages or pages with too few cards to bother.
    if (!state.cardsOnPage || state.cardsOnPage.length < 2) return;
    const existing = document.querySelector('.mmp-add-all');
    if (existing) return;
    const wrap = document.createElement('div');
    wrap.className = 'mmp-add-all-wrap';
    const btn = document.createElement('button');
    btn.className = 'mmp-add-all';
    btn.type = 'button';
    btn.innerHTML = ICONS.plus + '<span>Add all to playlist</span>';
    btn.addEventListener('click', addAllToPlaylist);
    wrap.appendChild(btn);
    // On tag pages, also offer a Show/Hide tags toggle on the right side
    // of the same row. Previously this was a sticky button that overlapped
    // the tag description.
    if (/^\/tag\//.test(location.pathname)) {
      wrap.appendChild(buildShowTagsButton());
    }
    // Insert as first child of .post-feed so it inherits the same canvas
    // centering/padding as the article cards.
    feed.insertBefore(wrap, feed.firstChild);
    // Align horizontally with the first card's feed-title (Source theme
    // indents the title by the feed-calendar column width).
    requestAnimationFrame(() => alignAddAllButton(wrap, btn));
  }

  function buildShowTagsButton() {
    const TAGS_KEY = 'mm-tags-hidden';
    const tagBtn = document.createElement('button');
    tagBtn.className = 'mmp-show-tags';
    tagBtn.type = 'button';
    const refresh = () => {
      tagBtn.textContent = document.body.classList.contains('mm-tags-hidden')
        ? 'Show tags' : 'Hide tags';
    };
    // Default to hidden on tag/page lists; user can opt in via the toggle
    // and we remember their choice. Only an explicit '0' means show.
    if (localStorage.getItem(TAGS_KEY) !== '0') {
      document.body.classList.add('mm-tags-hidden');
    }
    refresh();
    tagBtn.addEventListener('click', () => {
      const wasHidden = document.body.classList.contains('mm-tags-hidden');
      if (wasHidden) {
        document.body.classList.remove('mm-tags-hidden');
        localStorage.setItem(TAGS_KEY, '0');
      } else {
        document.body.classList.add('mm-tags-hidden');
        localStorage.setItem(TAGS_KEY, '1');
      }
      refresh();
    });
    return tagBtn;
  }

  function alignAddAllButton(wrap, btn) {
    const firstArticle = document.querySelector('.post-feed article.feed');
    if (!firstArticle) return;
    const title = firstArticle.querySelector('.feed-title');
    if (!title) return;
    const wrapRect = wrap.getBoundingClientRect();
    const titleRect = title.getBoundingClientRect();
    const offset = titleRect.left - wrapRect.left;
    if (offset > 0 && offset < 400) {
      btn.style.marginLeft = Math.round(offset) + 'px';
    }
  }

  let toastEl = null;
  let toastTimer = null;
  function showToast(message, action) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.className = 'mmp-toast';
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = message;
    toastEl.classList.toggle('has-action', !!action);
    if (action) {
      // The words shorten on a narrow screen; the button never does.
      const words = document.createElement('span');
      words.textContent = message;
      toastEl.textContent = '';
      toastEl.appendChild(words);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mmp-toast-action';
      btn.textContent = action.label;
      btn.addEventListener('click', () => { toastEl.classList.remove('is-visible'); action.run(); });
      toastEl.appendChild(btn);
    }
    // Force reflow so the transition fires when we re-add the class.
    toastEl.classList.remove('is-visible');
    void toastEl.offsetWidth;
    toastEl.classList.add('is-visible');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      if (toastEl) toastEl.classList.remove('is-visible');
    }, action ? 8000 : 2400);
  }

  function removeFromPlaylist(slug) {
    const idx = inPlaylist(slug);
    if (idx < 0) return;
    const wasCurrent = state.currentIdx === idx;
    state.queue.splice(idx, 1);
    noteChange({ out: slug });
    if (state.queueLabel) state.queueLabel = null;
    if (wasCurrent) {
      if (audio) audio.pause();
      state.currentIdx = state.queue.length > 0 ? Math.min(idx, state.queue.length - 1) : -1;
      if (state.currentIdx >= 0) renderTrack();
      else {
        const titleEl = $('.mmp-title', barEl);
        if (titleEl) {
          titleEl.textContent = 'Empty playlist';
          titleEl.classList.add('mmp-title-empty');
        }
        renderPlayPause();
      }
    } else if (state.currentIdx > idx) {
      state.currentIdx--;
    }
    persistStateNow();
    schedulePush();
    syncLinkedSetlist();
    renderQueue();
    renderCardButtons();
  }

  // ----- audio -----
  function initAudio() {
    audio = new Audio();
    audio.preload = 'metadata';
    audio.volume = 1.0;
    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('play', () => renderPlayPause());
    audio.addEventListener('pause', () => renderPlayPause());
    audio.addEventListener('loadedmetadata', () => renderTimes());
    audio.addEventListener('error', (e) => {
      console.warn('[mmp] audio error', audio.error, audio.src);
    });
  }

  // ----- YouTube IFrame Player (for posts that have a YouTube embed but no Ghost <audio>) -----
  let ytPlayer = null;
  let ytReady = false;
  let ytTimer = null;
  let ytApiLoading = false;
  function loadYtApi() {
    if (window.YT && window.YT.Player) return Promise.resolve();
    if (ytApiLoading) return ytApiLoading;
    ytApiLoading = new Promise((resolve) => {
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => { if (prev) try { prev(); } catch (e) {} resolve(); };
      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(s);
    });
    return ytApiLoading;
  }
  async function ensureYtPlayer() {
    await loadYtApi();
    if (ytPlayer) return ytPlayer;
    let holder = document.getElementById('mmp-yt-holder');
    if (!holder) {
      holder = document.createElement('div');
      holder.id = 'mmp-yt-holder';
      holder.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:200px;height:120px;pointer-events:none;';
      const inner = document.createElement('div');
      inner.id = 'mmp-yt-player';
      holder.appendChild(inner);
      document.body.appendChild(holder);
    }
    await new Promise(resolve => {
      ytPlayer = new YT.Player('mmp-yt-player', {
        height: '120', width: '200',
        playerVars: { autoplay: 0, controls: 0, modestbranding: 1, playsinline: 1, rel: 0 },
        events: {
          onReady: () => { ytReady = true; resolve(); },
          onStateChange: onYtStateChange,
        },
      });
    });
    return ytPlayer;
  }
  function onYtStateChange(e) {
    if (!window.YT) return;
    if (e.data === YT.PlayerState.ENDED) { onEnded(); return; }
    if (e.data === YT.PlayerState.PLAYING) { startYtTimer(); renderPlayPause(); }
    if (e.data === YT.PlayerState.PAUSED) { renderPlayPause(); }
  }
  function startYtTimer() {
    stopYtTimer();
    ytTimer = setInterval(ytTick, 500);
  }
  function stopYtTimer() {
    if (ytTimer) { clearInterval(ytTimer); ytTimer = null; }
  }
  function ytTick() {
    if (!ytPlayer || !ytReady) return;
    try {
      const cur = ytPlayer.getCurrentTime();
      const dur = ytPlayer.getDuration();
      if (dur > 0) {
        setProgressPct((cur / dur) * 100);
        const c = $('.mmp-time-cur', barEl);
        const d = $('.mmp-time-dur', barEl);
        if (c) c.textContent = fmtTime(cur);
        if (d) d.textContent = fmtTime(dur);
      }
    } catch (e) {}
    saveState();
  }
  function isYtPlaying() {
    if (!ytPlayer || !ytReady || !window.YT) return false;
    try { return ytPlayer.getPlayerState() === YT.PlayerState.PLAYING; } catch (e) { return false; }
  }
  function currentSourceIsYt() {
    const t = state.queue[state.currentIdx];
    return !!(t && t.youtubeId && !t.audioUrl);
  }

  async function playIdx(idx) {
    if (idx < 0 || idx >= state.queue.length) return;
    const track = state.queue[idx];
    state.currentIdx = idx;
    showBar();
    renderTrack();
    renderQueue();
    renderCardButtons();

    if (!track.loaded) {
      barEl.classList.add('is-loading');
      const result = await fetchAudioUrl(track.slug);
      barEl.classList.remove('is-loading');
      if (result.error) {
        console.warn('[mmp] could not fetch', track.slug, result.error);
        return advance(+1, idx);
      }
      if (result.unplayable) {
        // No audio AND no YouTube in the post HTML. Skip silently — do NOT
        // pop the Ghost portal modal because that interrupts everything and
        // is the wrong UX when the user clicked + on a track that just
        // happens to lack playable media (e.g. legacy post with neither).
        console.warn('[mmp] track has no playable media, skipping:', track.slug);
        track.unplayable = true;
        track.loaded = true;
        renderQueue();
        renderCardButtons();
        return advance(+1, idx);
      }
      if (result.locked) {
        track.lockedFromFetch = true;
        track.loaded = true;
        renderQueue();
        renderCardButtons();
        try { audio.pause(); } catch (e) {}
        triggerSignup();
        return;
      }
      if (result.youtubeId) {
        track.youtubeId = result.youtubeId;
        track.ytStart = result.startSeconds || 0;
        track.ytEnd = result.endSeconds || null;
      } else if (result.audioUrl) {
        track.audioUrl = result.audioUrl;
      }
      track.loaded = true;
      if (result.title) track.title = result.title;
      renderTrack();
    }

    if (lockedFor(track)) {
      triggerSignup();
      return advance(+1, idx);
    }

    if (track.audioUrl) {
      // HTML5 audio path — stop any YT playback first
      if (ytPlayer && ytReady) { try { ytPlayer.pauseVideo(); } catch (e) {} }
      stopYtTimer();
      if (audio.src !== track.audioUrl) audio.src = track.audioUrl;
      try { await audio.play(); }
      catch (e) { console.warn('[mmp] play() rejected', e); }
    } else if (track.youtubeId) {
      // YouTube path — stop HTML5 audio first
      try { audio.pause(); audio.removeAttribute('src'); audio.load(); } catch (e) {}
      await ensureYtPlayer();
      try {
        const opts = { videoId: track.youtubeId };
        if (track.ytStart) opts.startSeconds = track.ytStart;
        if (track.ytEnd) opts.endSeconds = track.ytEnd;
        ytPlayer.loadVideoById(opts);
        ytPlayer.playVideo();
      } catch (e) { console.warn('[mmp] yt play rejected', e); }
    }
    saveState();
  }

  function advance(delta, fromIdx) {
    // Idle bar: prev/next do nothing until user starts something
    if (state.currentIdx < 0 && fromIdx == null) return;
    let start = (fromIdx == null ? state.currentIdx : fromIdx);
    let i = start + delta;
    while (i >= 0 && i < state.queue.length && lockedFor(state.queue[i])) {
      i += delta;
    }
    if (i < 0 || i >= state.queue.length) {
      if (audio) audio.pause();
      return;
    }
    playIdx(i);
  }

  // Tap the idle bar (title text "Tap play to begin" / "Tap + on a song
  // to start" or the play button with no queue) and the player figures
  // out what you probably want based on the page you're on. Tag/list
  // page → add all visible songs and play. Single post → load that one.
  // Anywhere else (home/about) → load the Intro Songs starter setlist.
  function handleIdleTap() {
    // Before the Worker has told this page what playlist the member has, these songs are
    // only something to play meanwhile. They are not put on top of that playlist.
    const before = noted;
    if (!heard) noted = [];
    startSomething();
    if (!heard) noted = before;
  }
  function startSomething() {
    if (state.queue.length > 0) {
      const idx = state.queue.findIndex(t => !lockedFor(t));
      if (idx >= 0) playIdx(idx);
      return;
    }
    // Home page: ignore the hidden post-feed (CSS-hidden but still in DOM
    // — scanCards would otherwise see ~10-15 articles and auto-add the
    // most-recent home feed). Always start with Intro Songs here.
    if (document.body.classList.contains('home-template')) {
      loadStarterSetlist('_starter_intro');
      return;
    }
    const cards = (state.cardsOnPage || []).filter(c => c && !lockedFor(c));
    // Single post page → just play that song.
    if (cards.length === 1) {
      addToPlaylist(cards[0]);
      return;
    }
    // Themed tag/page list with a manageable count → play the whole list
    // in its on-page order. Cap protects the Index (~69 songs) from
    // flooding the queue; above the cap we fall back to Intro Songs.
    const MAX_AUTO = 30;
    if (cards.length >= 2 && cards.length <= MAX_AUTO) {
      addAllToPlaylist();
      return;
    }
    // No cards OR oversized list (Index) → load Intro Songs.
    loadStarterSetlist('_starter_intro');
  }

  function togglePlay() {
    if (state.queue.length === 0) {
      handleIdleTap();
      return;
    }
    if (state.currentIdx < 0) {
      const idx = state.queue.findIndex(t => !lockedFor(t));
      if (idx >= 0) playIdx(idx);
      return;
    }
    const t = state.queue[state.currentIdx];
    if (lockedFor(t)) { triggerSignup(); return; }
    if (!t) { return; }
    // YouTube source
    if (t.youtubeId && !t.audioUrl) {
      if (!ytPlayer || !ytReady) { playIdx(state.currentIdx); return; }
      if (isYtPlaying()) { try { ytPlayer.pauseVideo(); } catch (e) {} }
      else { try { ytPlayer.playVideo(); } catch (e) {} }
      return;
    }
    // HTML5 audio source
    if (!t.audioUrl || audio.src !== t.audioUrl) {
      playIdx(state.currentIdx);
      return;
    }
    if (audio.paused) audio.play().catch(() => {});
    else audio.pause();
  }

  function setProgressPct(pct) {
    const fill = $('.mmp-progress-fill', barEl);
    if (fill) fill.style.width = pct + '%';
    const thumb = $('.mmp-progress-thumb', barEl);
    if (thumb) thumb.style.left = pct + '%';
  }
  function onTimeUpdate() {
    if (!audio.duration) return;
    const pct = (audio.currentTime / audio.duration) * 100;
    setProgressPct(pct);
    renderTimes();
    saveState();
  }

  function onEnded() {
    advance(+1);
  }

  function triggerSignup() {
    const trigger = document.querySelector('[data-portal="signup"]');
    if (trigger) trigger.click();
    else location.hash = '#/portal/signup';
  }

  // ----- UI -----
  function injectStyles() {
    if (document.getElementById('mmp-styles')) return;
    const s = document.createElement('style');
    s.id = 'mmp-styles';
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  function createBar() {
    barEl = document.createElement('div');
    barEl.className = 'mmp-bar';
    barEl.innerHTML = `
      <div class="mmp-expanded">
        <div class="mmp-queue-header">
          <span class="mmp-queue-label">Up next</span>
          <div class="mmp-queue-actions">
            <button class="mmp-setlist-btn mmp-setlist-save" aria-label="Save this playlist" title="Save this playlist">Save</button>
            <button class="mmp-setlist-btn mmp-setlist-share-toolbar" aria-label="Share this playlist" title="Share this playlist">Share</button>
            <button class="mmp-setlist-btn mmp-setlist-load" aria-label="Load a saved playlist" title="Load a saved playlist">Load</button>
            <button class="mmp-setlist-btn mmp-queue-clear" aria-label="Clear the playlist" title="Clear the playlist">Clear</button>
            <button class="mmp-setlist-btn mmp-setlist-btn-icon mmp-btn-expand-top" aria-label="Collapse queue" title="Collapse queue">${ICONS.collapse}</button>
            <button class="mmp-setlist-btn mmp-setlist-btn-icon mmp-btn-fullscreen-top" aria-label="Full-screen queue" title="Full-screen queue">${ICONS.fullscreenOn}</button>
          </div>
        </div>
        <div class="mmp-queue-list"></div>
      </div>
      <div class="mmp-mini">
        <div class="mmp-progress" role="slider" aria-label="Seek">
          <div class="mmp-progress-fill"></div>
          <div class="mmp-progress-thumb"></div>
        </div>
        <div class="mmp-thumb">${ICONS.note}</div>
        <div class="mmp-title mmp-title-empty">Tap + on a song to start</div>
        <div class="mmp-time-display"><span class="mmp-time-cur">0:00</span> / <span class="mmp-time-dur">0:00</span></div>
        <div class="mmp-controls">
          <button class="mmp-btn mmp-btn-prev" aria-label="Previous">${ICONS.prev}</button>
          <button class="mmp-btn mmp-btn-play" aria-label="Play">${ICONS.play}</button>
          <button class="mmp-btn mmp-btn-next" aria-label="Next">${ICONS.next}</button>
          <button class="mmp-btn mmp-btn-clear-mini" aria-label="Clear playlist" title="Clear playlist">${ICONS.trash}</button>
          <button class="mmp-btn mmp-btn-expand" aria-label="Show queue">${ICONS.expand}</button>
          <button class="mmp-btn mmp-btn-fullscreen" aria-label="Full-screen queue" title="Full-screen queue">${ICONS.fullscreenOn}</button>
          <button class="mmp-btn mmp-btn-close" aria-label="Close player">${ICONS.close}</button>
        </div>
      </div>
    `;
    document.body.appendChild(barEl);
    document.body.classList.add('mmp-active');

    $('.mmp-btn-prev', barEl).addEventListener('click', () => advance(-1));
    $('.mmp-btn-play', barEl).addEventListener('click', togglePlay);
    $('.mmp-btn-next', barEl).addEventListener('click', () => advance(+1));
    $('.mmp-btn-expand', barEl).addEventListener('click', toggleExpanded);
    $('.mmp-btn-expand-top', barEl).addEventListener('click', toggleExpanded);
    $('.mmp-btn-fullscreen-top', barEl).addEventListener('click', toggleFullscreen);
    $('.mmp-btn-fullscreen', barEl).addEventListener('click', toggleFullscreen);
    $('.mmp-btn-close', barEl).addEventListener('click', closeBar);
    $('.mmp-queue-clear', barEl).addEventListener('click', clearPlaylist);
    $('.mmp-btn-clear-mini', barEl).addEventListener('click', clearPlaylist);
    $('.mmp-setlist-save', barEl).addEventListener('click', saveCurrentAsSetlist);
    $('.mmp-setlist-load', barEl).addEventListener('click', toggleSetlistsMode);
    $('.mmp-setlist-share-toolbar', barEl).addEventListener('click', () => {
      if (state.linkedSetlistId) shareSetlist(state.linkedSetlistId);
    });
    const progressEl = $('.mmp-progress', barEl);
    progressEl.addEventListener('pointerdown', onProgressPointerDown);
    progressEl.addEventListener('pointermove', onProgressPointerMove);
    progressEl.addEventListener('pointerup', onProgressPointerUp);
    progressEl.addEventListener('pointercancel', onProgressPointerUp);
  }

  let isScrubbing = false;
  function seekToPct(pct) {
    pct = Math.max(0, Math.min(1, pct));
    if (currentSourceIsYt()) {
      if (!ytPlayer || !ytReady) return;
      try {
        const dur = ytPlayer.getDuration();
        if (dur > 0) ytPlayer.seekTo(pct * dur, true);
      } catch (e) {}
    } else if (audio.duration) {
      audio.currentTime = pct * audio.duration;
    }
  }
  function pctFromEvent(e) {
    const rect = e.currentTarget.getBoundingClientRect();
    return (e.clientX - rect.left) / rect.width;
  }
  function onProgressPointerDown(e) {
    isScrubbing = true;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch (err) {}
    seekToPct(pctFromEvent(e));
  }
  function onProgressPointerMove(e) {
    if (!isScrubbing) return;
    seekToPct(pctFromEvent(e));
  }
  function onProgressPointerUp(e) {
    if (!isScrubbing) return;
    isScrubbing = false;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch (err) {}
  }

  function showBar() {
    barEl.classList.add('is-visible');
    document.body.classList.add('mmp-visible');
  }
  function closeBar() {
    try { audio.pause(); } catch (e) {}
    try { if (ytPlayer && ytReady) ytPlayer.pauseVideo(); } catch (e) {}
    stopYtTimer();
    barEl.classList.remove('is-visible');
    barEl.classList.remove('is-open');
    document.body.classList.remove('mmp-visible');
    state.currentIdx = -1;
    state.expanded = false;
    try { localStorage.removeItem(CONFIG.storageKey); } catch (e) {}
    renderCardButtons();
  }

  function syncExpandIcons() {
    const html = state.expanded ? ICONS.collapse : ICONS.expand;
    const bottom = $('.mmp-btn-expand', barEl);
    const top = $('.mmp-btn-expand-top', barEl);
    if (bottom) bottom.innerHTML = html;
    if (top) top.innerHTML = html;
  }

  function toggleExpanded() {
    state.expanded = !state.expanded;
    barEl.classList.toggle('is-open', state.expanded);
    syncExpandIcons();
    // Exiting expanded also exits fullscreen.
    if (!state.expanded && state.fullscreen) {
      state.fullscreen = false;
      barEl.classList.remove('is-fullscreen');
      $('.mmp-btn-fullscreen', barEl).innerHTML = ICONS.fullscreenOn;
    }
  }

  function toggleFullscreen() {
    state.fullscreen = !state.fullscreen;
    // Going fullscreen auto-opens the expanded panel if it isn't already.
    if (state.fullscreen && !state.expanded) {
      state.expanded = true;
      barEl.classList.add('is-open');
      syncExpandIcons();
    }
    barEl.classList.toggle('is-fullscreen', state.fullscreen);
    const fsHtml = state.fullscreen ? ICONS.fullscreenOff : ICONS.fullscreenOn;
    const fsBottom = $('.mmp-btn-fullscreen', barEl);
    const fsTop = $('.mmp-btn-fullscreen-top', barEl);
    if (fsBottom) fsBottom.innerHTML = fsHtml;
    if (fsTop) fsTop.innerHTML = fsHtml;
  }

  function renderTrack() {
    const t = state.queue[state.currentIdx];
    const titleEl = $('.mmp-title', barEl);
    if (!t) {
      const msg = state.queue.length === 0
        ? 'Tap to start playing'
        : 'Tap play to begin';
      titleEl.innerHTML = '<button type="button" class="mmp-title-idle">' + escapeHtml(msg) + '</button>';
      titleEl.classList.add('mmp-title-empty');
      const idleBtn = $('.mmp-title-idle', titleEl);
      if (idleBtn) idleBtn.addEventListener('click', handleIdleTap);
    } else {
      const href = t.slug ? '/' + encodeURIComponent(t.slug) + '/' : null;
      titleEl.innerHTML = href
        ? '<a class="mmp-title-link" href="' + href + '">' + escapeHtml(t.title) + '</a>'
        : escapeHtml(t.title);
      titleEl.classList.remove('mmp-title-empty');
      updateMediaSession();
    }
    renderPlayPause();
  }

  function renderPlayPause() {
    const btn = $('.mmp-btn-play', barEl);
    const playing = currentSourceIsYt()
      ? isYtPlaying()
      : !!(audio && !audio.paused);
    btn.innerHTML = playing ? ICONS.pause : ICONS.play;
    btn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    renderCardButtons();
    refreshQueuePlayIcons();
  }

  function renderTimes() {
    if (!audio) return;
    $('.mmp-time-cur', barEl).textContent = fmtTime(audio.currentTime);
    $('.mmp-time-dur', barEl).textContent = fmtTime(audio.duration);
  }

  function renderQueue() {
    const list = $('.mmp-queue-list', barEl);
    if (!list) return;
    if (setlistsMode) { renderSetlistsList(list); return; }
    const label = $('.mmp-queue-label', barEl);
    const linked = state.linkedSetlistId
      ? (loadNamedSetlists()[state.linkedSetlistId] || null)
      : null;
    if (label) {
      let displayName;
      if (linked) displayName = linked.name;
      else if (state.queueLabel) displayName = state.queueLabel;
      else if (state.queue.length > 0) displayName = 'Custom playlist';
      else displayName = 'Up next';
      label.textContent = displayName;
    }
    const saveBtn = $('.mmp-setlist-save', barEl);
    if (saveBtn) {
      saveBtn.textContent = linked ? 'Save as new' : 'Save';
      const saveTip = linked ? 'Save as a new playlist (the original keeps auto-saving)' : 'Save this playlist';
      saveBtn.setAttribute('title', saveTip);
      saveBtn.setAttribute('aria-label', saveTip);
    }
    if (barEl) barEl.classList.toggle('is-linked-queue', !!linked);
    const shareToolbarBtn = $('.mmp-setlist-share-toolbar', barEl);
    if (shareToolbarBtn) {
      shareToolbarBtn.textContent = linked && linked.shareId ? 'Sharing' : 'Share';
    }
    if (state.queue.length === 0) {
      list.innerHTML = `<div class="mmp-queue-empty">Add songs with the + button on any track.</div>`;
      teardownQueueSortable();
      return;
    }
    list.innerHTML = state.queue.map((t, i) => {
      const locked = lockedFor(t);
      const classes = ['mmp-queue-item'];
      if (i === state.currentIdx) classes.push('is-current');
      if (locked) classes.push('is-locked');
      return `<div class="${classes.join(' ')}" data-idx="${i}" data-id="${escapeHtml(t.slug)}">
        <div class="mmp-queue-handle" aria-hidden="true">☰</div>
        <button class="mmp-queue-play" data-idx="${i}" aria-label="Play ${escapeHtml(t.title)}">${ICONS.play}</button>
        <a class="mmp-queue-title" href="/${escapeHtml(t.slug)}/" data-idx="${i}">${escapeHtml(t.title)}</a>
        <button class="mmp-queue-remove" data-slug="${escapeHtml(t.slug)}" aria-label="Remove">${ICONS.close}</button>
      </div>`;
    }).join('');
    $$('.mmp-queue-item', list).forEach(el => {
      el.addEventListener('click', (e) => {
        if (e.target.closest('.mmp-queue-handle')) { e.stopPropagation(); return; }
        const remBtn = e.target.closest('.mmp-queue-remove');
        if (remBtn) {
          e.preventDefault();
          e.stopPropagation();
          removeFromPlaylist(remBtn.dataset.slug);
          return;
        }
        const playBtn = e.target.closest('.mmp-queue-play');
        if (playBtn) {
          e.preventDefault();
          e.stopPropagation();
          const idx = parseInt(playBtn.dataset.idx, 10);
          // If this row is the current track, tap toggles play/pause.
          if (idx === state.currentIdx) {
            flipPlayIconsOptimistic(!isCurrentlyPlaying());
            requestAnimationFrame(togglePlay);
            return;
          }
          const t = state.queue[idx];
          if (lockedFor(t)) { triggerSignup(); return; }
          flipPlayIconsOptimistic(true);
          requestAnimationFrame(() => playIdx(idx));
          return;
        }
        // Title link: let browser navigate to the post page.
        // Block navigation only for locked tracks (triggers signup instead).
        const linkEl = e.target.closest('.mmp-queue-title');
        if (linkEl) {
          const idx = parseInt(linkEl.dataset.idx, 10);
          const t = state.queue[idx];
          if (t && lockedFor(t)) {
            e.preventDefault();
            triggerSignup();
          }
        }
      });
    });
    ensureSortable().then(initQueueSortable);
    // Ensure the current row's play icon flips to ⏸ immediately after
    // a rebuild — don't wait for an audio 'play' event to round-trip.
    refreshQueuePlayIcons();
  }

  function formatAuthorNames(set) {
    if (!set) return '';
    const owner = set.owner_name || '';
    const others = Array.isArray(set.collaborators)
      ? set.collaborators.filter(Boolean) : [];
    if (!owner && others.length === 0) return '';
    const names = owner ? [owner, ...others] : others;
    if (names.length === 1) return names[0];
    if (names.length === 2) return names[0] + ' & ' + names[1];
    return names.slice(0, -1).join(', ') + ', and ' + names[names.length - 1];
  }

  function formatSetlistMeta(set) {
    const count = (set && set.songs && set.songs.length) || 0;
    const songsWord = count === 1 ? 'song' : 'songs';
    const names = formatAuthorNames(set);
    if (!names) return count + ' ' + songsWord;
    return 'a playlist made by ' + names + ' with ' + count + ' ' + songsWord;
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }

  // ----- named setlists (save / load) -----
  function loadNamedSetlists() {
    try {
      const raw = localStorage.getItem(CONFIG.namedSetlistsKey);
      return raw ? (JSON.parse(raw) || {}) : {};
    } catch (e) { return {}; }
  }
  // Writes the saved setlists to this browser only. saveNamedSetlists also sends them on.
  function writeNamedSetlists(obj) {
    try { localStorage.setItem(CONFIG.namedSetlistsKey, JSON.stringify(obj)); } catch (e) {}
  }
  function saveNamedSetlists(obj) {
    writeNamedSetlists(obj);
    scheduleSetlistsPush();
  }

  // ----- saved setlists across devices -----
  // A signed-in member's saved setlists follow them. The Worker keeps one document per
  // member at /setlists/{uuid}, as it keeps the playlist. Two devices can each hold
  // setlists the other has not seen, so nothing is replaced wholesale: the browser's
  // setlists and the Worker's are merged, one setlist at a time, and the newer copy of
  // each wins. A deleted setlist leaves a dated mark, or the other device would bring it
  // back. Signed-out visitors keep their setlists in this browser only.
  // docs/setlists.md has the whole of it.
  function loadDeletedSetlists() {
    try {
      const raw = localStorage.getItem(CONFIG.deletedSetlistsKey);
      return raw ? (JSON.parse(raw) || {}) : {};
    } catch (e) { return {}; }
  }
  function writeDeletedSetlists(obj) {
    try { localStorage.setItem(CONFIG.deletedSetlistsKey, JSON.stringify(obj)); } catch (e) {}
  }
  const localSetlistsDoc = () => ({ lists: loadNamedSetlists(), deleted: loadDeletedSetlists() });

  // The merge. It stands alone, with no names from the rest of this file, so that
  // worker/test/setlists.test.js can lift it out between the two marks and test it.
  // a and b are { lists: { id: setlist }, deleted: { id: time in ms } }. For a setlist on
  // both sides the later updated_at wins. Two copies with the same time and different
  // contents are settled by their text, so both devices choose the same one. A setlist
  // deleted at or after its last change stays deleted. Marks older than 180 days go.
  /* merge:start */
  function mergeSetlistDocs(a, b, now) {
    var KEEP_MARKS_MS = 180 * 24 * 60 * 60 * 1000;
    var isObj = function (x) { return !!x && typeof x === 'object' && !Array.isArray(x); };
    var listsA = isObj(a) && isObj(a.lists) ? a.lists : {};
    var listsB = isObj(b) && isObj(b.lists) ? b.lists : {};
    var goneA = isObj(a) && isObj(a.deleted) ? a.deleted : {};
    var goneB = isObj(b) && isObj(b.deleted) ? b.deleted : {};
    var stamp = function (s) { return Number(s.updated_at || s.created_at) || 0; };
    var whole = function (s) { return isObj(s) && typeof s.name === 'string' && Array.isArray(s.songs); };
    var later = function (x, y) {
      if (stamp(y) !== stamp(x)) return stamp(y) > stamp(x) ? y : x;
      return JSON.stringify(y) > JSON.stringify(x) ? y : x;
    };
    var gone = {};
    var ids = {};
    var lists = {};
    var deleted = {};
    var id;
    for (id in goneA) gone[id] = Math.max(gone[id] || 0, Number(goneA[id]) || 0);
    for (id in goneB) gone[id] = Math.max(gone[id] || 0, Number(goneB[id]) || 0);
    for (id in listsA) ids[id] = true;
    for (id in listsB) ids[id] = true;
    for (id in ids) {
      var x = whole(listsA[id]) ? listsA[id] : null;
      var y = whole(listsB[id]) ? listsB[id] : null;
      var pick = !y ? x : !x ? y : later(x, y);
      if (!pick) continue;
      if (gone[id] && gone[id] >= stamp(pick)) continue;
      lists[id] = pick;
      delete gone[id];
    }
    for (id in gone) {
      if (gone[id] && now - gone[id] < KEEP_MARKS_MS) deleted[id] = gone[id];
    }
    return { lists: lists, deleted: deleted };
  }
  /* merge:end */

  // One string for a document's setlists and marks, whatever order they were stored in.
  function setlistsDocKey(doc) {
    const sorted = (o) => Object.keys(o || {}).sort().reduce((r, k) => { r[k] = o[k]; return r; }, {});
    return JSON.stringify({ lists: sorted(doc.lists), deleted: sorted(doc.deleted) });
  }

  let setlistsPushTimer = null;
  // When this page last exchanged setlists with the Worker and kept the result. 0: never.
  let setlistsSyncedAt = 0;
  // What the Worker held at the last exchange, as setlistsDocKey gives it. A document the
  // Worker already has is not sent again: KV takes 1,000 writes a day for the whole Worker.
  let setlistsAtWorker = null;
  let setlistsSending = 0;
  let setlistsBusy = false;
  let setlistsAgain = false;
  let setlistsTooBigSaid = false;

  // Ghost's entitlement token for the signed-in member. The Worker checks it before it
  // reads or stores setlists, so only the member can. Good for five minutes, and asked
  // for again after four, as chorus.js does.
  let setlistsToken = { value: '', at: 0 };
  async function memberToken() {
    if (setlistsToken.value && Date.now() - setlistsToken.at < 4 * 60000) return setlistsToken.value;
    try {
      const r = await fetch('/members/api/entitlements/', { credentials: 'same-origin' });
      if (r.status !== 200) return '';
      const t = String(await r.text()).trim();
      if (t.split('.').length !== 3) return '';
      setlistsToken = { value: t, at: Date.now() };
      return t;
    } catch (e) { return ''; }
  }

  // null: the Worker has nothing for this member. undefined: the Worker did not answer,
  // or would not without a good token.
  async function fetchRemoteSetlists(uuid, again) {
    try {
      const t = await memberToken();
      if (!t) return undefined;
      const r = await fetch(`${CONFIG.syncUrl}/setlists/${uuid}`, { headers: { Authorization: 'Bearer ' + t } });
      if (r.status === 401 && !again) {
        // The token ran out: ask Ghost for a new one, once.
        setlistsToken = { value: '', at: 0 };
        return fetchRemoteSetlists(uuid, true);
      }
      if (!r.ok) return undefined;
      const txt = await r.text();
      if (!txt || txt === 'null') return null;
      const doc = JSON.parse(txt);
      return (doc && typeof doc === 'object' && doc.lists && typeof doc.lists === 'object') ? doc : null;
    } catch (e) { return undefined; }
  }

  // Sends a document to the Worker, unless the Worker already holds it. Resolves to true
  // if the Worker has it afterwards. On leaving the page there is no time to ask Ghost for
  // a token, so only one already in hand will do.
  async function putSetlists(uuid, doc, leaving) {
    const key = setlistsDocKey(doc);
    if (key === setlistsAtWorker) return true;
    const body = JSON.stringify({ v: 1, lists: doc.lists, deleted: doc.deleted, savedAt: Date.now() });
    // The Worker turns away more than 400 KB. A browser refuses keepalive past 64 KB.
    if (body.length > 380 * 1024) {
      if (!setlistsTooBigSaid) {
        setlistsTooBigSaid = true;
        showToast('Too many saved playlists to keep in step across your devices. Delete a few.');
      }
      return false;
    }
    const inHand = setlistsToken.value && Date.now() - setlistsToken.at < 4.5 * 60000 ? setlistsToken.value : '';
    const t = leaving ? inHand : await memberToken();
    if (!t) return false;
    const seq = ++setlistsSending;
    try {
      const r = await fetch(`${CONFIG.syncUrl}/setlists/${uuid}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t },
        body,
        keepalive: !!leaving && body.length < 60 * 1024,
      });
      if (r.ok && seq === setlistsSending) setlistsAtWorker = key;
      return r.ok;
    } catch (e) { return false; }
  }

  // Setlists that another member left in this browser wait here, under that member's
  // UUID, until that member signs in again.
  const setlistsAsideKey = (uuid) => CONFIG.namedSetlistsKey + ':' + uuid;
  function readSetlistsAside(uuid) {
    try { return JSON.parse(localStorage.getItem(setlistsAsideKey(uuid)) || 'null'); } catch (e) { return null; }
  }

  // Every change to a saved setlist gives it a new time. The time of the copy that it was
  // made to goes into `line`, as with the playlist. So two copies of a setlist show whether
  // one was made from the other or the two were changed apart.
  // A player before v0.18.0 changes the songs and the time and leaves `line` as it finds it.
  // So its copy does not name the one that it changed, only those before that one.
  const setlistStamp = (set) => Number(set.updated_at || set.created_at) || 0;
  function stampSetlist(set) {
    const was = setlistStamp(set);
    set.line = [...new Set(lineOf(set).concat(was))].slice(-40);
    set.updated_at = laterThan(was);
  }
  // Was this copy made from the one of that time, or from one made from it? If its line does
  // not go back so far, take it that it was: a device that was away for months brings
  // nothing back. A copy with no line is one that no player since v0.18.0 has changed.
  function madeFrom(set, time) {
    const from = lineOf(set);
    return from.includes(time) || (from.length > 0 && Math.min(...from) > time);
  }

  // What the member did to saved setlists here since this page last exchanged them. For
  // each: the time of the copy it was done to (since), the changes, and the time of the copy
  // that came of them (last). since is 0 if the setlist has more from this browser than
  // those changes, such as a song from another tab. Each change knows the time of the copy
  // that it went into (copy).
  let setlistChanges = {};
  function noteSetlistChange(change) {
    const time = setlistStamp(loadNamedSetlists()[change.into]);
    const had = setlistChanges[change.into];
    if (!had) setlistChanges[change.into] = { since: time, last: time, changes: [change] };
    else {
      if (had.last !== time) had.since = 0;
      had.changes.push(change);
    }
  }
  // Two devices changed one setlist apart. The later copy used to win whole, and what the
  // other device had put in was gone from it on every device. Now the two are joined. If the
  // other device had the copy that this page's changes were made to, they are made again on
  // its copy, without those that its copy was made from. Otherwise every song that either
  // copy has stays.
  function joinSetlists(local, remote, done) {
    const good = (set) => !!set && Array.isArray(set.songs);
    const songsOf = (set) => set.songs.filter((x) => !!x && typeof x.slug === 'string' && x.slug);
    Object.keys(local.lists).forEach((id) => {
      const mine = local.lists[id];
      const theirs = remote.lists[id];
      if (!good(mine) || !good(theirs) || !(lineOf(mine).length || lineOf(theirs).length)) return;
      const [here, there] = [setlistStamp(mine), setlistStamp(theirs)];
      if (here === there || madeFrom(mine, there) || madeFrom(theirs, here)) return;
      const { since, last, changes } = done[id] || { since: 0, changes: [] };
      const lacks = changes.filter((c) => !(c.copy && madeFrom(theirs, c.copy)));
      const both = Object.assign({}, ...(here > there ? [theirs, mine] : [mine, theirs]));
      both.songs = (since && last === here && madeFrom(theirs, since) ? replay(songsOf(theirs), lacks)
        : joinSongs(songsOf(theirs), songsOf(mine), lacks)).map(setlistSong);
      both.line = lineOf(mine).concat(lineOf(theirs), here, there);
      stampSetlist(both);
      local.lists[id] = both;
      if (both.shareId) scheduleSharedPush(both);
    });
  }

  // The one exchange with the Worker: read its copy, merge it with this browser's, keep
  // the result here, and send it back if the Worker's copy lacks any of it. It runs on
  // page load and a few seconds after each change to a saved setlist. Nothing is sent
  // unless the Worker answered and this browser kept the merged setlists, so a page that
  // is offline, or cannot store (private mode, storage full), never writes over the
  // Worker's copy.
  async function exchangeSetlists(uuid, again) {
    const asked = Date.now();
    const remote = await fetchRemoteSetlists(uuid);
    if (remote === undefined) return;
    if (!again && Date.now() - asked > SLEPT_MS) return exchangeSetlists(uuid, true);
    await handsOff();
    const now = Date.now();
    let owner = null;
    try { owner = localStorage.getItem(CONFIG.setlistsOwnerKey); } catch (e) {}
    // Setlists with no owner yet were made signed out, or before v0.14.0. They go to the
    // member who is signed in now.
    const mine = !owner || owner === uuid;
    let local = localSetlistsDoc();
    if (!mine) {
      // These are another member's. Set them aside for that member, in case some never
      // reached the Worker, and start from this member's own.
      const kept = mergeSetlistDocs(local, readSetlistsAside(owner) || {}, now);
      try { localStorage.setItem(setlistsAsideKey(owner), JSON.stringify(kept)); } catch (e) { return; }
      local = { lists: {}, deleted: {} };
    }
    const here = setlistsDocKey(local);
    const linked = local.lists[state.linkedSetlistId];
    const shown = linked && Array.isArray(linked.songs) && sameSlugs(linked.songs, state.queue) ? setlistStamp(linked) : 0;
    const waiting = setlistsPushTimer;
    const done = {};
    Object.keys(setlistChanges).forEach((id) => { done[id] = Object.assign({}, setlistChanges[id], { changes: setlistChanges[id].changes.slice() }); });
    if (mine && remote) joinSetlists(local, remote, done);
    let merged = mergeSetlistDocs(local, remote || {}, now);
    const aside = readSetlistsAside(uuid);
    if (aside) merged = mergeSetlistDocs(merged, aside, now);
    const mergedKey = setlistsDocKey(merged);
    if (!mine || mergedKey !== here) {
      writeNamedSetlists(merged.lists);
      writeDeletedSetlists(merged.deleted);
      if (setlistsDocKey(localSetlistsDoc()) !== mergedKey) return;
      // The setlists in this browser changed. Is the playlist still the setlist it is linked to?
      const asItIs = merged.lists[state.linkedSetlistId];
      followLinkedSetlist(!!asItIs && shown > 0 && madeFrom(asItIs, shown));
      renderQueue();
    }
    try {
      localStorage.setItem(CONFIG.setlistsOwnerKey, uuid);
      localStorage.removeItem(setlistsAsideKey(uuid));
    } catch (e) {}
    setlistsAtWorker = remote ? setlistsDocKey(remote) : null;
    setlistsSyncedAt = Date.now();
    const hasAny = Object.keys(merged.lists).length > 0 || Object.keys(merged.deleted).length > 0;
    if ((remote || hasAny) && !(await putSetlists(uuid, merged, false))) return;
    // The Worker has them. What the member did while they were on their way is still to go.
    Object.keys(done).forEach((id) => {
      if (!setlistChanges[id]) return;
      const { since, last, changes } = setlistChanges[id];
      const later = changes.slice(done[id].changes.length);
      if (later.length && merged.lists[id]) setlistChanges[id] = { since: since && setlistStamp(merged.lists[id]), last, changes: later };
      else delete setlistChanges[id];
    });
    if (waiting && waiting === setlistsPushTimer) { clearTimeout(waiting); setlistsPushTimer = null; }
  }

  // One exchange at a time. A change that lands during one asks for another after it.
  async function syncSetlistsFromRemote(uuid) {
    if (setlistsBusy) { setlistsAgain = true; return; }
    setlistsBusy = true;
    try {
      await exchangeSetlists(uuid);
    } finally {
      setlistsBusy = false;
      if (setlistsAgain) { setlistsAgain = false; scheduleSetlistsPush(); }
    }
  }

  function scheduleSetlistsPush() {
    if (!memberUuid) return;
    if (setlistsPushTimer) clearTimeout(setlistsPushTimer);
    setlistsPushTimer = setTimeout(() => {
      setlistsPushTimer = null;
      syncSetlistsFromRemote(memberUuid).catch(() => {});
    }, 3000);
  }

  // Leaving the page with a change still waiting. There is no time to read the Worker's
  // copy first, so this sends the browser's setlists as they stand, and only if this page
  // exchanged with the Worker in the last ten minutes. Otherwise the change waits in this
  // browser for the next page load, which merges before it sends.
  function flushSetlists() {
    if (!setlistsPushTimer) return;
    clearTimeout(setlistsPushTimer);
    setlistsPushTimer = null;
    if (!memberUuid || !setlistsSyncedAt || Date.now() - setlistsSyncedAt > 10 * 60 * 1000) return;
    putSetlists(memberUuid, localSetlistsDoc(), true).catch(() => {});
  }

  // ----- starter (virtual) setlists -----
  // Tag-driven setlists pinned to the top of Saved Setlists for every
  // visitor. Songs are pulled live from the Content API and cached, so
  // the lists auto-update as tag membership changes. Users can't delete
  // or edit a starter — to customize, load one then Save as a new copy.
  let starterSetlistsData = null;
  let starterFetchInFlight = null;

  function loadStarterCache() {
    try {
      const raw = localStorage.getItem(CONFIG.starterCacheKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.cachedAt) return null;
      if (Date.now() - parsed.cachedAt > CONFIG.starterCacheTtl) return null;
      return parsed.data || null;
    } catch (e) { return null; }
  }
  function saveStarterCache(data) {
    try {
      localStorage.setItem(CONFIG.starterCacheKey, JSON.stringify({
        cachedAt: Date.now(),
        data,
      }));
    } catch (e) {}
  }

  function visibilityToFlags(v) {
    if (v === 'paid' || v === 'tiers') return { isPaid: true, isMembers: false };
    if (v === 'members') return { isPaid: false, isMembers: true };
    return { isPaid: false, isMembers: false };
  }

  async function fetchStarterTagSongs(tagSlug) {
    const url = `${CONFIG.apiBase}/posts/?key=${CONFIG.contentApiKey}` +
      `&filter=${encodeURIComponent('tag:' + tagSlug)}` +
      `&limit=all&fields=slug,title,visibility&order=${encodeURIComponent('title ASC')}`;
    const r = await fetch(url);
    if (!r.ok) throw new Error('http_' + r.status);
    const data = await r.json();
    return (data.posts || []).map(p => {
      const v = visibilityToFlags(p.visibility);
      return {
        slug: p.slug,
        title: p.title,
        audioUrl: null,
        youtubeId: null,
        ytStart: 0,
        ytEnd: null,
        isPaid: v.isPaid,
        isMembers: v.isMembers,
      };
    });
  }

  async function refreshStarterSetlists() {
    if (starterFetchInFlight) return starterFetchInFlight;
    starterFetchInFlight = (async () => {
      try {
        const results = await Promise.all(
          CONFIG.starterSetlists.map(s => {
            // Hardcoded ordered list — skip the API and preserve order.
            if (Array.isArray(s.songs)) {
              return Promise.resolve({
                id: s.id, name: s.name,
                songs: s.songs.map(x => ({
                  slug: x.slug, title: x.title,
                  audioUrl: null, youtubeId: null,
                  ytStart: 0, ytEnd: null,
                  isPaid: !!x.isPaid, isMembers: !!x.isMembers,
                })),
              });
            }
            return fetchStarterTagSongs(s.tag)
              .then(songs => ({ id: s.id, name: s.name, tag: s.tag, songs }))
              .catch(e => { console.warn('[mmp] starter fetch failed', s.tag, e); return null; });
          })
        );
        const data = {};
        results.forEach(r => { if (r) data[r.id] = r; });
        starterSetlistsData = data;
        saveStarterCache(data);
        if (setlistsMode && barEl) renderQueue();
      } finally {
        starterFetchInFlight = null;
      }
    })();
    return starterFetchInFlight;
  }

  function ensureStarterSetlists() {
    if (!starterSetlistsData) {
      const cached = loadStarterCache();
      if (cached) starterSetlistsData = cached;
    }
    refreshStarterSetlists();
  }

  function starterShareId(starterId) {
    // Stable, deterministic shareId per starter so the URL never changes.
    return 'mmstart' + starterId.replace(/^_starter_/, '').replace(/[^a-z0-9]/gi, '');
  }

  async function shareStarterSetlist(id) {
    const def = CONFIG.starterSetlists.find(s => s.id === id);
    const set = starterSetlistsData && starterSetlistsData[id];
    if (!def || !set || !Array.isArray(set.songs) || set.songs.length === 0) {
      showToast('Setlist is still loading…');
      refreshStarterSetlists();
      return;
    }
    const shareId = starterShareId(id);
    const payload = {
      shareId,
      name: def.name,
      songs: set.songs,
      owner_name: memberName || null,
      shared_at: Date.now(),
    };
    showToast('Creating share link…');
    let ok = false;
    try {
      const r = await fetch(`${CONFIG.syncUrl}/shared/${shareId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      ok = r.ok;
    } catch (e) {}
    if (!ok) {
      showToast('Share failed — check connection');
      return;
    }
    const url = `${location.origin}/?setlist=${shareId}`;
    openShareModal({ name: def.name, songs: set.songs }, url);
  }

  function loadStarterSetlist(id) {
    const set = starterSetlistsData && starterSetlistsData[id];
    if (!set || !Array.isArray(set.songs) || set.songs.length === 0) {
      showToast('Setlist is still loading…');
      refreshStarterSetlists();
      return;
    }
    if (state.queue.length > 0) {
      if (!window.confirm('Replace current queue with "' + set.name + '"?')) return;
    }
    const cardBySlug = new Map(state.cardsOnPage.map(c => [c.slug, c]));
    state.queue = set.songs.map(s => {
      const card = cardBySlug.get(s.slug);
      const audioUrl = (card && card.audioUrl) || null;
      return {
        slug: s.slug,
        title: s.title,
        isPaid: !!s.isPaid,
        isMembers: !!s.isMembers,
        audioUrl,
        youtubeId: null,
        ytStart: 0,
        ytEnd: null,
        loaded: !!audioUrl,
        cardEl: card ? card.cardEl : null,
      };
    });
    state.currentIdx = -1;
    state.linkedSetlistId = null;
    state.queueLabel = set.name;
    noteChange({ whole: true });
    persistStateNow();
    schedulePush();
    setSetlistsMode(false);
    showBar();
    renderQueue();
    renderCardButtons();
    renderTrack();
    showToast('Loaded: ' + set.name);
    if (state.queue.length > 0) playIdx(0);
  }

  function saveCurrentAsSetlist() {
    if (state.queue.length === 0) {
      showToast('Nothing to save — queue is empty');
      return;
    }
    const all = loadNamedSetlists();
    const linked = state.linkedSetlistId && all[state.linkedSetlistId];
    const promptLabel = linked
      ? 'Save as a NEW setlist (the original "' + linked.name + '" keeps auto-saving):'
      : 'Setlist name:';
    const defaultName = linked ? linked.name + ' copy' : '';
    const name = (window.prompt(promptLabel, defaultName) || '').trim();
    if (!name) return;
    const id = 'sl_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
    all[id] = {
      id, name,
      songs: state.queue.map(t => ({
        slug: t.slug, title: t.title,
        isPaid: !!t.isPaid, isMembers: !!t.isMembers,
        audioUrl: t.audioUrl || null,
        youtubeId: t.youtubeId || null,
        ytStart: t.ytStart || 0,
        ytEnd: t.ytEnd || null,
      })),
      owner_name: memberName || null,
      // collaborators[] reserved for future collaborative setlists.
      collaborators: [],
      created_at: Date.now(),
      updated_at: Date.now(),
    };
    saveNamedSetlists(all);
    state.linkedSetlistId = id;
    noteChange({ saved: id });
    persistStateNow();
    // The link changed, so the member's other devices need the playlist again.
    schedulePush();
    renderQueue();
    showToast('Saved: ' + name);
  }

  function loadNamedSetlist(id) {
    const all = loadNamedSetlists();
    const set = all[id];
    if (!set) return;
    if (state.queue.length > 0) {
      if (!window.confirm('Replace current queue with "' + set.name + '"?')) return;
    }
    const cardBySlug = new Map(state.cardsOnPage.map(c => [c.slug, c]));
    state.queue = set.songs.map(s => {
      const card = cardBySlug.get(s.slug);
      const audioUrl = (card && card.audioUrl) || s.audioUrl || null;
      const youtubeId = s.youtubeId || null;
      return {
        slug: s.slug,
        title: s.title,
        isPaid: !!s.isPaid,
        isMembers: !!s.isMembers,
        audioUrl,
        youtubeId,
        ytStart: s.ytStart || 0,
        ytEnd: s.ytEnd || null,
        loaded: !!audioUrl || (youtubeId && s.ytStart != null),
        cardEl: card ? card.cardEl : null,
      };
    });
    state.currentIdx = -1;
    state.linkedSetlistId = id;
    noteChange({ whole: true });
    persistStateNow();
    schedulePush();
    setSetlistsMode(false);
    showBar();
    renderQueue();
    renderCardButtons();
    renderTrack();
    showToast('Loaded: ' + set.name);
    if (state.queue.length > 0) playIdx(0);
  }

  function deleteNamedSetlist(id) {
    const all = loadNamedSetlists();
    if (!all[id]) return;
    if (!window.confirm('Delete "' + all[id].name + '"?')) return;
    const was = setlistStamp(all[id]);
    delete all[id];
    // The dated mark keeps another device from bringing the setlist back. It is no earlier
    // than the setlist's own time, also when another device's clock runs ahead.
    const gone = loadDeletedSetlists();
    gone[id] = Math.max(Date.now(), gone[id] || 0, was);
    writeDeletedSetlists(gone);
    saveNamedSetlists(all);
    renderQueue();
  }

  function setSetlistsMode(on) {
    setlistsMode = !!on;
    teardownQueueSortable();
    if (barEl) barEl.classList.toggle('is-setlists-mode', setlistsMode);
    const loadBtn = barEl && $('.mmp-setlist-load', barEl);
    if (loadBtn) {
      loadBtn.textContent = setlistsMode ? 'Done' : 'Load';
      const loadTip = setlistsMode ? 'Back to the queue' : 'Load a saved playlist';
      loadBtn.setAttribute('title', loadTip);
      loadBtn.setAttribute('aria-label', loadTip);
    }
    const label = barEl && $('.mmp-queue-label', barEl);
    if (label) label.textContent = setlistsMode ? 'Saved playlists' : 'Up next';
    renderQueue();
  }

  function toggleSetlistsMode() { setSetlistsMode(!setlistsMode); }

  function renderSetlistsList(list) {
    ensureStarterSetlists();
    const starterArr = CONFIG.starterSetlists.map(s => {
      const data = starterSetlistsData && starterSetlistsData[s.id];
      return {
        id: s.id, name: s.name,
        songs: (data && data.songs) || [],
        owner_name: 'Bennett',
        _starter: true,
        _loading: !data,
      };
    });
    const userAll = loadNamedSetlists();
    const userArr = Object.values(userAll).sort((a, b) => (b.updated_at || 0) - (a.updated_at || 0));

    const picksHidden = localStorage.getItem('mm-picks-hidden') === '1';
    const picksHeader = `
      <button class="mmp-setlist-section mmp-picks-toggle${picksHidden ? ' is-collapsed' : ''}" type="button" aria-expanded="${picksHidden ? 'false' : 'true'}" title="${picksHidden ? "Show Bennett's Picks" : "Hide Bennett's Picks"}">
        <span class="mmp-setlist-section-caret">${ICONS.collapse}</span>
        <span class="mmp-setlist-section-title">Bennett's Picks</span>
      </button>
    `;
    const myListsHeader = userArr.length > 0
      ? `<div class="mmp-setlist-section"><span class="mmp-setlist-section-title">My lists</span></div>`
      : '';
    const starterRows = picksHidden ? '' : starterArr.map(s => renderSetlistRow(s)).join('');
    const userRows = userArr.map(s => renderSetlistRow(s)).join('');
    list.innerHTML = picksHeader + starterRows + myListsHeader + userRows;

    $$('.mmp-setlist-item', list).forEach(el => {
      el.addEventListener('click', (e) => {
        const id = el.dataset.id;
        const shareBtn = e.target.closest('.mmp-setlist-share');
        if (id && id.indexOf('_starter_') === 0) {
          if (shareBtn) {
            e.stopPropagation();
            shareStarterSetlist(id);
            return;
          }
          loadStarterSetlist(id);
          return;
        }
        if (shareBtn) {
          e.stopPropagation();
          shareSetlist(shareBtn.dataset.id);
          return;
        }
        const delBtn = e.target.closest('.mmp-setlist-del');
        if (delBtn) {
          e.stopPropagation();
          deleteNamedSetlist(delBtn.dataset.id);
          return;
        }
        loadNamedSetlist(id);
      });
    });

    const picksToggle = $('.mmp-picks-toggle', list);
    if (picksToggle) {
      picksToggle.addEventListener('click', () => {
        const nowHidden = !(localStorage.getItem('mm-picks-hidden') === '1');
        localStorage.setItem('mm-picks-hidden', nowHidden ? '1' : '0');
        renderSetlistsList(list);
      });
    }
  }

  function renderSetlistRow(s) {
    if (s._starter) {
      const meta = s._loading
        ? 'loading…'
        : (s.songs.length + ' ' + (s.songs.length === 1 ? 'song' : 'songs'));
      const tip = formatSetlistMeta(s);
      return `
      <div class="mmp-setlist-item is-starter" data-id="${escapeHtml(s.id)}" title="${escapeHtml(tip)}">
        <div class="mmp-setlist-name">${escapeHtml(s.name)}</div>
        <div class="mmp-setlist-meta">${escapeHtml(meta)}</div>
        <button class="mmp-setlist-share" data-id="${escapeHtml(s.id)}" aria-label="Share" title="Share">${ICONS.share}</button>
      </div>
    `;
    }
    const shareCls = s.shareId ? ' is-shared' : '';
    const shareLabel = s.shareId ? 'Open share link' : 'Share';
    const tip = formatSetlistMeta(s);
    return `
    <div class="mmp-setlist-item" data-id="${escapeHtml(s.id)}" title="${escapeHtml(tip)}">
      <div class="mmp-setlist-name">${escapeHtml(s.name)}</div>
      <div class="mmp-setlist-meta">${s.songs.length} ${s.songs.length === 1 ? 'song' : 'songs'}</div>
      <button class="mmp-setlist-share${shareCls}" data-id="${escapeHtml(s.id)}" aria-label="${shareLabel}" title="${shareLabel}">${ICONS.share}</button>
      <button class="mmp-setlist-del" data-id="${escapeHtml(s.id)}" aria-label="Delete">${ICONS.close}</button>
    </div>
  `;
  }

  // ----- share / import shared setlists -----
  function genShareId() {
    const a = Math.random().toString(36).slice(2, 10);
    const b = Math.random().toString(36).slice(2, 6);
    return (a + b).replace(/[^a-z0-9]/gi, '').slice(0, 12).padEnd(8, 'x');
  }

  async function shareSetlist(id) {
    const all = loadNamedSetlists();
    const set = all[id];
    if (!set) return;
    const shareId = set.shareId || genShareId();
    const payload = {
      shareId,
      name: set.name,
      songs: set.songs,
      owner_name: memberName || null,
      shared_at: Date.now(),
    };
    showToast('Creating share link…');
    let ok = false;
    try {
      const r = await fetch(`${CONFIG.syncUrl}/shared/${shareId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      ok = r.ok;
    } catch (e) {}
    if (!ok) {
      showToast('Share failed — check connection');
      return;
    }
    set.shareId = shareId;
    stampSetlist(set);
    all[id] = set;
    saveNamedSetlists(all);
    const url = `${location.origin}/?setlist=${shareId}`;
    openShareModal(set, url);
    if (setlistsMode) renderQueue();
  }

  let shareOverlay = null;
  function openShareModal(set, url) {
    closeShareModal();
    shareOverlay = document.createElement('div');
    shareOverlay.className = 'mmp-share-overlay';
    shareOverlay.innerHTML = `
      <div class="mmp-share-modal" role="dialog" aria-label="Share setlist">
        <h3 class="mmp-share-title">Share &ldquo;${escapeHtml(set.name)}&rdquo;</h3>
        <p class="mmp-share-sub">View-only. Recipients see the latest version each time they open the link. They can save their own copy, but they can't change yours. ${set.songs.length} ${set.songs.length === 1 ? 'song' : 'songs'}.</p>
        <input class="mmp-share-url" type="text" readonly value="${escapeHtml(url)}">
        <div class="mmp-share-actions">
          <button class="mmp-share-btn mmp-share-close" type="button">Close</button>
          <button class="mmp-share-btn is-primary mmp-share-copy" type="button">Copy link</button>
        </div>
      </div>`;
    document.body.appendChild(shareOverlay);
    const input = $('.mmp-share-url', shareOverlay);
    setTimeout(() => { try { input.focus(); input.select(); } catch (e) {} }, 0);
    shareOverlay.addEventListener('click', (e) => {
      if (e.target === shareOverlay) closeShareModal();
    });
    $('.mmp-share-close', shareOverlay).addEventListener('click', closeShareModal);
    $('.mmp-share-copy', shareOverlay).addEventListener('click', () => {
      const txt = input.value;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(
          () => showToast('Link copied'),
          () => { try { input.select(); document.execCommand('copy'); showToast('Link copied'); } catch (e) { showToast('Copy failed'); } }
        );
      } else {
        try { input.select(); document.execCommand('copy'); showToast('Link copied'); }
        catch (e) { showToast('Copy failed'); }
      }
    });
  }
  function closeShareModal() {
    if (shareOverlay) {
      shareOverlay.remove();
      shareOverlay = null;
    }
  }

  async function fetchSharedSetlist(shareId) {
    try {
      const r = await fetch(`${CONFIG.syncUrl}/shared/${shareId}`);
      if (!r.ok) return null;
      const t = await r.text();
      if (!t || t === 'null') return null;
      return JSON.parse(t);
    } catch (e) { return null; }
  }

  function clearShareParam() {
    try {
      const u = new URL(location.href);
      u.searchParams.delete('setlist');
      const next = u.pathname + (u.search ? u.search : '') + u.hash;
      history.replaceState(null, '', next);
    } catch (e) {}
  }

  let importBanner = null;
  function detectIncomingShare() {
    let shareId = null;
    try {
      const p = new URLSearchParams(location.search);
      shareId = p.get('setlist');
    } catch (e) {}
    if (!shareId) return;
    if (!/^[A-Za-z0-9_-]{8,32}$/.test(shareId)) {
      clearShareParam();
      return;
    }
    fetchSharedSetlist(shareId).then(data => {
      if (data && Array.isArray(data.songs)) showImportBanner(data);
      else clearShareParam();
    });
  }

  function showImportBanner(data) {
    if (importBanner) importBanner.remove();
    const owner = data.owner_name ? escapeHtml(data.owner_name) : 'Someone';
    const count = data.songs.length;
    importBanner = document.createElement('div');
    importBanner.className = 'mmp-import-banner';
    importBanner.innerHTML = `
      <div class="mmp-import-text">
        ${owner} shared <span class="mmp-import-name">&ldquo;${escapeHtml(data.name || 'a setlist')}&rdquo;</span>
        with you · ${count} ${count === 1 ? 'song' : 'songs'}
      </div>
      <div class="mmp-import-actions">
        <button class="mmp-import-btn mmp-import-save" type="button">Save to my setlists</button>
        <button class="mmp-import-btn is-primary mmp-import-play" type="button">Play now</button>
        <button class="mmp-import-dismiss" type="button" aria-label="Dismiss">×</button>
      </div>`;
    document.body.appendChild(importBanner);
    requestAnimationFrame(() => importBanner.classList.add('is-open'));
    $('.mmp-import-save', importBanner).addEventListener('click', () => {
      importSharedAsCopy(data);
      dismissImportBanner();
    });
    $('.mmp-import-play', importBanner).addEventListener('click', () => {
      importSharedAsCopy(data);
      playSharedNow(data);
      dismissImportBanner();
    });
    $('.mmp-import-dismiss', importBanner).addEventListener('click', dismissImportBanner);
  }

  function dismissImportBanner() {
    if (!importBanner) return;
    importBanner.classList.remove('is-open');
    const el = importBanner;
    setTimeout(() => { try { el.remove(); } catch (e) {} }, 350);
    importBanner = null;
    clearShareParam();
  }

  function importSharedAsCopy(data) {
    const all = loadNamedSetlists();
    const id = 'sl_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
    const owner = data.owner_name ? ' (from ' + data.owner_name + ')' : ' (shared)';
    all[id] = {
      id,
      name: (data.name || 'Shared setlist') + owner,
      songs: data.songs,
      owner_name: data.owner_name || null,
      collaborators: [],
      created_at: Date.now(),
      updated_at: Date.now(),
      from_shareId: data.shareId || null,
    };
    saveNamedSetlists(all);
    showToast('Saved a copy');
  }

  function playSharedNow(data) {
    const cardBySlug = new Map(state.cardsOnPage.map(c => [c.slug, c]));
    state.queue = (data.songs || []).map(s => {
      const card = cardBySlug.get(s.slug);
      const audioUrl = (card && card.audioUrl) || s.audioUrl || null;
      const youtubeId = s.youtubeId || null;
      return {
        slug: s.slug,
        title: s.title,
        isPaid: !!s.isPaid,
        isMembers: !!s.isMembers,
        audioUrl,
        youtubeId,
        ytStart: s.ytStart || 0,
        ytEnd: s.ytEnd || null,
        loaded: !!audioUrl || (youtubeId && s.ytStart != null),
        cardEl: card ? card.cardEl : null,
      };
    });
    state.currentIdx = -1;
    // These are not the songs of the setlist the playlist was linked to. The link goes,
    // or the next song added would write them over that setlist.
    state.linkedSetlistId = null;
    state.queueLabel = data.name || null;
    noteChange({ whole: true });
    persistStateNow();
    schedulePush();
    showBar();
    renderQueue();
    renderCardButtons();
    renderTrack();
    if (state.queue.length > 0) playIdx(0);
  }

  // ----- SortableJS lazy load + queue drag-reorder -----
  let queueSortable = null;
  let sortableLoading = null;
  function ensureSortable() {
    if (window.Sortable) return Promise.resolve();
    if (sortableLoading) return sortableLoading;
    sortableLoading = new Promise((resolve) => {
      const s = document.createElement('script');
      s.src = CONFIG.sortableCdn;
      s.onload = () => resolve();
      s.onerror = () => { sortableLoading = null; resolve(); };
      document.head.appendChild(s);
    });
    return sortableLoading;
  }
  function teardownQueueSortable() {
    if (queueSortable) {
      try { queueSortable.destroy(); } catch (e) {}
      queueSortable = null;
    }
  }
  function initQueueSortable() {
    if (!window.Sortable || setlistsMode) return;
    const list = barEl && $('.mmp-queue-list', barEl);
    if (!list) return;
    teardownQueueSortable();
    queueSortable = new window.Sortable(list, {
      animation: 150,
      handle: '.mmp-queue-handle',
      delay: 120,
      delayOnTouchOnly: true,
      touchStartThreshold: 5,
      ghostClass: 'mmp-queue-ghost',
      onEnd: handleQueueReorder,
    });
  }
  function handleQueueReorder() {
    if (!queueSortable) return;
    const order = queueSortable.toArray();
    const currentSlug = state.currentIdx >= 0 && state.queue[state.currentIdx]
      ? state.queue[state.currentIdx].slug : null;
    const bySlug = new Map(state.queue.map(t => [t.slug, t]));
    const next = order.map(slug => bySlug.get(slug)).filter(Boolean);
    if (next.length !== state.queue.length) return;
    state.queue = next;
    state.currentIdx = currentSlug
      ? state.queue.findIndex(t => t.slug === currentSlug)
      : -1;
    noteChange({ order: slugsOf(next) });
    if (state.queueLabel) state.queueLabel = null;
    persistStateNow();
    schedulePush();
    syncLinkedSetlist();
    renderQueue();
  }
  let setlistsMode = false;

  // ----- live sync of linked setlist -----
  // When the queue is linked to a saved setlist (state.linkedSetlistId),
  // every queue mutation flows back to the saved setlist's songs[] and
  // — if the setlist is shared — pushes a debounced update to the Worker
  // at /shared/{shareId} so recipients see the latest on next page load.
  let sharedPushTimer = null;
  const setlistSong = (t) => ({
    slug: t.slug, title: t.title,
    isPaid: !!t.isPaid, isMembers: !!t.isMembers,
    audioUrl: t.audioUrl || null,
    youtubeId: t.youtubeId || null,
    ytStart: t.ytStart || 0,
    ytEnd: t.ytEnd || null,
  });
  // `more`: it has songs from the page that setlistChanges does not name. Then those changes
  // alone no longer tell what was done here, and a join must look at the songs (joinSetlists).
  function syncLinkedSetlist(more) {
    if (!state.linkedSetlistId) return;
    if (more && setlistChanges[state.linkedSetlistId]) setlistChanges[state.linkedSetlistId].since = 0;
    const all = loadNamedSetlists();
    const set = all[state.linkedSetlistId];
    if (!set) {
      state.linkedSetlistId = null;
      return;
    }
    set.songs = state.queue.map(setlistSong);
    stampSetlist(set);
    const done = setlistChanges[state.linkedSetlistId];
    if (done) {
      done.last = set.updated_at;
      done.changes.forEach((c) => { c.copy = c.copy || set.updated_at; });
    }
    all[state.linkedSetlistId] = set;
    saveNamedSetlists(all);
    if (set.shareId) scheduleSharedPush(set);
  }
  function scheduleSharedPush(set) {
    if (sharedPushTimer) clearTimeout(sharedPushTimer);
    sharedPushTimer = setTimeout(() => {
      sharedPushTimer = null;
      pushSharedSetlistNow(set);
    }, 2000);
  }
  function pushSharedSetlistNow(set) {
    if (!set || !set.shareId) return;
    const payload = {
      shareId: set.shareId,
      name: set.name,
      songs: set.songs,
      owner_name: memberName || null,
      shared_at: Date.now(),
    };
    try {
      fetch(`${CONFIG.syncUrl}/shared/${set.shareId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        keepalive: true,
      }).catch(() => {});
    } catch (e) {}
  }

  // ----- card buttons (+ / ✓ / lock) -----
  function handleCardClick(e) {
    e.preventDefault();
    e.stopPropagation();
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    const slug = e.currentTarget.dataset.slug;
    const card = state.cardsOnPage.find(c => c.slug === slug);
    if (!card) return;
    if (lockedFor(card)) { triggerSignup(); return; }
    if (inPlaylist(slug) >= 0) {
      removeFromPlaylist(slug);
    } else {
      addToPlaylist(card);
    }
  }

  // The play arrow on a row: plays the song now, or pauses it if it is the one playing.
  // The rest of the playlist stays. A locked song asks the reader to join, as its + did.
  function handleCardGoClick(e) {
    e.preventDefault();
    e.stopPropagation();
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    const slug = e.currentTarget.dataset.slug;
    const card = state.cardsOnPage.find(c => c.slug === slug);
    if (!card) return;
    if (lockedFor(card)) { triggerSignup(); return; }
    playSong({ slug: card.slug, title: card.title });
  }

  // Writes a button's icon and label only when they change: the page is watched for changes.
  function faceCardButton(btn, icon, label, tip) {
    if (btn.dataset.icon !== icon) { btn.dataset.icon = icon; btn.innerHTML = ICONS[icon]; }
    if (btn.getAttribute('aria-label') !== label) btn.setAttribute('aria-label', label);
    if (btn.title !== tip) btn.title = tip;
  }

  function renderCardButtons() {
    refreshSimpleAudioState();
    const stop = (e) => { e.stopPropagation(); };
    const current = state.queue[state.currentIdx];
    const playingSlug = current && isCurrentlyPlaying() ? current.slug : null;
    state.cardsOnPage.forEach(card => {
      if (!card.cardEl) return;
      const titleEl = card.cardEl.querySelector('.feed-title, .post-card-title, .kg-audio-title, h2, h3');
      let btn = card.cardEl.querySelector('.mmp-card-play');
      if (!btn) {
        btn = document.createElement('button');
        btn.className = 'mmp-card-play';
        btn.type = 'button';
        btn.dataset.slug = card.slug;
        btn.addEventListener('click', handleCardClick);
        btn.addEventListener('mousedown', stop);
        btn.addEventListener('touchstart', stop, { passive: true });
        if (titleEl) titleEl.insertBefore(btn, titleEl.firstChild);
        else card.cardEl.insertBefore(btn, card.cardEl.firstChild);
      } else {
        btn.dataset.slug = card.slug;
      }
      // The play arrow goes in front of the +, so the keyboard reaches Play first.
      let go = card.cardEl.querySelector('.mmp-card-go');
      if (!go && titleEl) {
        go = document.createElement('button');
        go.className = 'mmp-card-go';
        go.type = 'button';
        go.addEventListener('click', handleCardGoClick);
        go.addEventListener('mousedown', stop);
        go.addEventListener('touchstart', stop, { passive: true });
        titleEl.insertBefore(go, titleEl.firstChild);
        titleEl.classList.add('mmp-has-go');
      }
      const locked = lockedFor(card);
      const added = !locked && inPlaylist(card.slug) >= 0;
      btn.classList.toggle('is-locked', locked);
      btn.classList.toggle('is-added', added);
      if (go) {
        const on = !locked && playingSlug === card.slug;
        go.dataset.slug = card.slug;
        go.classList.toggle('is-locked', locked);
        card.cardEl.classList.toggle('mmp-is-on', on);
        faceCardButton(go, locked ? 'lock' : (on ? 'pause' : 'play'),
          (locked ? 'Locked: ' : (on ? 'Pause: ' : 'Play: ')) + card.title, locked ? 'Locked' : (on ? 'Pause' : 'Play'));
        btn.hidden = locked; // one lock on a row, in the arrow's place
        faceCardButton(btn, added ? 'check' : 'plus',
          (added ? 'Remove from playlist: ' : 'Add to playlist: ') + card.title, added ? 'Remove from playlist' : 'Add to playlist');
      } else {
        btn.setAttribute('aria-label', locked ? 'Locked' : (added ? 'Remove from playlist' : 'Add to playlist'));
        btn.innerHTML = locked ? ICONS.lock : (added ? ICONS.check : ICONS.plus);
      }
    });
    document.dispatchEvent(new CustomEvent('mmp:change'));
  }

  // ----- DOM observer: refresh per-page card scan when sort/pagination changes -----
  let observeDebounce = null;
  function rebuildFromDom() {
    state.cardsOnPage = scanCards();
    simplifyAudioCards();
    // Re-attach fresh cardEl refs onto matching playlist entries
    const cardBySlug = new Map(state.cardsOnPage.map(c => [c.slug, c]));
    state.queue.forEach(t => {
      const c = cardBySlug.get(t.slug);
      if (c) t.cardEl = c.cardEl;
    });
    renderCardButtons();
  }

  function startObserver() {
    const target = document.querySelector('main, .gh-main, .gh-content') || document.body;
    const obs = new MutationObserver((mutations) => {
      const meaningful = mutations.some(m => {
        return Array.from(m.addedNodes).concat(Array.from(m.removedNodes))
          .some(n => {
            if (n.nodeType !== 1) return false;
            // Ignore our own injected/updated markup so SVG icon
            // swaps don't trigger a rebuild → refresh → swap loop.
            if (n.classList && n.classList.contains('mmp-card-play')) return false;
            if (n.classList && n.classList.contains('mmp-card-go')) return false;
            if (n.classList && n.classList.contains('mmp-simple-audio-wrapper')) return false;
            if (n.classList && n.classList.contains('mmp-simple-audio-add')) return false;
            if (n.closest && n.closest('.mmp-simple-audio')) return false;
            if (n.closest && n.closest('.mmp-simple-audio-add')) return false;
            if (n.closest && n.closest('.mmp-card-play')) return false;
            if (n.closest && n.closest('.mmp-card-go')) return false;
            if (n.closest && n.closest('.fan-leaf')) return false; // the songbooks draw their own buttons
            if (n.closest && n.closest('.mmp-simple-audio-wrapper')) return false;
            if (n.closest && n.closest('.mmp-bar')) return false;
            return true;
          });
      });
      if (!meaningful) return;
      clearTimeout(observeDebounce);
      observeDebounce = setTimeout(rebuildFromDom, 150);
    });
    obs.observe(target, { childList: true, subtree: true });

    // Ghost portal adds [data-portal="account"] / body.mm-signed-in asynchronously.
    // When that flips, re-render so paid tracks unlock for the signed-in user.
    let lastAuth = isSignedIn();
    const authObs = new MutationObserver(() => {
      const now = isSignedIn();
      if (now !== lastAuth) {
        lastAuth = now;
        renderQueue();
        renderCardButtons();
      }
    });
    authObs.observe(document.body, { attributes: true, attributeFilter: ['class'], childList: true, subtree: true });

    // SPA navigation when audio is playing: intercept any internal link
    // click and fetch + swap content without tearing down the audio.
    // Audio = detached `new Audio()`, unaffected by DOM swaps.
    document.addEventListener('click', (e) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (e.defaultPrevented) return;
      const link = e.target.closest('a[href]');
      if (!link) return;
      if (link.target && link.target !== '_self') return;
      if (link.hasAttribute('download')) return;
      const rawHref = link.getAttribute('href') || '';
      if (rawHref.startsWith('#') || rawHref.startsWith('mailto:') || rawHref.startsWith('tel:')) return;
      const playing = (audio && !audio.paused && audio.currentTime > 0) || isYtPlaying();
      if (!playing) return;
      let url;
      try { url = new URL(link.href, location.href); } catch (err) { return; }
      if (url.origin !== location.origin) return;
      if (url.pathname === location.pathname && url.search === location.search) return;
      if (!isSpaableUrl(url)) return;
      e.preventDefault();
      e.stopPropagation();
      spaNavigate(link.href);
    }, true);
    // Only swap when the path or query changed. A click on a "#..."
    // link (Ghost Portal, the category picker) also fires popstate,
    // and swapping on that re-fetched the page and wiped whatever the
    // gate had put in place.
    window.addEventListener('popstate', () => {
      const now = location.pathname + location.search;
      if (now === spaPath) return;
      spaPath = now;
      spaSwapTo(location.href);
    });
  }

  // ----- SPA navigation: keep audio alive across page navigations -----
  // Covers any same-origin URL except portal/auth, API, and feeds.
  // Skips anchor-only (same path) and external links.
  function isSpaableUrl(url) {
    const path = url.pathname;
    if (/^\/(members|api|ghost|r|rss|sitemap|content|robots)\b/i.test(path)) return false;
    return true;
  }
  let spaInFlight = false;
  // Path + query of the page whose content is currently in the DOM.
  let spaPath = location.pathname + location.search;
  async function spaSwapTo(href) {
    if (spaInFlight) return false;
    spaInFlight = true;
    try {
      const r = await fetch(href, { credentials: 'same-origin', headers: { 'Accept': 'text/html' } });
      if (!r.ok) return false;
      const html = await r.text();
      const doc = new DOMParser().parseFromString(html, 'text/html');
      if (doc.title) document.title = doc.title;
      if (doc.body) document.body.className = doc.body.className;
      const sel = '.gh-main, main.site-main, main';
      const newMain = doc.querySelector(sel);
      const curMain = document.querySelector(sel);
      if (!newMain || !curMain) return false;
      curMain.innerHTML = newMain.innerHTML;
      window.scrollTo(0, 0);
      // Re-fire DOMContentLoaded so code-injection IIFEs that registered
      // listeners re-run their inits on the freshly swapped DOM (alpha
      // sort, library count, course gate, etc.). Idempotent for our cases.
      setTimeout(() => {
        state.cardsOnPage = scanCards();
        simplifyAudioCards();
        renderCardButtons();
        ensureAddAllButton();
        try { document.dispatchEvent(new Event('DOMContentLoaded')); } catch (e) {}
        try { window.dispatchEvent(new Event('mm:swap')); } catch (e) {}
      }, 0);
      return true;
    } catch (e) {
      return false;
    } finally {
      spaInFlight = false;
    }
  }
  async function spaNavigate(href) {
    history.pushState({ mmpSpa: true }, '', href);
    spaPath = location.pathname + location.search;
    const ok = await spaSwapTo(href);
    if (!ok) location.href = href;
  }

  // ----- Media Session: lock-screen controls + background audio survival -----
  function updateMediaSession() {
    if (!('mediaSession' in navigator) || !window.MediaMetadata) return;
    const t = state.queue[state.currentIdx];
    if (!t) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: t.title || 'Moving Music',
        artist: 'Bennett Konesni',
        album: "Bennett's Songbook: Moving Music",
      });
    } catch (e) {}
  }
  function setupMediaSession() {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.setActionHandler('play', () => { if (audio) audio.play().catch(() => {}); });
      navigator.mediaSession.setActionHandler('pause', () => { if (audio) audio.pause(); });
      navigator.mediaSession.setActionHandler('previoustrack', () => advance(-1));
      navigator.mediaSession.setActionHandler('nexttrack', () => advance(+1));
    } catch (e) {}
  }

  // ----- init -----
  function init() {
    if (window.__mmpInited) return;
    window.__mmpInited = true;
    injectStyles();
    initAudio();
    createBar();
    setupMediaSession();

    // The user's playlist is the persisted source of truth. Build the
    // queue from localStorage FIRST so audio can resume before we scan
    // the new page's DOM — DOM work was adding ~hundreds of ms of gap
    // (sometimes >10s on slow pages) between navigation and resume.
    const saved = loadSavedTrack();

    if (saved && Array.isArray(saved.queue)) {
      state.queue = saved.queue.map(sq => {
        const youtubeId = sq.youtubeId || null;
        const hasYtTimestamp = youtubeId && (sq.ytStart != null);
        return {
          slug: sq.slug,
          title: sq.title,
          isPaid: !!sq.isPaid,
          isMembers: !!sq.isMembers,
          audioUrl: sq.audioUrl || null,
          youtubeId,
          ytStart: sq.ytStart || 0,
          ytEnd: sq.ytEnd || null,
          loaded: !!sq.audioUrl || hasYtTimestamp,
          cardEl: null,
        };
      });
    }
    // Without its songs the history would say that this page had shown them.
    if (state.queue.length > 0) {
      line = lineOf(saved);
      lineAt = Number(saved.lineAt) || 0;
      unsure = saved.unsure === true;
      if (!unsure) agreed = newest();
    }
    if (saved && saved.linkedSetlistId) {
      state.linkedSetlistId = saved.linkedSetlistId;
      inStep = Number(saved.inStep) || 0;
    }
    if (saved && saved.queueLabel) {
      state.queueLabel = saved.queueLabel;
    }
    if (saved && saved.expanded) {
      state.expanded = true;
      barEl.classList.add('is-open');
      syncExpandIcons();
    }

    // RESUME PLAYBACK IMMEDIATELY (before scanning the new page) if the
    // user was actively playing when they navigated. Window bumped from
    // 10s → 60s; slow networks were exceeding 10s.
    const age = saved ? Date.now() - (saved.savedAt || 0) : Infinity;
    let resumed = false;
    if (saved && saved.slug && saved.isPlaying && age < 60 * 1000) {
      const idx = state.queue.findIndex(t => t.slug === saved.slug);
      if (idx >= 0) {
        state.currentIdx = idx;
        const t = state.queue[idx];
        if (saved.audioUrl) {
          t.audioUrl = saved.audioUrl;
          t.loaded = true;
          try {
            audio.src = saved.audioUrl;
            audio.currentTime = saved.position || 0;
            audio.play().catch(() => {});
          } catch (e) {}
          resumed = true;
        } else if (saved.youtubeId) {
          t.youtubeId = saved.youtubeId;
          t.loaded = true;
          ensureYtPlayer().then(() => {
            try {
              ytPlayer.loadVideoById({ videoId: saved.youtubeId, startSeconds: saved.position || 0 });
              ytPlayer.playVideo();
            } catch (e) {}
          });
          resumed = true;
        }
      }
    }

    // Now scan the page (for + buttons, card → queue cross-references).
    state.cardsOnPage = scanCards();
    simplifyAudioCards();
    const cardBySlug = new Map(state.cardsOnPage.map(c => [c.slug, c]));
    state.queue.forEach(q => {
      const card = cardBySlug.get(q.slug);
      if (card) {
        q.cardEl = card.cardEl;
        if (!q.audioUrl && card.audioUrl) {
          q.audioUrl = card.audioUrl;
          q.loaded = true;
        }
      }
    });
    keepInStep();

    renderQueue();
    renderCardButtons();
    renderTrack();
    ensureAddAllButton();
    startObserver();

    showBar();

    setTimeout(() => ensureStarterSetlists(), 800);

    let wasPlayingBeforeNav = false;
    window.addEventListener('pagehide', () => {
      wasPlayingBeforeNav = !!(audio && !audio.paused) || isYtPlaying();
      persistStateNow();
      sendOnLeaving();
      leaveWaitingSongs();
      flushSetlists();
      // The Back button can bring this page back. An answer from before is out of date
      // then, and what the member did here is done: it must not be done again over what
      // they did on the pages after this one.
      readTurn++;
      readingSince = 0;
      if (unsent()) agreed = 0;
      noted = [];
      setlistChanges = {};
      if (pushTimer) clearTimeout(pushTimer);
      pushTimer = null;
      sendWaits = false;
    });
    window.addEventListener('beforeunload', () => {
      persistStateNow();
      sendOnLeaving();
      flushSetlists();
    });
    // The member can come back to a page that was in view all along: a laptop open on the
    // desk. The first sign of a hand after 15 seconds without one counts as that. While the
    // hand stays, the page asks once a minute.
    let handAt = Date.now();
    let handAskedAt = handAt;
    ['pointermove', 'pointerdown', 'keydown'].forEach((kind) => window.addEventListener(kind, () => {
      const now = Date.now();
      const due = now - handAt > 15 * 1000 || now - handAskedAt > 60 * 1000;
      handAt = now;
      if (!due) return;
      handAskedAt = now;
      readOnReturn(false);
    }, { passive: true, capture: true }));
    document.addEventListener('visibilitychange', () => readOnReturn(false));
    // Another tab or window of this browser changed the saved setlists. If the open one is
    // among them, this page shows it.
    window.addEventListener('storage', async (e) => {
      if (e.key !== CONFIG.namedSetlistsKey) return;
      await handsOff();
      keepInStep();
    });
    window.addEventListener('online', () => readOnReturn(unsent()));
    window.addEventListener('pageshow', (e) => {
      if (!e.persisted) return;
      // Questions that were on their way went to sleep too. Ask them again.
      if (!memberUuid && !signedOut) memberAnswer = null;
      setlistsBusy = false;
      readOnReturn(true);
    });
    // Back/Forward → browser restores from bfcache. The audio element is
    // preserved but the browser pauses it on freeze. Resume if (and only
    // if) we were actively playing at pagehide.
    window.addEventListener('pageshow', (e) => {
      if (!e.persisted) return;
      if (!wasPlayingBeforeNav) return;
      if (state.currentIdx < 0) return;
      const t = state.queue[state.currentIdx];
      if (!t) return;
      if (t.audioUrl && audio && audio.paused) {
        audio.play().catch(() => {});
      } else if (t.youtubeId && ytPlayer && ytReady && !isYtPlaying()) {
        try { ytPlayer.playVideo(); } catch (err) {}
      }
      wasPlayingBeforeNav = false;
    });

    // Fire-and-forget remote sync. Local state renders first so signed-out
    // users (and signed-in users on slow networks) see their playlist
    // immediately; the remote fetch reconciles a moment later.
    syncFromRemote();

    // If we arrived via a setlist share link, fetch and show the import banner.
    detectIncomingShare();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
