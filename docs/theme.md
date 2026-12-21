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
- `partials/mm-*.hbs`: the header, footer, covers, rows and cards.
- `partials/navigation.hbs`: the menus, in the order set in Ghost (Settings, Navigation). In the header, the item that opens `/songbooks/` is a word that opens a short list: Contents, then Index.
- `partials/content-cta.hbs` and `partials/mm-cta-line.hbs`: the sentence and button a reader sees in place of a song they cannot open. `content-cta.hbs` holds one line for each case.
- `assets/css/mm/`: the site's own styles. They load as they are, with no build step.
- `assets/built/`: Edition's CSS and JS, built by gulp from `assets/css/screen.css` and `assets/js/`. Changing a file under `assets/css/blog`, `general`, `misc` or `site`, or `assets/js/main.js`, needs a build before it shows: `yarn`, then `npx gulp build`. The packages the build needs are named in `package.json` and are not in the zip.
- `assets/images/mm/`: the six songbook covers, the four album covers, the photo of Bennett and the garlic tag. No template has used the garlic tag since 2.5.0.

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

1. Change files in `theme/` on a branch and open a pull request. Raise the version in `theme/package.json`. Test the change on a local Ghost first (see below).
2. After the merge, zip the contents of `theme/`, with `package.json` at the top level of the zip. Give the zip a new name, such as `movingmusic-2026-12-27.zip`. The zip's file name becomes the theme's name in Ghost, so a new name leaves the live theme in place as the way back.
3. In Ghost Admin, open Settings, Theme, Change theme, Upload theme. Upload the zip and activate it.
4. Download that theme from Ghost and run `scripts/import_theme.py` on it, so the lock records what is live. Run `scripts/check_theme.py`.
5. To go back, activate the previous theme.

Between the change and the upload, `theme/` is ahead of the live theme. `scripts/check_theme.py` fails then, and names the files the change touched. Any other file in its list means the live theme has moved: bring it in first.

Not built yet: a script that makes the zip from `theme/`, and a set way to upload it. Two routes are open and the choice is Bennett's. Claude uploads the zip through his signed-in browser when he says publish, as it saves code injection today. Or a GitHub Action uploads on merge, with a Ghost Admin key that Bennett creates and stores as a repository secret.

## Test a theme change on a local Ghost

Try a theme change on a Ghost of your own before it goes near the live site. The local Ghost runs the theme from this repo with test songs and two test members. It has none of the live site's songs, members or code injection, so `picker.js` does not run there. `check_front_page.mjs` can put the code injection into the pages it opens (see below).

It needs Node 22, pnpm (through corepack) and about 600 MB of disk.

1. Install Ghost, in the version the live site runs. On Dec 20, 2026 that was 6.84. `npm install ghost` fails, because the package carries some of its own parts as files, so unpack it and let pnpm install the rest:

   ```
   mkdir -p ~/ghost-local && cd ~/ghost-local
   npm pack ghost@6.84.2 && tar xzf ghost-6.84.2.tgz
   cd package && NODE_ENV=production pnpm install --prod --frozen-lockfile
   ```

2. Copy the theme in and start Ghost. It answers at http://127.0.0.1:2368 and keeps its site in `content/data/ghost-dev.db`.

   ```
   rm -rf content/themes/movingmusic && cp -r /path/to/this/repo/theme content/themes/movingmusic
   NODE_ENV=development node index.js
   ```

3. In another terminal, from this repo, fill the local site and run the check for what you changed:

   ```
   node scripts/local_ghost_setup.mjs
   node scripts/check_locked_song.mjs
   node scripts/check_front_page.mjs
   ```

   `local_ghost_setup.mjs` makes an owner, switches to the theme, sets the menus, and adds the four paid tiers with the live site's names and prices, the pages the menus open, the songbook tags, one test song for each kind of locked song, a free member and a paid member. Ghost checks the theme as it switches, and the script prints any errors and warnings. The owner's password and the members' sign-in links go into `~/ghost-local/test-site.json`, outside the repo. Open a member's link in a browser to see the site signed in.

   The menus it sets are the ones theme 2.5.0 is built for: Songbooks, Albums, Atlas, Index, Chorus, About. `node scripts/local_ghost_setup.mjs --menu=today` sets the live menus of Dec 21, 2026, with Chorus first.

   A sign-in link works for 24 hours until its first use, then for ten minutes and seven uses. Run `local_ghost_setup.mjs` again for new links. A check that needs a member says so when its link has run out.

   The local Ghost's log shows `Unhandled error in event handler for event: TierCreatedEvent` once for each tier the setup adds. The tiers are saved all the same.

4. After another change to `theme/`: copy the theme in again and run the check again. A changed template shows on the next page load. If a new file does not show, stop Ghost and start it again, then run `local_ghost_setup.mjs` once more.

To start over with an empty site, stop Ghost and delete `content/data/ghost-dev.db` and `~/ghost-local/test-site.json`.

The checks that need the local Ghost:

- `scripts/check_locked_song.mjs`: what a reader sees in place of a song they cannot open, for every kind of locked song, signed out, as a free member and as a paid member.
- `scripts/check_front_page.mjs`: the header and the front page, as a visitor, a free member and a paid member, on a phone, a tablet and a computer, then the header on five other pages and the front page at twelve widths from 320px to 1600px. `--shots <folder>` saves pictures.

`check_front_page.mjs --with-code <folder>` runs the same checks with the site's code injection in every page, to show that the code saved in Ghost Admin leaves a theme change alone. The folder holds `codeinjection-head.html` and `codeinjection-foot.html`: use `ghost/` in this repo, or a folder with a fresh copy of the live values. The script puts the code where Ghost puts it. It stops every call to the live site and its worker before the call leaves your computer, and it answers the one question the picker asks the worker itself, so no test member reaches the worker.

## What can move into the theme now

These were waiting for the theme's source to have a home.

- Plans 006 and 007 in `plans/`: reduced motion, and font smoothing. Plan 005, the header sticker's text size, is settled by theme 2.5.0: the sticker is gone and its words are a line under the songbooks.
- Plan 008: the song count on the songbook covers. The theme's rule is `body.mm-inner .mm-cover--book .mm-count{opacity:.85}` in `assets/css/mm/inner.css`.
- The dated blocks in `ghost/codeinjection-head.html` and `ghost/codeinjection-foot.html` whose notes name the theme as their home: the Chorus type scale and sign-up badge (Nov 11), the sign-up notice (Nov 12), and the Share button (Dec 1).
- Theme 2.5.0 holds or retires ten more blocks: the header line (Dec 1), the two doors on the homepage, both parts (Nov 28), Chart your course, the homepage spacing and the wide-screen proportions (Nov 9), the signed-in header and the Albums card at 901px and up (Nov 12), the Teachers' Kit pennant (Nov 14), and the book pages (Dec 1). Delete them from Ghost and from the repo copies once 2.5.0 is live. `theme/MOVINGMUSIC.md` has the list.

Move one block at a time. When a rule moves into the theme and the theme is live, delete its block from the code injection in Ghost and from the repo copy in the same change.

Left as it is on purpose: the 55% dim on the Songbooks page rows (`.route.tier-paid` and `.route.tier-free` in `inner.css`). Bennett chose on Dec 20, 2026 to keep it.
