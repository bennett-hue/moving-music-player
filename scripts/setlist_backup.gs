/**
 * Setlist backup. Copies every saved setlist from the Worker into this Google Sheet,
 * once a day, and keeps a running log of what changed.
 *
 * Set-up, once (docs/setlists.md, "The backup sheet", has the same steps in full):
 *   1. Make a Google Sheet in your Drive. Open Extensions > Apps Script and paste this
 *      file over what is there.
 *   2. In the script editor: Project Settings > Script properties > Add script property.
 *      Name: SETLISTS_ADMIN_TOKEN. Value: the token the Worker was given with
 *      "wrangler secret put SETLISTS_ADMIN_TOKEN".
 *   3. Run checkSetup. Allow it when Google asks. The log should say how many members
 *      have setlists.
 *   4. Run backupSetlists once, then run installDailyTrigger once.
 *
 * What it writes:
 *   Setlists   every member's saved setlists as they stand now, one row each.
 *              Written again on every run.
 *   Shared     every shared setlist as it stands now. Written again on every run.
 *   Log        one row each time a setlist is new, changed or gone. Only ever added to.
 *              The last column holds the whole setlist, for putting one back.
 *   Runs       one row per run.
 *
 * It only reads from the Worker. It cannot change or delete a setlist.
 */

var WORKER_URL = 'https://mmp-sync.bennett-727.workers.dev';
var PAGE_SIZE = 50;
var CELL_MAX = 45000; // a cell holds 50,000 characters

var SETLISTS_HEAD = ['Member', 'Owner name', 'Setlist id', 'Name', 'Songs', 'Updated', 'Share id', 'Song slugs', 'Stamp'];
var SHARED_HEAD = ['Share id', 'Owner name', 'Name', 'Songs', 'Shared', 'Song slugs', 'Stamp'];
var LOG_HEAD = ['When', 'Kind', 'Change', 'Member or share id', 'Owner name', 'Setlist id', 'Name', 'Songs', 'Updated', 'Song slugs', 'Whole setlist'];
var RUNS_HEAD = ['When', 'Members', 'Setlists', 'Shared', 'New', 'Changed', 'Gone', 'Note'];

/** The daily job. Reads everything first, and writes only if every page came back. */
function backupSetlists() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var now = new Date();
  var members;
  var shared;
  try {
    members = readAll_('members');
    shared = readAll_('shared');
  } catch (e) {
    appendRows_(tab_(ss, 'Runs', RUNS_HEAD), [[now, '', '', '', '', '', '', 'Stopped, nothing changed here: ' + e.message]]);
    throw e;
  }

  // What the Worker holds now.
  var current = {};
  var setlistRows = [];
  members.items.forEach(function (m) {
    var lists = (m.doc && m.doc.lists) || {};
    Object.keys(lists).forEach(function (id) {
      var s = lists[id] || {};
      var stamp = Number(s.updated_at || s.created_at) || 0;
      var slugs = slugs_(s.songs);
      setlistRows.push([text_(m.uuid), text_(s.owner_name), text_(id), text_(s.name), count_(s.songs), date_(stamp), text_(s.shareId), text_(slugs), stamp]);
      current['member|' + m.uuid + '|' + id] = {
        kind: 'member', owner: m.uuid, ownerName: s.owner_name, id: id, name: s.name, songs: count_(s.songs),
        stamp: stamp, slugs: slugs, whole: s,
      };
    });
  });
  var sharedRows = [];
  shared.items.forEach(function (it) {
    var doc = it.doc || {};
    var stamp = Number(doc.shared_at) || 0;
    var slugs = slugs_(doc.songs);
    sharedRows.push([text_(it.share_id), text_(doc.owner_name), text_(doc.name), count_(doc.songs), date_(stamp), text_(slugs), stamp]);
    current['shared|' + it.share_id] = {
      kind: 'shared', owner: it.share_id, ownerName: doc.owner_name, id: it.share_id, name: doc.name, songs: count_(doc.songs),
      stamp: stamp, slugs: slugs, whole: doc,
    };
  });

  // What this sheet held after the last run.
  var setlistsTab = tab_(ss, 'Setlists', SETLISTS_HEAD);
  var sharedTab = tab_(ss, 'Shared', SHARED_HEAD);
  var before = {};
  rows_(setlistsTab).forEach(function (r) {
    before['member|' + plain_(r[0]) + '|' + plain_(r[2])] = {
      kind: 'member', owner: plain_(r[0]), ownerName: plain_(r[1]), id: plain_(r[2]), name: plain_(r[3]), songs: r[4],
      stamp: Number(r[8]) || 0, slugs: plain_(r[7]),
    };
  });
  rows_(sharedTab).forEach(function (r) {
    before['shared|' + plain_(r[0])] = {
      kind: 'shared', owner: plain_(r[0]), ownerName: plain_(r[1]), id: plain_(r[0]), name: plain_(r[2]), songs: r[3],
      stamp: Number(r[6]) || 0, slugs: plain_(r[5]),
    };
  });

  // The differences go to the log.
  var logRows = [];
  var counts = { 'new': 0, changed: 0, gone: 0 };
  Object.keys(current).sort().forEach(function (key) {
    var c = current[key];
    var b = before[key];
    var change = !b ? 'new' : (b.stamp !== c.stamp || !same_(b.slugs, c.slugs) || !same_(b.name, c.name)) ? 'changed' : '';
    if (!change) return;
    counts[change]++;
    logRows.push(logRow_(now, change, c, whole_(c.whole)));
  });
  Object.keys(before).sort().forEach(function (key) {
    if (current[key]) return;
    counts.gone++;
    logRows.push(logRow_(now, 'gone', before[key], ''));
  });

  appendRows_(tab_(ss, 'Log', LOG_HEAD), logRows);
  rewrite_(setlistsTab, SETLISTS_HEAD, setlistRows);
  rewrite_(sharedTab, SHARED_HEAD, sharedRows);
  var unreadable = members.unreadable.concat(shared.unreadable);
  appendRows_(tab_(ss, 'Runs', RUNS_HEAD), [[now, members.items.length, setlistRows.length, sharedRows.length,
    counts['new'], counts.changed, counts.gone, unreadable.length ? 'The Worker could not read: ' + unreadable.join(', ') : '']]);
}

