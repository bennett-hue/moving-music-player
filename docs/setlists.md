# Saved setlists across devices, and their backup

A signed-in member's saved setlists ("My lists" in the player) follow them from device to device. Bennett can read every saved setlist into a Google Sheet once a day, and put one back if it is lost.

Built Dec 28, 2026 on the branch `claude/setlists-sync-backup`. Live since Dec 28, 2026: Bennett said yes, the branch went into `main` as one commit (`88407ad`), the Worker deployed, and the Site header code was pinned to that commit at 10:34 am Eastern. The backup sheet is not set up yet. "Going live the first time" below has the steps and what happened at each.

## Where the design came from

Two lines in Bennett's next-actions sheet, both added Oct 31, 2026:

- "Add the /setlists/{uuid} worker route, mirroring /playlist/{uuid}" (project: Cross-device named-setlists sync).
- "Build the worker admin route /admin/setlists?token=secret and the sheet logger" (project: Setlist Phase 4 Drive backup).

The sheet says the specs were done. Claude did not find them on Dec 28: they are not in this repository and not in Drive. So the rest is Claude's reading of those two lines and of how the playlist already syncs. Five things go past the two lines, each for a reason given below: the merge, the member's signed token, the copies kept for 35 days, the write limit, and the playlist's link to a setlist.

## What a member sees

- Signed in: a setlist saved on one device is on the others at their next page load. A change to a setlist travels the same way. A setlist deleted on one device goes from the others.
- Signed out: nothing changes. Setlists stay in that browser only.
- The first time a member is signed in after this ships, the setlists already in their browser become theirs and go to their other devices. A member who made the same setlist by hand on two devices will see it twice. Nothing is lost.
- A playlist that arrives from another device and does not match the saved setlist it was linked to shows as "Custom playlist". Changes to it go into no setlist until the member loads or saves one.
- A page that has a setlist open shows what another device puts into it or takes out of it (v0.18.0). If the other device took out the song that is playing, or deleted the setlist, the playlist on the page shows as "Custom playlist". The setlist keeps the other device's change.
- There are no new buttons and no new words, except one message, shown once, to a member whose setlists have grown past what one document can hold (380 KB, about 80 setlists of 15 songs): "Too many saved playlists to keep in step across your devices. Delete a few." Bennett may want other words there. It is in `putSetlists` in `player.js`.

## How it works

### Files

| File | What it holds |
| --- | --- |
| `player.js` | The player. The sections "what the member did here" and "saved setlists across devices" do the syncing. |
| `worker/setlists.js` | The three routes. |
| `worker/worker.js` | Hands requests to those routes. |
| `worker/test/setlists.test.js` | Tests for the routes, the merge and the restore helper. |
| `worker/test/backup-sheet.test.js` | Tests for the sheet's script, run against the real route. |
| `scripts/check_setlists_sync.mjs` | The page check: the player in headless Chrome as several devices. |
| `scripts/check_two_devices.mjs` | What is done on one device must not be lost to another (v0.18.0). Real requests, nothing intercepted. |
| `scripts/check_two_devices_random.mjs` | The same at random: one person who moves between a phone and a laptop. |
| `scripts/player_lab.mjs` | The two servers and the store in memory that those two run on. |
| `scripts/check_two_devices_fast.mjs` | Random visits on two devices, a thousand in a quarter of a minute, without a browser. |
| `scripts/player_bench.mjs` | The stand-in page, clock and store that this one runs on. |
| `scripts/setlist_backup.gs` | The script that goes in the backup sheet. |
| `scripts/restore_setlist.mjs` | Puts one setlist back into a member's document. |

### Routes

| Route | What it does |
| --- | --- |
| `GET /setlists/:uuid` | The member's setlists as one JSON document, or `null`. Needs that member's signed token. |
| `PUT /setlists/:uuid` | Stores that document. Needs the same token. Refuses more than 400 KB, more than 300 setlists, or anything that is not a set of setlists. |
| `GET /admin/setlists` | Every stored document, a page at a time. Needs the token. Reads only. |

`GET /admin/setlists` takes:

