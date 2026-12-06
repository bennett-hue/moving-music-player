// Ghost Admin API calls for worker modules (Dec 2026). chorus.js uses them.
// worker.js has its own ghostJwt for the songbook pick routes, from before this file,
// and keeps it.
//
// GHOST_ADMIN_KEY is a wrangler secret of the form "<key id>:<secret hex>", from the
// custom integration in Ghost Admin. GHOST_ADMIN_HOST is only set in tests.

export const GHOST_ADMIN_HOST = 'https://moving-music.ghost.io';

export class GhostError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'GhostError';
    this.status = status;
  }
}

function b64url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}

// A five-minute Admin API token, signed with the integration's secret.
export async function ghostJwt(adminKey) {
  const [kid, secretHex] = String(adminKey).split(':');
  const enc = new TextEncoder();
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(enc.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT', kid })));
  const body = b64url(enc.encode(JSON.stringify({ iat: now, exp: now + 300, aud: '/admin/' })));
  const key = await crypto.subtle.importKey('raw', hexToBytes(secretHex || ''), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(head + '.' + body));
  return head + '.' + body + '.' + b64url(new Uint8Array(sig));
}

// One Admin API call. path is everything after /ghost/api/admin/. Returns Ghost's JSON.
// Throws GhostError when Ghost can't be reached or says no; its status is Ghost's.
export async function ghostAdmin(env, path, init) {
  if (!env.GHOST_ADMIN_KEY) throw new GhostError('no admin key', 500);
  const o = init || {};
  const headers = { Authorization: 'Ghost ' + (await ghostJwt(env.GHOST_ADMIN_KEY)) };
  if (o.body) headers['Content-Type'] = 'application/json';
  let r;
  try {
    r = await fetch((env.GHOST_ADMIN_HOST || GHOST_ADMIN_HOST) + '/ghost/api/admin/' + path, {
      method: o.method || 'GET',
      headers,
      body: o.body ? JSON.stringify(o.body) : undefined,
    });
  } catch (e) {
    throw new GhostError('ghost unreachable', 502);
  }
  if (!r.ok) throw new GhostError('ghost said ' + r.status, r.status);
  return await r.json();
}

// The member with this uuid, labels included, or null. The uuid must already be checked:
// it goes into the filter as written.
export async function memberByUuid(env, uuid) {
  const data = await ghostAdmin(env, 'members/?filter=' + encodeURIComponent("uuid:'" + uuid + "'") + '&include=labels&limit=1');
  return (data.members && data.members[0]) || null;
}

// Save a member's whole label list. Ghost drops any label that has no name and answers
// 200 anyway, so every label here carries its name (see pickPostHandler in worker.js).
// Ghost checks updated_at for posts only: for a member, two saves at once both succeed
// and the last one wins. The caller reads the member again to make sure (setJoined).
export async function saveLabels(env, member, labels) {
  const data = await ghostAdmin(env, 'members/' + member.id + '/', {
    method: 'PUT',
    body: { members: [{ id: member.id, labels }] },
  });
  return (data.members && data.members[0]) || null;
}
