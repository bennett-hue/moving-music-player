# Lessons

## 2026-08-28: missed mchakamchaka in the Worksong Atlas gap list

What went wrong: the gap analysis omitted Tanzanian mchakamchaka, a tradition Bennett documented himself on worksongs.org and teaches. The scan framed "work song" as task labor and under-weighted movement-in-formation chants, even though the atlas already lists US military cadence calls.

Rules:

- Before finalizing any worksong or atlas list, check Bennett's own sites (worksongs.org, movingmusic.works) and past chats for traditions he has already documented, and include them first.
- Treat marching, jogging, drill and processional chants as in scope for the atlas; the atlas counts moving in formation as work.
- When a source site blocks fetching (worksongs.org does), say so and ask Bennett for the link rather than substituting a weaker one silently.

## 2026-08-28: tagged mchakamchaka as solo pacing

What went wrong: mchakamchaka is group jogging, kids singing call-and-response on the way to school. It was tagged Solo pacing, which describes a lone worker keeping their own rhythm.

Rules:

- Solo pacing means one person setting their own tempo. Any call-and-response or moving-in-formation tradition is a group tag (Communal work party, or whatever Bennett uses for cadence calls).
- Read Bennett's own description of a tradition before assigning a tag, and mirror the tag he already uses for the closest existing atlas entry.

## 2026-11-26: the Browse panel covered the map, and channel pills showed names where counts belong

What went wrong: on Nov 13 the Atlas header moved into the left column on wide windows. The Browse panel still opened as a layer under the header, which now put it on top of the map. The same day's rewrite of the channel pills gave one array slot two meanings, so ten pills showed the channel's long name in place of its video count, and the channel label beside the title was cut to two letters. Nobody opened the panel in a desktop-size browser after either change. Bennett found all three in one screenshot.

Rules:

- After a layout change, open the built page in a browser at desktop, mid-width, and phone sizes, with every menu open, and look at the screenshots before the pin. `python3 scripts/check_atlas_page.py --shots DIR` does this.
- When a piece of the page moves to a new spot, check each of its states there (open, closed, each view), not only the default.
- When a rewrite gives an array slot or a variable a second meaning, read every place that uses it.

## 2026-11-26: the lists led with names in other languages

What went wrong: List By Activity printed each tradition under its own name: "Hees hawleed", "Bushehr neymeh", "Kiyari and jizuki-uta". A reader who did not know the name could not tell what work the song goes with. Bennett: the list by activity should always have the English translation of the activity first, before any non-English words.

Rules:

- Lead with the work in plain English. Put the tradition's own name right after it. `e` and `o` in the Atlas data do this (README, "Names and tags").
- Take the English lead from the tradition's own description. Do not add facts to make a name.
- Before adding words to a chip that repeats on every row, measure the list at phone width with them.

## 2026-11-29: genuine videos skipped because they were filmed away from the pin

What went wrong: research rounds 2 to 4 left out genuine videos of a tradition because they were filmed somewhere other than the pin's place, such as a spinning bee in Austria for the central German Spinnstube pin, and a Jbala twiza harvest for the High Atlas Tiwizi pin. Other times the video went onto the old pin with a wider description, so the map showed it in the wrong place. Bennett: the default is a new pin when the place is not close by.

Rules:

- Never skip a genuine video for its place alone.
- If the video was filmed inside the place the pin names, it goes on the pin, labeled with its own place.
- If not, add a new pin at the video's own place, named for the tradition and that place, with the same uses unless the evidence says otherwise.
- The video's own place is where it was filmed, when that is inside the tradition's own area. For a performance away from home, or a video with no filming place, use the performers' home place. When neither is known, the video stays on the main pin.
- The rule covers older videos too: Bennett had the 9 far-away videos from rounds 1 to 3 split into their own pins.

## 2026-11-29: an invented limit kept album tracks off the Atlas

What went wrong: in round 6, Claude left two album tracks off their pins and told Bennett that the Atlas lists each YouTube video once. The duplicate check it had seen in build_tv.py covers only his picks in tv/finds.json. The Scroll keys an Atlas video by its id and start time, so one album upload can feed several pins.

Rules:

- Before you tell Bennett that the site cannot do something, find the code that enforces it, and check it with a build.
- An album upload can supply several videos, each at its own track with &t=.

