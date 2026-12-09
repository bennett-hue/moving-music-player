# 001 Atlas type and neutral colours

Status: executed on branch `claude/unslop-atlas-type-color-2026-12-09`. Blocking: none. TOUCHES-DS: uses the theme's tokens (`--mm-*` in the theme's inner.css) and the Scroll's tokens (`tv/template.html` `:root`).

## Problem

Canon US-004 (fix at the design-system source), DEC-6 (muted text needs contrast); detector D-4, B-1. The two list pages and the Map never moved onto the site's type and colours, while the Scroll and the rest of the site did. Line numbers are from before this change.

- `scripts/build_atlas_pages.py:293`: `.atlas-page { font-family: system-ui, -apple-system, sans-serif; color: #222; ... }`
- `scripts/build_atlas_pages.py:299`: `.atlas-page .legend .legend-help { color: #888; }` (3.3:1 on the card)
- `scripts/build_atlas_pages.py:353`: `.atlas-search-wrap .hint { color: #999; ... }` (2.7:1)
- `scripts/build_atlas_pages.py:315`: `.wm-popup-content { background: #fff; ... font-family: Georgia, serif; ... }`
- `atlas-map.html:688`: `.wm-info { position: relative; font-family: system-ui, -apple-system, sans-serif; ... }`
- `atlas-map.html:727`: `.leaflet-tooltip.wm-tooltip { font-family: Georgia, serif; font-size: 12px; color: #222; background: #fff; ... }`
- `atlas-map.html:777`: `.filter-label { font-size: 10px; ... color: #888; ... }`
- `atlas-map.html:784`: `.fpill[data-fam="d"].is-active[data-slug=""] { background: #999; ... color: #fff; }` (2.9:1)
- Measured on the live By Activity page: 887 text elements set in system-ui at 11px.

## Target

- List pages (inside the Ghost theme): `var(--mm-sans)` (Work Sans) for text, `var(--mm-serif)` (EB Garamond, weight 600) for tradition names, group headings and the popup title, `var(--mm-ink)` and `var(--mm-ink-2)` for text, `var(--mm-card)`, `var(--mm-paper)` and `var(--mm-paper-2)` for fills, `var(--mm-rule)` and `var(--mm-rule-dark)` for lines. Each token carries the theme's value as its fallback.
- Map: the Scroll's tokens (`--paper`, `--paper2`, `--ink`, `--muted`, `--line`, `--serif`, `--sans`, `--label`) plus the theme's `--rule-dark` for field edges, and the Scroll's Google Fonts link.
- Unchanged: list text sizes, shapes and radii, layout, the three tag colours (`#2A8C82`, `#a67c52`, `#7b6d9a`), every behaviour.
- Work Sans loads at 400, 500 and 600, so bold text uses 600, not 700.

## Repo conventions

The Scroll already does this: `tv/template.html` declares `--paper`, `--ink`, `--muted`, `--line`, `--serif`, `--sans` and `--label` in `:root` and uses them throughout.

## Steps

1. Edit the CSS in `SHARED_CSS` and `TOPNAV_CSS` in `scripts/build_atlas_pages.py`, and the `<style>` blocks of `atlas-map.html`, as in the target.
2. `python3 scripts/build_atlas_pages.py` to rebuild `ghost/atlas-uses.card.html` and `ghost/atlas-regions.card.html`.
3. Do not commit `tv.html` if the only change in it is the build date.

## Scope bounds

Do not touch the data (`var D`), the map picture, the Scroll (`tv/template.html`, `tv.html`), `ghost/atlas.card.html` (no live page uses it), Leaflet's own CSS, or any text.

## Verification

- `python3 scripts/check_atlas_page.py --fonts /tmp/atlas-fonts/node_modules/@fontsource`: 421 checks passed.
- `node scripts/check_scroll_order.js`: 2140 checks passed. `python3 scripts/build_atlas_pages.py --check`: OK.
- Before and after screenshots of By Activity (list and popup) at 1280 and 390 px, and of the Map inside the Scroll.
- Contrast after: legend notes and the filter hint 7.2:1 (were 3.3:1 and 2.7:1), the "Seeking video or recording" pill 5.9:1 (was 2.9:1), the search field's edge 3.7:1 (was 1.4:1).
- List height on a 390 px phone: 46,254 px before, 47,488 px after this plan (+2.7%), because Work Sans sets wider than the system font; 48,022 px (+3.8%) with plan 002 as well.
- Not covered: List By Place by eye (built by the same code), Windows and Android rendering.

## After merge

Publishing follows the README: `python3 scripts/build_pages.py`, upload the zip to the movingmusic-atlas Pages project, then replace the HTML card on /atlas-uses/ and /atlas-regions/ in Ghost, checking each card's hash before and after.
