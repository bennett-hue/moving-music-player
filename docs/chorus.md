# The chorus page

The Chorus page at movingmusic.works/chorus/ lets a member join the chorus, see the coming events, say "I'm coming", and talk on a board.

Bennett chose the shape on Dec 6, 2026, in three answers:

- Enrollment: "Join once, RSVP per event". A member joins the chorus once. Each event that has no other sign-up gets an "I'm coming" button.
- Calendar: "A Google Calendar". The events come from the chorus's own calendar, Mighty Worksong Community Chorus, in Bennett's worksongs.org Google account. Whatever is on it shows on the page.
- Chat: "Yes, a board on Commenting". Ghost has no chat. The board is Ghost's own comments on a members-only page.

The first plan was The Worksong Project calendar. It holds about 77 old entries from 2015, 2018 and 2020, and a public calendar shows every entry to everyone. So Bennett chose a new calendar for the chorus, and The Worksong Project calendar stays private. The new calendar's id is `CALENDAR_ID` in `worker/chorus.js`.

He saw the preview the same day and added one rule: "don't indicate how many are coming". So the page shows no count, the worker gives none out, and nothing keeps one. Only a chorus leader sees who is coming.

## Day to day

### Add an event

Add it to the Mighty Worksong Community Chorus calendar in Google Calendar. The page shows it within five minutes. Nobody edits the Chorus page.

- The title is the event's name on the page.
- The location is the place. Type it short, such as "Quill's End Farm, Penobscot".
- The description sets the rest:

| In the description | On the page |
| --- | --- |
| `Sign up: https://...` | The title links there, a Sign up link shows, and there is no "I'm coming" button. Use it for events that take sign-ups somewhere else, such as a singing row. `Register:` and `Tickets:` do the same. |
| `No RSVP` | No "I'm coming" button. Use it for events that are not open to all, such as a class row. |
| Any other words | A note under the event, such as "Bring gloves." Keep it to a line. |

- An event with neither line gets "I'm coming".
- Make the event on the Mighty Worksong Community Chorus calendar itself: pick that calendar when you create it. An event made on another calendar that invites this one does not show. Anyone can send a calendar an invitation, and the page must not show a stranger's event.
- A repeating event shows its next 8 dates.
- An all-day event shows its date with no time.
- Times show on the calendar's own clock (Eastern), wherever the reader is.
- The list looks 400 days ahead and holds 60 events at most.

On a quiet day the page can lag by one visit. The worker keeps a copy of the calendar and reads Google again when the copy is more than five minutes old. A visitor who opens the page after a quiet spell sees the copy first, and the page fills in the new event a few seconds later.

### Change or cancel an event

Change it in Google Calendar. The RSVPs stay with the event when you change its title, place, description, date or hour.

To cancel, delete the event. It leaves the page, and its RSVPs expire on their own.

Three things lose RSVPs:

- Deleting an event and making a new one in its place. To move an event, drag or edit the one that exists.
- Changing a repeating event with "This and following events". Google starts a new series for the later dates, and their RSVPs stay with the old one. (Claude has not tested this against Google.)
- Moving an event more than 45 days later. Each RSVP is kept until 45 days after the end date the event had when the member tapped.

### See who is coming

A chorus leader sees "Who's coming" under each event, with each name linked to the member's email. Nobody else sees who is coming, and nobody sees a count. A member sees only their own answer.

A leader is a member whose Note in Ghost Admin has the line `Chorus leader`. Open Members, open the member, and type it in the Note box on a line of its own.

Do not use a label for this. Ghost applies whatever labels a sign-up request names, so anyone could sign up as a "Chorus leader" and read the names. Only Ghost Admin can write a Note.

### Email the chorus

Every member of the chorus carries the `Chorus` label in Ghost. When you publish a post by email, choose Specific people and pick the Chorus label.

A label does not override the member's email setting. A member who has turned the site's email off does not get the post. The page tells that member so, in their panel.

The sign-up card on the Chorus page gives new members the `Chorus` label at sign-up.

### The board

The board is the members-only page movingmusic.works/chorus-board/. It is Ghost's comment box on that page, with replies and likes. Ghost emails the page's author about each new comment, and emails a member when someone replies to theirs. Each can turn that email off. Moderate the board under Comments in Ghost Admin.

Treat the board as public. The page is members-only, but membership is free and open, and Ghost serves a page's comments to anyone who has the page's id.

