# Saved setlists across devices, and their backup

A signed-in member's saved setlists ("My lists" in the player) follow them from device to device. Bennett can read every saved setlist into a Google Sheet once a day, and put one back if it is lost.

Built Dec 28, 2026 on the branch `claude/setlists-sync-backup`. Not live: nothing here is merged, deployed or pinned until Bennett says yes. "Going live the first time" below has the steps.

## Where the design came from

Two lines in Bennett's next-actions sheet, both added Oct 31, 2026:

- "Add the /setlists/{uuid} worker route, mirroring /playlist/{uuid}" (project: Cross-device named-setlists sync).
- "Build the worker admin route /admin/setlists?token=secret and the sheet logger" (project: Setlist Phase 4 Drive backup).

The sheet says the specs were done. Claude did not find them on Dec 28: they are not in this repository and not in Drive. So the rest is Claude's reading of those two lines and of how the playlist already syncs. Five things go past the two lines, each for a reason given below: the merge, the member's signed token, the copies kept for 35 days, the write limit, and the playlist's link to a setlist.

## What a member sees

- Signed in: a setlist saved on one device is on the others at their next page load. A change to a setlist travels the same way. A setlist deleted on one device goes from the others.
- Signed out: nothing changes. Setlists stay in that browser only.
- The first time a member is signed in after this ships, the setlists already in their browser become theirs and go to their other devices.
- There are no new buttons and no new words, except one message, shown once, to a member whose setlists have grown past what one document can hold (380 KB, which Claude reckons at about 87 setlists of 15 songs): "Too many saved playlists to keep in step across your devices. Delete a few." Bennett may want other words there. It is in `putSetlists` in `player.js`.

## How it works

### Files

| File | What it holds |
| --- | --- |
| `player.js` | The player. The section "saved setlists across devices" does the syncing. Version 0.14.0. |
| `worker/setlists.js` | The three routes. |
| `worker/worker.js` | Hands requests to those routes. |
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

Since v0.7.0 a playlist is linked to the saved setlist it was loaded from or saved as, and each change to the playlist is written back into that setlist. The playlist already followed a member across devices. The link did not: each browser kept its own. So a tablet could show the desktop's playlist while still linked to the setlist the tablet loaded last, and the next song added on the tablet wrote the desktop's songs over that setlist. That was so before this branch. With setlists syncing, the damaged setlist would have travelled to every device.

The page check showed it on Dec 28, 2026, before the fix: "Rowing" on the tablet was written over with the desktop's "Belfast gig" songs.

Now the playlist carries its link and the name of the browser that sent it (`linkedSetlistId` and `dev` in the playlist document). A browser that takes in a playlist from another browser takes the link too. A playlist the browser sent itself leaves the link alone, so one device on its own behaves as before. A playlist from an older player, which has no `dev`, leaves the link alone too.

### Two members, one browser

The browser notes which member its setlists belong to (`mm-named-setlists-owner-v1`). When another member signs in on the same browser, the first member's setlists are set aside under their UUID, the second member sees only their own, and the first member gets theirs back at their next sign-in, including any that never reached the Worker. Setlists made before anyone signed in go to the first member who does.

### Who is asking

Only the member reads and changes their own setlists. The player asks Ghost for the member's signed entitlement token (`/members/api/entitlements/`) and sends it with each request. The Worker checks the signature against the site's public keys and checks that the token names the UUID in the address (`setlistsRefusal` in `worker/setlists.js`, which calls `memberFrom` in `worker/chorus.js`). The chorus routes have worked this way since Dec 6, 2026. With no token the Worker answers 401, and with another member's 403.

This goes past the sheet's line, which says "mirroring /playlist/{uuid}". The playlist route trusts the UUID in the address: anyone who holds a member's UUID can read and replace that member's playlist. The Worker's README says the UUID is known only to the signed-in browser. That is not the whole of it. Ghost puts the member's UUID in the unsubscribe link of every newsletter it sends (`/unsubscribe/?uuid=<member uuid>&key=...`; Ghost Forum thread 44735 and Ghost's Admin API page for members both show the form, read as search excerpts on Dec 28, 2026). So a forwarded newsletter carries it. For a playlist that matters little. Setlists are a member's own work, and a delete travels to every device, so one request from a stranger could empty a member's setlists everywhere.

Bennett can choose either way:

- The branch tip has the token check. It is easier to add now than later: once members' browsers run a player that sends no token, the Worker would have to take both for a while.
- The first commit, `b63fda7`, is the plain mirror: the UUID alone, as the playlist works. It passed its own tests and page check at that commit. The fixes made after it are not in it, so shipping the plain mirror means taking the token check (commit `56874ae`) back out of the tip and running the checks again, not merging the first commit alone.

`/admin/setlists` needs the secret `SETLISTS_ADMIN_TOKEN`. Until the secret is set the route answers 503, and with a wrong token 401. The token can only read. It does not open `/setlists/:uuid`.

### What is stored

In the Worker's KV store, `MMP_KV`:

| Key | What it holds | How long |
| --- | --- | --- |
| `setlists:<uuid>` | The member's document. | Until changed. |
| `setlists-was:<uuid>:<day>` | The document as it stood before the first change of that day (UTC). | 35 days. |

The second kind is there so that a setlist lost to a mistake, on a device or in this code, can be read back even if the backup sheet was never set up.

### Limits and costs

- KV's free plan takes 1,000 writes a day for the whole Worker. Each change to a saved setlist costs one write, a few seconds after the last change, and one more on the first change of the day. A page load with nothing new costs none.
- Writes are held to 30 a minute per address, through the limiter the Worker already has (`TV_INBOX_LIMIT`). The backup read shares that limiter under its own name.
- A document may be 400 KB and hold 300 setlists. The player stops sending at 380 KB and tells the member once.
- The times on setlists come from each device's own clock. A device whose clock is wrong by minutes can win or lose a tie it should not.
- KV can take up to a minute to show a write everywhere. Two devices that change setlists in the same minute can briefly disagree. Each keeps its own copy in its browser, and the next exchange puts it right.

## The backup sheet

`scripts/setlist_backup.gs` is a script for a Google Sheet. Once a day it reads `/admin/setlists` and writes four tabs:

| Tab | What it holds |
| --- | --- |
| Setlists | Every member's saved setlists as they stand now, one row each. Written again on every run. |
| Shared | Every shared setlist as it stands now. Written again on every run. |
| Log | One row each time a setlist is new, changed or gone. Only ever added to. The last column holds the whole setlist. |
| Runs | One row per run. |

It reads everything first and writes only if every page came back, so a failed run marks nothing as gone. It cannot change or delete a setlist.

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
cd worker && npm ci && npm test            # 114 tests; 57 of them are for this
cd .. && node scripts/check_setlists_sync.mjs   # 71 checks, about a minute
```

The page check needs Playwright and Chrome, as the other page checks do. It opens a stand-in page with this repository's `player.js`, talks to the real Worker code inside the script, and sends nothing to the live Worker, to Ghost or to the site. It plays a visitor, one member on a phone and a laptop, a second member on the same phone, a Worker that is out of reach, a Worker that answers with an error, a browser that cannot store, and a third member whose playlist is linked to different setlists on two devices.

## Going live the first time

Nothing below has been done.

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
4. Pin the site to the new `player.js`: in Ghost Admin, Settings, Code injection, Site footer, change the commit in the `player.js` line to the merged commit, and save. `ghost/codeinjection-foot.html` in this repository should say the same. From this step members' setlists start to sync.
5. Set up the backup sheet (above). The Worker's token is needed only for this step.

To undo:

- Step 4: put the old commit back in the `player.js` line (`86644b3` on Dec 28, 2026). Members keep every setlist in their browsers. Nothing is lost, and nothing syncs. The old player reads only the list of songs from a stored playlist, so the two fields the new player added to it do no harm.
- Step 2: revert the merge on `main` and push, which deploys the Worker without the routes. The stored documents stay in KV, unused.

## Known gaps

- Who is asking: built both ways, see above. A choice for Bennett.
- The token check leans on Ghost's `/members/api/entitlements/`, as the chorus page does. If Ghost stops serving it, setlists stop syncing and stay safe in each browser. The page check signs its own tokens, so it would not notice. The chorus page would.
- A playlist's link, in the change-over. Until every device a member uses has loaded the new player and sent its playlist once, a playlist from the old player can still arrive without its link, and the old behaviour holds for that page. The kept copies and the sheet's log hold the earlier version of any setlist.
- The backup script has run only in the tests, not inside Google.
- The player brings the playlist back from the browser only while a song is playing or paused on it. That is how it was before. It is why the page check adds a song before each save, and why its last part uses songs that play.
