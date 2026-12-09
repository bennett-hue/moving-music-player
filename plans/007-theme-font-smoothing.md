# 007 Font smoothing in the theme

Status: open. Blocking: none. TOUCHES-DS: the theme's base.css, chrome.css and inner.css. Needs the theme's source. Soft rule.

## Problem

Canon KR-8 (soft): choose font smoothing per typeface and size, not one value for all text.

- `assets/css/mm/base.css:25`: `body{... -webkit-font-smoothing:antialiased}`
- `assets/css/mm/chrome.css:27` (`.mm-head`) and `:65` (`.mm-foot`): `-webkit-font-smoothing:antialiased`
- `assets/css/mm/inner.css:32`: `-webkit-font-smoothing:antialiased;`

On a Mac this thins dark text on the light paper, which is most of the site.

## Target

Remove the four declarations. Add `-webkit-font-smoothing: antialiased` only to light text on dark fills, such as the red and black buttons (the dark `.btn` variants in base.css and `.mm-sub` in chrome.css).

## Steps

1. Edit the four rules and add the declaration to the dark-fill rules.
2. Upload the theme through Ghost Admin, keeping the previous zip.

## Scope bounds

Only macOS rendering changes; other systems ignore the property.

## Verification

Screenshots on WebKit (Playwright) of the home and song pages before and after, compared by eye with Bennett.
