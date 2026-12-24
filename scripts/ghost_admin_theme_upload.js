// Uploads theme/ from a commit of this repo to Ghost.
//
// Run it in a Ghost Admin tab that is signed in as the site's owner: paste it into the
// browser console, or let Claude run it through the Claude in Chrome extension when Bennett
// says publish. It was first used on Dec 21, 2026, for theme 2.5.0. docs/theme.md, "How a
// theme change goes live", has the steps around it.
//
// Before: merge the change, then run `python3 scripts/theme_zip.py`. Put the commit and the
// manifest's sha256 it prints into CONFIG below, and choose a name: the theme's name in
// Ghost. A new name leaves the live theme installed as the way back.
//
// The script defines mmTheme with four steps. Run them one at a time and read what each
// one returns:
//   await mmTheme.build()     reads the commit's theme files from GitHub, checks that they are
//                             the files theme_zip.py saw (the same manifest sha256), and zips
//                             them. The zip has the sha256 theme_zip.py prints.
//   await mmTheme.upload()    uploads the zip under the name. Visitors see no change yet. It
//                             returns Ghost's own check of the theme. Stop on any error.
//   await mmTheme.activate()  makes it the live theme.
//   await mmTheme.readBack()  downloads the live theme from Ghost and checks that it holds
//                             the same files (the same manifest sha256).
//
// It needs no key and no password: the tab's own sign-in is what lets it upload. It reads
// the theme from api.github.com and raw.githubusercontent.com by commit id, and it talks to
// Ghost only at the admin address of the tab it runs in.

