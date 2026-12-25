# Moving Music theme, Nov 9, 2026 (v2.2.0)

Edition underneath. The homepage, the garlic page, and (from v2.2.0) every song, tag, and page are built from the prototype, with the new header and footer on every page.

## What changed from Takt's Nov 9 draft

- `mm-default.hbs`: a new layout for the homepage and the garlic page. It loads the prototype's fonts, `css/mm/base.css`, `css/mm/chrome.css`, and the page's own CSS. It loads no Edition CSS or JS, so nothing fights the prototype's styles.
- `home.hbs`: the homepage prototype (v3.79), markup and words unchanged except the six songbooks. Songbook counts and membership prices come from Ghost.
- The six songbooks (Bennett, Nov 9): Walking & Jogging; Rowing, Paddling & Sailing; Home, Gathering & Lullabies (tag `gathering`, Cutting an Onion, gold); Field & Forest; Original Worksongs, Bluegrass & Country (tag `originals`, Freedom to Plunk, red); Dance & Instrumentals. Home & Kitchen is no longer a songbook. Card images are named by tag slug, so `pc-gathering.jpg` is now the onion and `pc-originals.jpg` the banjo. `picker.js` and the Worker list the same six at commit `493ce5d` of moving-music-player. After a signup, the Join form says "Thank you! Check your email for the sign-in link."
- `page-garlic.hbs` and `css/mm/garlic.css`: the garlic prototype's look applied to the HTML card already in the Ghost page (its `mm-garlic-*` classes). The words, photos, prices, and the seven Stripe links stay in Ghost.
- `partials/mm-header.hbs`, `partials/mm-footer.hbs`, `css/mm/chrome.css`: the prototype's header and footer, on every page. `default.hbs` (every Edition page) now uses them in place of Edition's header and footer.
- `partials/navigation.hbs`: menus print as plain links. The header menu comes from Settings > Navigation; if that is empty, the four prototype items show. The footer comes from Secondary navigation.
- Removed: `assets/css/site/homepage-rebuild.css`, `assets/css/site/garlic.css`, `partials/cover.hbs`, `partials/featured-posts.hbs`, `assets/images/mm/bennett-meet.png` (replaced by a 62 KB JPEG), and three unused custom settings.

## v2.2.0: the inner pages (Nov 9, 2026)

Built from the inner-page prototype (v3, Nov 9). The words on every page are the ones in Ghost; the templates change only the look, and the prototype's new lines were left out until Bennett approves them.

- `mm-inner.hbs`: the layout for every song, tag, and page. It keeps Edition's `built/screen.css` (Ghost's content cards, the gallery viewer) and `built/main.min.js` (responsive video embeds), and adds `css/mm/chrome.css` and `css/mm/inner.css`. Edition sets the root font size to 62.5%, so `inner.css` sizes everything in px.
- Song pages (`post.hbs`, `partials/mm-post-body.hbs`): the songbook chip and date, the title, the Excerpt under it, the post on a card, Sources and More songs beside it, the Join band for visitors. A short script colors the bold lines of the Lyrics section red and moves the Sources section into the side panel. The songbook is the first of the six the song is tagged with, in homepage order, read from the post's tag classes (Ghost's `has` helper matches tag names, and some names hold commas). The row of tag pills under the title is gone, as in the prototype.
- Tag pages (`tag.hbs`, `partials/mm-tag-cover.hbs`, `mm-cover-book.hbs`, `mm-cover-plain.hbs`, `mm-row.hbs`, `mm-tag-rows.hbs`): the six songbooks open into a painted cover with their papercut; other tags get a plain head with the tag's image if it has one. Songs list in two columns. Lists read up to 500 songs per tag.
- The Index (`tag-library.hbs`): three columns with letter heads drawn by CSS from each row's `data-t`, so they hold when the code injection re-sorts the list.
- Pages: `page.hbs` (any page), `page-about.hbs` (the "Support the work" section moves to a panel beside the story, over the press clippings of 2.19.0), `page-chorus.hbs` (each dated list becomes a season card with the day and time set apart, months named, past events faded, and the next event from today on at the top under "Next up"; sections without a list, such as the sign-up, move to a side panel; a line the script can't read stays as written), `page-songbooks.hbs` (the six painted cards, then the page's groupings as paper panels; the page's own "The six songbooks" list is hidden because the cards replace it).
- The `custom-*.hbs` templates render like any song or page.
- Every Edition hook the player, the picker, and the code injection read is still there: `.post-feed`, `article.feed` with the tag classes, `.feed-title`, `a.u-permalink`, `.feed-visibility-*`, `time.feed-date`, `.gh-content`.
- Two picker fixes in the theme: the picker's pop-up and its Join box are sized in px on these pages (they were at about 60%), and a locked song hides the player's play row along with Ghost's audio card.
- Still on Edition's layout (`default.hbs`): `index.hbs` (/page/2/ and on) and `author.hbs`.

## The Albums page (Nov 9, 2026, added to v2.2.0)

- `page-albums.hbs` and `partials/mm-album-card.hbs`: the page at /albums/, for a Ghost page with the slug `albums` (published, not in the menu). It lists Mountain Mover, In The Field, The Edith & Bennett Album, and Uncommon Kinship, in that order. Each card shows the album's cover from the theme (`images/mm/<tag slug>.jpg`, the homepage's covers), the tag's name, its song count, and the tag's description with its line breaks, and opens the album's tag page. Any text in the Ghost page shows above the list.
- A tag whose slug starts with `album-` and isn't one of the four lists above them, newest first, with the tag's own image as its cover. To give a new album a fixed place and a theme cover, add a `get` for it in `page-albums.hbs` and its cover to `images/mm/`.
- Homepage (`home.hbs`, `css/mm/home.css`): in the album card, the "Albums" tape and the card's empty space open /albums/. Each cover and Listen still open their own album.
- The album styles are at the end of `css/mm/inner.css`.
- Tested on the local Ghost and live at 1280 and 390 px: no sideways scroll, no script errors, and each click target opens the right page.