The board needs Commenting on, under Settings > Membership > Access. That switch covers the whole site. This theme draws no comment box of its own, on songs or on pages, so the board is the only place comments show (checked on Dec 6, 2026). A theme that calls `{{comments}}` would show a box on every song.

A visitor who opens the board signed out reads Ghost's stock words: "This post is for subscribers only". A theme template for the board page can say it the site's way.

## What each reader sees

| Reader | Sees |
| --- | --- |
| Visitor | Next up, Coming up, and "I'm coming". A tap opens the sign-up window. The tap is kept in that browser for two hours and finished when they come back signed in, with a line that says so. |
| Member | The same, and a Chorus panel with Join the chorus. The first "I'm coming" also joins. |
| Chorus member | "You're coming" on their events. The panel links to the board and to the calendar (Google, and Apple or Outlook), and has Leave the chorus. Leaving takes back the member's RSVPs. The Google link works in a computer's browser: Google's phone apps cannot add a calendar. |
| Chorus leader | The same, and "Who's coming" under each event with an RSVP. |

The page says this above the list: "Tap I'm coming on an event. Only Bennett sees who is coming." Change the line in `chorus.js` if someone else becomes a leader.

### The words on the page

Every line the feature adds. The page lines are in `chorus.js`, and the replies to a failed tap are in `worker/chorus.js`.

| Where | Words |
| --- | --- |
| The list | "Coming up". "Tap I'm coming on an event. Only Bennett sees who is coming." |
| An event | "I'm coming". "You're coming". "Sign up", on an event that signs up elsewhere. "Who's coming", for a leader. |
| A visitor's tap | "Sign up free or log in to say you're coming." Back and signed in: "From your tap before you signed in. Tap the button to take it back." In the panel, after the page's own Sign up link: "From your tap on Sign up before you signed in." |
| The panel, before joining | "Chorus". "Join to get word of new events by email." "Join the chorus". |
| The panel, after | "You're in the chorus." "Chorus board". "Add the events to your calendar: Google, Apple or Outlook." "Leave the chorus". "Leave the chorus and take back your RSVPs? Yes, leave. No, stay." |
| Email off | "Email from this site is off for you, so word of new events will not reach you. Turn it on in your account." |
| An empty calendar | "We're on break! Gotta sharpen the saw if you wanna cut the wood. Look for our next gathering in April or May 2027." From June 1, 2027: "Nothing on the calendar right now." |
| A calendar not read for three hours | "The calendar may be out of date." |
| A failed tap | "That did not work. Try again in a minute." "Too fast. Wait a minute and try again." "That event is over." "That event is not on the calendar any more." "That event takes sign-ups somewhere else." "Log in first." |
| The worker not answering a member | "The chorus list is not answering. Reload the page to try again." |
| The board page | "Chorus board". "Talk with the other singers here: rides, questions, what to bring." |

The hand-typed season lists stay on the page as the record of past seasons. Keep coming events on the calendar only. While the calendar has an event coming, the page's Next up box comes from the calendar.

## How it works

### Files

| File | What it is |
| --- | --- |
| `chorus.js` | The page script. Draws Next up, Coming up, the buttons and the member's panel in the theme's own boxes. |
| `ghost/chorus.card.html` | The HTML card on the Chorus page, above the first season heading. It loads `chorus.js` from jsDelivr at a pinned commit. |
| `ghost/chorus-board.card.html` | The body of the Chorus board page: the script tag Ghost's `{{comments}}` helper writes. |
| `worker/chorus.js` | The routes under `/chorus/` on the mmp-sync worker. |
| `worker/ics.js` | Reads Google Calendar's public feed. |
| `worker/ghost.js` | Ghost Admin API calls. |
| `worker/test/` | Tests for the three worker files. `fakes.js` holds the stand-ins for Ghost and KV. |
| `scripts/check_chorus_page.mjs` | Opens the page in headless Chrome against the real worker code and checks what a visitor, a member and a leader see and can do. |

### Routes

| Route | Who | Does |
| --- | --- | --- |
| `GET /chorus/events` | Anyone | The coming events. Nothing about who is coming, and no count. |
| `GET /chorus/me` | A member | `{ joined, leader, rsvps }`. |
| `POST /chorus/join` | A member | Puts the `Chorus` label on the member in Ghost. |
| `POST /chorus/leave` | A member | Takes the label off and drops the member's RSVPs. |
| `POST /chorus/rsvp` | A member | `{ event, going }`. A first yes also joins. |
| `GET /chorus/roster` | A leader | The names and emails of who is coming to each event. |