window.mmTheme = (() => {
  const CONFIG = {
    repo: 'bennett-hue/moving-music-player',
    commit: '8fa7b43405985d409652d0f1cd33a20f9efde4ca',
    manifest: '6dbe15d4034d32c4b1ca0efd827d9282e6274f7ac1df296057f75c03c4aabeb7',
    name: 'movingmusic-2026-12-23-r',
  };
  const API = '/ghost/api/admin';
  const HEADERS = { 'Accept-Version': 'v6.0' };
  // One fixed date for every file: Dec 21, 2026, 12:00. scripts/theme_zip.py uses the same one.
  const DOS_TIME = 12 << 11;
  const DOS_DATE = ((2026 - 1980) << 9) | (12 << 5) | 21;
  const state = { zip: null };

  const hex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
  const sha256 = async (data) => hex(await crypto.subtle.digest('SHA-256', data));
  const manifestOf = async (files) => sha256(new TextEncoder().encode(files.map((f) => f.path + '\t' + f.sha).join('\n') + '\n'));
  const byPath = (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  const installed = async () => (await (await fetch(API + '/themes/', { credentials: 'same-origin', headers: HEADERS })).json()).themes
    .map((t) => `${t.name} ${t.package ? t.package.version : ''}${t.active ? ' (live)' : ''}`);

  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0; }
  const crc32 = (data) => { let c = 0xFFFFFFFF; for (let i = 0; i < data.length; i++) c = crcTable[(c ^ data[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };

  // A plain zip: every file stored as it is, in path order, no folders, no compression.
  function zipOf(files) {
    const encoder = new TextEncoder(); const parts = []; const central = []; let offset = 0;
    for (const f of files) {
      const name = encoder.encode(f.path), crc = crc32(f.data), size = f.data.length;
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(10, DOS_TIME, true); local.setUint16(12, DOS_DATE, true);
      local.setUint32(14, crc, true); local.setUint32(18, size, true); local.setUint32(22, size, true); local.setUint16(26, name.length, true);
      parts.push(new Uint8Array(local.buffer), name, f.data);
      const entry = new DataView(new ArrayBuffer(46));
      entry.setUint32(0, 0x02014b50, true); entry.setUint16(4, 20, true); entry.setUint16(6, 20, true); entry.setUint16(12, DOS_TIME, true); entry.setUint16(14, DOS_DATE, true);
      entry.setUint32(16, crc, true); entry.setUint32(20, size, true); entry.setUint32(24, size, true); entry.setUint16(28, name.length, true); entry.setUint32(42, offset, true);
      central.push(new Uint8Array(entry.buffer), name);
      offset += 30 + name.length + size;
    }
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, central.reduce((a, p) => a + p.length, 0), true); end.setUint32(16, offset, true);
    return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
  }

  // The files inside a zip, with the sha256 of each. Reads stored and deflated entries.
  async function filesIn(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); const decoder = new TextDecoder();
    let end = bytes.length - 22; while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw new Error('not a zip');
    const count = view.getUint16(end + 10, true); let at = view.getUint32(end + 16, true); const files = [];
    for (let i = 0; i < count; i++) {
      const method = view.getUint16(at + 10, true), packed = view.getUint32(at + 20, true), nameLength = view.getUint16(at + 28, true);
      const local = view.getUint32(at + 42, true); const path = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
      at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
      if (path.endsWith('/')) continue;
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      let data = bytes.subarray(start, start + packed);
      if (method === 8) data = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
      else if (method !== 0) throw new Error(`${path} is packed in a way this script cannot read (method ${method})`);
      files.push({ path, sha: await sha256(data), bytes: data.length });
    }
    // Some zips hold everything under one folder; leave that folder's name out.
    const first = files[0].path.split('/')[0];
    if (files.every((f) => f.path.startsWith(first + '/'))) files.forEach((f) => { f.path = f.path.slice(first.length + 1); });
    return files.sort(byPath);
  }

  async function build() {
    const tree = await (await fetch(`https://api.github.com/repos/${CONFIG.repo}/git/trees/${CONFIG.commit}?recursive=1`)).json();
    if (!tree.tree || tree.truncated) throw new Error('GitHub did not list the whole commit');
    const paths = tree.tree.filter((t) => t.type === 'blob' && t.path.startsWith('theme/')).map((t) => t.path.slice(6)).sort();
    const files = new Array(paths.length); const failed = []; let next = 0;
    const worker = async () => {
      while (next < paths.length) {
        const i = next++; let got = false;
        const url = `https://raw.githubusercontent.com/${CONFIG.repo}/${CONFIG.commit}/theme/` + paths[i].split('/').map(encodeURIComponent).join('/');
        for (let attempt = 0; attempt < 3 && !got; attempt++) {
          try {
            const response = await fetch(url, { cache: 'no-store' });
            if (response.status === 200) { const data = new Uint8Array(await response.arrayBuffer()); files[i] = { path: paths[i], data, sha: await sha256(data) }; got = true; }
          } catch (e) { /* try again */ }
        }
        if (!got) failed.push(paths[i]);
      }
    };
    await Promise.all(Array.from({ length: 8 }, worker));
    if (failed.length) throw new Error('could not read: ' + failed.join(', '));
    const manifest = await manifestOf(files);
    if (manifest !== CONFIG.manifest) throw new Error(`these are not the files theme_zip.py saw: manifest ${manifest}`);
    state.zip = zipOf(files);
    const version = JSON.parse(new TextDecoder().decode(files.find((f) => f.path === 'package.json').data)).version;
    return { files: files.length, bytes: files.reduce((a, f) => a + f.data.length, 0), manifest, version, zipBytes: state.zip.size, zipSha256: await sha256(await state.zip.arrayBuffer()) };
  }

  async function upload() {
    if (!state.zip) throw new Error('run build() first');
    if ((await installed()).some((t) => t.split(' ')[0] === CONFIG.name)) throw new Error(`a theme named ${CONFIG.name} is already installed; choose a new name`);
    const form = new FormData(); form.append('file', state.zip, CONFIG.name + '.zip');
    const response = await fetch(API + '/themes/upload/', { method: 'POST', credentials: 'same-origin', headers: HEADERS, body: form });
    const text = await response.text(); let theme = null;
    try { theme = JSON.parse(text).themes[0]; } catch (e) { /* not a theme answer */ }
    if (!theme) throw new Error(`Ghost answered ${response.status}: ${text.slice(0, 400)}`);
    return { name: theme.name, version: theme.package && theme.package.version, live: theme.active, errors: (theme.errors || []).map((e) => e.rule || e.code), warnings: (theme.warnings || []).map((w) => w.rule || w.code), installed: await installed() };
  }

  async function activate() {
    const response = await fetch(`${API}/themes/${CONFIG.name}/activate/`, { method: 'PUT', credentials: 'same-origin', headers: HEADERS });
    const text = await response.text(); let theme = null;
    try { theme = JSON.parse(text).themes[0]; } catch (e) { /* not a theme answer */ }
    if (!theme) throw new Error(`Ghost answered ${response.status}: ${text.slice(0, 400)}`);
    return { at: new Date().toISOString(), name: theme.name, version: theme.package && theme.package.version, live: theme.active, errors: (theme.errors || []).length, installed: await installed() };
  }

  async function readBack() {
    const live = (await installed()).find((t) => t.endsWith('(live)'));
    const response = await fetch(`${API}/themes/${CONFIG.name}/download/`, { credentials: 'same-origin', headers: HEADERS });
    if (response.status !== 200) throw new Error(`Ghost answered ${response.status}`);
    const files = await filesIn(new Uint8Array(await response.arrayBuffer()));
    const manifest = await manifestOf(files);
    return { live, files: files.length, bytes: files.reduce((a, f) => a + f.bytes, 0), manifest, sameFiles: manifest === CONFIG.manifest };
  }

  return { CONFIG, build, upload, activate, readBack, installed };
})();