## v2.4.0: the locked-song box (Dec 20, 2026)

Bennett chose the words on Dec 20, 2026. The stock box said "This post is for subscribers only" with a Subscribe now button, in a bordered box inside the song's card.

- `partials/content-cta.hbs`: one sentence and one button, then "Already have an account? Sign in" for a reader who is signed out. For a song in a songbook: "Sign up for a free account and choose Walking & Jogging as your free songbook." with Sign up free. The sentence names one songbook, the first in homepage order, the same one the chip above the title names. A song page never says that a song sits in more than one songbook.
- Two more sentences, for songs that sentence would be wrong for. They are drafts until Bennett approves them. A song with an open tag (`free`, `courage`, `nasc`): "Sign up for a free account to see this song." A song in no songbook, a paid song, or a signed-in member without access: "This song comes with a membership." with Join Bennett's Songbook.
- `partials/mm-cta-line.hbs`: the sentence and the button, so each case in `content-cta.hbs` is one line.
- `assets/css/mm/inner.css`: the box has no border, background or padding, so there is no box inside the song's card. The sentence is set in the song's own type (EB Garamond 19.2px). The button is at least 44px tall.
- Tested on a local Ghost 6.84.2: `node scripts/check_locked_song.mjs`. See `docs/theme.md` in the repo.

## v2.9.0: two piles, and the header's font on songbooks and albums (Dec 22, 2026)

Bennett asked for "an albums pile next to the books pile and if you click on it, it expands them (not a fan, some other way)" and for the open and close words to go.

- `home.hbs`: the songbooks and the albums lie in two piles, `.piles`, both closed on arrival. A tap on a pile or its name opens it, and the other waits in the corner. The name, the space around, or Escape gathers it up again. The small Albums box beside the song is gone.
- `assets/js/mm/piles.js` (was `fan.js`) places both piles and runs the fan. The albums come from `album-shelf.js`, the same shelf as the Albums page. Its styles are in `assets/css/mm/shelf.css`, which both pages load.
- `partials/mm-album-list.hbs` prints the albums on both pages. Without scripts, the front page shows the covers in two grids of links.
- Titles of songbooks and albums are in the header's font (Alegreya Sans Bold, capitals, .05em apart) everywhere they stand as titles: the covers, the first page inside a book, the album shelf, and each songbook's and album's own page (Bennett: "throughout the site"). The small labels on song pages and the menus keep their type. He tried a font made from his own cut letters first and found it too sloppy here. It is saved in `scripts/bennett_cut/` for something else.
- Original Worksongs, Bluegrass & Country comes last, on top of the pile, after Dance & Instrumentals, on the front page and the Songbooks page (Bennett asked to swap them, and for "Instrumentals" on its own line). The picker and the songbook a song page names keep the old order.
- v2.9.1, the same day: on a phone the Albums page no longer grows about 30px wider for a second while the records peek out.
- v2.10.0, the same day: Songbooks and Albums are out of the front page's menu and under the two piles instead (Bennett: "pull songbooks and albums out of the header and put them below the stacks"). The other pages keep both in the menu, because there it is the only link to either. `chrome.css` does it with `.home-template`, so the menu in Ghost does not change.
- v2.10.0 also gives the covers a surface (Bennett: "texture the front of the books and the albums so they look a little more physical"): fine cotton book cloth on the songbooks, here and on the Songbooks page, and worn card on the album sleeves, here and on the Albums page. Four small pictures, `images/mm/tex-*.webp`, drawn by `scripts/cover_textures/make.py`.
- v2.11.0, Dec 23: the featured song (Walk Along Talk Along) is off the front page, and Meet Bennett goes across it. The words under the two piles are the menu's size. A song no longer names its songbook ("Let's get rid of book names on songs") or its date; the album label stays. The front page's songbooks have the tall shape of the Songbooks page; on a phone they lie two across, with the whole picture showing. A song's page has a bent corner, and at the end the previous and next song: they page through the songbook or album the reader came from, in the order of its own list (`partials/mm-song-turn.hbs`, `js/mm/song-turn.js`). From anywhere else they page through the song's first songbook.
- On phones the Songbooks page shows two books across, not three, so the titles are big enough to read.

