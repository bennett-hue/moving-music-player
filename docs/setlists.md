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
- The same happens when the setlists arrive and the setlist the playlist is linked to was changed or deleted on another device (v0.15.1): the playlist on the page shows as "Custom playlist". The setlist keeps the other device's change.
- There are no new buttons and no new words, except one message, shown once, to a member whose setlists have grown past what one document can hold (380 KB, which Claude reckons at about 87 setlists of 15 songs): "Too many saved playlists to keep in step across your devices. Delete a few." Bennett may want other words there. It is in `putSetlists` in `player.js`.

## How it works

### Files

| File | What it holds |
| --- | --- |
| `player.js` | The player. The section "saved setlists across devices" does the syncing. Version 0.14.0. |
| `worker/setlists.js` | The three routes. |
| `worker/worker.js` | Hands requests to those routes. |
| `worker/playlist.js` | Joins a playlist that comes in to the stored one. |
| `worker/test/setlists.test.js` | Tests for the routes, the merge and the restore helper. |
| `worker/test/backup-sheet.test.js` | Tests for the sheet's script, run against the real route. |
| `scripts/check_setlists_sync.mjs` | The page check: the player in headless Chrome as several devices. |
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
  "lists": { "sl_abc": { "id": "sl_abc", "name": "Friday row", "songs": [], "created_at": 0, "updated_at": 0 } },
  "deleted": { "sl_old": 1766900000000 },
  "savedAt": 1766900000000
}
```

`lists` is what the browser keeps under `mm-named-setlists-v1`. `deleted` holds one dated mark for each setlist the member deleted.

### The merge

The playlist route swaps one whole playlist for another. That is wrong for setlists: a phone and a laptop can each hold a setlist the other has never seen, and a swap would lose one of them. So the player merges, one setlist at a time (`mergeSetlistDocs` in `player.js`):

- A setlist on one side only is kept.
- A setlist on both sides: the copy with the later `updated_at` wins.
- A deleted setlist leaves a mark with the time of the delete. A setlist whose last change is no later than its mark stays deleted. Without the mark, the other device would bring it back.
- A change made after the delete brings the setlist back.
- Marks older than 180 days are dropped.

The Worker does none of this. It stores what it is sent.

### When the player talks to the Worker

One exchange: read the Worker's copy, merge it with the browser's, keep the result in the browser, and send it back only if the Worker's copy lacks any of it.

- On every page load, for a signed-in member.
- Three seconds after each change to a saved setlist.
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

What the player does now (`takeInPlaylist` and `playSharedNow` in `player.js`; when both sides changed, see "The playlist's merge"):

- The playlist document carries the id of the setlist it is linked to (`linkedSetlistId`).
- When a playlist from the Worker takes the place of the one in the browser, the link comes with it. A playlist from the old player, which names no setlist, keeps the browser's own link.
- The link holds only if that setlist is in the browser and has the same songs, in the same order, as the playlist. Otherwise the playlist is linked to nothing, and changes to it go into no setlist.
- When the link holds, the songs are taken from the setlist itself and not from the playlist, so nothing else a playlist carries (titles, audio addresses) can get into a setlist. If the browser already has that very playlist linked to that very setlist, it is left as it is, with the song that is on.
- The setlists are exchanged before the playlist is applied, with a wait of three seconds at most, so that the comparison is made with the setlist as it stands now.
- Play now on a shared setlist unlinks the playlist.
- Since v0.15.1 the same comparison is made when the setlists arrive (`unlinkIfSetlistMovedOn`, called from `exchangeSetlists`). If the exchange changed the setlists in the browser, and the linked setlist no longer has the same songs, in the same order, as the playlist on the page, or is gone, the playlist is linked to nothing. Before this, a page whose read of the playlist failed kept its older playlist linked to a setlist that another device had just changed, and the next song added wrote the older songs over that change. See "Follow-ups of Dec 28, 2026".

What this does not change: the playlist route. The songs in the playlist itself can still be replaced through it, until the Worker asks for the member's token there. That is follow-up 3 under "Follow-ups of Dec 28, 2026".

### Two members, one browser

The browser notes which member its setlists belong to (`mm-named-setlists-owner-v1`). When another member signs in on the same browser, the first member's setlists are set aside under their UUID, the second member sees only their own, and the first member gets theirs back at their next sign-in, including any that never reached the Worker. Setlists made before anyone signed in go to the first member who does.

### Who is asking

Only the member reads and changes their own setlists. The player asks Ghost for the member's signed entitlement token (`/members/api/entitlements/`) and sends it with each request. The Worker checks the signature against the site's public keys and checks that the token names the UUID in the address (`setlistsRefusal` in `worker/setlists.js`, which calls `memberFrom` in `worker/chorus.js`). The chorus routes have worked this way since Dec 6, 2026. With no token the Worker answers 401, and with another member's 403.

This goes past the sheet's line, which says "mirroring /playlist/{uuid}". The playlist route trusts the UUID in the address. A UUID is a name for a member, not a password, and the site should not count on it staying private. For a playlist that matters little. Setlists are a member's own work, and a change or a delete travels to every device.

Bennett can choose either way:

- The branch tip has the token check. It is easier to add now than later: once members' browsers run a player that sends no token, the Worker would have to take both for a while.
- The first commit, `b63fda7`, is the plain mirror: the UUID alone, as the playlist works. It passed its own tests and page check at that commit. The fixes made after it are not in it, so shipping the plain mirror means taking the token check (commit `56874ae`) back out of the tip and running the checks again, not merging the first commit alone.

The token check covered the setlists routes only when they went live. The playlist route can now make the same check, and makes it once its switch is set to `required`: follow-up 3 under "Follow-ups of Dec 28, 2026". Until then, "The playlist's link to a setlist", above, is what keeps a playlist from being written into a setlist it did not come from.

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
- The times on setlists come from each device's own clock. A device whose clock is wrong can win or lose a merge it should not, and one whose clock runs days ahead wins every merge until it is put right.
- Two devices that change the same setlist: the later change wins, whole. If the first device's change had not yet reached the second when the second made its own, the first change is lost.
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

The new time matters: it is later than the delete mark, so every device keeps the setlist. The member sees it at their next page load. Claude checked the two wrangler commands against wrangler 4.90.1's own help, and has not run them against the live store.

## Checks

```bash
cd worker && npm ci && npm test            # 164 tests
cd .. && node scripts/check_setlists_sync.mjs   # 91 checks, about two and a half minutes
node scripts/check_setlists_followups.mjs       # the follow-ups and the playlist's merge, about ten minutes
node scripts/check_playlist_random.mjs          # the merge at random: devices that lose requests and answers
node scripts/check_step_c.mjs                   # rehearses step C of follow-up 3 in a copy
```

The page check needs Playwright and Chrome, as the other page checks do. It opens a stand-in page with this repository's `player.js`, talks to the real Worker code inside the script, and sends nothing to the live Worker, to Ghost or to the site. It plays a visitor, one member on a phone and a laptop, a second member on the same phone, a Worker that is out of reach, a Worker that answers with an error, a browser that cannot store, and the four ways a playlist could be written into a setlist it did not come from (see "The playlist's link to a setlist").

Every one of these runs against stand-ins: tokens signed in the script, a Map in place of Cloudflare's store, and a browser whose permission requests the test tool answers itself. Nothing here has met Ghost's real token, Cloudflare's real store or a member's real browser. The repository's front page check, which tries the song buttons with `player.js` on a local Ghost, was not run for this branch.

## Follow-ups of Dec 28, 2026

Three changes made after the go-live, on the branch `claude/setlists-followups-2026-12-28`, and the playlist's merge, on `claude/setlists-merge-2026-12-28`. They close or shrink the cases the first independent review left open. A second review found faults in changes 2 and 3, and the fixes for them sit on top as commits of their own ("4. Fixes after the second review"). Change 1 is live since Dec 28, 2026 (player pinned at `c72f454`). The rest waits for Bennett's yes. A third review found that the playlist could still lose songs, and the merge takes the place of most of those fixes ("The playlist's merge").

What can go live by itself:

- The Worker part of change 3 with the merge's Worker part, the switch at `optional` (step A below). A deploy.
- Then the player, by a pin at a commit whose `player.js` says v0.17.1 or later. Do not pin a commit whose `player.js` says v0.15.2 to v0.16.6: each can lose songs. v0.17.0 loses none, and drops the link to a setlist more often than it must.

Their page check is `scripts/check_setlists_followups.mjs`. It plays one member on a phone and a laptop. Unlike the first page check, it lets the Worker's own answer decide whether a browser may send a request, as a real browser does.

### 1. The link is checked when the setlists arrive (player v0.15.1)

What it closes. A member has "Friday row" as the playlist on a phone and a laptop. The phone adds a song. The laptop loads a new page, the setlists arrive, and the read of the playlist fails. The laptop kept its older playlist, still linked to "Friday row", and the next song added on the laptop wrote the older songs over the phone's change. The phone's song was gone from the setlist on every device.

What the player does now. When the setlists arrive and change what the browser holds, the player compares the linked setlist with the playlist on the page (`unlinkIfSetlistMovedOn` in `player.js`). If they differ, or the setlist was deleted, the playlist is linked to nothing.

What a member may notice. The words over the playlist change from the setlist's name to "Custom playlist", and the Save button reads "Save" again. A song added then goes into the playlist and into no setlist. The setlist is as the other device left it, under My lists.

What it does not fix. A page that stays open and reads nothing new: its next change still replaces the whole setlist (change 2 shrinks that). Two devices that change one setlist at the same moment: the later change still wins, whole.

Goes live by a pin of `player.js` alone. No Worker deploy.

### 2. A page that stayed open reads again when it comes back into view (player v0.15.2, changed in v0.17.0)

What it shrinks. A page that stays open learns nothing from the member's other devices. The player keeps one page alive while the member clicks around the site (it swaps the page's contents), so "a page that stayed open" is most of a visit. A member adds a song to "Friday row" on the phone, then adds a song on a laptop page that was already open: the laptop's older songs replaced the whole setlist, and the phone's song was gone on every device.

What the player does now (`player.js`):

- When the page comes back into view, it reads the playlist and the setlists from the Worker again, as a page load does (`freshenOnReturn`, which calls `syncFromRemote`). Back into view means the member switched back to the tab, woke the phone, or came back with the Back button. It also reads when the connection comes back.
- Not more than once a minute for each open page (`REREAD_AFTER_MS`). A read is two requests to the Worker, and one to Ghost if the member's token is more than four minutes old. Signed-out visitors ask nothing.
- A change to a linked playlist shows at once, and is written into its setlist after the next exchange with the Worker, about two seconds later (`beginHold`). By then the page knows whether another device changed that setlist. The wait ends four seconds after the read began, whatever happens, and when the member leaves the page. If the member clears the playlist or opens another one meanwhile, the change still goes into the setlist it was made to.
- What the page does with the playlist it reads is in "The playlist's merge". A read that fails sends nothing.

What a member may notice. A tab left open shows the other device's playlist and setlists when they come back to it, where it used to show them only after a reload. If the other device's playlist does not hold the song that is on, the song plays to its end and the bar shows the new playlist. A song added in the first moment of a page now stays in the playlist. When the two devices had different setlists open, the heading changes to "Custom playlist", and a song added after that goes into no setlist until the member opens or saves one.

What it does not fix:

- A page that stays in view shows another device's changes only after the member's own next change there, or a return to the page.
- A click to another page of the site does not read again: the page is the same page.
- Inside the minute, a page that comes back reads nothing, unless a change of its own still waits.
- A saved setlist is still kept whole, and the later change wins. If the read fails or takes more than four seconds, or the member leaves before it is in, the page's songs go into the linked setlist, and a song that another device added to that setlist is gone from it. It was so before.
- Two tabs of one browser share one stored playlist. If a change waits in one tab and the other tab stores its own copy after it, a change that never went out is lost when both close. If the other tab changed the setlist, this tab's songs can replace it there. It was so before.

Goes live with the player of change 3 (step B below).

### 3. The playlist route takes the member's token (Worker, and player v0.16.0)

Who uses the playlist route. Only signed-in members, through `player.js`. The player takes the UUID from Ghost's `/members/api/member/`, which gives one only to a signed-in member (`fetchMemberUuid`), and it neither reads nor sends a playlist without one (`syncFromRemote`, `schedulePush`, `pushPlaylistNow`). A visitor's playlist stays in the browser. Nothing else in this repository calls the route. So a rule that asks for the member's token breaks no visitor.

What changed in the Worker (`worker/worker.js`):

- The playlist route's preflight lets a browser send the `Authorization` header. Before, a browser would have stopped any playlist request that carried the token.
- `playlistAsker` checks the token as the setlists routes do (`memberFrom` in `worker/chorus.js`) and says who is asking: `own`, `other`, `none`, `bad` or `unknown`. The answer carries that word in the `X-Playlist-Asker` header.
- One line, `const PLAYLIST_TOKEN = 'optional';`, is the switch. `optional`: nobody is turned away, as today. `required`: only the member reads and writes the playlist. With no good token the Worker answers 401, with another member's 403, and 503 if the site's keys cannot be read. A test pins the line to `optional`, so the switch cannot be thrown by accident: step C changes the line and that test together.
- Shared setlists (`/shared/:shareId`) are as they were.

What changed in the player (`player.js`, `askPlaylist`): it sends the member's token with playlist requests when Ghost gives one, asks Ghost for a new one once if the Worker answers 401, and asks for one as soon as the playlist changes, so that it is in hand if the member leaves the page. If the browser cannot send a request with the token at all, the player sends it once more without. That is what a Worker from before this change needs. Such a Worker does not name who asked in its answers, and after the first such answer the page sends no token on this route (v0.16.4), so that a change made just before leaving needs no second try. A change counts as waiting until a request with it has gone out, so it is sent on leaving even while Ghost is still being asked for a token (v0.16.4).

Going live, in this order, the Worker first. "Deploy" means a push to `main` under `worker/`.

| Step | What | Deploy | What a member notices |
| --- | --- | --- | --- |
| A | The Worker with this change and the merge's Worker part, switch at `optional`. | Yes | Nothing. The pinned player sends no token and is served as today. |
| B | Pin the site to player v0.17.1 or later (Site header code). | No | Nothing. Playlist requests now carry the token. |
| C | Set the switch to `required` (the line in `worker/worker.js`, and the test "the switch ships as optional" in `worker/test/playlist.test.js`). | Yes | Nothing, on a page loaded after step B. |

Checks by hand:

- Before step C, run `node scripts/check_step_c.mjs`. It turns the switch in a temporary copy and runs the Worker's tests there. All must pass.
- After step A, in a signed-in tab on movingmusic.works, run this in the console. It only reads. It should print `200 "own"`. Any other word means the Worker did not accept a real member token: stop, and do not go on to step C.

    ```js
    const t = (await (await fetch('/members/api/entitlements/')).text()).trim();
    const me = await (await fetch('/members/api/member/')).json();
    const r = await fetch('https://mmp-sync.bennett-727.workers.dev/playlist/' + me.uuid, { headers: { Authorization: 'Bearer ' + t } });
    console.log(r.status, r.headers.get('X-Playlist-Asker'));
    ```

- After step B: change the playlist on one device and look for it on a second after a reload. In the browser's network panel a request to `/playlist/...` shows the answer header `X-Playlist-Asker: own`.
- After step C: the same two-device check, and the snippet above still prints `200 "own"`. The same read with the `headers` part left out should print `401`.

To undo:

- Step C: set the switch back to `optional`, with its test, and push. That deploys.
- Step B: put the earlier commit back in the `player.js` line.
- Step A: revert the Worker's change on `main` and push. That deploys the Worker as it was. After step B, undo step B first and let the pages opened since then go. With the new player still on a page the playlist goes on syncing. The first request that page makes to the old Worker needs a second try. If that request is one sent on leaving, the change in it waits in the browser for the next page.

A page left open with the old player, after step C. It sends no token. The Worker answers 401 to its read and to its writes. The playlist stays in that browser and stops following the member, with no message. When that tab next loads a page with the new player, it takes the Worker's playlist, and changes made in the old tab after step C are gone from it. (A change made with v0.17.0 or later waits in the browser and is joined.) Saved setlists are not touched: they have used the token since they went live. So step C should wait until pages opened before step B are gone. The page check plays this case and prints it as a note.

What it does not fix:

- Until step C nothing is closed: the route is as open as today.
- A signed-in member whom Ghost gives no token: after step C their playlist stays in the browser and does not follow them until Ghost gives one again.
- A change made in the last moment before leaving a page that has been open for more than four and a half minutes is sent with whatever token is in hand. The player asks Ghost for a fresh one at the change, so the gap is the time that takes. Until step C the change is sent without a token if none is there in time (v0.16.4). After step C the Worker refuses it: that last change waits in the browser, and the next page joins it to the Worker's playlist (v0.17.0).
- `GET /member/:uuid` and `/pick` still ask for the UUID alone. Not looked into here.
- Nothing here has met Ghost's real token or a real browser's preflight on the playlist route. The check after step A is the first.

### 4. Fixes after the second review (player v0.16.2 to v0.16.6)

A second independent review found cases where changes 2 and 3 lost a change that the player before them kept. Each fix has its part in `scripts/check_setlists_followups.mjs`: S, F, L, H and K. The checks stay. The merge has taken the place of the counters and special cases behind S, F, H and K. The fix for leaving the page (L, v0.16.4) stands.

The Worker's tests now hold whichever way the switch is set, and `scripts/check_step_c.mjs` rehearses step C.

The page checks' browser now finds no host but this machine. A request made as a page goes away can slip past the test tool, and before this it could reach the real address.

### The playlist's merge (player v0.17.0)

Until v0.17.0 the page and the Worker each held a whole playlist, and one replaced the other. Three reviews found cases where that lost songs. Now the two are joined.

The rule, whole:

1. Every song that a member puts in the playlist gets a mark of its own (`put`). The same song put in again gets a new mark.
2. Taking a song out is written down: its mark goes on a list that travels with the playlist (`gone`). A clear, and opening another setlist, take out every song the page showed.
3. Two copies are joined like this: every song that is in either copy stays, unless its mark is on either list of `gone`. No song is in twice.

So an addition always stands. A removal takes out the songs that the member saw and took out, and never a song that another device put in meanwhile. A song that is missing from a copy, with nothing written down, is not a removal. No clock takes part.

The base is what the page and the Worker last agreed on: the marks, in order, and the link. The browser keeps it with the playlist. The page uses it for three things: to know whether the member has changed anything since, to choose the order, and to choose the link.

- Order. If the page only added songs since the base, the Worker's order stands and the page's songs go at the end. If the page took out or moved songs, the page's order stands and the Worker's new songs go at the end.
- Link. The link goes with the list, in this order:
  1. Both sides name the same setlist: it stands. If that setlist holds the same songs as the Worker's playlist, the joined playlist is written into it.
  2. The joined playlist is the Worker's, song for song, and the member did not change the link here: the Worker's link stands.
  3. The joined playlist is the page's own, song for song: the page's link stands.
  4. Otherwise it is linked to nothing ("Custom playlist") and is written into no setlist. The list then holds something of both sides, which name different setlists, or it no longer matches the setlist just saved or opened here.

  Whatever link stands, it holds only while the setlist in this browser has the same songs, in the same order, as the playlist. Songs the member added while a setlist was open still go into that setlist, unless another device changed it.

Each pairing. "Page" is what the member did here since the base, "Worker" is what the Worker's copy shows since the base.

| Page \ Worker | No change | Songs added | Replaced (another setlist opened there) | Empty (cleared there) | Nothing stored | Read failed |
| --- | --- | --- | --- | --- | --- | --- |
| No change | Same | Worker's | Worker's | Empty | Page's, sent | Page's, nothing sent |
| Songs added | Page's | Worker's, then the page's new songs | Worker's, then the page's new songs | The page's new songs | Page's, sent | Page's, waits |
| Songs removed | Page's | Page's, then the Worker's new songs. The removed songs stay out | Worker's | Empty | Page's, sent | Page's, waits |
| Reordered | Page's | Page's order, then the Worker's new songs | Worker's | Empty | Page's, sent | Page's, waits |
| Cleared | Empty | The Worker's new songs only | The other setlist's songs | Empty | Empty, nothing sent | Empty, waits |
| Another setlist opened | Page's, linked | Page's, then the Worker's new songs. Custom playlist | Page's, then the other setlist's songs. Custom playlist | Page's, linked | Page's, sent | Page's, waits |

Which stands when a removal meets an addition: the addition. The member can take a song out again with one tap, and may not be able to find a lost one. A clear here and a song added on the phone gives a playlist of that one song. A song that was taken out here and put in again on the phone stays.

"Waits" means the change stays on the page and in the browser, and goes at the next change, the next return to the page, or the next page load. It is not lost if the page is closed.

A page that has not yet had an answer to its first read sends nothing, even when the member leaves. Its change waits in the browser, and the next page joins it to the Worker's copy. A playlist that a browser holds with no base, from an older player, counts as already agreed, so the Worker's copy stands, as before.

The song that is on goes on playing, and stays the current song if it is in the joined playlist. If another device took it out, it plays to its end and is no longer in the list.

The column "Read failed" is what holds until a read works. Then the row's other cells apply. If the member leaves the page first, the Worker joins the two.

The Worker does the same join when a playlist comes in (`playlistToStore` in `worker/playlist.js`). The page reads and then sends, and another device can store a song in between, or the member can leave with no time to read. The Worker has no base: the order that was sent stands, the other songs go at the end, and the link that was sent stands if the list is as it was sent or both name the same setlist. The merge is one function, with the same lines in `player.js` and in the Worker, and a test holds them equal.

Old and new together:

- The player before v0.17.0 gives no marks. What it sends is stored as it is, as today, and it can read what the new player stores. A page with the new player then knows the songs by name. A song taken out on an old page comes back if a page with the new player still has it, since nothing was written down. A song added on either stays.
- With the Worker from before the merge, the new player works, and one gap is open: a song that another device stores between this page's read and its send. The random test finds it in fewer than one in a hundred of its rough sequences. So the Worker goes first.

What it does not do:

- A playlist that holds something of both devices, with different setlists open on them, is a custom playlist. So is one that was cleared on the other device. A song added after that is in the playlist and goes into no setlist, until the member opens or saves one. The player before v0.17.0 put it into the setlist that this page had open, and dropped the other device's songs from the playlist.
- Another member signs in on the same browser: a change of the first member's that had not reached the Worker is gone, as before. Saved setlists are set aside for them.
- Cloudflare's store can take up to a minute to show a write everywhere. A join made with an old copy can leave out a song stored in that minute by a device far away. That device still has the song, and puts it back at its next exchange if it is open, or if the song waits in its browser.
- The list of taken-out songs holds the last 1,000, fewer if the playlist is very long. A device that was away for longer than that can bring a removed song back.
- A read costs the Worker one more request for each change to the playlist, and one for the setlists. Writes to the store, the scarce part, are as before, or one more when two devices' songs are joined.

Checks: `worker/test/playlist-merge.test.js` has every row of the table on the merge itself. Parts M and N of `scripts/check_setlists_followups.mjs` play every row, and the third review's cases, on two devices in Chrome. `scripts/check_playlist_random.mjs` runs the player on two or three simulated devices with wrong clocks and a bad network.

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

To undo:

- Step 4: put the old commit back in the `player.js` line of the Site header code (`86644b3` on Dec 28, 2026). Members keep every setlist in their browsers. Nothing is lost, and nothing syncs. The old player reads only the list of songs from a stored playlist, so the one field the new player adds to it (`linkedSetlistId`) does no harm.
- Step 2: revert the merge on `main` and push, which deploys the Worker without the routes. The stored documents stay in KV, unused.

## Known gaps

- Who is asking, for setlists: built both ways, see above. A choice for Bennett.
- Who is asking, for playlists: built as follow-up 3, and not switched on. Until step C of that follow-up, the guard keeps a playlist out of setlists it did not come from, and does not keep the playlist itself from being replaced. The member labels route (`GET /member/:uuid`) and the songbook pick (`/pick`) still ask for the UUID alone.
- Nothing here has met the real Ghost token, the real Cloudflare store or a real browser's permission request. See "Checks" and steps 3 and 5 of going live.
- The token check leans on Ghost's `/members/api/entitlements/`, as the chorus page does. If Ghost stops serving it, setlists stop syncing and stay safe in each browser. The page check signs its own tokens, so it would not notice. The chorus page would.
- The copies kept for 35 days and the sheet's log are daily. A setlist made and damaged on the same day can be in neither.
- The backup script has run only in the tests, not inside Google. The two commands that put a setlist back have not run against the live store.
- The player brings the playlist back from the browser only while a song is playing or paused on it. That is how it was before. It is why the page check adds a song before each save, and why its later parts use songs that play.
