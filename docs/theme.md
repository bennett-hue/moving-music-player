# The site's theme

`theme/` is the Ghost theme that movingmusic.works runs. It is here so that a change to the theme goes through a pull request, not through another block of code injection. Bennett chose that on Dec 9, 2026.

## What is in the folder

The theme exactly as Ghost holds it, byte for byte.

| | |
|---|---|
| Name in Ghost | `movingmusic-2026-11-09-inner` |
| Package | `movingmusic` 2.3.0, Edition underneath (MIT, Ghost Foundation) |
| Came out of Ghost | Dec 20, 2026, as the active theme |
| The zip | 1,219,381 bytes, sha256 `4ef8bc842b9bafa6c302c72a0a8cb4b15b63e9af3d029ab57f5c04b7a7c2c209` |
| Files | 135, 1,583,370 bytes |

`ghost/theme-lock.json` records the zip and the sha256 of every file.

The theme carries its own notes in `theme/MOVINGMUSIC.md`. They were written for version 2.2.0. Nothing in the zip says what 2.3.0 changed.

## Where things are

- `mm-inner.hbs`: the layout for every song, tag page and page. It loads Edition's `assets/built/screen.css`, then `assets/css/mm/chrome.css`, `inner.css` and `player.css`.
- `mm-default.hbs`: the layout for the homepage and the garlic page. It loads `assets/css/mm/base.css`, `chrome.css`, `player.css` and the page's own CSS, and none of Edition's.
- `default.hbs`: Edition's layout, still used by `index.hbs` (page 2 and on) and `author.hbs`.
- `home.hbs`, `post.hbs`, `tag.hbs`, `tag-library.hbs`, `page.hbs`, `page-about.hbs`, `page-albums.hbs`, `page-chorus.hbs`, `page-garlic.hbs`, `page-songbooks.hbs`: one template per kind of page.
- `partials/mm-*.hbs`: the header, footer, sticker, covers, rows and cards.
- `partials/content-cta.hbs`: the box a visitor sees on a locked song ("This post is for subscribers only"). It is Edition's stock partial.
- `assets/css/mm/`: the site's own styles. They load as they are, with no build step.
- `assets/built/`: Edition's CSS and JS, built by gulp from `assets/css/screen.css` and `assets/js/`. Changing a file under `assets/css/blog`, `general`, `misc` or `site`, or `assets/js/main.js`, needs a build before it shows: `yarn`, then `npx gulp build`. The packages the build needs are named in `package.json` and are not in the zip.
- `assets/images/mm/`: the six songbook covers, the four album covers, the photo of Bennett and the garlic tag.

## The live site is the source of truth

Ghost Admin and other chats can upload a theme without touching this repo. Before you change anything in `theme/`, and after any upload:

```
python3 scripts/check_theme.py
```

It checks three things:

1. `theme/` holds exactly the files the lock lists, each with the recorded sha256.
2. Every file under `theme/assets/` equals what movingmusic.works serves for it, byte for byte.
3. Every theme stylesheet, script and image the live pages load is in `theme/assets/`.

The templates and `package.json` are not public, so only the first check covers them.

If the second or third check fails, the live theme is not this one. Bring the live one in before doing anything else:

1. In Ghost Admin, open Settings, Theme, Change theme. Under Installed, open the menu beside the active theme and choose Download.
2. Run `python3 scripts/import_theme.py path/to/the.zip`. It replaces `theme/`, rewrites the lock, and lists anything that looks like a key, token or password. This repo is public.
3. Run `python3 scripts/check_theme.py` again, then commit `theme/` and `ghost/theme-lock.json` together.

## How a theme change goes live

Merging does not publish a theme. Only `worker/**` deploys on merge.

For now the last step is done by hand in Ghost Admin:

1. Change files in `theme/` on a branch and open a pull request. Raise the version in `theme/package.json`.
2. After the merge, zip the contents of `theme/`, with `package.json` at the top level of the zip. Give the zip a new name, such as `movingmusic-2026-12-27.zip`. The zip's file name becomes the theme's name in Ghost, so a new name leaves the live theme in place as the way back.
3. In Ghost Admin, open Settings, Theme, Change theme, Upload theme. Upload the zip and activate it.
4. Download that theme from Ghost and run `scripts/import_theme.py` on it, so the lock records what is live. Run `scripts/check_theme.py`.
5. To go back, activate the previous theme.

Not built yet: a script that makes the zip from `theme/`, and a set way to upload it. Two routes are open and the choice is Bennett's. Claude uploads the zip through his signed-in browser when he says publish, as it saves code injection today. Or a GitHub Action uploads on merge, with a Ghost Admin key that Bennett creates and stores as a repository secret.

## What can move into the theme now

These were waiting for the theme's source to have a home.

- Plans 005, 006 and 007 in `plans/`: the header sticker's text size (`assets/css/mm/chrome.css`, the three `.mm-sticker .st-text` rules), reduced motion, and font smoothing.
- Plan 008: the song count on the songbook covers. The theme's rule is `body.mm-inner .mm-cover--book .mm-count{opacity:.85}` in `assets/css/mm/inner.css`.
- The dated blocks in `ghost/codeinjection-head.html` and `ghost/codeinjection-foot.html` whose notes name the theme as their home: the header line (Dec 1), the Chorus type scale and sign-up badge (Nov 11), the signed-in header and sign-up notice (Nov 12), the two doors on the homepage (Nov 28), the book pages on the homepage (Dec 1), and the Share button (Dec 1).

Move one block at a time. When a rule moves into the theme and the theme is live, delete its block from the code injection in Ghost and from the repo copy in the same change.

Left as it is on purpose: the 55% dim on the Songbooks page rows (`.route.tier-paid` and `.route.tier-free` in `inner.css`). Bennett chose on Dec 20, 2026 to keep it.
