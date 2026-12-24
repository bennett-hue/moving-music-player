# The site's theme

`theme/` is the Ghost theme that movingmusic.works runs. It is here so that a change to the theme goes through a pull request, not through another block of code injection. Bennett chose that on Dec 9, 2026.

## What is in the folder

The theme exactly as Ghost holds it, byte for byte.

| | |
|---|---|
| Name in Ghost | `movingmusic-2026-12-24-c` |
| Package | `movingmusic` 2.23.0, Edition underneath (MIT, Ghost Foundation) |
| Went into Ghost | Dec 24, 2026, from `main` at `b256450`, and was activated at 1:26 pm Eastern |
| The zip | 2,476,275 bytes, sha256 `e429f3c613420ea4def46429eef4e8c89ca73058fb174a009c2ed7166efbfb20` |
| Files | 162, 2,455,077 bytes |

`ghost/theme-lock.json` records the zip and the sha256 of every file. The zip is the one that was uploaded. After the upload the theme was read back from Ghost: 162 files, each with the sha256 in the lock.

The theme before it, `movingmusic-2026-12-24-b` (2.22.0), is still installed in Ghost. Activating it is the way back.

With 2.22.0 the New York Times post changed in Ghost too (Dec 24, 2026, 9:20 am). Bennett's own screenshot of the story stands at the top of its text. The photo by Edith Gawler and the short quote came off the page, since the screenshot has a photo and the quote in it. Her photo is still the picture for shared links. To undo it, restore the version of 8:44 am from the post's history in Ghost.

With 2.21.0 the seven posts with the tag Media changed in Ghost too (Dec 24, 2026, 8:44 am). Ghost keeps each one as it was in its post history.

- Titles, so that the outlet's full name goes over the page: "The New York Times:" (was "NYTimes:"), "Associated Press:" (was "AP News:"), "Maine Public:" (was "NPR / Maine Public:") and "TEDxFruitvale:" (was "TEDx:").
- Excerpts: who wrote the story, or whose program it was. David Sharp wrote the Associated Press story.
- Publish dates, set to the day it happened: TEDxFruitvale October 14, 2011 (was the 15th), Flying Shoes January 28, 2026 (was April 12) and Spirit of Leadership December 1, 2025 (was April 13, 2026).
- Five photos, each with a caption and a credit: by Edith Gawler (the Times), Dylan Ladds (Associated Press, Maine Public, Flying Shoes) and Molly Haley (Spirit of Leadership). The two videos have captions too.
- Text: one short quote on four of them, the last line that repeats the top of the page taken out, and a leftover note in brackets on the Associated Press page taken out.

With 2.16.3 the picture that a link to the site shows changed in Ghost too. See "The picture a link shows" below.

With 2.15.0 these changed in Ghost too:

- The site footer code points at `picker.js` from `d3d648a` (1.4.1, with the shanties book's new name). It pointed at `1ede388` before.
- The tag `rowing` is named "Shanties/Chanties for Rowing, Paddling & Sailing". It was "Shanties and Chanteys for Rowing, Paddling & Sailing".

With 2.13.0 these changed in Ghost too:

- The site footer code pointed at `picker.js` from `1ede388` (1.4.0, with The Maine Course). It pointed at `f9a9200` before.
- The card on the Chorus page points at `chorus.js` from `1ede388`. It pointed at `73b1678` before.
- The tag `rowing` got the name "Shanties and Chanteys for Rowing, Paddling & Sailing".
- Three press pieces (Flying Shoes Radio Hour, Library of Congress, NPR / Maine Public) no longer carry the tag `maine`, because The Maine Course holds songs only.

The theme carries its own notes in `theme/MOVINGMUSIC.md`. They cover 2.2.0, 2.4.0, 2.5.0, 2.6.0, 2.7.0, 2.8.0 and 2.9.0. Nothing says what 2.3.0 changed.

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
- `assets/images/mm/`: the nine songbook covers, the four album covers, the map on the cover of the front page's atlas (drawn by `scripts/atlas_cover/make.py`), the Chorus poster (his papercut), the garlic bulb (his papercut, traced), the stamp of Bennett and the garlic tag. No template has used the photo `bennett-meet.jpg` since 2.14.0. No template has used the garlic tag since 2.5.0.

## The live site is the source of truth

Ghost Admin and other chats can upload a theme without touching this repo. Before you change anything in `theme/`, and after any upload:

```
python3 scripts/check_theme.py
```

It checks three things:

1. `theme/` holds exactly the files the lock lists, each with the recorded sha256.
2. Every file under `theme/assets/` equals what movingmusic.works serves for it, byte for byte. It asks for each file with a one-time `?v=` value. The site's cache keeps a file at its plain address for up to a year, and on Dec 21, 2026 that made this check read the theme that had just been replaced.
3. Every theme stylesheet, script and image the live pages load is in `theme/assets/`.

The templates and `package.json` are not public, so only the first check covers them.

If the second or third check fails, the live theme is not this one. Bring the live one in before doing anything else:

1. In Ghost Admin, open Settings, Theme, Change theme. Under Installed, open the menu beside the active theme and choose Download.
2. Run `python3 scripts/import_theme.py path/to/the.zip`. It replaces `theme/`, rewrites the lock, and lists anything that looks like a key, token or password. This repo is public.
3. Run `python3 scripts/check_theme.py` again, then commit `theme/` and `ghost/theme-lock.json` together.

## How a theme change goes live

Merging does not publish a theme. Only `worker/**` deploys on merge.

A theme goes live when its zip is uploaded and activated in Ghost Admin, and Bennett says when.

1. Change files in `theme/` on a branch and open a pull request. Raise the version in `theme/package.json`. Test the change on a local Ghost first (see below).
2. After the merge, run `python3 scripts/theme_zip.py --out /tmp/<name>.zip`. It reads `theme/` from `origin/main`, writes the zip, and prints the commit, the file count and the manifest's sha256. Give the zip a new name, such as `movingmusic-2026-12-27.zip`. The zip's file name becomes the theme's name in Ghost, so a new name leaves the live theme installed as the way back.
3. Upload and activate. There are two ways.
   - Through a signed-in Ghost Admin tab: put the commit, the manifest's sha256 and the name into `scripts/ghost_admin_theme_upload.js` and run it in the tab, one step at a time: `build`, `upload`, `activate`, `readBack`. Claude does this through Bennett's Chrome when he says publish. The script reads the commit's files from GitHub, checks them against the manifest, uploads them, and reads the theme back from Ghost. It needs no key and no password.
   - By hand: in Ghost Admin, open Settings, Theme, Change theme, Upload theme. Upload the zip from step 2 and activate it.
4. Run `python3 scripts/import_theme.py /tmp/<name>.zip`, so the lock records what went into Ghost, then `python3 scripts/check_theme.py`. Commit `ghost/theme-lock.json`.
5. To go back, activate the previous theme.

Between the change and the upload, `theme/` is ahead of the live theme. `scripts/check_theme.py` fails then, and names the files the change touched. Any other file in its list means the live theme has moved: bring it in first.

Not built: a GitHub Action that uploads on merge. It needs a Ghost Admin key that Bennett creates and stores as a repository secret.

## The picture a link shows

Paste a link to the site into a text message and a picture comes with it. Since 6:12 pm Eastern on Dec 23, 2026 that is `share-nine-songbooks.jpg`: all nine songbooks, fanned out as on the front page. Bennett chose it out of three. Before that it was `share-songbooks.jpg`, six flat tiles from November.

- Ghost keeps the picture in its settings, not in the theme: `og_image`, `twitter_image` and `cover_image` hold the same address. Change the three together. Never empty `cover_image`: `default.hbs` and `index.hbs` read it as a switch for the look of their header.
- A page shows this picture unless it has one of its own. The garlic page, the tag `rowing` and the four album tags have their own. The album In the Field got a JPEG at 6:33 pm on Dec 23, 2026, in its tag's `og_image` and `twitter_image`. Before that its link showed the tag's `feature_image`, an AVIF file at Bandcamp, a format that some apps do not show. The `feature_image` is as it was.
- `ghost/share-nine-songbooks.jpg` is the file as it was uploaded. Ghost serves a smaller copy of it at the plain address, and the upload itself at the same address with `_o` before `.jpg`.
- After a new songbook or a new cover, make the picture again: `node scripts/link_picture.mjs /tmp/link-picture.jpg`, with the local Ghost running. Upload it under a new file name, because phones and other sites keep the picture they already have for an address.

## The Garlic page

The words, the photos, the prices and the Stripe links are in the page's one HTML card in Ghost. `page-garlic.hbs` and `assets/css/mm/garlic.css` lay them out. `ghost/garlic.card.html` is a copy of the card as it was saved on Dec 23, 2026 at 8:30 pm Eastern. Read the card in Ghost before you change it: Bennett edits the pounds left there himself.

- The photos are only in Ghost, in `content/images/2026/12/`: `garlic-crew.jpg` and `garlic-crew-phone.jpg` for the cover, nine `garlic-year-*.jpg`, and `garlic-crew-link.jpg` for link previews (the page's `og_image` and `twitter_image`). They are not in this repo, because people's faces are in them, and they carry no location data.
- The bulbs lie below the prices at every size. With the cover on top they pushed the prices below the first screen on a computer. Bennett said yes to the move.
- When Ghost draws the page it adds `?ref=movingmusic.works` to the Stripe links. The card itself doesn't have it. Copy the card from Ghost Admin, not from the page.

## The Papercuttings page

`/papercuttings/` sells Bennett's framed papercuts (Dec 24, 2026). The words, the 16 pictures, the prices and the Stripe links are in the page's one HTML card in Ghost, with its own styles. Nothing of it is in the theme but the Art frame on the front page, which opens it.

- The pictures are in Ghost, in `content/images/2026/12/papercut-*.jpg`.
- Each piece has a Stripe payment link that takes one sale, then says the piece is sold. The buyer picks up in Belfast, Maine, for free, or pays flat shipping in the US: $35, or $75 for the Hay Fork. No sales tax is added.
- When a piece sells another way, turn off its link in Stripe and mark it sold in the card: put `<span class="mm-cut-sold">Sold</span>` in the place of its Buy link. The card's styles have the look for it.
- A Is for Axe sold that way on Dec 24, 2026. It has been marked in the card since 1:26 pm. It is still the picture on the front page's Art frame, as Bennett asked.
- The footer's Papercuttings link opens this page. Before, it opened duckbackfarm.com/art.

## The press clippings

`theme/partials/mm-clippings.hbs` holds the press clippings beside the story on About (theme 2.19.0). They were on the front page too for an evening. They are written in the theme, not read from the Media page, because a post's title there also holds the outlet and the year.

- To add a story, copy an `<li>` and change the link, the name and the headline.
- The outlets are named in words, and Bennett says that is enough (Dec 23, 2026). To put in a logo after all, get the outlet's permission and its own file first. Do not redraw it or take it from a logo site. Put the file in `theme/assets/images/mm/`, and in the `<b>` replace the name with `<img src="{{asset "images/mm/FILE"}}" alt="The New York Times">`. It shows 22px tall. TED allows only the event's full name, so TEDxFruitvale stays in words.
- `node scripts/check_front_page.mjs` expects the names, the headlines and the links in its list `CLIPS`. Change the list with them.

## A story in the press

Every post with the tag Media is laid out like the page of a newspaper (theme 2.21.0, `theme/partials/mm-press-body.hbs`). To add a story, make a post in Ghost and fill its own fields. No code is needed.

| In Ghost | On the page |
|---|---|
| Title: `Outlet: Headline` | What stands before the first colon goes over the page. The rest is the headline. |
| Feature image | The photo, cut to 3:2. |
| Its caption | Beside the photo. What is in italics there is the credit, on a line of its own: *Photo: Dylan Ladds*. |
| Its alt text | What the photo shows, for readers who cannot see it. |
| Excerpt | Who wrote it: `By Kathryn Shattuck`, or `With Chrissy Fowler`. |
| Publish date | The day the story ran. |
| Tag | Media, first. |
| The text | A quote block for one short quote, then Bennett's own words, then a heading 3 ("Read it") with the links as a list. In a quote, a line in italics is the name of the one who said it. |

- No photo but a video: put the YouTube video at the top of the text, with a caption. It takes the photo's place.
- A picture of the page itself (theme 2.22.0): leave the feature image empty and put the picture at the very top of the text, with an alt text that says what is in it. It becomes the page, with the headline above it and the words under it. A picture about 1,600px wide reads well on every screen. Set the picture for shared links by hand, under the post's Facebook and X settings, or Ghost has none to show.
- A picture of a paper's page holds its logo, its photo and its words. The New York Times wants such a use cleared first, for a fee, through Wright's Media (nytimes.wrightsmedia.com).
- Use a photo Bennett may use, with its photographer's name. The outlet's photo belongs to the outlet or its photographer, and so do its logo and its paragraphs. Quote under 15 words, and link to the story.
- The pictures go into Ghost, never into this repo: it is public, and people are in them.
- `node scripts/check_front_page.mjs` reads five test stories at fifteen widths: with a photo, with a video, with a picture of the page, with none of these, and one whose title names no outlet.

## What went live on Dec 21, 2026

Bennett said to merge and go live. Pull requests 74, 75 and 76 were merged, and theme 2.5.0 was uploaded and activated through his signed-in Chrome.

- The theme: the simpler header and front page (2.5.0) and the locked-song box (2.4.0), with the two sentences Bennett approved that day.
- Settings, Navigation, primary: Songbooks, Albums, Atlas, Index, Chorus, About. Chorus was first before.
- Secondary (the footer): Chorus, Index, About, Media, Teachers' Kit, Garlic, Papercuttings, Instagram. Teachers' Kit, Garlic and Papercuttings are new.
- The code injection was not changed in the switch. Ten blocks of it came out later that day (next section).

Checked on the live site after the switch, as a visitor: the front page on a phone, a tablet and a computer, the Songbooks list, the header on five other pages, twelve widths from 320px to 1600px, three locked songs, and 24 more pages (14 songs picked at random, eight tag pages, the TV page and the author page). The front page equals the pictures from the test site, pixel for pixel, apart from the audio player's progress bar. The Atlas page shows no site header, as before: that page hides it on purpose.

## The ten old code injection blocks, deleted Dec 21, 2026

Theme 2.5.0 holds or retires ten blocks of the site's code injection. Bennett said to delete them. They came out of Ghost at 5:07 pm Eastern, through his signed-in Chrome, and out of `ghost/` in this repo.

- Site header: Header line removed (Dec 1); Two doors on the homepage, part 1 of 2 (Nov 28).
- Site footer: "Chart your course" ribbon (Nov 9); Homepage spacing (Nov 9); Wide-screen homepage proportions (Nov 9); Signed-in header (Nov 12); Albums card at 901px and up (Nov 12); "Teachers' Kit" pennant (Nov 14); Two doors on the homepage, part 2 (Nov 28); Book pages on the homepage (Dec 1).

The header code went from 25,436 to 23,872 characters, and the footer code from 34,867 to 16,726. The deleted text is in this repo's history, byte for byte: `git show f959dc9:ghost/codeinjection-head.html` and `git show f959dc9:ghost/codeinjection-foot.html`.

What Ghost holds now, to compare with before you paste anything into it:

| | Characters | sha256 |
|---|---|---|
| Site header | 23,872 | `32f3df95bf7682b3704ed41f0f8828904071c865df9a62d3bd6a77873a5304db` |
| Site footer | 16,726 | `42be309fca8b7be7177a5c2a4ced2099e2146f4d8704355db978aa075e64706d` |

`ghost/codeinjection-head.html` equals the live header code. `ghost/codeinjection-foot.html` lacks one live block, the Mountain Mover pre-order buttons (Dec 7), which pull request 70 holds. With that merged it equals the live footer code.

One thing changed for readers. On the front page, in windows from 901px to about 1090px wide, the songbook names, the song counts and "Belfast, Maine" in the Meet Bennett box are a little larger. The deleted wide-screen block let them shrink at 901px: the names to 14.9px, beside 16px at 900px, and the counts to 11.2px, beside 13px. The theme's copy of that block starts at 16px, 13px and 12.8px. At 901px the page is 5px taller. At 1000px only the counts (12px to 13px) and "Belfast, Maine" (12.3px to 12.8px) change. From 1120px up, and at 900px and under, nothing changed.

How it was checked:

- Before, on the local Ghost: 188 cases, each loaded with the live code and with the code minus the ten blocks. The front page at 14 widths, and 13 other pages, as a visitor, a free member and a paid member. 179 were the same, pixel for pixel. The other nine were the front page at 901px, 1000px and 1090px, with the change described above and no other. `check_front_page.mjs --with-code` passed with the trimmed code.
- After, as a visitor: 29 live pages and widths, against pictures and measurements taken just before. All the same, apart from the front page at 1000px and the loading bar the browser draws in the audio player. 25 more pages carry exactly the new code and none of the old blocks.
- After, as a paid member, in Bennett's Chrome: the front page, About, a song, the Songbooks page and a songbook. Every element has the box and the styles it had just before.

`theme/MOVINGMUSIC.md` still says the ten blocks can be deleted. It changes with the next theme version, because `theme/` must equal the live theme.

`scripts/check_front_page.mjs` allowed 11.2px text between 901px and 1090px when it ran with the code injection. That allowance is gone: 12.5px holds there too.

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
   node scripts/check_albums_page.mjs
   node scripts/check_song_pages.mjs
   node scripts/check_pick_window.mjs
   ```

   `local_ghost_setup.mjs` makes an owner, switches to the theme, sets the menus, and adds the four paid tiers with the live site's names and prices, the pages the menus open, the songbook tags, one test song for each kind of locked song, a free member and a paid member. Ghost checks the theme as it switches, and the script prints any errors and warnings. The owner's password and the members' sign-in links go into `~/ghost-local/test-site.json`, outside the repo. Open a member's link in a browser to see the site signed in.

   The menus it sets are the ones theme 2.5.0 is built for: Songbooks, Albums, Atlas, Index, Chorus, About. `node scripts/local_ghost_setup.mjs --menu=today` sets the live menus of Dec 21, 2026, with Chorus first.

   A sign-in link works for 24 hours until its first use, then for ten minutes and seven uses. Run `local_ghost_setup.mjs` again for new links. A check that needs a member says so when its link has run out.

   The local Ghost's log shows `Unhandled error in event handler for event: TierCreatedEvent` once for each tier the setup adds. The tiers are saved all the same.

4. After another change to `theme/`: copy the theme in again and run the check again. A changed template shows on the next page load. If a new file does not show, stop Ghost and start it again, then run `local_ghost_setup.mjs` once more.

To start over with an empty site, stop Ghost and delete `content/data/ghost-dev.db` and `~/ghost-local/test-site.json`.

The checks that need the local Ghost:

- `scripts/check_locked_song.mjs`: what a reader sees in place of a song they cannot open, for every kind of locked song, signed out, as a free member and as a paid member.
- `scripts/check_front_page.mjs`: the header and the front page with its eight things to click, as a visitor, a free member and a paid member, on a phone, a tablet and a computer, then the header on five other pages and the front page at twelve widths from 320px to 1600px. `--shots <folder>` saves pictures.
- `scripts/check_albums_page.mjs`: the Albums page as a shelf, on a phone, a tablet and a computer, with four albums and with five and without its script. It takes `--shots` and `--with-code` too.
- `scripts/check_song_pages.mjs`: a song's page: the bent corner, the previous and next song at the end and on the two slips behind the page, from every way a reader can arrive.
- `scripts/check_pick_window.mjs`: the window where a free member picks a songbook, drawn by this repo's `picker.js`: all of it can be reached on a phone and in a low window, and the picker and the worker know the same songbooks.

`check_front_page.mjs --with-code <folder>` runs the same checks with the site's code injection in every page, to show that the code saved in Ghost Admin leaves a theme change alone. The folder holds `codeinjection-head.html` and `codeinjection-foot.html`: use `ghost/` in this repo, or a folder with a fresh copy of the live values. The script puts the code where Ghost puts it. It stops every call to the live site and its worker before the call leaves your computer, and it answers the one question the picker asks the worker itself, so no test member reaches the worker.

## What can move into the theme now

These were waiting for the theme's source to have a home.

- Plans 006 and 007 in `plans/`: reduced motion, and font smoothing. Plan 005, the header sticker's text size, is settled by theme 2.5.0: the sticker is gone and its words are a line under the songbooks.
- Plan 008: the song count on the songbook covers. The theme's rule is `body.mm-inner .mm-cover--book .mm-count{opacity:.85}` in `assets/css/mm/inner.css`.
- The dated blocks in `ghost/codeinjection-head.html` and `ghost/codeinjection-foot.html` whose notes name the theme as their home: the Chorus type scale and sign-up badge (Nov 11), the sign-up notice (Nov 12), and the Share button (Dec 1).
- Done: theme 2.5.0 took in or retired ten blocks, and they were deleted from Ghost and from the repo copies on Dec 21, 2026. The section "The ten old code injection blocks" above lists them.

Move one block at a time. When a rule moves into the theme and the theme is live, delete its block from the code injection in Ghost and from the repo copy in the same change.

Left as it is on purpose: the 55% dim on the Songbooks page rows (`.route.tier-paid` and `.route.tier-free` in `inner.css`). Bennett chose on Dec 20, 2026 to keep it.
