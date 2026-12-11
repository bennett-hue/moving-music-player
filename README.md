# Moving Music Player

Fixed-bottom playlist audio player for [movingmusic.works](https://movingmusic.works).

## What it does

- Adds a small play button to every song card on feed/tag/index pages.
- Tapping play loads the song's audio (via Ghost Content API) and starts a queue from the visible cards in document order.
- Fixed bottom bar shows the current title, play/pause, prev/next, scrub progress, and time.
- Tap the **▲** chevron to expand the queue and see what's coming. Tap any item to jump to it.
- Auto-advances to the next track on `ended`, skipping locked (members-only) tracks.
- Tapping a locked track triggers the Ghost portal signup flow.
- Restores the last-played track + position across page navigations (24-hour TTL).

## Install (Ghost code injection)

Once the file is published on GitHub (this repo, `main` branch), it's reachable via jsDelivr:

```html
<script src="https://cdn.jsdelivr.net/gh/bennett-hue/moving-music-player@main/player.js" defer></script>
```

Paste that into **Ghost Admin → Settings → Code injection → Site Footer** (not Header — needs `defer` and the DOM).

To pin a specific version, replace `@main` with `@v0.1.0` (after tagging a release).

## Develop

```bash
cd ~/moving-music-player
# edit player.js
git add player.js
git commit -m "tweak"
git push
# jsDelivr picks up `@main` changes within ~10 min, or purge:
# curl https://purge.jsdelivr.net/gh/bennett-hue/moving-music-player@main/player.js
```

## Worksong Atlas

The Atlas is three Ghost pages fed by one data file.

- `atlas-map.html` holds the data (`var D = [...]`, one object per tradition) and the Leaflet map. It is the single source of truth. Field guide at the top of `scripts/build_atlas_pages.py`.
- The Cloudflare worker serves the map at `https://mmp-sync.bennett-727.workers.dev/atlas-map.html` from the commit pinned in `worker/worker.js` (`ATLAS_MAP_SHA`). The Ghost page `/atlas/` embeds that URL in an iframe.
- `scripts/build_atlas_pages.py` reads the data and writes `ghost/atlas-regions.card.html` (List By Place), `ghost/atlas-uses.card.html` (List By Activity), and `ghost/atlas.card.html` (the map page). Each file is the body of the HTML card on the matching Ghost page.
- The two list pages hide the site header and carry the Atlas page's blue papercut pennant, "Back to Bennett's Songbook", over the page title (Bennett, Nov 30, 2026). The Atlas page pins its pennant to the bottom of the window; the list pages scroll, so theirs sits at the top. `back_pennant()` in `scripts/build_atlas_pages.py` writes it.
- Each popup on the two list pages has See on map, which opens the Atlas map at that tradition's dot (`/atlas/#tradition=<slug>&view=map`, as On the map does in the Scroll), and a Share on every video, which hands out the video's share page on atlas.movingmusic.works, as the Scroll's Share does: the phone's share menu, or Copy link on a computer (Bennett, Dec 3, 2026). The video ids come from `scripts/build_tv.py`, so a popup and the Scroll share the same page. `scripts/check_atlas_page.py` opens three popups and follows See on map.

To publish a data change:

```bash
# 1. edit the D array in atlas-map.html, then
python3 scripts/build_atlas_pages.py          # validates the data, rebuilds ghost/*.card.html
git add atlas-map.html ghost scripts && git commit -m "Atlas: ..." && git push
# 2. pin the worker to the new commit
sed -i '' "s/ATLAS_MAP_SHA = '.*'/ATLAS_MAP_SHA = '$(git rev-parse --short HEAD)'/" worker/worker.js
git commit -am "Worker: bump ATLAS_MAP_SHA" && git push
cd worker && wrangler deploy
# 3. paste ghost/atlas-regions.card.html and ghost/atlas-uses.card.html into their Ghost pages
```

Step 3 is only needed when the data or the list-page code changed. Step 2 is only needed when atlas-map.html changed. The map page in Ghost never needs touching once it points at the worker URL.

### Names and tags

Bennett set both on Nov 26, 2026.

- The lists show the work in English first, before any words in another language. A tradition whose name starts in another language carries an English lead, field `e`: a few plain words that name the work, taken from its description. The lists print the lead, then the tradition's own name: "Rice-pounding songs", then "Hò giã gạo". Where the listed name mixes the two ("Asare planting songs"), field `o` holds the part that is the tradition's own ("Asare").
- Give a new tradition a lead unless its name is already plain English. Do not change `n`: links and the Scroll's picks find a tradition by it.
- The Map's info panel and the Scroll still print `n`.
- On a wide window the Scroll's left column holds the Atlas map itself, small: one `atlas-map.html` frame in two sizes. See "How it ties to the Atlas" in `docs/movingmusic-tv.md`.
- The three video tags are "Working and moving", "Showing and teaching", and "In concert" (Bennett, Nov 30, 2026; before that, "Sung while working or moving", "Sung to show or teach", and "Sung in concert"). `DELIVERY_LABEL` in `scripts/build_atlas_pages.py` holds them and the Scroll reads them from there. `atlas-map.html` repeats them by hand in three places.
- The small chips on the two lists use the short forms in `DELIVERY_SHORT`: "While working", "Teaching", and "In concert". A long chip on every row made List By Activity 15% longer on a phone.

### The map picture

Both maps draw one coastline in three tan colors: the full map in `atlas-map.html`, and the small maps on the Scroll page (`tv.html`). Bennett chose this look on Nov 26, 2026: the detailed coastline, in tan and darker tan. Keep both maps on it.

- `basemap/world.gif` is the source: the world as it was first drawn, white land on a black sea.
- `scripts/build_basemap.py` colors it. It writes the picture inside `atlas-map.html`, and `tv/land.png`, the land shape for the small maps. It needs Pillow.
- `scripts/build_tv.py` puts `tv/land.png` into `tv.html`.

Up close the picture goes soft, so the full map draws the land itself (Bennett, Dec 1, 2026). It zooms in to 4.25, 8 times closer than the picture's own limit of 1.25. Past 1.25 it hides the picture and draws Natural Earth's 1:50m land and lakes through the map's `project()`, in the same colors. It also draws the country lines, on the full-size map only: thin and pale (`#8f8166`, 1 pixel, 60% opacity), over the land and under the dots.

- `scripts/build_map_lines.mjs` writes `basemap/land.json` and `basemap/borders.json` from world-atlas 2.0.2 (`land-50m.json`, and `countries-50m.json` with `topojson.mesh(world, world.objects.countries, (a, b) => a !== b)`, so only shared borders draw, not coasts) and Natural Earth's 50m lakes. `land-50m.json` fills the lakes in as land, so the lakes come from Natural Earth's own lakes file.
- It cuts the land and breaks the lines at the map's seam, the meridian opposite `LAM0`. Both files record `LAM0` as `lon0`, and the map skips a file that does not match. If `LAM0` changes, run the script again.
- `scripts/build_pages.py` puts both files in the Pages zip, next to `atlas-map.html`.

To change a color:

```bash
# 1. edit PAPER, SEA, or LAND at the top of scripts/build_basemap.py,
#    and the same color in tv/template.html (--paper2, LOOK_PANEL), then
python3 scripts/build_basemap.py
python3 scripts/build_tv.py
python3 scripts/check_atlas_page.py
# 2. commit, then pin both ATLAS_MAP_SHA and TV_SHA in worker/worker.js to that commit
```

## movingmusicTV

A scrolling feed of worksong videos at `/tv/`, built from the Atlas data plus `tv/finds.json`. Full notes: `docs/movingmusic-tv.md`.

```bash
python3 scripts/build_tv.py            # validates, rebuilds tv.html and ghost/tv.card.html
git add tv tv.html ghost scripts && git commit -m "TV: ..." && git push
# pin the worker to the new commit, then deploy
sed -i '' "s/TV_SHA = '.*'/TV_SHA = '$(git rev-parse --short HEAD)'/" worker/worker.js
git commit -am "Worker: bump TV_SHA" && git push
cd worker && wrangler deploy
```

After an Atlas data change, run `scripts/build_tv.py` too, so the TV picks up the new videos.

Before the pin, run the two checks: `python3 scripts/check_atlas_page.py` for the layout, and `node scripts/check_scroll_order.js` for the order of the Scroll.

Finds need no deploy. The Send button on Bennett's phone posts to `/tv-inbox` (`worker/tv.js`) and the video is on the TV within a minute, with his line under it if he typed one. Filing it (`scripts/tv_intake.py add`, then `scripts/tv_intake.py lines` to copy his lines word for word) and committing `tv/finds.json` to `main` updates the TV and the Atlas within about five minutes. Visitors suggest videos and fixes from the Atlas info panel (`worker/suggest.js`); Bennett reviews them at `/review.html` on the worker, and nothing goes public until he adds it. Takedown requests come from the form at movingmusic.works/takedown/ (`ghost/takedown.card.html`), which the Scroll's "contact Bennett" link opens, and land first on the same review page.

## The chorus page

Members join the chorus, see the coming events from the chorus's Google Calendar (Mighty Worksong Community Chorus), say "I'm coming", and talk on a board, at `/chorus/`. Full notes, and how Bennett adds an event: `docs/chorus.md`.

- `chorus.js` draws the page. The HTML card `ghost/chorus.card.html` loads it from jsDelivr at a pinned commit.
- `worker/chorus.js` holds the routes under `/chorus/`, `worker/ics.js` reads the calendar, and `worker/ghost.js` talks to Ghost.
- `ghost/chorus-board.card.html` is the board: Ghost's own comments on a members-only page.

```bash
cd worker && npm test                 # the worker
node scripts/check_chorus_page.mjs    # the page, in headless Chrome
# then pin ghost/chorus.card.html to the commit that holds chorus.js. See docs/chorus.md.
```

## The songbook cover on song pages

A song's page shows one songbook: a small copy of its cover, left of the title, in place of the theme's songbook label. Bennett chose this on Dec 10, 2026. Most songs sit in two or three songbooks (60 of 97 that day), and he would rather visitors not think about that. The label named the same songbook whichever one the visitor came from.

- The code is one block in `ghost/codeinjection-head.html`, "Songbook cover on song pages". It sits in the site header code so the cover is in place before the page is drawn. From the footer code, the old label showed for a frame or two first and the page jumped.
- Which cover: the last songbook page this browser opened, if the song is in it. If not, the first of the song's songbooks in homepage order. That is the one the label named, and what a shared link shows.
- A free member who has picked a songbook sees that one on its songs and the first songbook on the rest, so the cover agrees with the picker's starburst and its line "This song is in ...".
- The six names, their order and their colours are in `BOOKS` in the block. Keep them the same as `PICKABLE` in `picker.js` and the cover colours in the theme's inner.css. The check compares all three.
- The block is live only once its text is in Ghost Admin, under Settings, Code injection, Site header. Before pasting, check that the live value still matches this repository's copy. Other chats edit Ghost directly.

```bash
node scripts/check_song_cover.mjs                             # stand-in pages; nothing leaves this machine
node scripts/check_song_cover.mjs --live --shots /tmp/cover   # the real pages, with pictures
```

To undo, delete the block from the site header code in Ghost Admin and here. The theme's label comes back.

## Roadmap

- v0.1 (this) — basic queue, play/pause/skip, expanded queue, auto-advance, signup on lock
- v0.2 — search/filter-aware queue rebuild on DOM mutation
- v0.3 — drag-to-reorder, queue persistence across pages
- v0.4 — move CSS into theme, migrate from code injection

## License

MIT — Bennett Konesni