| In the address | What it does |
| --- | --- |
| `kind=members` | The members' setlists. This is what you get with no `kind`. |
| `kind=shared` | The shared setlists (the ones with a share link). |
| `kind=was` | The copies kept from earlier days. Add `uuid=<uuid>` for one member's. |
| `limit=50` | How many documents a page holds: 1 to 500, 100 if left out. |
| `cursor=<next>` | The next page. `next` comes with each answer, and is `null` on the last page. |
| `full=1` | Adds each stored document whole. |
| `format=csv` | One row per setlist, as CSV. The next page's cursor is in the `X-Next-Cursor` header. |

The token goes in a header, `Authorization: Bearer <token>`. The sheet's script sends it that way. `?token=<token>` in the address works too, as the sheet's line had it, but an address ends up in browser history and in logs, so prefer the header.

### The document

```json
{
  "v": 1,
  "lists": { "sl_abc": { "id": "sl_abc", "name": "Friday row", "songs": [], "created_at": 0, "updated_at": 0, "line": [] } },
  "deleted": { "sl_old": 1766900000000 },
  "savedAt": 1766900000000
}
```

`lists` is what the browser keeps under `mm-named-setlists-v1`. `line` (since v0.18.0) holds the times of the copies that this copy was made from, the last 40. `deleted` holds one dated mark for each setlist the member deleted.

### The merge

The playlist route swaps one whole playlist for another. That is wrong for setlists: a phone and a laptop can each hold a setlist the other has never seen, and a swap would lose one of them. So the player merges, one setlist at a time (`mergeSetlistDocs` in `player.js`):

- A setlist on one side only is kept.
- A setlist on both sides: the copy with the later `updated_at` wins. Since v0.18.0 that holds if one copy was made from the other, which `line` shows. If the two were changed apart, they are joined first (`joinSetlists`). When the other device had the copy that this page's changes were made to, those changes are made again on its copy, so what was put in or taken out on either side holds. When it had not, every song of either copy stays.
- A deleted setlist leaves a mark with the time of the delete. A setlist whose last change is no later than its mark stays deleted. Without the mark, the other device would bring it back.
- A change made after the delete brings the setlist back.
- Marks older than 180 days are dropped.

The Worker does none of this. It stores what it is sent.

### When the player talks to the Worker

One exchange: read the Worker's copy, merge it with the browser's, keep the result in the browser, and send it back only if the Worker's copy lacks any of it.

- On every page load, for a signed-in member.
- Three seconds after each change to a saved setlist.
- When the member comes back to the page (v0.18.0).
- Before the page sends its playlist, if a saved setlist is open here or on the other device (v0.18.0).
- On leaving the page with a change still waiting, the player sends the browser's setlists as they stand, without reading first, and only if the page exchanged with the Worker in the last ten minutes. Otherwise the change waits in the browser for the next page load.

Nothing is sent unless the Worker answered and the browser kept the merged setlists. So a page that is offline, or a browser that cannot store (private mode, storage full), never writes over the Worker's copy.

On leaving the page there is no time to ask Ghost for a token, so that last send goes only if the page holds one less than four and a half minutes old.

### The playlist's link to a setlist

Since v0.7.0 a playlist is linked to the saved setlist it was loaded from or saved as, and each change to the playlist is written back into that setlist. So a playlist must never be linked to a setlist it did not come from: the next song added would write its songs over that setlist.

That could happen in four ways. The page check played out all four on Dec 28, 2026, and each wrote over a setlist before the fix. None of the four is new: main's player has no code that touches the link in either place. On the live site the damage stays in one browser. With setlists syncing, the damaged copy carries the newest time, so it would have won on every device.

1. Two devices. The playlist followed a member across devices and the link did not. A tablet could show the desktop's playlist while still linked to the setlist the tablet loaded last.
2. One device, with the Worker out of reach for a while. The member opens another saved setlist, the Worker does not hear of it, and the next page brings the older playlist back while the browser keeps the newer link. Found by the independent review of this branch.
3. A playlist the member's own browser did not send. The playlist route does not check who is asking. Found by the same review.
4. Play now on a setlist someone shared, while the playlist was linked to one of the member's own.

What the player does now (`applyRemoteQueue` and `playSharedNow` in `player.js`):