/** Run once: makes the backup run every day between 4 and 5 in the morning. */
function installDailyTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'backupSetlists') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('backupSetlists').timeBased().everyDays(1).atHour(4).create();
}

/** Run to test the token and the Worker's address. Writes nothing. */
function checkSetup() {
  var members = readAll_('members');
  var n = 0;
  members.items.forEach(function (m) { n += (m.setlists || []).length; });
  Logger.log('The Worker answered. ' + members.items.length + ' member(s) have saved setlists, ' + n + ' setlist(s) in all.');
}

// ---------------------------------------------------------------- reading the Worker

function readAll_(kind) {
  var props = PropertiesService.getScriptProperties();
  var token = props.getProperty('SETLISTS_ADMIN_TOKEN');
  if (!token) throw new Error('Add the script property SETLISTS_ADMIN_TOKEN first.');
  var base = String(props.getProperty('WORKER_URL') || WORKER_URL).replace(/\/+$/, '');
  var items = [];
  var unreadable = [];
  var cursor = '';
  var pages = 0;
  do {
    var url = base + '/admin/setlists?kind=' + kind + '&full=1&limit=' + PAGE_SIZE + (cursor ? '&cursor=' + encodeURIComponent(cursor) : '');
    var r = UrlFetchApp.fetch(url, { headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
    var code = r.getResponseCode();
    if (code !== 200) throw new Error('the Worker answered ' + code + ' for ' + kind + '. ' + String(r.getContentText()).slice(0, 200));
    var data = JSON.parse(r.getContentText());
    if (!data || data.ok !== true || !data.items) throw new Error('the Worker sent something unexpected for ' + kind + '.');
    items = items.concat(data.items);
    unreadable = unreadable.concat(data.unreadable || []);
    cursor = data.next || '';
    pages++;
  } while (cursor && pages < 400);
  if (cursor) throw new Error('more than 400 pages for ' + kind + '.');
  return { items: items, unreadable: unreadable };
}

// ---------------------------------------------------------------- the sheet

function tab_(ss, name, head) {
  var sheet = ss.getSheetByName(name) || ss.insertSheet(name);
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, head.length).setValues([head]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

// The rows under the heading.
function rows_(sheet) {
  var last = sheet.getLastRow();
  if (last < 2) return [];
  return sheet.getRange(2, 1, last - 1, sheet.getLastColumn()).getValues();
}

function rewrite_(sheet, head, rows) {
  var last = sheet.getLastRow();
  if (last > 1) sheet.getRange(2, 1, last - 1, Math.max(sheet.getLastColumn(), head.length)).clearContent();
  if (rows.length) sheet.getRange(2, 1, rows.length, head.length).setValues(rows);
}

function appendRows_(sheet, rows) {
  if (!rows.length) return;
  sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows);
}

function logRow_(now, change, x, whole) {
  return [now, x.kind, change, text_(x.owner), text_(x.ownerName), text_(x.id), text_(x.name), x.songs, date_(x.stamp), text_(x.slugs), whole];
}

// ---------------------------------------------------------------- small helpers

function count_(songs) {
  return songs && songs.length ? songs.length : 0;
}

function slugs_(songs) {
  if (!songs || !songs.length) return '';
  var out = [];
  for (var i = 0; i < songs.length; i++) {
    if (songs[i] && songs[i].slug) out.push(String(songs[i].slug));
  }
  return out.join(' ');
}

function date_(ms) {
  return ms > 0 ? new Date(ms) : '';
}

function whole_(setlist) {
  var json = JSON.stringify(setlist);
  return json.length > CELL_MAX ? 'Too long for one cell. Read it from the Worker: /admin/setlists?full=1' : text_(json);
}

// A setlist's name is typed by a member, and the rest comes from a member's browser.
// Sheets would run a cell that starts with = as a formula, and would turn "2026" into a
// number and "1/2" into a date. A leading apostrophe makes Sheets keep the cell as the
// text it is. Sheets does not show the apostrophe and does not hand it back.
function text_(v) {
  var s = clip_(v);
  return s ? "'" + s : '';
}

// Text cut to what one cell holds.
function clip_(v) {
  var s = v == null ? '' : String(v);
  return s.length > CELL_MAX ? s.slice(0, CELL_MAX) : s;
}

// A cell read back from the sheet, as text.
function plain_(v) {
  return v == null ? '' : String(v);
}

// True if a cell read back from the sheet holds this text.
function same_(cell, value) {
  var v = clip_(value);
  return cell === v || cell === "'" + v;
}