## v2.8.0: the Albums page as a shelf (Dec 22, 2026)

Bennett asked on Dec 22, 2026 for the albums "in a similar fashion, though not identical" to the songbooks. He worked through a working page: the sleeves stand level, lean back 6 degrees, and sit in a groove behind a lip.

- `assets/js/mm/album-shelf.js` builds the shelf from the list `page-albums.hbs` prints, then hides the list. Without the script the page is the list of cards it was. A tap on a sleeve brings it forward with its record, notes and songs. "Back to the shelf", Escape, or a second tap puts it back.
- Songs come from Ghost in the order of the album's own page, which is not the track order of the record.
- `images/mm/<tag slug>-large.jpg`: the covers for the shelf, 700 or 800px. The front page keeps the small ones.
- v2.8.1, the same day: In The Field, Edith & Bennett and Uncommon Kinship came out on CD only, so a CD slides out of those three. Mountain Mover keeps the vinyl record. The list is `CDS` in the script.
- A new album needs no theme change: it takes the tag's image and a plain record label. Four albums stand on a shelf, two on a phone. To give it a theme cover, add both sizes to `images/mm/`. Its label color goes in `LABELS` in the script.
- Tested with `node scripts/check_albums_page.mjs`.

## v2.7.0: songs that shuffle, and hand-cut books on the Songbooks page (Dec 22, 2026)

Bennett's answers on Dec 22, 2026: the songs in the front page books are random and change each time, with one that opens for anyone on top; the Songbooks page gets the same hand-cut books, with no fan.

- `home.hbs` prints every song of each songbook, and `assets/js/mm/fan.js` picks up to seven at random on each visit. No song shows in two books at once. The first one is public when the book has a public song left to give.
- `assets/js/mm/book-drawing.js` holds the drawing that was in `fan.js`. `assets/js/mm/songbook-covers.js` uses it for the six covers on the Songbooks page. Without the scripts those covers are the plain painted cards.
- The Songbooks page has a little more space between the covers, for the pages at their edges. The rest of the page, its 55% dim included, is the same.

## v2.6.0: the songbooks in a fan (Dec 22, 2026)

Bennett asked on Dec 22, 2026 for a site that is "more dynamic": the books in a fan that opens when you click. He also said the ruled page lines on the covers felt "stiff, computer generated". He tried a working page, changed it himself, and said "let's make it live".

- `home.hbs`: the six songbooks are `.fan` with six `.fan-book`. Each holds a first page (`.fan-leaf`: name, song count, seven songs, See all) under a cover (`a.card.card--<songbook>.fan-cover`). The songs are named by slug in the template, so Ghost prints their current titles and links. A song that is unpublished drops out. No song is in two books, by Bennett's rule of Dec 10.
- `assets/js/mm/fan.js`: draws the boards and the page block, slightly crooked and different for each book, sets the sizes, opens the fan and the books. Under 720px of page width the fan runs down the page. Tap, Enter, Space, the arrow keys and Escape work. With reduced motion set, nothing moves.
- Without the script, the covers are a plain grid of links.
- The cover loses its `href` when the script runs: while music plays, `player.js` turns every click on a link into a page change.
- The class names start with `fan-` because an old script in the site header code looks for `.cover`.
- `assets/css/mm/home.css`: the old grid, its ruled page lines and its hover are gone. The song and the side cards keep their three columns.
- The ten code injection blocks listed under v2.5.0 were deleted from Ghost on Dec 21, 2026.

## v2.5.0: a simpler front page and header (Dec 21, 2026)

Bennett asked on Dec 20, 2026 for "a new front page that is simpler, somehow": no links under the site name, "because the songbooks themselves tell that story", Chorus to the left of About, and Index and Contents as a list under Songbooks. He approved the mock on Dec 21.