- The playlist document carries the id of the setlist it is linked to (`linkedSetlistId`).
- When a playlist from the Worker takes the place of the one in the browser, the link comes with it. A playlist from the old player, which names no setlist, keeps the browser's own link.
- The link holds only if that setlist is in the browser and has the same songs, in the same order, as the playlist. Since v0.18.0 it also holds if the setlist came in with the same read, was changed after the playlist was sent, and has every song of it. It is then ahead of the playlist, and the page shows the setlist. Otherwise the playlist is linked to nothing, and changes to it go into no setlist.
- When the link holds, the songs are taken from the setlist itself and not from the playlist, so nothing else a playlist carries (titles, audio addresses) can get into a setlist. If the browser already has that very playlist linked to that very setlist, it is left as it is, with the song that is on.
- The setlists are exchanged before the playlist is applied, with a wait of three seconds at most, so that the comparison is made with the setlist as it stands now.
- Play now on a shared setlist unlinks the playlist.
- What is done in a playlist that is no setlist does not go into a setlist that another device has open (v0.18.0). A song put in is the exception. It goes into that setlist if it was put in less than ten seconds before, or on a page that had nothing to show yet, or if the setlist is this same list, which the other device has only saved. It would be lost otherwise.
- Since v0.15.1 the same comparison is made when the setlists arrive (`followLinkedSetlist`, called from `exchangeSetlists`). If the linked setlist still has every song on the page, or was made from the copy on the page, the page shows it as it is now (v0.18.0). Otherwise, or if the setlist is gone, or lacks the song that is playing, the playlist is linked to nothing. Before v0.15.1, a page whose read of the playlist failed kept its older playlist linked to a setlist that another device had just changed, and the next song added wrote the older songs over that change. See "Follow-ups of Dec 28, 2026".

What this does not change: the playlist route. The songs in the playlist itself can still be replaced through it, as they can today. Whether that route should check who is asking is a question for Bennett, and it is not changed here.

### Two members, one browser

The browser notes which member its setlists belong to (`mm-named-setlists-owner-v1`). When another member signs in on the same browser, the first member's setlists are set aside under their UUID, the second member sees only their own, and the first member gets theirs back at their next sign-in, including any that never reached the Worker. Setlists made before anyone signed in go to the first member who does.

### Who is asking

Only the member reads and changes their own setlists. The player asks Ghost for the member's signed entitlement token (`/members/api/entitlements/`) and sends it with each request. The Worker checks the signature against the site's public keys and checks that the token names the UUID in the address (`setlistsRefusal` in `worker/setlists.js`, which calls `memberFrom` in `worker/chorus.js`). The chorus routes have worked this way since Dec 6, 2026. With no token the Worker answers 401, and with another member's 403.

This goes past the sheet's line, which says "mirroring /playlist/{uuid}". The playlist route trusts the UUID in the address. A UUID is a name for a member, not a password, and the site should not count on it staying private. For a playlist that matters little. Setlists are a member's own work, and a change or a delete travels to every device.

Bennett can choose either way:

- The branch tip has the token check. It is easier to add now than later: once members' browsers run a player that sends no token, the Worker would have to take both for a while.
- The first commit, `b63fda7`, is the plain mirror: the UUID alone, as the playlist works. It passed its own tests and page check at that commit. The fixes made after it are not in it, so shipping the plain mirror means taking the token check (commit `56874ae`) back out of the tip and running the checks again, not merging the first commit alone.

The token check covers the setlists routes only. The playlist route is as it was. "The playlist's link to a setlist", above, is what keeps a playlist from being written into a setlist it did not come from.

`/admin/setlists` needs the secret `SETLISTS_ADMIN_TOKEN`. Until the secret is set the route answers 503, and with a wrong token 401. The token can only read. It does not open `/setlists/:uuid`.

### What is stored

In the Worker's KV store, `MMP_KV`:

| Key | What it holds | How long |
| --- | --- | --- |
| `setlists:<uuid>` | The member's document. | Until changed. |
| `setlists-was:<uuid>:<day>` | The document as it stood before the first change of that day (UTC). | 35 days. |

The second kind is a safety net, and a coarse one: one copy a day, taken before that day's first change. It brings back a setlist as it stood at the start of a day. A setlist that is made and then damaged on the same day is not in it.