## 2026-11-30: one clip listed twice, from two channels

What went wrong: Gig rowing calls (Winter Harbor) listed the same rowing clip twice, once from Bennett's YouTube channel and once from Elsie Gawler's, under two different titles. Bennett: "These are the same clip." The build compares video ids, so two uploads of one clip pass every check.

Rules:

- Before you add a video to a pin, open the pin's other videos and compare length, place, and people. A performer and a friend often post the same footage.
- Keep one upload: Bennett's own channel first, then the performers' channel, then the earliest upload. Fold any facts the other title had, such as the singers' names, into the kept title.

## 2026-12-01: a map band on the phone read as clutter

What went wrong: Bennett asked for a small map on the phone Atlas page and picked a band along the bottom. It went live with the band's own zoom and grow buttons, about 250 colored dots, and the On the map button still under each video, so three controls opened the map. On his phone he said: "Too cluttered." He chose to remove the band, and the phone page went back to its Nov 30 layout. The preview he approved was two phone screens shrunk side by side, which hid how busy one screen felt.

Rules:

- Keep the phone Scroll spare: the video, its caption, and a few buttons. Before you add anything that stays on screen beside the video, show it at real phone size, one screen per picture, and list every control on that screen.
- Don't put a map on the phone Scroll again unless Bennett asks for one. If he does, start from the quietest version: no buttons of its own, one soft color, and one control that opens the map.

## 2026-12-01: pins made twice, once from the review page and once from sent videos

What went wrong: Bennett asked for every sent video marked "not a tradition on the Atlas yet" to become a tradition. The change made 36 new pins without a look at the review page, where round 8 already proposed pins for some of the same videos. Five open cards then matched pins already live, so "Add this pin" on them meant something else, and he asked: "What do you mean by "add this pin"". Two pins later folded into the review page's versions: Lagarada (Quinta da Pacheca) into Pisa a pé (Douro), Malhada (Padornelo) into Desfolhada and malhada (Minho).

Rules:

- Before you make pins from sent videos, read the review page's open cards. A sent video already on a card goes with that card, and the card says so.
- When a change on the Atlas answers a card, take the card off the page in the same change, or rewrite it to ask only what is left.


## 2026-12-03: spectrograms read as no singing, and as a possible overdub

What went wrong: pull request 65 said the Båtskott boatyard reel had "no voices", and that the voice in the oxen-plowing reel was clean and steady, so it "may be added over the film". Bennett listened to all eight reels sent that day: each has original singing, none overdubbed.

Rules:

- A spectrogram shows a voice only where it rises above the other sound. Tool strokes, wind and crowd noise can hide one. Write "no voice shows in the spectrogram", never "no voices", and leave the question to Bennett.
- A clean, steady voice is not a sign of an overdub: a singer near the phone drowns the field sound. Call a voice added only when the video shows it, such as a voice that runs on unbroken across cuts in the picture.
- Once Bennett says a video has original singing, its label can say so. Use "to singing" when the video doesn't show who sings.

## 2026-12-06: the Chorus page showed how many are coming

What went wrong: the chorus build put "3 coming" beside each event, and the worker gave that number to anyone who asked. Bennett had chosen "Join once, RSVP per event". He had not asked for a count. Claude added one as part of "I'm coming" and told him only after the build, in a line about what a tap shares. Bennett: "don't indicate how many are coming."

Rules:

- Show no number of people on a page unless Bennett asks for it: not who is coming, not who joined, not a member total.
- Before building anything that shows one member something about other members (a count, a name, a list), ask Bennett one question about it. Do not build it and report it after.
- When a number comes off a page, take it out of what the worker sends too, and stop storing it. A number the page hides is still public if the worker sends it.

## 2026-12-06: called a calendar empty after reading only its coming events

What went wrong: Claude listed The Worksong Project calendar from today forward, saw nothing, and planned to make it public as an empty calendar. It held about 77 entries from 2015, 2018 and 2020. Claude found them only when it read the whole calendar, minutes before the switch. Bennett chose a new calendar for the chorus instead.

Rules:

- Before making a calendar, a folder or a list public, read all of it from its first entry, not only what is coming.
- Say "empty" only of what was read. A list from today forward shows that nothing is coming, not that nothing is there.
