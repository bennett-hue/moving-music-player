// Stand-ins for the tests, for the page check (scripts/check_chorus_page.mjs) and for
// previews: KV as a Map, a small Ghost, and member tokens signed the way Ghost signs its
// entitlement tokens (RS512), with a key pair made for the run.

// Text or bytes to base64url. No Buffer: the preview page runs this file in a browser.
function b64url(input) {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : new Uint8Array(input);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// refuse: keys whose next write KV turns away once, as it does to a second write to one
// key inside a second.
export function fakeKV() {
  const m = new Map();
  const turnAway = (kv, k) => {
    if (!kv.refuse.has(k)) return;
    kv.refuse.delete(k);
    kv.refused.push(k);
    throw new Error('KV PUT failed: 429 Too Many Requests');
  };
  return {
    m,
    puts: [],
    lists: 0,
    refuse: new Set(),
    refused: [],
    async get(k) { return m.has(k) ? m.get(k).v : null; },
    async put(k, v, o) { turnAway(this, k); this.puts.push([k, o || {}]); m.set(k, { v: String(v), o: o || {} }); },
    async delete(k) { turnAway(this, k); m.delete(k); },
    async list({ prefix = '', cursor, limit = 1000 } = {}) {
      this.lists++;
      const all = [...m.keys()].filter((k) => k.startsWith(prefix)).sort();
      const at = cursor ? Number(cursor) : 0;
      const page = all.slice(at, at + limit);
      const done = at + limit >= all.length;
      return { keys: page.map((name) => ({ name })), list_complete: done, cursor: done ? undefined : String(at + limit) };
    },
  };
}

// A key pair, and its public half in the shape Ghost serves at /members/.well-known/jwks.json.
export async function makeKeys(kid = 'test-key') {
  const pair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-512' },
    true, ['sign', 'verify']);
  const jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid, use: 'sig' };
  delete jwk.alg; delete jwk.key_ops; delete jwk.ext;
  return { pair, jwk };
}

// An entitlement token for a member of `site`. claims override the usual ones; opts can
// swap the key id, the header, or the signing key.
export async function entitlementToken(keys, site, claims, opts = {}) {
  const now = Math.floor(Date.now() / 1000);
  const head = { alg: 'RS512', typ: 'JWT', kid: opts.kid || keys.jwk.kid, ...(opts.head || {}) };
  const body = {
    kid: keys.jwk.kid, scope: 'members:entitlements:read', paid: false, active_tier_ids: [], jti: 'x',
    iat: now, exp: now + 300, aud: site + '/members/api', iss: site + '/members/api', ...claims,
  };
  const input = b64url(JSON.stringify(head)) + '.' + b64url(JSON.stringify(body));
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', (opts.key || keys.pair).privateKey, new TextEncoder().encode(input));
  return input + '.' + b64url(new Uint8Array(sig));
}

// A small Ghost: members, labels, and the quirks the worker has to live with. It drops a
// label that has no name, matches label names without regard to case, and, like Ghost,
// has no guard against two saves of one member at once: the last one wins.
// afterSave, when set, runs once after the next save, to play that other save.
export function fakeGhost() {
  let n = 0;
  const label = (name) => ({ id: 'l' + ++n, name, slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-') });
  const g = {
    down: false,
    afterSave: null,
    puts: 0,
    labels: [],
    members: [],
    find(name) {
      let l = g.labels.find((x) => x.name.toLowerCase() === String(name).toLowerCase());
      if (!l) { l = label(name); g.labels.push(l); }
      return l;
    },
    add(uuid, name, email, labels = [], note = null) {
      const m = { id: 'm' + ++n, uuid, name, email, note, labels: labels.map((x) => g.find(x)), updated_at: 't0' };
      g.members.push(m);
      return m;
    },
    async handle(url, init) {
      if (g.down) return new Response('{}', { status: 503 });
      const auth = (init.headers && init.headers.Authorization) || '';
      if (!/^Ghost [\w-]+\.[\w-]+\.[\w-]+$/.test(auth)) return new Response('{}', { status: 401 });
      const u = new URL(url);
      const put = u.pathname.match(/\/members\/([^/]+)\/$/);
      if (init.method === 'PUT' && put) {
        g.puts++;
        const m = g.members.find((x) => x.id === put[1]);
        const body = JSON.parse(init.body).members[0];
        m.labels = body.labels.filter((l) => l && l.name).map((l) => g.find(l.name));
        m.updated_at = 't' + ++n;
        const answer = Response.json({ members: [m] });
        if (g.afterSave) {
          const other = g.afterSave;
          g.afterSave = null;
          other(m);
        }
        return answer;
      }
      if (u.pathname.endsWith('/members/')) {
        const f = u.searchParams.get('filter') || '';
        const ids = [...f.matchAll(/'([^']+)'/g)].map((x) => x[1]);
        return Response.json({ members: g.members.filter((m) => ids.includes(m.uuid)) });
      }
      return new Response('{}', { status: 404 });
    },
  };
  return g;
}