### Limits and costs

The Worker runs on Cloudflare's free plan, by this repository's own notes. Cloudflare's limits pages gave these figures on Dec 28, 2026: 1,000 KV writes a day, 100,000 KV reads a day, 100,000 requests a day, 10 ms of processor time a request, 1 GB stored.

- The 1,000 writes a day are for the whole Worker: playlists, chorus RSVPs, the Scroll's inbox, suggestions, and now setlists. A saved setlist costs one write, a few seconds after the last change, and one more on the first change of the day. A page load with nothing new costs none.
- Changing a linked playlist now costs two writes for each burst of changes, where it cost one: the playlist, and the setlist it is linked to.
- If the day's writes run out, all of those stop saving until midnight UTC. Nothing watches for that. Setlists stay safe in each browser and go to the Worker at the next exchange that gets through.
- Writes are held to 30 a minute per address, through the limiter the Worker already has (`TV_INBOX_LIMIT`). That guards against a burst, not against the daily total, and it lets requests through if the limiter itself fails. The backup read shares that limiter under its own name.
- A document may be 400 KB and hold 300 setlists, and up to 35 daily copies are kept for each member. The player stops sending at 380 KB and tells the member once.
- The backup read takes a page of 50 documents at a time from the sheet's script. A page of very large documents could pass the 10 ms limit and stop that day's backup. The sheet's Runs tab would show it. A smaller `PAGE_SIZE` in the script is the fix.
- The times on setlists come from each device's own clock. With players before v0.18.0, a device whose clock is wrong can win or lose a merge it should not. Since v0.18.0 a change is always dated later than the copy it was made to, and `line` says which copy that was, so between two changes the clocks no longer decide. Between a change and a delete they still do. A setlist that is changed on a device whose clock runs ahead can come back after it was deleted on another. A change made after the delete, on a device whose clock runs behind, is dropped with the setlist. The clocks also decide when a page that slept, or had no connection, sends late: they say whether what was done there or the other device's list is the later one.
- Two devices that change the same setlist: with players before v0.18.0 the later change wins, whole. Since v0.18.0 the two are joined ("The merge", above).
- Since v0.18.0 an open page asks again when the member comes back to it, and before it sends. Each look is two requests and two reads. An hour with a page in steady use costs about 120 reads, and 450 at the worst. Writes are as before, and a visitor who is not signed in costs nothing.
- KV can take up to a minute to show a write everywhere, and it takes one write a second to a key. Two devices that change setlists in the same minute can briefly disagree. Each keeps its own copy in its browser, and the next exchange puts it right.

## The backup sheet

`scripts/setlist_backup.gs` is a script for a Google Sheet. Once a day it reads `/admin/setlists` and writes four tabs:

| Tab | What it holds |
| --- | --- |
| Setlists | Every member's saved setlists as they stand now, one row each. Written again on every run. |
| Shared | Every shared setlist as it stands now. Written again on every run. |
| Log | One row each time a setlist is new, changed or gone. Only ever added to. The last column holds the whole setlist. |
| Runs | One row per run. |

It reads everything first and writes only if every page came back, so a failed run marks nothing as gone. It cannot change or delete a setlist.

Keep the sheet private. It lists member UUIDs beside their setlists, and on this site a UUID is all the playlist route asks for. Do not share the sheet or publish it.

Set it up, once:

1. Make a token: any long random string, such as the output of `openssl rand -hex 32`. Keep it in your password manager.
2. Give it to the Worker: `cd worker && npx wrangler secret put SETLISTS_ADMIN_TOKEN`, and paste the token when asked.
3. Make a Google Sheet in your Drive. Open Extensions, then Apps Script, and paste `scripts/setlist_backup.gs` over what is there.
4. In the script editor open Project Settings, then Script properties, and add a property named `SETLISTS_ADMIN_TOKEN` with the token as its value.
5. Run `checkSetup` and allow it when Google asks. The log says how many members have setlists.
6. Run `backupSetlists` once, then run `installDailyTrigger` once. From then on it runs every day between 4 and 5 in the morning.

