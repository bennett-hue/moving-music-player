# movingmusicTV

> Nov 13, 2026: movingmusicTV is now part of the Worksong Atlas. The feed is called the Scroll. One Ghost page, `/atlas/`, holds both views: it opens in the Scroll, and the Map button loads the full map (`atlas-map.html?embed=scroll`) in place of the videos. A dot's "Watch in the Scroll" link plays that tradition. `/tv/` forwards to `/atlas/` with the same link. `/atlas/#tradition=slug` opens that tradition's first video, or the map when it has none. `/atlas/#tradition=slug&view=map` opens the map. File names, the worker routes, the Send shortcut, and the inbox keep their old "tv" names. `ghost/atlas.card.html` is now written by `scripts/build_tv.py`, and `ghost/tv.card.html` is the forwarder. Where this document says "the TV", read "the Scroll".

> Nov 28, 2026: the Scroll and the Map are served from the Cloudflare Pages project movingmusic-atlas, in Bennett's Cloudflare account, at `https://movingmusic-atlas.pages.dev/tv`. The Ghost card on `/atlas/` loads them from there. The worker still serves the live picks (`/tv-finds.json`), the Send button inbox, viewer suggestions, and the check page. Its pinned `/tv.html` and `/atlas-map.html` are no longer loaded by the site. See "Publishing the Atlas".


movingmusicTV is a scrolling feed of worksong videos at movingmusic.works/tv/. It plays every Atlas video that can play in place, plus the videos Bennett sends from Instagram, Facebook, TikTok, and YouTube with the Send button.

At launch it holds 220 videos from 114 places: 210 YouTube, 8 Instagram, 1 Facebook, and 1 video file.

## How it ties to the Atlas