- `partials/mm-header.hbs`: the site name, the menu and the account buttons, on every page. The four links under the name are gone, and so is the homepage's sign-up sticker (`partials/mm-sticker.hbs` is deleted). The homepage has Log in and Sign up like every other page.
- `partials/navigation.hbs`: the menu keeps the order set in Ghost. The item that opens `/songbooks/` is a word that opens a short list: Contents (the page at `/songbooks/`), then the item that opens `/tag/library/` (Index). The list is a `<details>`, so a tap, a click or Enter opens it with no script. A short script in the header closes it on Escape, on a tap elsewhere and when the keyboard moves on. With no Songbooks item in the menu, Index shows in the row like any other word.
- `home.hbs`, `assets/css/mm/home.css`: the six songbooks in one grid, three across and two on a phone. Under them, for visitors, one line with an email box: "Sign up for a free account and get one of these six songbooks." (the sticker's words). Then a song with Meet Bennett and the Albums box beside it, and the membership in one panel. A paid member does not see the membership. For a free member its button opens the paid plans.
- Gone from the front page: the two panels with their headings, the Worksong Atlas cover, the Teachers' Kit and papercuttings pennants and the garlic tag. Atlas and Albums are in the menu. The other three can go in the footer (see below). `assets/images/mm/garlic-bulb-tag.png` is still in the theme and no template uses it.
- The songbooks' section is `section.books`. It was `section.find`. Four blocks of the site footer code injection look for `section.find` and rebuild the old page there: Chart your course, Homepage spacing, the Teachers' Kit pennant and the two doors. With no `section.find` they do nothing, so this theme can go live while those blocks are still saved in Ghost.
- Moved into `home.css` from the footer code injection, with their dates: the wide-screen proportions (Nov 9), the space over the songbooks (Nov 9), the Albums box at 901px and up (Nov 12) and the book pages (Dec 1). The values are the same, except three smallest sizes between 901px and 1090px: songbook names start at 16px (was 14.9px), song counts at 13px (was 11.2px) and the place line on the Meet Bennett card at 12.8px (was 11.8px). The code injection's values win while its blocks are still saved in Ghost.
- `assets/css/mm/chrome.css`: one row from 1121px wide; under that, the name and the buttons on the first row and the menu on the second. Every menu word is 44px tall. The signed-in header of Nov 12 is kept as it was: plain blue Account for a paid member, plain blue Free Account and the red Support the songbook for a free member.
- The Sign up free and Join Bennett's Songbook buttons on the front page are 44px tall. They were 42px.

Set in Ghost Admin when this theme goes live (Settings > Navigation). The theme works with the menus as they are, so the order of these steps does not matter.

- Primary: Songbooks, Albums, Atlas, Index, Chorus, About. Today Chorus is first.
- Secondary (the footer), if Bennett wants the three links that left the front page: add Teachers' Kit (`/teachers/`), Garlic (`/garlic/`) and Papercuttings (`http://www.duckbackfarm.com/art`) before Instagram.

Then these code injection blocks can be deleted in Ghost Admin and in `ghost/codeinjection-head.html` and `ghost/codeinjection-foot.html`. The front page looks the same with them and without them.

- Head: Header line removed (Dec 1); Two doors on the homepage, part 1 of 2 (Nov 28).
- Foot: "Chart your course" ribbon (Nov 9); Homepage spacing (Nov 9); Wide-screen homepage proportions (Nov 9); Signed-in header (Nov 12); Albums card at 901px and up (Nov 12); "Teachers' Kit" pennant (Nov 14); Two doors on the homepage (Nov 28); Book pages on the homepage (Dec 1).
- Keep: the picker, the Sign-up notice, the Share button, the Mountain Mover pre-order buttons and every block for other pages.

Tested on a local Ghost 6.84.2 with `node scripts/check_front_page.mjs`, alone and with the live code injection of Dec 21, 2026 put into every page, as a visitor, a free member and a paid member, from 320px to 1600px wide. See `docs/theme.md` in the repo.

## 2.25.0 (Dec 25, 2026): play buttons in the open songbooks

- An open book on the front page has Play all beside its song count, and each song has a play arrow and the + of the other lists (Bennett: "1 click load the whole books into the player to play all", "each one should have a little play arrow beside it like other lists"). `piles.js` draws them; `player.js` 0.13.0 does the work through `window.MMP` (`playSong`, `toggleSong`, `playList`) and says when an icon may need to change (`mmp:change`). With an older player the buttons do not show.
- Play all puts the whole songbook in the player, the songs on the page first, in place of the playlist that was there. The message has an Undo. Saved setlists are not touched.
- A song the reader can't open has a lock, and Play all leaves it out and says how many it plays. A free member opens the public songs, their own songbook and Songs of Courage.

## 2.24.0 (Dec 25, 2026): three big, five small

- On arrival the front page has three big things, the songbooks, the albums and the Atlas, and About, Chorus, the Teachers' Kit, Art and Garlic in one small row below them (Bennett: "the three biggies ... then we keep the icons in a small row of 5 of them below the big 3"). It replaces the ring, where all eight were about one size. On a computer the songbooks stand in the middle, the largest. On a phone they stand above the other two.
- `arrive()` in `piles.js` places them. All eight show above the player's bar on every window `check_front_page.mjs` tries. The free sign-up line is on the first screen of a computer now.
- What happens when a pile opens has not changed, nor has the header.

## 2.23.0 (Dec 24, 2026): an eighth thing, Art

Bennett sells his papercuts on the Papercuttings page now, and asked: "Should there be an "art" icon on the front page?" He saw a picture of it, then said: "yes but tilt it to the right".

- `.art-frame` in `home.hbs`: his papercut A Is for Axe in its black frame (`assets/images/mm/art-frame.webp`), with the name Art under it. It opens `/papercuttings/`. `.af` in `home.css` tilts it 2.2 degrees to the right.
- The ring has eight now, clockwise: the songbooks, the albums, the Chorus, the burgee, Art, the Atlas, the garlic, About. On a computer the Atlas and Art stand side by side at the foot, `PAIR` apart in piles.js. On a phone and an upright tablet Art hangs between About and the Chorus, and on a phone those two are a little smaller to make room.
- With a pile open, the other seven lie in an arc, or on a phone four above three.
- The page's words, pictures, prices and Stripe links are in its one HTML card in Ghost.

## 2.22.0 (Dec 24, 2026): a picture of the page itself

Bennett, about the Times page: "I would rather use my screenshot". In a story with no feature image, a picture at the very top of the text is now the page.

- The headline and the Share button stand above the picture, and Bennett's words under it, on a line with the text in the picture. The newsprint goes; the picture gets the same hand-cut edges and the same shadow.
- The outlet's name, the reporter and the day are in the picture. They stay in the page, out of sight, for those who listen to it. The picture needs an alt text.
- At 700px and narrower the picture runs from edge to edge, so that its letters are as large as they can be. A tap opens it in the picture viewer.
- All of it is CSS, in `css/mm/press.css`. The other stories do not change.

## 2.21.0 (Dec 24, 2026): a newspaper page for each story in the press

Bennett, with a picture of his story in the New York Times: "Make something like this for each of the media pages". Until now those seven pages were laid out as songs, with a list of songs beside them.

- `partials/mm-press-body.hbs` lays the page out in the order of his picture: the outlet's name over a rule, the headline, the photo with its caption and its credit beside it, who wrote it, the day, then the words in large letters. On a phone the caption is under the photo. `css/mm/press.css` has the styles. The paper is the newsprint of the clippings on About, so a clipping opens into its page.
- Every post with the tag Media gets it; `partials/mm-post-body.hbs` sends it there. It is filled from Ghost's own fields: the title ("Outlet: Headline"), the feature image and its caption, the excerpt (who wrote it) and the publish date. `docs/theme.md` says how to add a story.
- In a story with no photo, a YouTube video in the text takes the photo's place, by CSS alone. A browser that does not know `:has()` leaves it in the text.
- The Share button, which the site's footer code puts after a title, stands off the paper (Bennett: "Share buttons should be in a different spot not "in" the article"): outside its top right corner on a computer, and under it, on a line with "More media", in a window under 1160px and on a phone.
- Under the page: the other stories, in place of the songs.
- What is not on it: the outlet's logo, its photo and its paragraphs, which are the outlet's. A name, a photo Bennett may use, a quote of under 15 words and a link to the story stand in for them.

## 2.20.0 (Dec 23, 2026): a seventh thing, the Teachers' Kit burgee

Bennett: "Let's make a seventh thing "teacher's kit" burgee", then "could you modify the banner from the beachhead?" Beachhead is a papercut of his: someone plants a pole on a beach, with a black banner flying from it.

- `images/mm/teachers-burgee.svg` is that banner, let out to the right for the words and with a burgee's two tails. `scripts/teachers_burgee/make.py` draws it from the scan and says what is his and what is new. The page shows through between the cloth and the pole ("remove the black between the banner and the pole"). It opens `/teachers/`.
- Its name is on it, so none stands under it. The other six keep their names below.
- The ring has seven now, clockwise: the songbooks, the albums, the Chorus, the burgee, the Atlas at the foot, the garlic, About. He had the burgee and the Atlas swap places. On a computer the gaps are even, as he asked for the ring of six; `GAP`, `SIDE`, `FOOT`, `DOWN` and `LOW` in piles.js set them. On a phone and on a tablet held upright the garlic, the Atlas and the burgee lie side by side in the last row, a little smaller than the rest.
- The garlic is turned 30 degrees counterclockwise, as he asked. The drawing itself is turned, so its shadow falls straight down. Its name stands under the bulb. On a computer it stands further out and lower than the even gaps would have it ("move the garlic down and left a little bit so the circle feels more balanced", then "down and to the left more"); he chose the place out of two. `OUT` in piles.js sets it.
- With the songbooks or the albums open the other six lie below them, and the burgee ends the row at the right ("move the teachers' kit to the far right of the bottom" - he said it of the songbooks, and the albums follow). On a phone they lie three above three.

## 2.19.1 (Dec 23, 2026): the clippings are on About only

Bennett, the same evening: "i'm having second thoughts on the newspaper clippings on the home page". The front page is as it was in 2.18.0: the six things, the sign-up line, the membership. About keeps its five clippings.

## 2.19.0 (Dec 23, 2026): press clippings on the front page and About

Bennett, on his Media page: "you know some websites have a section with the logos of all of the media they've gotten?" Out of two looks and three places he chose: "Clippings, no dates... and add logos", on the front page and About.

- `partials/mm-clippings.hbs` holds them for both pages: the outlet's name over a double rule, then the headline, on newsprint cut out by hand. Each opens its story on this site. `css/mm/clippings.css` has the styles.
- Front page (until 2.19.1): four, between the sign-up line and the membership. A paid member, who has no membership panel there, does not see them. About: five, under "Support the work" beside the story, for everyone. That column no longer stays in place while the story scrolls, because it is taller than most windows now.
- The names are in this site's letters. The logos belong to the outlets, so each needs its outlet's permission. Offered letters to three of them, Bennett chose "the names are enough". `docs/theme.md` says how to put a logo in, should one come.
- The Library of Congress is on About only, away from the prices. It was a concert, and its name may not be used to suggest that it endorses a product (36 CFR 701.5). The radio story says Maine Public, not NPR: it ran on Maine Public, WBUR and other NPR stations in the region. TEDxFruitvale is the event's full name, as TED asks.
- The letters follow the width of the paper, so the longest name stays on one line from a 320px phone up.

## 2.18.0 (Dec 23, 2026): the magnifying glass is back in the header

Bennett: "We lost the search magnifying glass let's keep that!" It stood left of "Sign in" until the header of Nov 9, 2026 came in without it. Ghost's own search never went away: its script is on every page.

- `partials/mm-header.hbs` has it left of the account buttons, on every page and for every reader. It is a link to `#/search` with `data-ghost-search`, so Ghost's script opens the search on a tap, and a tap that comes too early still works once the script is there. The drawing is the old one, `partials/icons/search.hbs`.
- It finds songs, songbooks and pages of songs by their names and excerpts. Cmd+K or Ctrl+K opens it too.
- The header is no taller for it at any width. On phones under 371 pixels the name and the buttons stand a little closer together to make room. A free member on a phone has it beside Free Account.

## 2.17.0 (Dec 23, 2026): a cover and the garlic's year on the Garlic page

Bennett asked for a cover photo of "the garlic with the whole community chorus involved", then: "I think a collection of photos showing the stages of the garlic growth could be great".

- The Garlic page opens with the crew behind a trailer heaped with garlic (July 30, 2022), across the page. Below the words and the prices stand nine photos of the garlic's year, October to September, each with its month and what we do then.
- The photos and the words are in the page's HTML card in Ghost, like the rest of that page. `ghost/garlic.card.html` is a copy of the card. The photos themselves are only in Ghost, not in this repo, because people's faces are in them. `css/mm/garlic.css` has the styles: `mm-garlic-cover`, `mm-garlic-year`, `mm-garlic-credit`.
- The months are the crop's. Eight of the nine are also the month the photo was taken. The April one, garlic shoots in snow, is from May 9, 2020: Bennett asked for "April", when the garlic comes up. "Shucking" is his word too.
- The photo of the bulbs lies below the prices, so the prices still show on the first screen. On a phone the styles put it there. Since 8:30 pm that day the card has it there too, for computers. On a phone the year stands in two columns under the planting crew.
- The mulching photo is by Dylan Ladds, and the page says so.

## 2.16.0 (Dec 23, 2026): garlic in the ring, and titles on one line

Bennett: "Now let's add garlic to this ring, bringing it to a ring of 6."

- The front page has six things to click. Clockwise from the top left: Songbooks, Albums, Chorus, Atlas, Garlic, About. They stand in a hexagon with its flat side on top: three rows of two, with the middle two further out. `circle()` in `assets/js/mm/piles.js` sizes the ring so all of it shows above the player's bar.
- Garlic goes to `/garlic/`. The picture is his papercut of a bulb, the one on the Garlic page ("use the papercutting garlic you already have"). That file is 93 by 144 pixels, so `assets/images/mm/garlic-bulb.svg` is traced from it (potrace, on a copy ten times as big): black paper over white, the same amount of black as the original to within a tenth of a percent. If a larger scan turns up, trace it again from that.
- With a pile open, the other five lie below it: in an arc on a computer, two above three on a phone, where five names do not fit side by side.
- Every title stands on one line near the foot of its cover, where "Country" is on Original Worksongs, Bluegrass & Country: "all the books should have their last word on that part of each cover". This holds on the front page (`.front .name` in home.css) and on the Songbooks page (`.mm-card h3` in inner.css). There the number of songs stands on the same line, or under the title on a phone. How tall a book is still comes from the longest title.
- The menu on other pages keeps its five words; Bennett was asked and said no to a sixth. Garlic is also in the footer.
- v2.16.1, the same day: on a phone the garlic lies "a little to the left. And a smidge down", 0.14 and 0.08 of an album's width. Its stalk had come close to the word About, and the bulb to the Atlas. Its name stays on the line of the Atlas's name.
- v2.16.2, the same day: on a computer the left side and the right side stand closer together ("The gap between garlic and atlas, and songbooks and albums, is a little big"). Each side moves in as one, so nothing shifts against its neighbors, until the songbooks and the albums are no more than 0.72 of an album apart. In Bennett's window that gap went from 219 pixels to 139. Phones and tablets are as they were.
- v2.16.3, the same day: the songbooks and the albums rise 4 pixels under the pointer, as the other four do ("Songbooks and Albums should bump up like the others"). The same goes for a pile that waits below an open one.
- v2.16.4, the same day: the poster and the stamp are larger, "to be in balance with the other items" (Bennett). The poster went from 0.84 to 0.94 of an album's width, the stamp from 0.78 to 0.92. On a phone the two piles on top are 1.12 times the size of the rest, not 1.15, and start 8 pixels higher, so that all six still show above the player's bar. The postmark shows whole on every screen: on a tablet held upright the edge of the screen cut into it before.
- v2.16.5, the same day: both are larger again ("They could be a little bigger yet!"): the poster 1.03 of an album's width, the stamp 1.01. On a phone every name lies about 4 pixels closer to its picture. That makes the room, so nothing else there is smaller. On a computer the row below an open pile is drawn 96 pixels to an album, not 104, so that its names still show above the player's bar on Bennett's Mac when the songbooks are open.
- v2.16.6, the same day: on a tablet held upright the garlic hangs 0.08 of an album's width lower, as it does on a phone. The larger stamp of 2.16.5 stands further in there, and its name had come within 5 pixels of the tip of the stalk.
- v2.16.7, the same day: on a computer the six stand evenly around the ring (Bennett: "Feels bifurcated at the moment" ... "all elements in the ring should feel equally spaced around the ring"). The gaps in the middle were 143 and 153 pixels in his window, and 19 to 29 at the sides. Now all six are 32 to 55. `GAP` and `SIDE` in piles.js set them. In a tall window the ring no longer stretches to fill the height. Phones and tablets held upright are as they were, but for a narrower seam on an older tablet.

## 2.15.0 (Dec 23, 2026): five things in a circle on the front page

The circle has been a ring of six since 2.16.0.


- The front page opens with five things to click, in a circle: "5 things in a circle, ie. a pentagon", "with the flat side on top". Clockwise from the top left: Songbooks, Albums, Chorus, Atlas, About. All five show on the first screen, above the player's bar, so the window's height sets their size (on a phone, its width).
- Bennett: "Think of this as a carousel. When albums or songbooks is clicked the other three go to the bottom of the carousel and the expansion happens above it. When Atlas or 'About' (formerly Meet Bennett) are clicked, it simply takes you completely to those pages", and "let's add a fifth 'Chorus'". With the songbooks or the albums open, the other four slide round to the bottom of the circle and lie there in an arc. So the albums no longer wait after the last book, and the songbooks no longer stand spine out at the end of the albums' shelf. In `piles.js`, `things` holds each one's size, `circle` sets out the five and `bottom` the four.
- In a low window the books in the fan are a little smaller (172px at the least), so the four below them show too. Under an open book, the other books lie side by side in one row of small ones.
- The Atlas is a closed book in the songbooks' make, in its own blue cloth (#34495C), 17 by 11 and lying longways, "so it's just a little different from the other books... and matches the shape of the map of the world". The map on its cover is the Atlas's own: its projection, coastline and colors, and a dot for each tradition that has a video. It has no words on it: "Just let the black 'ATLAS' text say it all under the book." `scripts/atlas_cover/make.py` in the repo draws `images/mm/atlas-cover.svg` from `atlas-map.html`; run it again when the Atlas has grown.
- The Chorus is a poster: Bennett's own papercut "Come all ye jolly ploughboys, to help plant & sing!" from his gallery, in one green ink (`images/mm/chorus-print.webp`), over the words SING WITH US! He approved the cut and chose the words.
- About is the stamp of 2.14.0 without its words. Its name is under it, like the other four.
- All five names are on the page, so the front page's header has no menu words left. `chrome.css` leaves out these five by their addresses; a word added to the menu in Ghost still shows. Every other page keeps the whole menu.
- The songbook for rowing is now "Shanties/Chanties for Rowing, Paddling & Sailing": in `home.hbs`, `mm-songbook-cards.hbs` and `content-cta.hbs`, in `picker.js` (1.4.1) outside the theme, and on the tag in Ghost.
- The titles on the books stand out a little from the cloth, as if embossed, on the front page and the Songbooks page: `chrome.css`, after the cloth.
- v2.15.1, the same day: the titles are embossed in the cloth itself (Bennett: "an embossed title is the same color as the cover, but darker or lighter"). The letters are the cover's own color made lighter, or darker on the gold book, and so is the number of songs on the Songbooks page. He chose this strength from three: letters in exactly the cover's color were hard to read at the size of the fan, and a much lighter color looked like the cream letters before. The letters have about 3 to 1 contrast with the cloth; the cream had 4.6 or more. The stamp of him is printed in purple (#4a3069), because "Stamp should be a color other than the others 4 items": red, black, green and blue.
- The side of a cover that faces away is hidden, not only turned away. A copy of Safari's engine without 3D drew the inside of each closed book over its cover; iPhones do not, and now nothing can.

## 2.14.0 (Dec 23, 2026): the Atlas on the front page, and Meet Bennett as a stamp

Live for part of one day. 2.15.0 closed the atlas, set the stamp beside it, and took out the spines on the albums' shelf.

- The Atlas lies open where Meet Bennett was (Bennett: "Replace meet Bennett with an atlas, and remove atlas text from top row"). `images/mm/atlas-open.svg` is the Atlas's own map on two pages of a book: its coastline, its colors, and a dot for each tradition that has a video. `scripts/atlas_spread/make.py` in the repo draws it from `atlas-map.html`; run it again when the Atlas has grown.
- Its name stands under it, as under the two piles, so the front page's menu leaves Atlas out. It has Chorus and About. Every other page keeps all of them.
- Meet Bennett is a postage stamp on the atlas's corner that opens About ("Maybe meet Bennett becomes a small stamp that clicks through to about"). `images/mm/bennett-stamp.jpg` is his photo in one ink. The postmark says Belfast, Maine, as the card did. The card's words ("Find your inner foghorn...") are off the front page and stand nowhere else.
- On the albums' shelf, the rowing book's spine says SHANTIES (Bennett: "Shanties yes"): `data-spine` on its cover in `home.hbs`.

## 2.13.0 (Dec 23, 2026): The Maine Course, shorter covers, songs on slips

- The Maine Course (tag `maine`) is the ninth songbook, with Bennett's papercut of Simon St. Pierre (`pc-maine.jpg`, made from his photo of the cut) on spruce green #2F5D46. A free account can pick it. A songbook holds songs only, so press pieces do not carry its tag.
- The front page's covers end a little below their titles (Bennett: "the books are too tall... they should be cut off"). `piles.js` measures the titles: in the fans every book takes the height its longest title needs, and on a phone the two side by side do. Nine books lie in fans of five and four on a computer, three rows of three on a tablet, two across on a phone.
- The songs either side of a song also sit on two slips of paper tucked behind the top of its page ("at the top in a creative way, outside the page"). The words at the end of the song stay. `js/mm/song-turn.js` fills both.
- The songbook for rowing is now "Shanties and Chanteys for Rowing, Paddling & Sailing". The name is in `home.hbs`, `mm-songbook-cards.hbs` and `content-cta.hbs`, in `picker.js` outside the theme, and on the tag in Ghost. On a cover, "Shanties and Chanteys for" is set smaller, above the rest.
- v2.13.1, the same day: what is open on the front page starts right under the header (Bennett: "reduce the space between the header and the top of the books. They should almost reach the header"). The waiting pile had a row of its own above. It now comes last: the albums take the place after the last book, and the songbooks stand at the end of the albums' shelf.
- v2.13.2, the same day: on that shelf the songbooks stand spine out, not in a small pile (Bennett: "this view the books look awkward"). Each spine has its book's cloth, the first word of its tag (WALKING, MAINE), and a thickness that follows its number of songs. On a phone they have a shelf of their own under the albums. The same day's v2.13.1 put the pile itself there.

## 2.12.0 (Dec 23, 2026): Love Songs and Songs of Courage are songbooks

- Bennett chose the covers: The Gift for Love Songs (`pc-love.jpg`, rose #A2506A) and Obligatory Puffin for Songs of Courage (`pc-courage.jpg`, burnt orange #A65D2A). They are the Ghost tags `love` and `courage`. The Maine Course followed in 2.13.0.
- A free account can pick Love Songs. Songs of Courage is open to everyone, so it is not in the picker, and its count reads "songs, free". `PICKABLE` in `picker.js` and in `worker/worker.js` hold `love`.
- The front page opens the books into two fans on a wide screen, one above the other. `piles.js` takes any number of books from four up.
- The sign-up line has no number in it now: not every book on the page is one to pick.
- On the Songbooks page, the rows for the two in the list below the books are hidden.

## Tested on a local Ghost 6.75 with the step 8 code injection

Homepage, garlic, a song, a tag page, and the Chorus page at 1280, 1000, 820, and 390 px: no sideways scroll, all four fonts load, no new script errors. Signed in as a free member: Account in the header, no sticker. Also renders correctly with the Nov 8 code injection still in place.

## Install

Settings > Design > Change theme > Upload theme > this zip (v2.2.0 is `movingmusic-2026-11-09-inner.zip`). The zip's file name becomes the theme's name, so it does not replace the theme that is live now. Rollback: activate the previous theme again.