Claude has not run the script inside Google. The tests run it as it is, against the real route, with stand-ins for the spreadsheet and for Google's fetch (`worker/test/backup-sheet.test.js`).

## Put a setlist back

1. Find the setlist. Either copy the "Whole setlist" cell from the sheet's Log tab into a file `one.json`, or read the kept copies and save the one setlist you want as `one.json`:

    ```bash
    curl -s -H "Authorization: Bearer $TOKEN" "https://mmp-sync.bennett-727.workers.dev/admin/setlists?kind=was&full=1&uuid=$UUID"
    ```

2. Read the member's document as it stands, add the setlist with a new time, and store it:

    ```bash
    cd worker
    npx wrangler kv key get "setlists:$UUID" --binding MMP_KV --remote --text > now.json
    node ../scripts/restore_setlist.mjs now.json one.json > back.json
    npx wrangler kv key put "setlists:$UUID" --binding MMP_KV --remote --path back.json
    ```

The new time matters: it is later than the delete mark, so every device keeps the setlist. The helper also gives it a `line` that starts at that moment, so it takes the place of a copy that a device still has, and is not joined to it. A change to that setlist that a device had not sent yet goes with that copy. The member sees it at their next page load. Claude checked the two wrangler commands against wrangler 4.90.1's own help, and has not run them against the live store.

## Checks

```bash
cd worker && npm ci && npm test            # 114 tests; 57 of them are for this
cd .. && node scripts/check_setlists_sync.mjs   # 92 checks, about two and a half minutes
node scripts/check_setlists_followups.mjs       # the follow-ups of Dec 28, 2026
node scripts/check_two_devices_fast.mjs         # v0.18.0, no browser, a quarter of a minute
node scripts/check_two_devices.mjs              # v0.18.0, in Chrome, about eight minutes
node scripts/check_two_devices_random.mjs       # one person at random, in Chrome, about five minutes
```

The page check needs Playwright and Chrome, as the other page checks do. It opens a stand-in page with this repository's `player.js`, talks to the real Worker code inside the script, and sends nothing to the live Worker, to Ghost or to the site. It plays a visitor, one member on a phone and a laptop, a second member on the same phone, a Worker that is out of reach, a Worker that answers with an error, a browser that cannot store, and the four ways a playlist could be written into a setlist it did not come from (see "The playlist's link to a setlist").

Every one of these runs against stand-ins: tokens signed in the script, a Map in place of Cloudflare's store, and a browser whose permission requests the test tool answers itself. Nothing here has met Ghost's real token, Cloudflare's real store or a member's real browser. The repository's front page check, which tries the song buttons with `player.js` on a local Ghost, was not run for this branch.

## Follow-ups of Dec 28, 2026

Changes made after the go-live. Number 1 is live: the Site header code was pinned to `c72f454` at 4:10 pm Eastern on Dec 28, 2026, and Bennett tried it on two devices. Number 2 waits for his yes.

Its page check is `scripts/check_setlists_followups.mjs`. It plays one member on a phone and a laptop. Unlike the first page check, it lets the Worker's own answer decide whether a browser may send a request, as a real browser does.

### 1. The link is checked when the setlists arrive (player v0.15.1)

What it closes. A member has "Friday row" as the playlist on a phone and a laptop. The phone adds a song. The laptop loads a new page, the setlists arrive, and the read of the playlist fails. The laptop kept its older playlist, still linked to "Friday row", and the next song added on the laptop wrote the older songs over the phone's change. The phone's song was gone from the setlist on every device.

What the player does now. When the setlists arrive and change what the browser holds, the player compares the linked setlist with the playlist on the page. If they differ, or the setlist was deleted, the playlist is linked to nothing. (With number 2 the page mostly shows the setlist instead.)

What a member may notice. The words over the playlist change from the setlist's name to "Custom playlist", and the Save button reads "Save" again. A song added then goes into the playlist and into no setlist. The setlist is as the other device left it, under My lists.

What it does not fix, and number 2 does: a page that stays open and reads nothing new, and two devices that change one setlist at the same moment. The later change still wins, whole.

Goes live by a pin of `player.js` alone. No Worker deploy.

### 2. Two devices no longer write over each other (player v0.18.0)

