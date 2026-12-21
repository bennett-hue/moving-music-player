# 005 Header sticker text

Status: settled by theme 2.5.0 (branch `claude/simpler-front-page-2026-12-21`, Dec 21, 2026), once that theme is live. Bennett asked for a simpler front page on Dec 20. The sticker is gone from the header and from the theme. Its words, "Sign up for a free account and get one of these six songbooks.", are one line under the six songbooks at 24px (21px on a phone), with the email box beside it. The rest of this plan is kept as the record of the problem.

Was: open. Blocking: REQUIRES-APPROVAL (the words are Bennett's). TOUCHES-DS: the theme's chrome.css. Needs the theme's source.

## Decision for Bennett

The green sticker in the site header carries "Sign up for a free account and get one of these six songbooks. Pick yours" at 8 to 9px. Either fewer words at a readable size (wording from Bennett), or a larger sticker with the same words.

## Problem

Detector J-5 (text under 14px). Live theme, Dec 9, 2026:

- `assets/css/mm/chrome.css:61`: `.mm-sticker .st-text{... font-size:8px ...}`
- `assets/css/mm/chrome.css:100`: `.mm-sticker .st-text{font-size:9.28px;padding:20px}`
- `assets/css/mm/chrome.css:110`: `.mm-sticker .st-text{font-size:8.32px;padding:18px;line-height:1.2}`

## Target

Sticker text at 12px or more at every width.

## Steps

1. Get Bennett's wording.
2. Change the three rules above in the theme's chrome.css and the sticker's text in its template.
3. Upload the theme through Ghost Admin, keeping the previous theme zip to restore.

## Scope bounds

Keep the sticker's colour, shape, rotation and position.

## Verification

Screenshots of the header at 1280, 900 and 390 px; the text's computed size at each.
