# 008 Song counts on the songbook covers

Status: live since Dec 20, 2026, as a block in the site header code. Bennett approved it that day. Open: the theme's own rule still to delete. TOUCHES-DS: the theme's inner.css. The last step needs the theme's source.

Not from the unslop audit. Found on Dec 19, 2026, when the live site was measured against a list of "AI look" tells Bennett sent.

## Decision for Bennett (closed)

Two fades in the theme put text under 4.5:1. Bennett chose on Dec 20, 2026:

- The song count on a songbook page goes to full strength. This plan.
- The dim on the Songbooks page stays at 55%. It carries the access signal. See "Checked and left alone" in `plans/README.md`.

## Problem

Text under 4.5:1, the least that text under 24px needs against its ground (WCAG 2.1, 1.4.3). Measured on the live site on Dec 19, 2026, at 375 and 1280 px wide, signed out:

- `assets/css/mm/inner.css`: `body.mm-inner .mm-cover--book .mm-count { opacity:.85 }`. The song count under a songbook page's title, cream at 85% on the cover colour: Walking & Jogging 3.86:1, Rowing, Paddling & Sailing 3.83:1, Field & Forest 3.91:1. The other three pass (Dance & Instrumentals 4.55:1, Original Worksongs 5.41:1, Home, Gathering & Lullabies 6.34:1).

## Target

The cover's song count at full strength, the same as the title:

| Songbook | At 85% | At full strength |
|---|---|---|
| Walking & Jogging | 3.86:1 | 4.65:1 |
| Rowing, Paddling & Sailing | 3.83:1 | 4.61:1 |
| Field & Forest | 3.91:1 | 4.70:1 |
| Dance & Instrumentals | 4.55:1 | 5.56:1 |
| Original Worksongs, Bluegrass & Country | 5.41:1 | 6.81:1 |
| Home, Gathering & Lullabies | 6.34:1 | 8.74:1 |

## What is live

One block in `ghost/codeinjection-head.html`, headed "Song counts at full strength": `body.mm-inner .mm-cover--book .mm-count{opacity:1}`. It repeats the theme's own selector. The site header code prints after the theme's stylesheets, so the equal selector wins by coming later.

Saved in Ghost Admin on Dec 20, 2026. The live site header code then measured 25,436 characters, sha256 `204cf83e1b939e59`, equal to this file.

`scripts/check_song_count.mjs` reads the live pages with and without the block.

## Steps left, once the theme's source has a home

1. In inner.css, delete `body.mm-inner .mm-cover--book .mm-count { opacity:.85 }`.
2. Ship the theme, keeping the previous theme zip to restore.
3. Run `node scripts/check_song_count.mjs`. When it notes that the theme has the fix, delete the "Song counts at full strength" block from `ghost/codeinjection-head.html` and from the live site header code, and run it again.

## Scope bounds

Only the song count on the six songbook covers. Do not change the dim on the Songbooks page, the cover colours, or any other cover text.

## Verification

`node scripts/check_song_count.mjs`: the six songbook pages at 375 and 1280 px wide, and eight pages for what the block touches, the Songbooks page among them. 32 checks, all pass on the live site on Dec 20, 2026, after the block went live.
