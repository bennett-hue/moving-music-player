# Moving Music Player sync backend

A tiny Cloudflare Worker + KV store that lets a signed-in member's
playlist follow them across devices. Cost is $0 within Cloudflare's free
tier (100k reads / 1k writes per day).

## One-time deploy (≈10 minutes)

1. **Install Wrangler** (Cloudflare's CLI) and log in:

    ```bash
    npm install -g wrangler
    wrangler login
    ```

    `wrangler login` opens a browser tab to authorize. If you don't have
    a Cloudflare account yet, the auth flow prompts you to create one
    (free, no credit card required).

2. **Create the KV namespace**:

    ```bash
    cd ~/moving-music-player/worker
    wrangler kv namespace create MMP_KV
    ```

    It prints something like:

    ```
    🌀 Creating namespace with title "mmp-sync-MMP_KV"
    ✨ Success!
    Add the following to your configuration file in your kv_namespaces array:
    { binding = "MMP_KV", id = "abc123def456..." }
    ```

    Open `wrangler.toml` and replace `PASTE_KV_NAMESPACE_ID_HERE` with
    the printed `id` value.

3. **Deploy**:

    ```bash
    wrangler deploy
    ```

    Wrangler prints your Worker URL, e.g.
    `https://mmp-sync.<your-subdomain>.workers.dev`.

4. **Paste that URL back to Claude.** Claude will then wire `player.js`
   to call it, push the updated injection to the Google Doc, and you
   paste into Ghost as usual.

## What's in here

- `worker.js` — the Worker itself. Its first three endpoints:
    - `GET /playlist/:uuid` → returns the stored JSON, or `"null"`.
    - `PUT /playlist/:uuid` → stores up to 100KB of JSON.
    - `OPTIONS` → CORS preflight, allows `https://movingmusic.works`.

  Both playlist endpoints take Ghost's signed member token, and ask for it once the line
  `PLAYLIST_TOKEN` in `worker.js` is `'required'` (Dec 28, 2026). It ships as `'optional'`. The steps are
  in `docs/setlists.md`, "Follow-ups of Dec 28, 2026". Tests: `test/playlist.test.js`.
- `wrangler.toml` — deploy config + KV binding.
- `setlists.js`: a member's saved setlists, which follow them as the playlist does (`GET` and `PUT /setlists/:uuid`,
  for that member only: the player sends Ghost's signed token, as the chorus page does), and Bennett's backup read (`GET /admin/setlists`, which needs the secret `SETLISTS_ADMIN_TOKEN`). Live since
  Dec 28, 2026 (`88407ad` on `main`). See `docs/setlists.md`. Tests: `npm test`.
- `chorus.js`, `ics.js`, `ghost.js` — the chorus page's routes under `/chorus/` (Dec 2026): joining, the
  calendar, and "I'm coming". These check who is asking: the page sends Ghost's signed entitlement token.
  See `docs/chorus.md`. Tests: `npm test`.

## How sync works

- On page load, `player.js` calls Ghost's `/members/api/member` to find
  out who's signed in. If a UUID comes back, it fetches the saved
  playlist from this Worker and uses that instead of localStorage.
- Any time the playlist changes (you tap `+` or `✕`), `player.js`
  debounces a PUT to this Worker (~2 s after the last change).
- If you're signed out, the player keeps using localStorage only.

## Security note (v1)

This Worker trusts the UUID in the URL — anyone who has your member
UUID can read or write your playlist. The UUID is server-side except to
the signed-in browser, so this is fine for non-sensitive playlist data.
If we ever want to harden it, we'd validate the request against Ghost
server-side by forwarding the user's session cookie.

Since Dec 28, 2026 the playlist route can do that check with Ghost's
signed member token, as the setlists and chorus routes do. It is built
and switched off (`PLAYLIST_TOKEN = 'optional'` in `worker.js`), so the
paragraph above still describes the live Worker until the switch is set
to `'required'`. See `docs/setlists.md`, "Follow-ups of Dec 28, 2026".
