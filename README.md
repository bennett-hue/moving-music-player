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

Since Nov 13, 2026, GitHub runs the deploy when a merge to `main` changes `worker/`. Nobody runs `wrangler deploy` by hand.

### Putting the two list pages live

A merge does not change `/atlas-regions/` or `/atlas-uses/`. Each is one HTML card on a Ghost page, and the card is the whole built file. Claude can replace it. Bennett does not have to paste. Two sessions did it this way on Nov 27, 2026.

1. Ask Bennett first. Replacing a card changes a public page, so it needs his word each time.
2. Open Ghost Admin (`https://moving-music.ghost.io/ghost/`) in his signed-in browser. If it asks for a sign-in, stop and ask him to sign in.
3. From that page, read the Ghost page: `GET /ghost/api/admin/pages/slug/atlas-uses/?formats=lexical`, with the header `Accept-Version: v5.0`. Its `lexical` holds one `html` node.
4. Check that the node equals the card in the repo from before your change. If it does not, stop. Someone changed the page by hand.
5. Set the node's `html` to the new file as the merged commit holds it. Read it from `raw.githubusercontent.com` and check its SHA-256 against your local file. Send the page back with `PUT /ghost/api/admin/pages/<id>/?formats=lexical` and its `updated_at`. Change nothing else.
6. Read the public page with a fresh address (`?t=<time>`). The card between `<!--kg-card-begin: html-->` and `<!--kg-card-end: html-->` must equal the file.
7. Do one page and check it, then the other. The slugs are `atlas-regions` and `atlas-uses`. Close the tab you opened.

The card as it was stays in the repo at the commit before yours, so a restore is the same steps with the old file.

### Names and tags

Bennett set both on Nov 26, 2026.

- The lists show the work in English first, before any words in another language. A tradition whose name starts in another language carries an English lead, field `e`: a few plain words that name the work, taken from its description. The lists print the lead, then the tradition's own name: "Rice-pounding songs", then "Hò giã gạo". Where the listed name mixes the two ("Asare planting songs"), field `o` holds the part that is the tradition's own ("Asare").
- Give a new tradition a lead unless its name is already plain English. Do not change `n`: links and the Scroll's picks find a tradition by it.
- The Map popups and the Scroll still print `n`.
- The three video tags are "Working and singing", "Worksongs shared out of context", and "Worksongs shared in concert settings". `DELIVERY_LABEL` in `scripts/build_atlas_pages.py` holds them and the Scroll reads them from there. `atlas-map.html` repeats them by hand in three places.
- The small chips on the two lists use the short forms in `DELIVERY_SHORT`: "Out of context" and "In concert". A long chip on every row made List By Activity 15% longer on a phone.

### The map picture

Both maps draw one coastline in three tan colors: the full map in `atlas-map.html`, and the small maps on the Scroll page (`tv.html`). Bennett chose this look on Nov 26, 2026: the detailed coastline, in tan and darker tan. Keep both maps on it.

- `basemap/world.gif` is the source: the world as it was first drawn, white land on a black sea.
- `scripts/build_basemap.py` colors it. It writes the picture inside `atlas-map.html`, and `tv/land.png`, the land shape for the small maps. It needs Pillow.
- `scripts/build_tv.py` puts `tv/land.png` into `tv.html`.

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

Finds need no deploy. The Send button on Bennett's phone posts to `/tv-inbox` (`worker/tv.js`) and the video is on the TV within a minute, with his line under it if he typed one. Filing it (`scripts/tv_intake.py add`, then `scripts/tv_intake.py lines` to copy his lines word for word) and committing `tv/finds.json` to `main` updates the TV and the Atlas within about five minutes. Visitors suggest videos and fixes from the Atlas popups (`worker/suggest.js`); Bennett reviews them at `/review.html` on the worker, and nothing goes public until he adds it.

## Roadmap

- v0.1 (this) — basic queue, play/pause/skip, expanded queue, auto-advance, signup on lock
- v0.2 — search/filter-aware queue rebuild on DOM mutation
- v0.3 — drag-to-reorder, queue persistence across pages
- v0.4 — move CSS into theme, migrate from code injection

## License

MIT — Bennett Konesni
