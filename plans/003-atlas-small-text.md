# 003 Atlas small text

Status: open. Blocking: REQUIRES-APPROVAL.

## Decision for Bennett

Raise the list descriptions and chips to readable phone sizes, accepting a longer page, or keep the list compact. Bennett kept the chips short on Nov 26 because a long chip made List By Activity 15% longer on a phone, so the page's length is his call.

## Problem

Detector J-5 (text under 14px on a phone).

- `scripts/build_atlas_pages.py:315`: `.atlas-page .atlas-list .entry-summary { ... font-size: 12.5px; ... }`
- `scripts/build_atlas_pages.py:347`: `.atlas-page .filter-pill { ... font-size: 11px; ... }`
- `scripts/build_atlas_pages.py:337`: `.wm-popup-content .send-to-player button { ... font-size: 10px; ... }`
- `atlas-map.html:722`: `.wm-info .send-to-player button { ... font-size: 10px; ... }`

## Target

Descriptions 14px, chips 12px, Play in bar and + Queue 12px. Expect List By Activity to grow by roughly a tenth on a phone; measure it.

## Steps

1. Change the sizes above.
2. `python3 scripts/build_atlas_pages.py`, then the checks in plan 001.
3. Measure `.atlas-list` height at 390 px before and after and report it.

## Scope bounds

No change to fonts, colours, layout or text.

## Verification

Screenshots at 390 and 1280 px; the measured list height; every check in plan 001.
