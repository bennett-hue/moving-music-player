// Share pages for the Worksong Atlas, at atlas.movingmusic.works/v/<id> (Bennett, Dec 2, 2026:
// "all share links should go to the actual post/page/reel/content on the site").
//
// Why a page of its own: the Scroll used to share movingmusic.works/atlas/#v=<id>. Facebook and
// most link previews read the Atlas page's og:url, movingmusic.works/atlas/, and drop everything
// after the #, so a shared video showed the generic Atlas card and opened the Atlas's first video.
// Ghost serves one page for /atlas/ and cannot give each video its own tags.
//
// What it does: a link preview (Facebook, iMessage, WhatsApp, Slack and the rest) gets a small
// page whose title, description and picture are the video's own, with og:url set to the share
// link itself. A person gets a redirect to movingmusic.works/atlas/#v=<id>, where the Scroll opens
// that video. The video's facts come from share/items.json, which scripts/build_pages.py writes
// from the built Scroll; a video sent since the last build is looked up in the live finds.
//
// Only /v/* reaches this file (_routes.json). Everything else is served as before.

const SITE = 'https://movingmusic.works';
const LIVE = 'https://mmp-sync.bennett-727.workers.dev/tv-finds.json';
const ID = /^[a-z]{2,4}-[A-Za-z0-9_-]{4,64}$/;
// Link-preview fetchers and crawlers get the tagged page; everyone else is sent on to the video.
// "bot" must end a word part, so a phone called CUBOT_X30 is not taken for one.
const PREVIEWERS = /(bot|crawler|spider)(?![a-z_])|facebookexternalhit|facebot|meta-external|whatsapp|skypeuripreview|embedly|iframely|mastodon|bluesky|cardyb|vkshare|quora|tumblr|snapchat|curl\/|wget\/|python|go-http-client|okhttp/i;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const m = url.pathname.match(/^\/v\/([^/]*)\/?$/);
    if (!m) return env.ASSETS.fetch(request);
    let id = '';
    try { id = decodeURIComponent(m[1]); } catch (e) { id = ''; }
    if (!ID.test(id)) return Response.redirect(SITE + '/atlas/', 302);
    const target = SITE + '/atlas/#v=' + id;
    const ua = request.headers.get('user-agent') || '';
    if (!PREVIEWERS.test(ua)) {
      return new Response(null, { status: 302, headers: { location: target, 'cache-control': 'private, max-age=0', vary: 'User-Agent' } });
    }
    const item = await lookup(id, url, env);
    return new Response(page(id, item, url.origin, target), {
      headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300', vary: 'User-Agent' },
    });
  },
};

// { label, tradition, place, yt } for a video id, or null.
async function lookup(id, url, env) {
  try {
    const r = await env.ASSETS.fetch(new Request(url.origin + '/share/items.json'));
    if (r.ok) {
      const data = await r.json();
      const v = data.v && data.v[id];
      if (v) {
        const t = (data.t && data.t[v[1]]) || [];
        return { label: v[0], tradition: t[0] || '', place: v[2] || t[1] || '', yt: v[3] || '' };
      }
      const live = await liveFind(id);
      if (live) {
        const t = (data.t && data.t[live.tradition]) || [];
        return { label: live.label, tradition: t[0] || '', place: live.place || t[1] || '', yt: live.yt };
      }
    }
  } catch (e) {}
  return null;
}

async function liveFind(id) {
  try {
    const r = await fetch(LIVE, { cf: { cacheTtl: 60, cacheEverything: true } });
    if (!r.ok) return null;
    const data = await r.json();
    const f = (data.finds || []).find((x) => x && x.id === id);
    if (!f) return null;
    const yt = /^yt-/.test(id) ? id.slice(3, 14) : '';
    return { label: String(f.label || ''), place: String(f.place || ''), tradition: String(f.tradition || ''), yt };
  } catch (e) {
    return null;
  }
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function page(id, item, origin, target) {
  const self = origin + '/v/' + encodeURIComponent(id);
  const title = (item && item.label) || 'A video on the Worksong Atlas';
  const desc = [item && item.tradition, item && item.place, 'Worksong Atlas'].filter(Boolean).join(' · ');
  const img = item && item.yt
    ? { u: 'https://i.ytimg.com/vi/' + item.yt + '/hqdefault.jpg', w: 480, h: 360 }
    : { u: origin + '/share/atlas.jpg', w: 1200, h: 630 };
  return '<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>' + esc(title) + ' | Worksong Atlas</title>' +
    '<link rel="canonical" href="' + esc(self) + '">' +
    '<meta name="description" content="' + esc(desc) + '">' +
    '<meta property="og:site_name" content="Bennett\'s Songbook">' +
    '<meta property="og:type" content="website">' +
    '<meta property="og:url" content="' + esc(self) + '">' +
    '<meta property="og:title" content="' + esc(title) + '">' +
    '<meta property="og:description" content="' + esc(desc) + '">' +
    '<meta property="og:image" content="' + esc(img.u) + '">' +
    '<meta property="og:image:width" content="' + img.w + '">' +
    '<meta property="og:image:height" content="' + img.h + '">' +
    '<meta name="twitter:card" content="summary_large_image">' +
    '<meta name="twitter:title" content="' + esc(title) + '">' +
    '<meta name="twitter:description" content="' + esc(desc) + '">' +
    '<meta name="twitter:image" content="' + esc(img.u) + '">' +
    '</head><body style="font:18px/1.5 Georgia,serif;max-width:36em;margin:3em auto;padding:0 1em;color:#231F1B;background:#F3EDE1">' +
    '<p>' + esc(title) + '</p>' +
    '<p><a href="' + esc(target) + '">Watch it on the Worksong Atlas</a></p>' +
    '</body></html>\n';
}