What it closes. Until now the page and the Worker each held a whole playlist, and one took the place of the other:

- A song added in a page's first second was gone when the Worker's copy came in.
- A laptop page that stood open while the phone was in use sent its older playlist over the phone's at the next tap. If a setlist was open, that setlist lost the phone's songs on every device.

What the player does now:

1. The page notes each change the member makes: a song put in, taken out or moved, a whole playlist chosen.
2. It asks the Worker for its copy when the page opens, when the member comes back to it, and just before it sends its own. It takes that copy and makes the noted changes again on top of it. A whole playlist chosen on the page (a setlist opened, a songbook played, a clear) stands if it was chosen just now, or later than the other was sent.
3. Each stored playlist carries the times of the ones it was made from (`line`, the last 60), and so does each saved setlist (the last 40). The browser keeps the playlist's with the playlist, for the next page. The times only serve as names here, so a wrong clock does no harm. They tell a page what the other device had seen:
   - It had seen this page's list. Then its list counts, and what was taken out there is out.
   - It had not. Then two lists that are no saved setlist are joined, and so are two copies of one setlist. Every song of either stays.
   - A page opens, and the Worker's copy is one that this browser's list was made from. Then the browser's list is the newer one and stands. If it may not have reached the Worker, it goes out again.
4. If the devices have different setlists open, the page in use keeps its own, as before. Each setlist keeps its songs, and a change goes only into the setlist that the page showed (the exceptions are under "The playlist's link to a setlist").
5. When a list is saved as a setlist, songs that another device had put into that very list before go into the setlist too, also if the page did not show them yet.
6. Two windows of one browser with the same saved setlist open stay in step, without a request. If one is playing a song that the other takes out, it goes on with a list of its own. A page that comes back shows the setlist as the later pages and windows left it.
7. If no other device has done anything, the page's playlist stays as it is and is sent as it is, as before. One thing is new there: the Back button shows the list as it is now, and not as it was when that page was left.

"Comes back" is: the tab or the phone's screen comes into view again, the Back button brings the page back, the connection returns, or a hand moves the mouse or taps after 15 seconds without either. While a hand stays, the page asks once a minute. It does not ask twice within 15 seconds, except after Back or when the last look got no answer.

A song put in on a page that is closed before the Worker has answered that it has it waits in the browser (`mm-playlist-waiting-v1`), for a day at most. The next page that gets an answer puts it in if it never got there, unless another device has opened or changed a saved setlist since.

What a member may notice:

- A page they come back to changes by itself to what they did on the other device. A page that is playing goes on with its own playlist. Songs from the other device that are in no setlist are put at the end.
- "Custom playlist" shows less often than before.

What it does not do:

- When neither device had seen the other's list, a song that was taken out on one can come back. A song too many goes with one tap. A lost one may be hard to find.
- A whole playlist chosen on one device takes the place of everything, also of a song that was put in on the other a moment before. It was so before.
- A page still open with an older player sends its lists without a look, and does not say what it had seen. A page with the new player then joins the two, so a song that was taken out on the old page can come back, in a saved setlist too. That can happen as long as an old page is open somewhere, and again after an undo.
- Two devices that send in the same second, neither having seen the other: the store keeps the later playlist. The other device's open page joins the two when the member comes back to it. If it loads a new page instead, and the songs are in no setlist, they are gone. It was so before.
- When several things go wrong within seconds of each other (a send is lost, an answer comes late, the other device had not looked), a song in a playlist that is no setlist can still go for good. "Checks", below, says how often.
- If the last change on a page that is playing did not get through, the page sends its whole list at its next look. A list that was cleared on the other device meanwhile is then back.
- If one device goes on with a saved setlist while the other has songs in a playlist that is in no setlist, the page in use stands. The other device keeps its songs until it loads its next page. Then they are gone. It was so before.
- If a page is closed while the Worker is out of reach, the next page keeps the list as it was left, for a day, and sends it. The browser keeps a list with the song that is on, so this works while a song plays, and for one page after it was paused. It does not work for a clear. If the browser did not keep the list, or another device has changed the playlist meanwhile, the songs that were put in are put in again. A song taken out or moved is not.
- The first touch of a page, or one in its first moment, can fall on a list that another device has just replaced by a saved setlist. A song put in with it goes into that setlist. A song taken out or moved with it is back a second later, and the page shows the setlist.
- A song put into a list that is no setlist, on a page without a connection, is lost if another device opens a setlist after that, or saves this list and then changes it. With the player before, it was lost at the next page.
- Cloudflare's store can take up to a minute to show a change to a device on another network. A page that reads in that minute works from the old copy, unless the change was made in its own browser while a song was on. If the page then sends something, it goes over the newer list. An open page on the other device puts the two together when the member comes back to it.
- The playlist route still does not ask who is asking. Songs that someone else writes there now show on a page that is already open, and are joined to a playlist that is in no setlist. They can also turn an open setlist into a "Custom playlist" on that page, so that later songs go into no setlist. They cannot get into a saved setlist, unless the member saves the playlist that they are in, which can also be when the page does not show them yet. A check of the member's token on that route would close this. It is built and waits for Bennett's yes, after this one.

