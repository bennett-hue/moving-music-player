# 004 Atlas tap targets on phones

Status: open. Blocking: REQUIRES-APPROVAL.

## Decision for Bennett

Larger tap areas on the list chips and place links, or the dense list as it is. Bigger areas without a bigger look need some space between chips, which lengthens the list a little.

## Problem

Canon KR-3 (44 by 44 px hit areas on touch screens, not overlapping).

- Measured at 390 px on By Activity: about 1,640 controls under 44 px in one direction. The chips are about 18 px tall with 4 px between them; place links and tradition names are one text line tall.
- `scripts/build_atlas_pages.py:347`: `.atlas-page .filter-pill { ... padding: 1px 7px; margin-left: 4px; font-size: 11px; ... }`

## Target

On `(pointer: coarse)` only: chips get `position: relative` and a `::after` with `inset: -8px -2px` so each tap area reaches about 34 px tall without overlap, and rows get `row-gap: 6px`. Tradition names and place links keep their size; the popup they open has full-size controls.

## Steps

1. Add the coarse-pointer rules to `SHARED_CSS`.
2. `python3 scripts/build_atlas_pages.py`, then the checks in plan 001.

## Scope bounds

No change on a mouse-driven screen. No change to the look of the chips.

## Verification

Hit areas measured at 390 px with `elementFromPoint` around each chip; no overlap between neighbours; list height before and after.