- Channels are the Atlas uses, numbered 1 to 10: hauling, rowing, pounding, carrying, walking, solo pacing, signaling, animal calls, work parties, devotional. All sits in front.
- "Bennett's picks" is set aside (Bennett, Nov 29, 2026: "It is a kinda random assemblage and I'd like to go through and actually pick my faves"). Its channel, its tape label on cards, and its heading on the map are gone, and no sent video leads the Scroll. The videos he sent stay, as ordinary Scroll videos. A new "Bennett's picks" waits until he chooses his favorites.
- Two orders: Mix, the default, and Journey. See "The order" below.
- The name is "Worksong Atlas", on its own. Bennett dropped the line "Moving music from around the world" beside or under it on Nov 30, 2026 ("Maybe we simplify"); he had changed it back to that wording on Nov 29, 2026. Bennett weighed "Moving Music Atlas" on Nov 26, 2026 and kept the name, because "worksong" tells a stranger what the map holds. On Nov 28, 2026 he changed the line from "Moving music from around the world", because the new line in the site header card above it already plays on "moving music", so the page said it twice. The line is his wording.
- One map, two sizes (Bennett, Nov 29, 2026: he preferred the full map's colorful dots to the small map's red ones, and asked to "combine the best of both into a singular thing"). On a wide window the left column holds the Atlas map itself, small, under the header: the same `atlas-map.html` frame the Map button grows over the videos. It loads with the page and never moves in the page, only changes size, so it keeps its state. Small, its dots are plain colored dots (a find's brick ring read as red at that size), the playing video's place wears a brick ring and stays in view, the dashed trail shows the last places played, the channel and At work only filter its dots, and a click on a dot plays that place (a grey dot, with no video yet, opens the map full size at it). Full size, a click shows the dot's info in the left column, as below. The Scroll tells the map its size (`&mini=1`, then `mode` messages), what plays (`now`) and the channel (`filter`). The map answers `now` with the playing tradition's info, and the entry under the small map lists that tradition's videos, the videos sent for it, and the asks, with the playing one marked.
- A tall video stands alone on the right of a wide window, as tall as the window. Its caption (kind of work and credit, title, Bennett's line, the buttons) sits in the left column under the small map, and the map takes all the height the column has left (Bennett, Nov 29, 2026: "Should go on left under the map. That way more space can be for map or video"). The caption used to sit beside the video, where it took about 300px of width that nothing else could use. A wide video keeps its caption under it: such a video already fills its column's width, so moving the caption would not make it bigger. `captionHtml()` in `tv/template.html` writes the caption for both places. Small, the map fits the whole world to its frame, edge to edge one way, and fits it again each time the frame changes size, as it does when the Scroll moves between a tall and a wide video. Under the caption, the tradition's other videos stay listed, with its name and sentence over them, so a visitor can go on clicking through them without going back to the map (Bennett, Nov 30, 2026: "We need to find a way to keep the options visible as you click through"). The list scrolls with the left column when it runs long. On a phone and on a mid-width window, Map opens the map at the playing tradition, so its list is one tap away. `scripts/check_atlas_page.py` checks the list beside a royal barge reel of He ruea, and after a click to the next reel.
- A phone has no small map. Bennett asked for one on Dec 1, 2026 and picked a band along the bottom: the wide window's small map, which rang the playing video's place (PR 54). On his phone he found it "Too cluttered." and chose to remove it (PR 55). See docs/atlas-research-lessons.md before you add anything that stays on a phone screen.
- Narrower windows keep the drawn map: the strip along the top, with the same colors as the Atlas map, and a brick pin on the playing place. It is drawn from the Atlas base map in the same projection, so a dot there sits where the pin sits on the Atlas, on the same coastline and tan colors. Each place's color comes from its first video (`d` on each stop, written by `build_tv.py`).
- Every card from an Atlas tradition links to its pin: `/atlas/#tradition=slug`.
- Every Atlas video is in the Scroll (Bennett, Nov 29, 2026: "Does the scroll have all of the atlas videos? If not it should."). A YouTube playlist, such as an album, plays in place from its first track. A recording that plays only on its own site, such as an archive's track or a Facebook video whose owner refuses embedding, gets a card with a button that opens it there ("This one plays on Tobar an Dualchais."). Autoplay passes over those cards. `atlas_video()` and `OPENS_ELSEWHERE` in `scripts/build_tv.py` decide, and `SITES` names the site. The build prints a note for any Atlas video it cannot show.
- Every Atlas dot with a video links back: "Watch in the Scroll" plays that tradition.
- A clicked dot's info (name, place, summary, videos, the videos sent for it, the viewer asks) shows in a sidebar, not a popup (Bennett, Nov 29, 2026: "Why not put this info in a sidebar?"). Popups opened above their dots and the map's edge limits kept them from panning into view: at the opening zoom, 124 of 141 traditions opened a box that ran off the map. On a wide window the Scroll's left column shows the info in place of the video's entry, and the chosen dot wears a dark ring. Narrower windows have no left column, so the map shows the same info in a panel of its own: beside the map when the map is at least 640px wide, under it when narrower. `infoHtml()` in `atlas-map.html` writes the markup for both. The map sends it to the Scroll (`info` messages) and the Scroll answers its buttons. The Scroll tells the map which one shows it (`&host=1`, then `host` messages).
- Finds reach the Atlas too, live. A find filed under a tradition joins that tradition's videos: in its panel on the map, and in its window on the List by place and List by activity pages. A tradition with 10 or more videos in all (`BIG` in `atlas-map.html` and `scripts/build_atlas_pages.py`) keeps its finds in the Scroll and under "More videos" in its panel (Bennett, Nov 29, 2026: add the Scroll's videos to the Atlas "unless the atlas already has a bunch", such as Mchakamchaka and Sari gan). A pin whose only videos are sent ones lists them all as its videos, however many, and takes its color and its tags from them: on the map once the finds arrive, on the lists when they are built, and in the Scroll (Nov 30, 2026: Zone 2 singing runs, Pole-hauling chants, and Bơi đua thuyền came from Bennett's sent videos alone). The map reads the finds live. The list pages read `tv/finds.json` when they are built, so a newly filed find reaches them at the next publish. A find with a place but no tradition gets its own dot with a brick ring, and its panel says "Not a tradition on the Atlas yet". A find with no place yet shows on the TV only.
- Bennett, Nov 30, 2026: "All of these 'not a tradition on the atlas yet' should now become traditions on the atlas." All 50 sent videos with dots of their own became traditions that day. One joined the pin it belongs to (the Belfast gig crew, on Gig rowing calls). The other 49 became 36 new pins, one per place and kind of work, such as Guuza (Hararghe) and Malhada (Padornelo). Each pin is named for its work in plain English first, with the tradition's own name where the post gives one, and its line says only what the posts and the videos show. Performances away from home sit at the performers' home, as the Nov 29 placement rule says: the Bersaglieri fanfare at Orzinuovi, and the Concarneau bagad that marched in Quimper. Each of these finds carries `tradition` in its check list, so the check page asks Bennett to confirm the pin.
- Inside the Ghost page, YouTube cards have "Play in bar": the video moves to the site's player bar and keeps playing while the visitor browses.
- A card has three buttons at most: On the map, Play in bar, and Share (Bennett, Nov 30, 2026, making the site less busy). The credit above the title ("Univers Patxot on YouTube ↗") is the link to the original post, so the platform's own button went. Share opens the phone's share menu; a browser without one copies the link, and the button says Copy link.
- A caption has no line under the title (Bennett, Nov 30, 2026: "I'm finding the subtitles of videos to often be wrong or simply inaccurate"). The line was the tradition's one sentence from the Atlas, the same under every video of the tradition, so it read as a description of the video and was wrong whenever a video showed something else, such as a concert in a rice field under "as the pestles rise and fall". The sentence stays beside the tradition's name: in the entry in the left column, over the list beside a tall video, and in the map's panel. Bennett's own line about a video stays under its title.
- In a pin's panel on the map, each video takes one line, as in the Scroll's left column: a long title ends in an ellipsis, and a colored dot after it says what the video shows. Play in bar and + Queue appear on hover, or on a touch screen under the row's ⋯ button, one row at a time.
- The scroll nudge (Bennett, Nov 30, 2026: "a fun and light little scroll for next doodad to help people see that there is a scrolling function"). 3.5 seconds after the first video, a paper tape reads "Scroll for the next one", names the next video, and its arrow bobs. A tap on it plays the next video. Once the visitor moves on, it goes, and the browser remembers (`mm-scroll-nudged` in local storage), so it never comes back. It sits in open space and never covers a button: under the caption, else in the margin beside the video, else just above the caption of a tall video that fills a phone (`placeNudge()`). A wide window shows no tape: the left column's Next carries "scroll down for it" and a bobbing arrow instead.
- The title, Worksong Atlas, opens the map with a few words on what the Atlas is, in the left column on a wide window and in the map's own panel on a narrower one (Bennett, Nov 30, 2026: "not all traditions or songs are represented here, this is a sample of what can be found on the internet"). `aboutHtml()` in `atlas-map.html` holds the words. They have no title: "The Atlas" starts the first line, bold and large, and a last line under a rule says how to suggest a video or a fix, by the Suggest an improvement link on each dot (Bennett, Nov 30, 2026). That line shows only while suggestions are open. A dot's info takes their place, its close button shuts them, and the title brings them back. `scripts/check_atlas_page.py` checks this on a laptop and a phone.
- Add a song (Bennett, Dec 2, 2026). A third pill after List By Place and List By Activity, on the same row (90px wide at a 1190px window), asks for a worksong that isn't on the Atlas. On a phone the place tape covers that spot, so the button is the Browse panel's last pill instead. It shows only while suggestions are open: the Scroll asks the worker's `/suggest-config` itself, because a phone loads the map only when it opens. A click opens the map full size, then the map's suggestion form with no dot chosen, the way an entry's Suggest an improvement does. Send or Cancel closes the map and goes back to the video the visitor was on, and a sent song gets a toast: "Thanks. Bennett reads every suggestion." The header's Scroll button closes the form with the map. The about words end with "To add a worksong that isn't here, select Add a song." `scripts/check_atlas_page.py` checks all of this at 1190px, mid-width and on a phone.
- Previous sits over Next in the left column, in the same style, with an up arrow (Bennett, Nov 30, 2026: "Can we get a 'previous' section to match the 'next'?"). It names the video before the way Next names the one after: its title in the same tradition, else the tradition and its place. A click plays it. The first video of a channel has no Previous. `scripts/check_atlas_page.py` checks both.
- The tradition's tape (Bennett, Nov 30, 2026: "I love the little box that explains the tradition"). Every video carries it at its top right, and it stays while the video plays. On the top left it hid YouTube's own title (Bennett, Nov 30, 2026: "The general tradition box covers the youtube-native title and that's clunky", then "it should keep them on all videos, just put them on the top right"). It sits 52px down, under the player's own top row: YouTube puts its sound, captions and settings buttons at the top right. Clicks pass through it to the player's own buttons. On a phone it sits in the header instead, in the gap under Map and Browse, names the video in view, and drops in fresh for each new one; a phone too narrow for the gap (under about 357px) keeps each video's tape. The tape leans down to the right, its left side higher.
- The three video tags are "Working and moving", "Showing and teaching", and "In concert" (Bennett, Nov 30, 2026). See the README.
- On the map, dots that share a spot fan out when tapped (Bennett, Nov 30, 2026: "Fully zoomed in you still can't click on the different dots"). Bangkok held 22 on one spot. The dots spread in a ring around the spot, with a thin line back to it, and each opens with a tap. A stack of more than 12 (`FAN_MAX` in `atlas-map.html`) zooms in first, as far as it takes, then fans out. A stack whose dots never part, because they share one spot, zooms in only to 1.25, as before the map zoomed deeper. A tap on open map, a zoom, a filter, or Escape folds it. A double tap on open map zooms in a step, with the time a person takes between taps (Bennett, Nov 30, 2026: "I should be able to double tap to zoom in the map").
- The map zooms in to 4.25, 8 times closer than before (Bennett, Dec 1, 2026). At 4.25 most of the dots near Belfast, Maine, come apart, and two still share a spot. Past 1.25 the base picture goes soft, so the map draws the land from Natural Earth instead, lakes kept. Country lines are back on the full-size map, drawn as thin pale lines over the land and under the dots, never into the picture. The small map beside the video draws none and never loads them. See "The map picture" in `README.md`.

## The order

Bennett set these rules on Nov 26, 2026, in eight answers. The Scroll's main job is to show the range to a first-time visitor: each video feels different from the last.

Mix, the default order:

- Each tradition's videos are spread evenly from top to bottom, sent videos and Atlas videos alike. Mchakamchaka has 45 of 498 videos, so about every 11th video is a jogging club. Within a tradition, the Atlas videos come in the Atlas's order, then the videos sent for it.
- Until Nov 29, 2026, the newest of Bennett's picks opened the Scroll, and a tradition's picks came before its Atlas videos. Bennett set the picks aside, so neither holds now.
- The mix is new each day. It holds still within a day, so a visitor keeps their place. The day is the visitor's own calendar day when the page opens.

Rules in both orders:

- Firm: never the same tradition twice in a row.
- A tradition is an Atlas tradition. Sent videos with no Atlas tradition count as one tradition when they share a place and a kind of work, such as the 18 videos of one Bangkok running club.
- Where one tradition is more than half of a list, such as mchakamchaka in Walking, no order can keep it apart. There its clubs (accounts) take turns: never the same club or town twice in a row.

Softer rules, in Mix only:

- Not the same country twice in a row.
- Not the same kind of work twice in a row. Bennett added this the same day, after three running clubs from three countries came up in a row. Two videos share a kind of work when they share a use, such as walking or hauling.
- Not the same continent twice in a row, if possible.
- A tradition waits at least half its even gap before it shows again, so the softer rules cannot bunch it up.
- A tradition away for twice its even gap moves ahead of a video that differs from the last one only by kind of work or continent, so the softer rules cannot leave a long hole either. Added Nov 29, 2026, when Rowing reached 100 videos and Sari gan's second video fell 10 places below the first.
- The page looks eight places ahead for a video that fits. In the default list the same country almost never follows itself, the same kind of work does in about 1 place in 200, and the same continent in about 1 in 300. A channel is one kind of work, so that rule does nothing there. A channel that is mostly one continent, such as Rowing, cannot avoid the continent.

Journey:

- The route starts in Belfast, Maine and goes to the nearest place each time.
- It plays one video at each stop, then goes around again for the others.
- Late laps hold only the largest traditions, so the end of Journey takes turns between them.

How it works, for whoever changes it:

- The code is the "order" section of `tv/template.html`: `mixOrder()`, `journeyOrder()`, and `settle()`, which applies the rules.
- A video's country is the last part of its place, such as "Mwanza, Tanzania". `LANDS` in `scripts/build_tv.py` lists the countries of each continent, with other spellings, US states, and Canadian provinces. The build prints a note for any place it cannot match. A video with no known country still follows the firm rule.
- `node scripts/check_scroll_order.js` runs the page's own ordering code for every channel, with and without "At work only", in both orders, over 30 days. Run it after any change to the order, and after `scripts/build_tv.py`.
- `/atlas/#day=2026-12-01` shows the Mix of that day. Use it to see another day's order or to repeat a report.
- When the live list arrives and the visitor is still on the first video, the page opens on the new list's first video. It never swaps the list under a playing video.

## Share links

Bennett, Dec 2, 2026: "all share links should go to the actual post/page/reel/content on the site, now they just point to movingmusic.works/atlas typically."

Two things sent people to the Atlas page in general rather than to the video:

- Facebook links a post to the page's og:url, and Ghost gives `/atlas/` one og:url, `https://movingmusic.works/atlas/`, so the `#v=` part was dropped. Every link preview also showed the same Atlas card.
- The Scroll runs in a frame, so the Ghost page's address stayed at `/atlas/` while a visitor scrolled. The browser's own Share and a copied address carried no video.

What does it now:

- Share on a card hands out the video's share page, `https://atlas.movingmusic.works/v/<id>` (`SHARE_URL` in `scripts/build_tv.py`). Bennett chose the address on Dec 2, 2026. The Pages project movingmusic-atlas answers it: `pages/_worker.js` gives a link preview (Facebook, iMessage, WhatsApp, Slack and the rest) a small page with the video's own title, its tradition and place, and its picture, with og:url set to the share link. YouTube videos show their own picture; a Facebook, Instagram or TikTok video, whose pictures expire, shows the Atlas map (`share/atlas.jpg`). A person is sent on to `movingmusic.works/atlas/#v=<id>`, where the Scroll opens that video.
- `scripts/build_pages.py` writes `share/items.json` (each video's label, tradition, place, and YouTube id) and `share/atlas.jpg` from the built Scroll. A video sent since the last build is looked up in the live finds. `pages/_routes.json` sends only `/v/*` to the worker.
- The Scroll tells the Ghost page what shows, and the page keeps its address on it: `/atlas/#v=<id>` for a video, `/atlas/#tradition=<slug>&view=map` for a pin on the map. It leaves Ghost's Portal addresses (`#/portal/...`) alone. The listener is in `ghost/atlas.card.html`, written by `scripts/build_tv.py`.
- `atlas.movingmusic.works` is a custom domain of the Pages project. Its DNS lives at Namecheap, where movingmusic.works is registered: one CNAME record, `atlas` to `movingmusic-atlas.pages.dev`.
- `python3 scripts/check_atlas_page.py` checks the address and the Share link on a laptop and a phone.

## Links

- `/tv/` opens on the day's Mix.
- `/tv/#v=yt-QZQNe4GJz1c` opens one video. The page's address carries these as the visitor scrolls, and a video's share page sends people to them (see "Share links").
- `/tv/#tradition=menhaden-chanteys` opens the first video of a tradition.
- `/tv/#channel=rowing` opens a channel. Use these for QR codes: a rowing handout can point at the rowing channel.

## Files

- `atlas-map.html`: the Atlas data, still the source of truth for traditions. It also fetches the live finds.
- `tv/finds.json`: filed finds, the hide list, and saved posts that were skipped, with the reason. The live feed reads this file from `main`.
- `tv/youtube-meta.json`: YouTube channel names and frame shapes, for credit lines.
- `tv/land.png`: the land shape for the small maps. `scripts/build_basemap.py` writes it from `basemap/world.gif`, along with the picture in the full map. See "The map picture" in `README.md`.
- `basemap/land.json` and `basemap/borders.json`: the land the full map draws up close, and its country lines. `scripts/build_map_lines.mjs` writes them from Natural Earth. See "The map picture" in `README.md`.
- `tv/template.html`: the TV page: markup, style, and script.
- `scripts/build_tv.py`: builds `tv.html` and `ghost/tv.card.html`.
- `scripts/tv_intake.py`: lists inbox videos and files them into `tv/finds.json`.
- `scripts/check_scroll_order.js`: checks the order of the Scroll on the built page: no tradition twice in a row, an even spread, a new mix each day. Needs Node, no packages.
- `scripts/check_atlas_page.py`: opens the built page in headless Chrome at desktop, mid-width, and phone sizes, opens the Browse panel, and checks the layout. Run it after a change to `tv/template.html` or the map picture, before the pin. `--shots DIR` saves screenshots to look at.
- `worker/tv.js`: the worker routes `/tv-finds.json` (live finds) and `/tv-inbox` (the Send button).
- `worker/suggest.js`: viewer suggestions from the Atlas, and Bennett's review page.
- `tv.html`: the built page. Do not edit it by hand.
- `ghost/tv.card.html`: the body of the HTML card on the Ghost page `/tv/`.

## Send a video

The Send button is an iPhone shortcut in the share menu of every app. Claude can build it as a signed file you open on the Mac: it asks for the inbox key once and syncs to the phone through iCloud. To build it by hand:

1. Open the Shortcuts app and tap +. Name the shortcut Send to movingmusicTV.
2. Tap the info button at the bottom and turn on Show in Share Sheet. In the first block, keep only URLs and Text as input.
3. Add the action Ask for Input. Set the prompt to: Your line (optional)
4. Add the action Get Name, set to the Shortcut Input variable. It gives the post's title as the share menu shows it.
5. Add the action Get Contents of URL with this URL: `https://mmp-sync.bennett-727.workers.dev/tv-inbox?format=text`. Open its options: Method POST, Request Body JSON. Add four text fields: `key` set to the inbox key, `url` set to the Shortcut Input variable, `note` set to the Provided Input variable, and `title` set to the Name variable.
6. Add the action Show Notification, set to Contents of URL.

To send a video, tap Share in Instagram, Facebook, TikTok, or YouTube, then More or Share to, then Send to movingmusicTV. Type or dictate one sentence of commentary: what to watch or listen for. Name the place when you know it. The post's title helps the daily filing, but your line may still be its best clue to where a video is from. For example: "Cape Coast, Ghana. Watch the caller time each line to the pull." To send a video with no line, tap Done with the box empty. The notification names the video, such as "On movingmusicTV: “Pulling the seine at dawn”, with your line." With no title, it names the platform and says what the phone sent: "On movingmusicTV: Instagram video. Your phone sent no title."

Your line shows under the video, marked Bennett, on the TV and in the video's Atlas panel. It goes live within a minute, with no review step.

- To change a line, send the same video again with the new line. The notification says "Line updated."
- To add a line to a video that is already on the TV, send it again with the line.
- Lines over 280 characters are cut at a word, and the notification says so.

The key lives in the shortcut and in the worker secret `TV_INBOX_KEY`, never in this repo. If it leaks, set a new one in both places.

### Tagged posts

Bennett pins this invitation on his channels (Nov 28, 2026):

> Do you sing while you work? Post a clip and tag me. In the caption, say who's singing, where you are, and what job you're doing. If you filmed it, tell me whether I can feature it on Worksongs and in the Atlas.

He chose public posts over private messages because the Atlas plays public posts, credited to whoever posted them, and Claude cannot read his messages. When someone tags him, he sends the post with the Send button, like any find. The daily filing then:

- Reads the caption the way the Labels section says. Who is singing, where, and what job, as the poster gives them, count as what the post states (rule 2), and a name they give counts for ", featuring NAME" (rule 6).
- Matches the video to an Atlas tradition like any other find.
- Records the poster's permission in `ok`, in their words and where they gave it: `--ok "yes, in the caption"`. When the post says nothing about it, `ok` stays out.

A video without `ok` can still play on the TV, since it plays from the public post. Ask before featuring it in an email or a social post (see Rights).

## How a sent video moves

1. The worker checks the key, finds the video id in the link, strips share-tracking parameters, and follows short links (vm.tiktok.com, fb.watch, facebook.com/share) to the real video. Facebook links come out as plain www.facebook.com links.
2. It finds the post's title. YouTube and TikTok titles and channels come from their public oEmbed. Facebook and Instagram offer titles only to approved apps, and no longer return them even then, so their titles come from the phone: the name the share menu shows, minus view counts, the site name, and trailing hashtags. "Reel by Name" on Facebook becomes the credit, and so does an Instagram handle in the title. A title in another language is put into English by Workers AI (the worker's `AI` binding); the original stays with the inbox copy as `title_orig` for the daily filing. Without the binding, or if the translation fails, the title stays as it came.
3. It stores the video in KV as `tvin:<id>`, with the link, the title and credit, your line, the time of the line, and the date. The same video sent twice is stored once. A new line replaces the old one. A video stored without a title gets one when it is sent again.
4. Within a minute it is on the TV, in the Scroll's mix, with your line under it. Its title is the post's title, or the platform, such as "Instagram video", when there is none. It has no place yet, so it has no map dot and no Atlas presence.
5. Every day a scheduled task files the day's videos: place, coordinates, Atlas tradition, uses, what the video shows, credit. It runs `python3 scripts/tv_intake.py pull` to list what's waiting, then `python3 scripts/tv_intake.py add --url ... --label ... --place ... --la ... --lo ...` for each. Guesses go in `--check`. A video from a suggested song carries `hint`: the visitor's words on where it is sung and the work. The filing uses them to find the place, the tradition, and the pin, a new one if no pin fits, and puts those guesses in `--check`. It never passes the hint as `--note`: the note is your line, and only you write it.
6. It runs `python3 scripts/tv_intake.py lines`, which copies your lines into `tv/finds.json` word for word, including new lines on videos filed earlier. Claude never writes or rewrites your line. If you ask Claude to change one, `add --note` stamps the change, so an older send can't overwrite it.
7. It runs `python3 scripts/build_tv.py --check`, commits `tv/finds.json` to `main`, and pushes. Within about five minutes the filed copy replaces the inbox copy on the TV, and the Atlas picks it up.

Instagram and Facebook block captions from servers, so Claude files those from your line, or from the post itself when your Mac is on with the Claude app open.

### Labels

Bennett set the label rule on Nov 26, 2026. It replaces the earlier rule of keeping the post's own title. On Nov 27, 2026 he asked for one consolidated set. This is it, and it is the only full copy. The header of `tv/finds.json` carries a short form that points here.

A label is one line on the card:

    who + doing what + where (tradition), featuring NAME

Models:

- "A market worker in Turkey opening a container of cheese". Bennett calls this one perfect.
- "A singing jogging club in Mwanza, Tanzania (mchakamchaka)"
- "A farmer reaping grain with a sickle in Ethiopia, featuring NAME"
- "Runners singing in step at Suan Luang Rama IX Park, Bangkok, Thailand, featuring the Zone 2 Running Club"

The rules:

1. Say who is doing what, and where. Write it in plain English, in the -ing form. The usual order is who, what, where. Leave out the who when it would only stand in for a person (rule 13). Name the work with its tool or its method when that defines it: "reaping grain with a sickle", "driving a pile by hand".
2. Say only what the video shows or the post states. Never guess a place, a name, a tradition, a kind of work, or who the people are. A right general word beats a wrong exact one: "hauling a net", not "hauling a beach seine", unless you can tell which net it is. If the evidence does not say what the video shows, write no label. Keep the inbox label and tell Bennett the video still needs one.
3. Say what the people do with the song when you know it: sing, chant, count, call. Examples: "singing in step", "keeping step to a chanted left, right count", "to the chant How old are you?". You know it when the post says so or when you have checked the sound. When you do not know, name the work alone.
4. Give the place as fully as you know it, smallest part first: "at Tinder Hearth in Brooksville, Maine", "in Jnan Imas, Khenifra Province, Morocco", "in Turkey". Add a plain word when a name does not say what the place is: "Suan Luang Rama IX Park". Leave the place out when you do not know it.
5. A local name for the tradition can follow the place in parentheses: "(mchakamchaka)". Use it only when you are sure of it.
6. When the post or the account names the singer, person, or group shown, end with ", featuring NAME". A name counts when the caption states it, when the post tags the person as the one singing or leading, or when the account plainly belongs to the people shown, such as a club, a band, a crew, or a singer posting their own song. Use an @handle when the post gives no other name. The account that posted a video is often not the singer. Pages repost, and many people film others. With no evidence, add no name. Bennett's own groups go by the names he gives them, never the post's: his chorus is the Mighty Worksong Community Chorus. A post that names him or his groups is a reason to check the name with him (lesson from Nov 27, 2026, when a post's "Community Worksongs Chorus" went on his card). A video of his talk or on his channel does not make him the one singing: the garlic-stacking clip on Shaker songs at work features Shepsi Eaton, and it was filmed in Belfast (Bennett, Nov 29, 2026).
7. Say a thing once. When the name already says what the group is, open with the people: "Runners singing in step ..., featuring the Zone 2 Running Club", not "A running club running in step ..., featuring the Zone 2 Running Club".
8. Add a detail only when it tells something about the work, the song, the site, or the occasion: "by hand", "beside a rice field", "on Chimpanzee Day". Leave out the rest, such as the color of a shirt, and all praise. Two videos that show the same thing can share a label.
9. The post's title and caption are evidence, never the label. Captions sell, joke, or greet. Bennett's typed line is his note. Read it for the place and the work, and never copy it into the label.
10. Never call a person a "singer", and never use "MC" as a role word. Bennett does not want people to sort themselves into singers and non-singers, and readers do not know what an MC is. Describe what happens: "A youngster leads the song", "Joggers singing back to their song leader". MC stays when it is part of a name: "featuring MC Nacko Lao" (Bennett, Nov 27, 2026, from his check page).
11. Leave out position words that are only filler, such as "in a line", unless the line is the point of the video (Bennett cut "in a line" from two Haiti work parties, Nov 27, 2026).
12. Write one line with no period at the end, no quote marks, and no em dashes or double hyphens. A song's title goes in plain, with no marks around it. `build_tv.py --check` rejects the dashes. List `label` in `--check` on every label you write. Bennett confirms it, then clears the list.
13. Never name a person's sex: no man, woman, boy, girl, his, or her, even where a tradition belongs to women or to men (Bennett, Nov 29, 2026: "it's just not necessary to call attention to the gender of the singer"). Leave off a stand-in noun, such as a performer, someone, people, villagers, or a group, and start with the verb: "Singing the Uig rowing song Iorram Ùigeach for Fèisean nan Gàidheal, featuring Rory MacDiarmaid" (Bennett's example). Keep a noun that says something about the work: rowers, a crew, herders, fishers, a vendor, a boat pilot, a teacher. Pronouns go too: "his oxen" becomes "the oxen". A gendered word inside a song title or a name stays: Blow the Man Down, Sister R. Mildred Barker, the Milk Mamas of Reteti. On Nov 29, 2026, every Atlas label and find label was rewritten to this rule. Their wording changed, not what they claim, so they were not put back on Bennett's check list.

Rules 10 to 12 come from Bennett's corrections on his check page, and rule 13 from his request in chat. The learning pass adds more as he works (see "Check your picks"). Labels written before Nov 27, 2026 may not meet rules 7 and 8 yet. Follow the rules, not the older labels.

To read a caption without playing the video, fetch the post's public page from a browser tab on the same site and read its `og:description` (Facebook) or its `/embed/captioned/` page (Instagram).

To check the sound and the picture without playing the video aloud, use a browser tab on facebook.com while Bennett's Mac is on. Fetch the video's plugin page (`/plugins/video.php?href=` plus the video's link), take its `sd_src` file, and decode the file's audio with an `OfflineAudioContext`. A spectrogram shows sung voices as stacked lines and the step as an even row of clicks. For the picture, draw four frames from a muted video element. Claude cannot hear, so say when a label rests on a spectrogram.

## Check your picks

Every pick Claude files carries a check list: the fields Claude guessed. Bennett confirms them on his check page, https://mmp-sync.bennett-727.workers.dev/check.html (worker/check.js). It asks for the inbox key once.

- The page shows one pick at a time, with its video playing in place and its guessed fields marked. Picks tied to an Atlas tradition come first, with the line that prints under the video.
- Correct confirms the card. Fix changes any of label, place, tradition, uses, and what the video shows. Hide takes the video off the Atlas and the Scroll. Keys: Y, F, H, J for next, K for back.
- Verdicts are stored in the worker's KV as check:<find id>. GET /checks lists them; anyone can read them, since they hold only what goes on the public card. Saving needs the key.
- To apply them, run `python3 scripts/tv_intake.py checks` (add `--dry` to preview), then `python3 scripts/build_tv.py --check`, and commit tv/finds.json. Correct clears the check list. Fix sets the fields and clears the list, except that a new place leaves la and lo on it: give that pick its new coordinates with `add --la --lo`. A pick whose fields changed after Bennett saw them is skipped and reported, so check it with him.

How the label rules learn from the checks:

- Fix has an optional reason box. Bennett can say why a guess was wrong, such as "a purse seine, not a beach seine".
- `checks` logs every applied verdict in tv/check-log.jsonl: the fields Claude guessed, the card as Bennett saw it, what he changed, and his reason. Commit the log with tv/finds.json.
- `python3 scripts/tv_intake.py lessons` reads the log. It shows, per field, how often Claude's guesses were right, and lists every correction with its reason.
- A learning pass runs when Bennett says "learn from my checks", or hourly if he creates the scheduled task "Learn from Bennett's checks". Bennett set this on Nov 27, 2026: any correction he makes should correct every pick still in his queue, so he never sees the same issue twice. Each pass:
  1. Reads GET /checks and takes the Fix and Hide verdicts not yet listed in tv/check-lessons.json.
  2. Works out the lesson in each: from the reason when he gave one, from the change when he did not. A one-off fact about one video (a name, a place, a detail only he knows) is not a lesson.
  3. Writes each lesson as a numbered rule in the Labels section, or sharpens the rule it belongs to.
  4. Rewrites every pick still in his queue (no verdict yet, label on its check list) that breaks the rule, with `add --url --label` (or the field the rule is about). Those fields stay on the check list.
  5. Records the verdicts it handled, and what it changed, in tv/check-lessons.json. It commits tv/finds.json, tv/check-lessons.json and docs/movingmusic-tv.md to main, and tells Bennett in a few lines.
- Instant fixes: when Bennett saves a label fix, the page finds the phrase he changed and lists the other unchecked picks that have it, each with its new label. He keeps the ones he wants and they change on his screen at once. They are stored in the worker as qfix:<id> (POST /qfix, key required) and returned by GET /checks as qfixes. `checks` writes them into tv/finds.json before the verdicts, only where the label is still the one he saw, and leaves label on the check list. A plain word change is all this catches; anything that needs judgment waits for the learning pass.
- Bennett chose this, plus a learning pass run in chat when he says "learn from my checks", on Nov 27, 2026. An hourly scheduled task for the pass was blocked by the session's safety check; he can create it himself with the steps above.
- The check page refetches the picks every two minutes, so a rewritten label reaches his screen without a reload. A pick on screen when its label changes is skipped by `checks` and reported, not overwritten.
- The daily filing reads the Labels section, so every new label follows the lessons too.

## The @work_songs backlog

Before the Send button, Bennett forwarded videos by direct message to The Worksong Project (@work_songs) on Instagram and to its Facebook page. Claude can pull them from his Instagram thread through the built-in browser while his Mac is on with the Claude app open. For Facebook, the built-in browser has to be signed in first.

The first pass, on Nov 12, 2026, read the Instagram "Worksongs" saved collection instead: 13 posts, 8 playable reels. Four were photos and one is gone.

## Viewer suggestions on the Atlas

Visitors can help fill the Atlas. Nothing they send goes public until you add it.

- A grey dot, a tradition still seeking a video, has "Know a video of this? Send it" in its panel.
- Every tradition's panel, and every find with its own dot, has "Suggest an improvement".
- The Scroll's Add a song button asks for a worksong that isn't on the Atlas: "Know a worksong that isn't on the Atlas?" and "Send a video of it, yours or one you've found." It takes a link to the video if the visitor has one, and where the song is sung and what work goes with it. The worker stores it as kind `song`, with no tradition or find.
- Each ask opens a short form: the link or the fix, an optional name, an optional email for a reply, and Cloudflare Turnstile, a free bot check. A hidden field catches simple bots, and each address can send five a minute.
- The worker stores each suggestion privately in KV as `sugg:<id>`, for up to a year. It keeps no IP address and no bot token.

To review, open `https://mmp-sync.bennett-727.workers.dev/review.html` on your phone. The first time, enter the inbox key from your Send button shortcut; the page remembers it.

- A video has Add to the TV and Drop. Add puts it in the Send button inbox, tied to its tradition and credited with the sender's first name: "suggested by Ana" in the Atlas panel. The daily filing gives it a place and a label. To add your line, send it with the Send button.
- A new song shows as New song, with the visitor's words and the link. With a link it has Add to the TV, Drop, and Done. Add puts the video in the Send button inbox, credited the same way, and passes the visitor's words to the daily filing as `hint`, for its place, tradition, and pin. A new song with no link has Drop and Done only.
- The hint is never your line. It stays apart from `note`, no page shows it, and the filing never passes it as `--note`. It does ride in the public feed, `/tv-finds.json`, until the video is filed: the filing reads only public routes.
- A link that is not YouTube, Instagram, Facebook, or TikTok can't be added in one tap. Add it by hand with Claude, or drop it.
- An improvement has Copy and Done. Copy it to Claude, then mark it done.
- Add, Drop, and Done delete the suggestion, email included.

The daily filing tells you how many suggestions wait, with the link. It sees only the count: `python3 scripts/tv_intake.py suggestions`.

The asks stay hidden until Takt sets the two Turnstile secrets.

Not yet: written write-ups of traditions, asks on the TV, and video asks on colored dots. Add them once you see what arrives.

## Takedown requests

The Scroll's footer says "To have a video taken down, contact Bennett." Since Nov 29, 2026, "contact Bennett" opens the form at `movingmusic.works/takedown/`, with the video in view filled in: its Scroll id, label, and link ride along as `?v=`, `&t=`, and `&u=`.

- The form asks which video, what the person wants (take it off the Atlas, fix its credit or label, or something else), how they are connected to it, a note, their name, and their email. Name, email, and connection are required. A credit fix or "something else" needs a note.
- It posts to the worker's `/suggest` as kind `takedown`, with the same Turnstile check, hidden bot field, rate limit, and private KV store as viewer suggestions. The worker answers the form's origin, `https://movingmusic.works`, with CORS headers.
- The Ghost page `takedown` holds one HTML card with the contents of `ghost/takedown.card.html`.
- On your review page, takedown requests come first, with a red edge. Each has Copy and Done. Done deletes it, email included.
- `/suggest-count` reports `takedowns` beside `pending`, and `python3 scripts/tv_intake.py suggestions` prints both, so the daily filing can tell you when one waits.

To take a video down, tell Claude which one. Claude runs `python3 scripts/tv_intake.py hide --id <id> --why "<reason>"`, which takes it off the Scroll and the Atlas, Atlas videos included, and commits `tv/finds.json`. Then write back to the person.

## Publish

Takt runs these in `~/moving-music-player`.

1. Merge `claude/movingmusic-tv-2026-11-12` into `main` and push. It is based on `claude/build-queue-2026-11-11`. The live finds read `tv/finds.json` from `main`, so this step turns them on.
2. Set the inbox key: `cd worker && wrangler secret put TV_INBOX_KEY`, then paste the key.
3. Turn on viewer suggestions. In the Cloudflare dashboard, open Turnstile and add a widget: name Atlas suggestions, mode Managed, hostnames `mmp-sync.bennett-727.workers.dev`, `movingmusic.works`, and `movingmusic-atlas.pages.dev` (added Nov 29, 2026, when the Atlas moved to Pages). Then run `wrangler secret put TURNSTILE_SITEKEY` and paste the site key, and `wrangler secret put TURNSTILE_SECRET` and paste the secret key. Until both are set, the asks stay hidden.
4. Deploy: `wrangler deploy`. The new `TV_INBOX_LIMIT` and `SUGGEST_LIMIT` bindings need wrangler 4.36 or later. `TV_SHA` and `ATLAS_MAP_SHA` are already pinned to the TV commit. The live Atlas was byte-identical to this branch's Atlas before the TV changes, so the Atlas pin adds only the TV links, the live finds with Bennett's lines, the viewer asks, and one fix: opening a popup no longer throws "Maximum call stack size exceeded". The popups' keepInView setting fought the map's edge limits, so it is gone.
5. In Ghost Admin, add a page titled movingmusicTV with the slug `tv`. Give it one HTML card holding the contents of `ghost/tv.card.html`. Publish.
6. To list it in the site menu, add movingmusicTV, `/tv/`, in Ghost Admin, Settings, Navigation.
7. Check the live site:
   - `curl -s https://mmp-sync.bennett-727.workers.dev/tv-finds.json | head -c 300` returns JSON with the 8 finds.
   - Send one video with the shortcut. Within a minute it is first on `/tv/`.
   - `/tv/#tradition=menhaden-chanteys` opens on the Menhaden chanteys, and a YouTube card plays.
   - On `/atlas/`, a popup shows "Watch on movingmusicTV", and the Fosen boat launch has a ringed dot in Norway.
   - "Play in bar" on a YouTube card starts the video in the player bar.
   - On a phone, cards snap one at a time and the map strip follows.
   - On `/atlas/`, the Quern songs popup shows "Know a video of this? Send it". Send a test suggestion, open `/review.html` on the worker, enter the inbox key, and drop it.

Before the pin, preview any pushed commit at `https://raw.githack.com/bennett-hue/moving-music-player/<commit>/tv.html`.

Since Nov 28, 2026, a rebuild of `tv.html` or a change to `atlas-map.html` goes live through Cloudflare Pages, not the worker pins. Finds still need no deploy: the pages read them live from the worker.

### Publishing the Atlas

1. Run `python3 scripts/build_atlas_pages.py` and `python3 scripts/build_tv.py`, then both checks: `python3 scripts/check_atlas_page.py` and `node scripts/check_scroll_order.js`.
2. Run `python3 scripts/build_pages.py`. It writes `/tmp/atlas-pages` and `/tmp/atlas-pages.zip`, and prints the check value of each list card.
3. In the Cloudflare dashboard, open Workers & Pages, then movingmusic-atlas, then Create deployment. Choose Production, upload the zip, and save. Do not run wrangler.
4. When the lists changed, put each card into its Ghost page (atlas-uses and atlas-regions). In a Ghost Admin tab, fetch `https://movingmusic-atlas.pages.dev/cards/<name>.txt`, compare its check value with step 2, and replace the page's one HTML card through the Admin API: read the page with `?formats=lexical`, then PUT the new lexical with the page's `updated_at`.
5. Check the live pages: the Scroll and the Map on `/atlas/`, and both list pages.

Viewer suggestions from the Pages host (Nov 29, 2026): the map asks the worker from another origin, so the worker answers `/suggest-config` and `/suggest` with CORS headers for `https://movingmusic-atlas.pages.dev`, and, for the takedown form, `https://movingmusic.works`. No other origin gets them. The worker also accepts a Turnstile pass from that hostname (`HOSTS` in `worker/suggest.js`), and the Turnstile widget lists it among its hostnames.

## Rights

- The TV embeds. It never copies a video. Each video plays from the post it came from, so the owner keeps control: if they delete the post or make it private, it stops playing on the TV too.
- Every card credits the account that posted the video and links to the original.
- To take a video down: `python3 scripts/tv_intake.py hide --id <id> --why "<reason>"`, then commit to `main`. It drops off the TV and the Atlas within about five minutes, Atlas videos included. No deploy.
- Some owners block embedding. Facebook says so inside the player: "This video can't be embedded". Hide those. The Menhaden net-hauling demonstration is the first one.
- Posts also disappear. On Nov 30, 2026, all 11 pile-driving reels from the Chang Boss crew were gone from Facebook ("Video Unavailable" in the player, "This page isn't available" on Facebook itself), and they were hidden. `python3 scripts/check_sent_videos.py` asks Facebook's player about every sent Facebook video and lists the ones that no longer play; run it now and then, and hide what it lists.
- Ask the person who posted a video before you feature it in an email or a social post. A message you can adapt:

  > Hi [name]. I'm Bennett Konesni. I collect worksongs, the songs people sing while they work, at movingmusic.works. I'd like to include your video of [what it shows] on movingmusicTV, credited to you and linked to your post. It plays from your post, so if you ever take it down, it comes off my site too. Is that all right with you?

- For a clip you want to feature often, ask for the file and for permission to host it. A hosted file plays like the Atlantic Challenge coxswain video: no platform frame, it moves to the next video when it ends, and it survives a deleted post.

Legal context, not legal advice (Claude is not a lawyer): embedding is common practice, and the Ninth Circuit held in Hunley v. Instagram (2023) that embedding does not make the embedding site a direct infringer. District courts in New York have ruled the other way, and the First Circuit, which covers Maine, has not ruled.

## Limits

- Instagram and Facebook players show their own frame and do not report when a video ends, so autoplay stops on those cards. YouTube, TikTok, and video files move on by themselves.
- Some viewers see a login prompt inside Instagram's player.
- A sent video shows at the end of Journey's first lap until it is filed with a place, because it has none. In Mix it lands wherever the day's mix puts it.
- Your line publishes as sent. There is no review step, only a re-send to replace it.
- `python3 scripts/build_tv.py --refresh-youtube` re-checks every YouTube video (200 plays, 401 embedding off, 404 gone). Instagram and Facebook links need a browser check.
- The TV has no analytics yet.

## Production checklist

Checked against the 111-concept list, for the items that apply:

- Authentication: the inbox takes a key, compared in constant time. No key set, no inbox (503).
- Rate limiting: 30 sends a minute per address through Cloudflare's rate limiting binding.
- Idempotency: one KV key per video id, so a repeat send adds nothing. A repeat send with a new line replaces the line and keeps the link and date. If two sends of the same video with different lines land at once, the later write wins.
- Validation: only YouTube, Instagram, Facebook, TikTok, and video-file links get in. Lines are cut to 280 characters at a word, and shorter if a very long link leaves less room in the 1,024-byte KV metadata. Em dashes and double hyphens become commas. The TV and the Atlas escape every text field before it reaches the page.
- Data integrity: a line carries the time it was set (`noted`). The newer of the sent line and the filed line shows, so a later send beats the filing and a later edit beats an older send. `lines` copies the text as stored, with no retyping.
- Caching and CDN: `/tv-finds.json` caches for 60 seconds at the edge and in the browser; a send clears that data center's copy. `tv.html` and `atlas-map.html` cache for an hour at the edge.
- Rollbacks: page code changes only when a pin changes. Finds roll back with `git revert` on `main`.
- Retries and failure: if `/tv-finds.json` fails, the TV shows the finds built into the page and the Atlas shows its own data. Nothing breaks.
- Secrets: the inbox key and the Turnstile secret are worker secrets. Nothing secret is in the repo. The Turnstile site key is public by design and is a secret only so it needs no code change.
- Abuse: viewer suggestions pass Turnstile (checked against the hostname and the `suggest` action), a hidden honeypot field, a 5-a-minute limit per address, and length caps. Bodies over 8,000 characters are refused.
- Authorization: the review list and its actions need the inbox key in an `Authorization: Bearer` header, compared in constant time. No cookies, so no cross-site request forgery.
- Privacy: suggestions keep no IP address. Email is optional, shown only on the review page, and deleted with the suggestion. A video added from a suggestion carries only the sender's first name.
- Data retention: inbox entries expire after a year. Claude files them long before.
- Privacy: YouTube plays from youtube-nocookie.com. Instagram, Facebook, and TikTok load only on play.
- Monitoring and alerts: none yet. A scheduled filing run that reports what it filed covers the inbox.

## Open decisions

- Whether movingmusicTV goes in the site menu.
- Which songbook each channel points to, for a "songs for this work" link on every card.