What was tried and dropped. Players 0.15.2 to 0.17.1 are on the branches `claude/setlists-followups-2026-12-28` and `claude/setlists-merge-2026-12-28`. The last one gave every song a mark, kept a list of the songs taken out, and had the Worker join playlists too. Two independent reviews found that it never lost a song from the playlist, and that it broke things that worked: the play arrow moved its song to the end of the list. Never pin any of them. Version 0.18.0 starts again from the live player and leaves the Worker as it is.

Checks. `scripts/check_two_devices_fast.mjs` plays random visits without a browser: the player's own code on a clock of its own, one member, taps from a twentieth of a second to twenty seconds apart. So many of 5,000 visits ended with a song gone for good, or with a saved setlist that lacks a song (in brackets, the player from before):

| 5,000 visits each | A song is gone for good | A setlist lacks a song |
|---|---|---|
| One device, one window, a good network (`ONE=1 NO=net,lag,offline,skew,kill,tabs FIRST=10001`) | 0 (383) | 0 (285) |
| Two devices with up to two windows each, a good network (`NO=net,lag,offline,skew,kill FIRST=1`) | 74 (1,258) | 0 (1,124) |
| The same on a bad network, with wrong clocks and pages that are killed (`FIRST=5001`) | 181 (1,422) | 0 (1,102) |

The pages never ended up different, and no list held a song twice. What is left are the cases under "What it does not do", most of them two devices in use within the same seconds.

`scripts/check_two_devices.mjs` plays the cases above in real Chrome: 117 lines, and all pass. The player from before fails 87 of them. Of the 13 lines that need one device only it fails six, all about a page that is left and comes back with the Back button. Each of 65 deliberate breaks of the new player is caught by a case that is there for it. `scripts/check_two_devices_random.mjs` plays one person in real Chrome who moves between a phone and a laptop, seven turns at a time, with taps at random and a good network. Of 70 such runs (seeds 100 to 169), 38 ended with a song missing from the playlist with the player from before, in 37 of them from every setlist too, and in 7 a setlist lacked a song. With v0.18.0 none did. In 6 runs a song that had been taken out was back (7 with the player from before). In five lines of `check_setlists_followups.mjs` (run P) and three of `check_setlists_sync.mjs` the outcome is now better, and they expect that.

Not tested: a real phone, Safari, Ghost's real token, Cloudflare's real store, and the front page check, which needs a local Ghost.

Going live. No Worker deploy.

1. Bennett says yes. Claude brings the branch into `main` and pushes. Nothing deploys, because no file under `worker/` changes.
2. In Ghost Admin, Settings, Code injection, Site header: in the `player.js` line, change `c72f454` to the commit that Claude names when it asks, and save. Change that one line only.
3. Claude puts the same line into `ghost/codeinjection-head.html` and pushes, so the repository says what the site does.
4. Close every tab of the site on both devices, and open it fresh. An open page keeps the player it was loaded with.
5. Try it: with the same setlist open on both, take your hand off the laptop and add a song on the phone. Wait twenty seconds, then move the mouse on the laptop: the song shows within a second or two. If it does not, wait a minute and move the mouse again: Cloudflare can take that long. Add another song there, and look for both under My lists on the phone.

