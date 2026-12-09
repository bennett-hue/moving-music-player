# 002 Atlas chip contrast

Status: executed on branch `claude/unslop-atlas-type-color-2026-12-09`. Bennett chose route 1 on Dec 9, 2026.

## Decision for Bennett (closed)

The coloured tag chips fail text contrast. Pick one route:

1. Dot and label, as the Scroll and the legend already show tags: a coloured dot, then the short name in ink. The chips stop being filled pills.
2. Keep filled pills, with a pale tint of each tag colour as the fill and ink text.
3. Keep them as they are.

## Problem

Canon DEC-6 (text contrast 4.5:1 for text this size).

- `scripts/build_atlas_pages.py:349` to `:352`: `.atlas-page .filter-pill.delivery-pill { color: #fff; }` on `#2A8C82`, `#a67c52` and `#7b6d9a`. White on `#a67c52` ("Teaching") is 3.7:1; white on `#2A8C82` ("While working") is 4.1:1; white on `#7b6d9a` is 4.7:1. The chips are 11px.
- `atlas-map.html:800` to `:802`: the same white-on-colour pills in the Map's filter row, 12px ("Showing and teaching" 3.7:1, "Working and moving" 4.1:1).

## Target

Route 1: `.filter-pill.delivery-pill` gets `background: none; color: var(--mm-ink, #231f1b); padding-left: 0;` and a `::before` dot, 9px, `border-radius: 50%`, in the tag colour, as `.legend .swatch` draws it. The active state keeps `box-shadow: 0 0 0 2px #2A8C82` or moves to an underline. On the Map, the delivery pills do the same, keeping their dimmed state for inactive ones.

Route 2: fills `#d5ebe8` (teal tint), `#ecdccb` (brown tint), `#e2deea` (purple tint) with `color: var(--mm-ink)`. Ink on these tints measures 12.2:1 to 13.2:1.

## Repo conventions

`legend()` in `scripts/build_atlas_pages.py` already pairs a `.swatch` dot with the label; the Scroll prints "● SHOWING AND TEACHING" the same way.

## Steps

1. Apply the chosen route in `SHARED_CSS` and in the `.fpill[data-fam="d"]` rules of `atlas-map.html`.
2. `python3 scripts/build_atlas_pages.py`, then the checks in plan 001.

## Scope bounds

Do not change the tag colours themselves, the chip text, or the region chips.

## Verification

Contrast of every chip label at 4.5:1 or more, measured in the browser; screenshots of By Activity and the Map before and after; the list height on a phone.

## What was done

- Route 1 on the list chips, the popups' tag badges (white on colour at 9px before) and the Map's "Video shows" filters, whose grey dot is the map's own `#bbb`. The Map's standalone intro shows the three kinds the same way.
- Within the same contrast fix, not a choice Bennett made: teal text and white-on-teal buttons measured 3.5:1 to 4.1:1 (video titles and See on map in popups, Play in bar, the Map panel's links). They now use the Atlas's own darker teal, `#1f6b63`, already its pressed shade: 5.9:1 on the card, 6.3:1 under white text. Dots, the active ring and focus edges keep `#2A8C82`.
- Measured after: no text under its contrast threshold on By Activity, By Place, the Map inside the Scroll or the Map on its own, at 1280 and 390 px. Before: 402 on By Activity, 4 on By Place, 10 on the Map.
- List height on a 390 px phone: 48,022 px, +3.8% over the live list.