### Who is asking

The page fetches Ghost's entitlement token at `/members/api/entitlements/`: a token the site signs for the signed-in member, good for five minutes and read-only. The page sends it to the worker. The worker checks the signature against the site's public keys (`/members/.well-known/jwks.json`), then the issuer, audience, expiry and scope.

So a member can only act as themselves, and a stolen token cannot change anything in Ghost.

The worker refuses Ghost's identity token (`/members/api/session`). That token can act as the member, so it never leaves the site.

### What is stored

Cloudflare KV, in `MMP_KV`:

| Key | Holds | Kept |
| --- | --- | --- |
| `chorus:rsvp:<event>:<member uuid>` | The time of the RSVP. No name and no email. | Until 45 days after the event ends. |
| `chorus:events` | The calendar as last read. | Rewritten when the calendar changes. |

Ghost holds the `Chorus` label and the leader's Note. A leader's list of names comes from the RSVP keys and from Ghost at the moment the leader opens the page. No count is stored anywhere.

Ghost has no guard against two saves of one member at the same moment: the last one wins. The songbook pick writes labels too. So the worker reads the member again after it saves the `Chorus` label, and saves once more if the label is gone. One gap is left: a pick and a join in the same instant can cost the member the pick label, and the songbook picker then asks again.

The visitor's browser holds `mm_chorus_intent` in local storage for up to two hours: the event they tapped before signing up.

### Limits and costs

The worker runs on Cloudflare's free plan limits, and this feature is built to fit them.

- Processor time: 10 ms a request. `worker/ics.js` is a small reader written for this job, because a calendar library took about 45 ms for its first reading. Measured on Dec 6, 2026: a season's calendar (6 KB) reads in about 5 ms the first time and under 1 ms after. A calendar with years of history (100 KB) takes about 15 ms the first time and 3 ms after. Every reading after the first one ever runs behind the reply, so a slow reading cannot break the page. The page shows the last copy, and after three hours without a good reading it says "The calendar may be out of date."
- KV, for each day, shared with the rest of the worker (playlists, the Atlas inbox): 1,000 writes, 1,000 deletes, 1,000 lists, 100,000 reads.

| Action | Writes | Deletes | Lists | Reads |
| --- | --- | --- | --- | --- |
| "I'm coming" | 1 | 0 | 0 | 1 |
| Taking it back | 0 | 1 | 0 | 1 |
| The same tap again | 0 | 0 | 0 | 1 |
| A member opens the page | 0 | 0 | 0 | 1 for each event that takes RSVPs |
| Leave the chorus | 0 | 1 for each RSVP | 1 | 0 |
| A leader opens the page | 0 | 0 | 1 | as a member |
| The calendar changes | 1 | 0 | 0 | 0 |

- KV allows one write a second to any one key. Each RSVP has a key of its own, so only a member's own second tap inside one second can meet that limit. The worker waits a second and tries again.
- Rate limits (`wrangler.toml`): 600 reads a minute for each address, high on purpose, because a room of singers on one Wi-Fi shares an address. 12 changes a minute for each member.

When a day's writes run out, Cloudflare refuses more until midnight UTC. "I'm coming" then fails with "That did not work. Try again in a minute.", and so does saving a playlist. The lists still show. About 1,000 "I'm coming" taps in a day would do it, or fewer if other parts of the worker are busy.

One member tapping as fast as the limit allows could spend the day's writes in about three hours. The limit slows that down. It cannot stop it. The same is true of the playlist route, which has no limit at all and asks for no sign-in. Cloudflare's paid plan has no daily caps: it includes a million writes a month.

If the calendar outgrows the 10 ms, there are two ways out: Cloudflare's paid plan, or reading the events from Google's Calendar API, which returns only the coming events and needs an API key.

### Checks

```bash
cd worker && npm test                     # the worker: routes, tokens, the calendar reader
node scripts/check_chorus_page.mjs        # the page, in headless Chrome, on a stand-in page
node scripts/check_chorus_page.mjs --live --shots /tmp/chorus   # pictures on the real page
```

The reader's tests compare it with ical.js across 30 repeat rules, and its time zones with the browser's own, every six hours for four years. Both libraries are for the tests only.