To undo: put `c72f454` back in that line, and save. The player from before can use everything that this one stores. It does not look for a song that waits in the browser. Open pages keep the player they have until they are reloaded.

## Going live the first time

Steps 1 to 5 were done on Dec 28, 2026. Step 6, the backup sheet, is still to do.

What happened. Step 2 at 10:20 am Eastern, as the squash commit `88407ad`: 114 tests passed and the deploy ran green. Step 3: Bennett's read printed `200 null`. Run it on a movingmusic.works tab. On the Ghost Admin tab it stops with a JSON error, because the member sign-in lives on the site. Step 4 at 10:34 am, through Bennett's signed-in Chrome: one line, six characters, and the header code's sha256 went from `8c91bf90...` to `60ef72b8...`. Step 5: Bennett saved a playlist on one device, it showed on a second after a reload, and the delete traveled too.

1. Bennett says yes to the branch. The README's rule: show him the change, and tell him that merging it deploys the Worker.
2. Merge `claude/setlists-sync-backup` into `main` and push. The deploy workflow runs the tests, then deploys the Worker. The new routes are live at that point, and nothing uses them yet. To ship the plain mirror instead, see "Who is asking" first: the branch needs one more change.
3. Before the pin, try the live routes with a real member token. Nothing in the tests has met Ghost's real token or Cloudflare's real store. Signed in on movingmusic.works, open the browser's console and run:

    ```js
    const t = (await (await fetch('/members/api/entitlements/')).text()).trim();
    const me = await (await fetch('/members/api/member/')).json();
    const r = await fetch('https://mmp-sync.bennett-727.workers.dev/setlists/' + me.uuid, { headers: { Authorization: 'Bearer ' + t } });
    console.log(r.status, await r.text());
    ```

    It should print `200 null`: the Worker took the token and holds nothing for that member yet. It only reads. Anything else, stop and look before step 4. (With the plain mirror the Worker asks for no token: leave out the first line and the `headers`, and it should print the same.)
4. Pin the site to the new `player.js`. The line is in the Site header code, not the footer: in Ghost Admin, Settings, Code injection, Site header, change the commit in the `player.js` line to the merged commit, and save. Change that one line and add none: a second `player.js` line would load two players. `ghost/codeinjection-head.html` in this repository (the line near the end) should say the same. From this step members' setlists start to sync.
5. Before anyone is told, try a real write: signed in, save one setlist on one device and look for it on a second. Step 3 tested a read only, so this is the first write to meet the real store.
6. Set up the backup sheet (above). The Worker's token is needed only for this step. Keep the sheet private.

To undo the first go-live (for v0.18.0, see the end of "Follow-ups", number 2):

- Step 4: put the old commit back in the `player.js` line of the Site header code (`86644b3` on Dec 28, 2026). Members keep every setlist in their browsers. Nothing is lost, and nothing syncs. The old player reads only the list of songs from a stored playlist, so the one field the new player adds to it (`linkedSetlistId`) does no harm.
- Step 2: revert the merge on `main` and push, which deploys the Worker without the routes. The stored documents stay in KV, unused.

## Known gaps

- Who is asking, for setlists: built both ways, see above. A choice for Bennett.
- Who is asking, for playlists: not changed. A question for Bennett. The guard keeps a playlist out of setlists it did not come from. It does not keep the playlist itself from being replaced.
- Nothing here has met the real Ghost token, the real Cloudflare store or a real browser's permission request. See "Checks" and steps 3 and 5 of going live.
- The token check leans on Ghost's `/members/api/entitlements/`, as the chorus page does. If Ghost stops serving it, setlists stop syncing and stay safe in each browser. The page check signs its own tokens, so it would not notice. The chorus page would.
- The copies kept for 35 days and the sheet's log are daily. A setlist made and damaged on the same day can be in neither.
- The backup script has run only in the tests, not inside Google. The two commands that put a setlist back have not run against the live store.
- The player brings the playlist back from the browser only while a song is playing or paused on it. A paused one comes back on the next page, but not on the page after that, until the Worker's copy comes in. For a visitor who is not signed in it is gone then. That is how it was before. It is why the page check adds a song before each save, and why its later parts use songs that play.
