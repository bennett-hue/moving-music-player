# unslop plans

Fix plans from an unslop audit of movingmusic.works and the Worksong Atlas, Dec 9, 2026. Each plan is one fix, written so an agent with no other context can carry it out.

## How this audit ran

- Tool: unslop 1.0.3 (github.com/0design/unslop-skill at commit 12a35cc): its detector (`skills/audit/scripts/detect.mjs`) and its rule canon.
- Canon: version `public-2026.11.06-1`, 56 rules, read from the plugin repository's own copy (`canon/public/records.json`), which its CHANGELOG says is byte-identical to the served version. It was not read over the plugin's MCP server, so by unslop's own rules this audit issues no pass.
- Scope: this repository (the Scroll, the Map, the two list cards, the Ghost code injection, the scripts), and the live site's theme CSS and pages as served on Dec 9, 2026 (the theme's source is not in this repository).
- Evidence: screenshots at 1280 and 390 px wide of the home, song, songbook, Songbooks, About, Chorus, Albums, Garlic, Teachers and Atlas pages, plus measurements taken in the browser (contrast, fonts in use, hit areas, focus).

## Execution order

| Plan | Status | Blocking | Notes |
|---|---|---|---|
| [001 Atlas type and neutral colours](001-atlas-type-and-neutrals.md) | Executed on branch `claude/unslop-atlas-type-color-2026-12-09` | none | TOUCHES-DS (uses the theme's tokens) |
| [002 Atlas chip contrast](002-atlas-chip-contrast.md) | Executed on the same branch | none (Bennett chose route 1, Dec 9) | |
| [003 Atlas small text](003-atlas-small-text.md) | Open | REQUIRES-APPROVAL | |
| [004 Atlas tap targets on phones](004-atlas-touch-targets.md) | Open | REQUIRES-APPROVAL | |
| [005 Header sticker text](005-theme-sticker-text.md) | Done: theme 2.5.0, live Dec 21, 2026 | none | The sticker is gone. Its words are a line under the songbooks at 21px or more |
| [006 Reduced motion in the theme](006-theme-reduced-motion.md) | Open | none | TOUCHES-DS; needs the theme's source |
| [007 Font smoothing in the theme](007-theme-font-smoothing.md) | Open | none | TOUCHES-DS; needs the theme's source; soft rule |
| [008 Song counts on the songbook covers](008-theme-song-count.md) | Live since Dec 20, 2026, as a block in the site header code; the theme's own rule still to delete | none (Bennett approved it, Dec 20) | TOUCHES-DS; needs the theme's source for the last step; not from the unslop audit, found Dec 19, 2026 |

Theme plans (005 to 007) wait until the theme's source has a home that changes go through. Plan 008 does its work with a block in the site header code until then.

## Checked and left alone

- Decisions Bennett made, kept as they are (canon US-001, US-007): the homepage's songbook covers with page lines in their shadow (Dec 1), the tape labels and the blue pennants (Nov 29 and 30), the tan map and its colourful dots (Nov 26 and 29), the intro "A living atlas of musical labor traditions" (Dec 1), the clickable legend lines (Dec 1), the three tag names and their short chip forms (Nov 26 and 30).
- The dim on the Songbooks page, kept as it is. Rows a visitor cannot open in full are dimmed to 55%. The dim carries the access signal, and the labels ("Full access with membership") show only on hover or focus: Bennett set that on Oct 17, 2026. Measured on Dec 19, 2026: for anyone who is not a paid member, 15 of the 18 rows are dimmed, and their song count and the line under the name read 2.55:1 and the name 2.80:1, under the 4.5:1 that text this size needs. A dim of 82% would pass (4.62:1 and 5.22:1) and is faint. Bennett saw both and chose on Dec 20, 2026 to keep 55%. The rule is in the theme's inner.css (`.route.tier-paid` and `.route.tier-free`, `opacity:.55`).
- The Chorus page dims past events to 50% (`.mm-season li.mm-past`), which reads 2.31:1. A deliberate dim too. Seen on Dec 19, 2026 and left.
- The Scroll: already on the site's type and colours. Its small capitals are the site's label style (Alegreya Sans), and it already honours reduced motion.
- Keyboard focus: the detector flags Edition's `outline: none` rules in the theme's screen.css, but the theme's own layer restores focus styles. Tabbing through the home, song and By Activity pages (the first 25, 34 and 45 controls), every one showed a visible change on focus.
- No emoji as interface icons, no gradient text or purple glow (the purple glow in some screenshots is YouTube's own "Video unavailable" screen), no monospace, no invented metrics or testimonials, no service notes or build ids on any page.
- `var CAT` in `atlas-map.html` holds Tailwind's stock palette (`#1d4ed8`, `#b45309` and so on) and nothing reads it. Visitors never see it; it is noted here rather than planned.
