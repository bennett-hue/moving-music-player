# 008 Faded text on the Songbooks page and the songbook covers

Status: written as site header code on branch `claude/fade-contrast-2026-12-19`, Dec 19, 2026. Not live. Blocking: REQUIRES-APPROVAL (the dim's strength is Bennett's call, and so is going live). TOUCHES-DS: the theme's inner.css. The last step needs the theme's source.

Not from the unslop audit. Found on Dec 19, 2026, when the live site was measured against a list of "AI look" tells Bennett sent.

## Decision for Bennett

On the Songbooks page the dim on a row carries the access signal: full strength means you can open it, dimmed means you cannot open all of it. The labels ("Full access with membership") are explanation, so they show only on hover or focus. Bennett set that rule on Oct 17, 2026. This plan keeps it.

The open choice is how strong the dim is. Opacity on text trades the signal against contrast:

| Dim | Name | Song count and line | |
|---|---|---|---|
| 55% (the theme today) | 2.80:1 | 2.55:1 | easy to see, fails |
| 70% | 3.93:1 | 3.50:1 | fails |
| 75% | 4.42:1 | 3.92:1 | fails |
| 80% | 4.98:1 | 4.40:1 | fails by a hair |
| 81% | 5.10:1 | 4.51:1 | passes by a hair |
| 82% (this plan) | 5.22:1 | 4.62:1 | passes with a little room; faint |
| 85% | 5.60:1 | 4.96:1 | passes |
| 100% (rows open to all) | 7.89:1 | 7.24:1 | |

A stronger signal that also passes needs a carrier other than the strength of the text. That would be a new design and is not part of this plan.

## Problem

Text under 4.5:1, the least that text under 24px needs against its ground (WCAG 2.1, 1.4.3). Measured on the live site on Dec 19, 2026, at 375 and 1280 px wide, signed out:

- `assets/css/mm/inner.css`: `body.mm-inner .mm-cover--book .mm-count { opacity:.85 }`. The song count under a songbook page's title, cream at 85% on the cover colour: Walking & Jogging 3.86:1, Rowing, Paddling & Sailing 3.83:1, Field & Forest 3.91:1. The other three pass (Dance & Instrumentals 4.55:1, Original Worksongs 5.41:1, Home, Gathering & Lullabies 6.34:1).
- `assets/css/mm/inner.css`: `body.mm-inner:not(.mm-paid) .mm-pagewrap .gh-content.mm-shelves .route.tier-paid h3 > a:not(.mm-tier-link)`, the same for `.route.tier-paid > p`, and both again for `.route.tier-free`, all at `opacity:.55`. For anyone who is not a paid member that dims 15 of the 18 rows the Songbooks page shows. The name (`#8a2f22` on `#fbf8f2`) reads 2.80:1; the song count and the line under the name (`#5a5248`) read 2.55:1.

## Target

- The cover's song count at full strength, the same as the title: 4.61:1 to 8.74:1 across the six covers.
- The dim at 82%: song count and line 4.62:1, name 5.22:1.

## What is on the branch

One block in `ghost/codeinjection-head.html`, headed "Faded text made readable". It repeats the theme's two selectors with the new values. The site header code prints after the theme's stylesheets, so equal selectors win by coming later. It goes live only when the header code is saved in Ghost Admin.

`scripts/check_faded_text.mjs` reads the live pages with and without the block.

## Steps left, once the theme's source has a home

1. In inner.css, delete `body.mm-inner .mm-cover--book .mm-count { opacity:.85 }`.
2. In inner.css, change `opacity:.55` to `opacity:.82` in the `.route.tier-paid` and `.route.tier-free` rule.
3. Ship the theme, keeping the previous theme zip to restore.
4. Run `node scripts/check_faded_text.mjs`. When it notes that the theme has the fix, delete the "Faded text made readable" block from `ghost/codeinjection-head.html` and from the live site header code, and run it again.

## Scope bounds

Keep the dim as the access signal. Keep the labels hidden until hover or focus. Do not change the colours, the label words, or which rows are dimmed.

Not in this plan: the Chorus page dims past events to 50% (`body.mm-inner .mm-season li.mm-past`), which reads 2.31:1. Left as it is.

## Verification

`node scripts/check_faded_text.mjs`: 41 checks on Dec 19, 2026, all pass with the block. It covers the Songbooks page and the six songbook pages at 375 and 1280 px wide, a paid member, the labels on hover and focus, and eight pages the block must leave alone.