The page check needs Playwright and Chrome. It runs the real worker code inside the script, with Ghost, Google and KV as stand-ins. It changes nothing on the site.

The deploy workflow runs `npm test` before it deploys the worker.

### Publish a change

```bash
# 1. the worker: merge to main. The workflow tests and deploys it.
# 2. the page script: commit chorus.js and push, then pin the card to that commit
sed -i '' "s/moving-music-player@[^\/]*\/chorus.js/moving-music-player@$(git rev-parse --short HEAD)\/chorus.js/" ghost/chorus.card.html
git commit -am "Chorus: pin the card" && git push
# 3. paste ghost/chorus.card.html into the HTML card on the Chorus page
```

Run both checks before the pin, and the page check once more after it: it fails when the card is not pinned to a commit, and says so when the pinned commit holds an older `chorus.js`.

## Going live the first time

It went live on Dec 6, 2026. The steps, for the record and for the next site:

1. Make the chorus calendar public in Google Calendar: in the calendar's settings, under Access permissions for events, tick Make available to public, then choose See event details in the menu beside it. Google starts that menu at free/busy only, which hides the titles. The worker reads the public feed. On Dec 6, 2026 the feed answered within a minute. Google says it can take up to 4 hours.
2. In the same calendar's settings, under Auto-accept invitations, choose Do not show invitations. Then put the coming events on the calendar.
3. Merge the pull request. The workflow deploys the worker. Check `https://mmp-sync.bennett-727.workers.dev/chorus/events`.
4. On the Chorus page in Ghost: add the HTML card above the first season heading, take the moved events out of the hand-typed list, and add the `Chorus` label to the sign-up card.
5. Type `Chorus leader` in the Note of Bennett's own member record.
6. For the board: turn Commenting on, make the members-only page Chorus board at `/chorus-board/`, and paste `ghost/chorus-board.card.html` into it with the page's id in place of `BOARD_PAGE_ID`. Then look at a song page. If a comment box shows there and is not wanted, hide it.
7. Check the page signed out and signed in: the list, Join, "I'm coming", Leave, the board, and Who's coming.

The card has `data-board="/chorus-board/"`. Leave the attribute off until step 6 is done, and the panel shows no board link.

### What was done on Dec 6, 2026

- The calendar: Mighty Worksong Community Chorus, new that day, public with See event details, and set to Do not show invitations. The nine December events moved to it from the Chorus page. Each has `Sign up: https://www.bagaducemusic.org/#events`, the link Bennett chose for every North Atlantic Song Convention event. End times came from Bagaduce Music's public calendar. Bennett set the Dec 16 evening entry to 6 to 8pm, titled "Variety Show and North Atlantic Song Convention Maine song circle". He named the Dec 17 evening entry a pub sing at Marshall Wharf, which Bagaduce's calendar lists as free.
- Pull request 68 merged, and the workflow deployed the worker.
- The Chorus page: the card sits above the Autumn 2026 heading, the nine December lines are off the typed list, and the sign-up card carries the labels `chorus-page` and `Chorus`. The page as it was is kept as the draft page "Chorus page backup 2026-12-06 (before the calendar card)".
- Bennett's member record (bennett@worksongs.org) has the Note `Chorus leader`.
- Commenting is on for all members. The Chorus board page is published at `/chorus-board/`, members only.

Checked on the live site:

- Signed out, at laptop, small laptop and phone widths: the nine events, their Sign up links, one Next up box, no count anywhere, no script errors.
- Signed in as Bennett: a real entitlement token (RS512, scope `members:entitlements:read`, five minutes) is accepted by the worker. The Note makes him a leader. Join put the `Chorus` label on his member record in Ghost, the board link opened the board with its comment box, and Leave took the label off again.

Not checked:

- Posting a comment on the board. Claude does not post as Bennett. Ghost's source says a comment on a published page is accepted.
- "I'm coming" on a live event. Every event on the calendar that day signs up elsewhere.
- The Google link that adds the calendar, from a Google account that does not own the calendar.

## The board's script version

`ghost/chorus-board.card.html` loads `comments-ui@~1.6`, the version Ghost shipped in Dec 2026. Ghost's own `{{comments}}` helper writes the same tag with whatever version Ghost ships at the time.

If the board stops loading after a Ghost update, raise the version in the card. The lasting fix is a theme template for the board page that calls `{{comments}}`. It belongs in the next theme build.
