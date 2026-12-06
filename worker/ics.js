// Reads Google Calendar's public feed (iCalendar, RFC 5545) into the chorus page's list
// of coming events (Dec 2026). chorus.js calls readCalendar().
//
// Why not a library. Cloudflare's free plan gives a request 10 ms of processor time, and
// a worker that has just started runs cold. Measured in Cloudflare's own runtime on Dec 6,
// 2026: ical.js took about 45 ms for a first reading of a 15-event calendar, and the
// first Intl.DateTimeFormat with a time zone took 16 ms by itself. So this file does
// the one job with whole-number arithmetic: no library, and no Intl unless a time zone
// is missing from the feed. The tests check it against ical.js and Intl, which stay
// dev-only.
//
// What it reads. Each VEVENT's UID, SUMMARY, LOCATION, DESCRIPTION, STATUS, CLASS,
// DTSTART, DTEND or DURATION, RRULE, EXDATE and RECURRENCE-ID, and each VTIMEZONE.
//
// Repeating events. Every rule Google Calendar's own screens can make: daily, weekly on
// chosen days, monthly by date or by "second Saturday" or "last Friday", yearly, every N
// of those, ending never, on a date, or after a count. A rule outside that set (from an
// imported event, say) is left off the page with a warning in the log, never guessed at.
// A repeating event shows its next SERIES_SHOWS dates.
//
// Time zones come from the feed's own VTIMEZONE blocks. Google writes one-off events in
// UTC and repeating ones as a clock time in a named zone, so the zone only matters for
// repeating and all-day events.

const HOUR = 3600000;
const DAY = 24 * HOUR;
const HORIZON = 400 * DAY;   // how far ahead the list looks
const MAX_EVENTS = 60;
const SERIES_SHOWS = 8;      // dates listed for one repeating event
const MAX_PERIODS = 20000;   // days, weeks, months or years stepped for one repeating event
const MAX_DESCRIPTION = 6000; // characters of an event's description that are read
const DEFAULT_TZ = 'America/New_York';
const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

// ---------------------------------------------------------------- lines

// "NAME;PARAMS:VALUE". The divider is the first colon, unless a quoted parameter holds
// one (CN="Row: leader"); only then is the line walked a character at a time.
function splitLine(line) {
  let i = line.indexOf(':');
  if (i < 0) return null;
  const quote = line.indexOf('"');
  if (quote >= 0 && quote < i) {
    let quoted = false;
    for (i = 0; i < line.length; i++) {
      const ch = line.charCodeAt(i);
      if (ch === 34) quoted = !quoted;
      else if (ch === 58 && !quoted) break;
    }
    if (i >= line.length) return null;
  }
  const semi = line.indexOf(';');
  const named = semi >= 0 && semi < i;
  return {
    name: line.slice(0, named ? semi : i).toUpperCase(),
    params: named ? line.slice(semi + 1, i) : '',
    value: line.slice(i + 1),
  };
}

const TZID = /(?:^|;)TZID=("[^"]*"|[^;]*)/i;
function tzidOf(params) {
  if (!params) return '';
  const m = TZID.exec(params);
  return m ? m[1].replace(/^"|"$/g, '') : '';
}

// TEXT values escape commas, semicolons, backslashes and new lines.
function unescapeText(s) {
  return s.replace(/\\([\\;,nN])/g, (all, ch) => (ch === 'n' || ch === 'N' ? '\n' : ch));
}

// A date or a date and time: { y, mo, d, h, mi, s, date, utc, tzid }.
function when(value, params) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(value.trim());
  if (!m) return null;
  const date = m[4] === undefined;
  return {
    y: +m[1], mo: +m[2], d: +m[3], h: date ? 0 : +m[4], mi: date ? 0 : +m[5], s: date ? 0 : +m[6],
    date, utc: !!m[7], tzid: tzidOf(params),
  };
}

// The numbers on the clock as if they were UTC: "clock time". Adding days to a clock
// time keeps the hour on the wall, which is what a repeating event means.
const clock = (w) => Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s);

const two = (n) => (n < 10 ? '0' : '') + n;
function dateStamp(clockMs) {
  const t = new Date(clockMs);
  return t.getUTCFullYear() + two(t.getUTCMonth() + 1) + two(t.getUTCDate());
}

function seconds(offset) {
  const m = /^([+-])(\d{2})(\d{2})(\d{2})?$/.exec(offset.trim());
  return m ? (m[1] === '-' ? -1 : 1) * (+m[2] * 3600 + +m[3] * 60 + +(m[4] || 0)) : null;
}

// "P1D", "PT1H30M", "P1W": milliseconds, or 0.
function duration(value) {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(value.trim());
  if (!m || m[1] === '-') return 0;
  return ((+m[2] || 0) * 7 + (+m[3] || 0)) * DAY + (+m[4] || 0) * HOUR + (+m[5] || 0) * 60000 + (+m[6] || 0) * 1000;
}

// ---------------------------------------------------------------- time zones

// The day of the month of the nth weekday (n = 2: second, n = -1: last), or 0 if the
// month has none.
function nthWeekday(y, mo, n, wd) {
  const days = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  let d;
  if (n > 0) {
    d = 1 + ((wd - new Date(Date.UTC(y, mo - 1, 1)).getUTCDay() + 7) % 7) + (n - 1) * 7;
  } else {
    d = days - ((new Date(Date.UTC(y, mo - 1, days)).getUTCDay() - wd + 7) % 7) + (n + 1) * 7;
  }
  return d >= 1 && d <= days ? d : 0;
}

// One STANDARD or DAYLIGHT block of a VTIMEZONE, in the shape Google writes it: a yearly
// change on the nth weekday of a month. Returns null for any other shape.
function yearlyChange(block) {
  const from = seconds(block.from || '');
  const to = seconds(block.to || '');
  const start = block.start && when(block.start, '');
  if (from === null || to === null || !start) return null;
  if (!block.rule) return block.rdate ? null : { from, to, fixed: true, since: clock(start) };
  const parts = {};
  for (const kv of block.rule.split(';')) {
    const eq = kv.indexOf('=');
    if (eq > 0) parts[kv.slice(0, eq).toUpperCase()] = kv.slice(eq + 1).toUpperCase();
  }
  const day = /^(-?[1-5])(SU|MO|TU|WE|TH|FR|SA)$/.exec(parts.BYDAY || '');
  for (const k in parts) if (!['FREQ', 'BYMONTH', 'BYDAY', 'INTERVAL', 'WKST'].includes(k)) return null;
  if (parts.FREQ !== 'YEARLY' || !day || !/^(?:[1-9]|1[0-2])$/.test(parts.BYMONTH || '') || (parts.INTERVAL && parts.INTERVAL !== '1')) return null;
  return { from, to, mo: +parts.BYMONTH, n: +day[1], wd: WEEKDAYS.indexOf(day[2]), at: (start.h * 3600 + start.mi * 60 + start.s) * 1000 };
}

// The site's home zone, for a feed that does not describe it (Google leaves a VTIMEZONE
// out when no event needs one). The US rule since 2007: daylight time from 2am on the
// second Sunday of March to 2am on the first Sunday of November. A block in the feed
// always wins over this.
const HOME = {
  tzid: 'America/New_York', std: -18000, dst: -14400,
  toDst: { mo: 3, n: 2, wd: 0, at: 2 * HOUR }, toStd: { mo: 11, n: 1, wd: 0, at: 2 * HOUR },
};
const UTC_NAMES = ['UTC', 'Etc/UTC', 'GMT', 'Etc/GMT', 'Z'];

// A VTIMEZONE as { tzid, std, dst, toDst, toStd } (offsets in seconds east of UTC), or
// { tzid, std } for a zone with one offset all year, or { tzid, intl: true } when the
// block is missing or in a shape this file does not read: then Intl does the work.
function zoneFrom(tzid, blocks) {
  if (!blocks && UTC_NAMES.includes(tzid)) return { tzid, std: 0 };
  if (!blocks && tzid === HOME.tzid) return HOME;
  const std = (blocks || []).filter((b) => b.kind === 'STANDARD').map(yearlyChange);
  const dst = (blocks || []).filter((b) => b.kind === 'DAYLIGHT').map(yearlyChange);
  if (std.includes(null) || dst.includes(null) || !std.length) return { tzid, intl: true };
  if (!dst.length) {
    if (std.some((b) => !b.fixed)) return { tzid, intl: true };
    return { tzid, std: std.sort((a, b) => b.since - a.since)[0].to };
  }
  if (std.length !== 1 || dst.length !== 1 || std[0].fixed || dst[0].fixed) return { tzid, intl: true };
  return {
    tzid, std: std[0].to, dst: dst[0].to,
    toDst: { mo: dst[0].mo, n: dst[0].n, wd: dst[0].wd, at: dst[0].at },
    toStd: { mo: std[0].mo, n: std[0].n, wd: std[0].wd, at: std[0].at },
  };
}

// Seconds east of UTC for a clock time in a zone. In the hour that is skipped in spring
// the standard offset holds; in the hour that comes twice in autumn, the first one.
function offsetAt(zone, clockMs) {
  if (zone.dst === undefined) return zone.std;
  const y = new Date(clockMs).getUTCFullYear();
  const dayD = nthWeekday(y, zone.toDst.mo, zone.toDst.n, zone.toDst.wd);
  const dayS = nthWeekday(y, zone.toStd.mo, zone.toStd.n, zone.toStd.wd);
  if (!dayD || !dayS) return zone.std;
  // When daylight time is first on the clock, and when it leaves it.
  const on = Date.UTC(y, zone.toDst.mo - 1, dayD) + zone.toDst.at + (zone.dst - zone.std) * 1000;
  const off = Date.UTC(y, zone.toStd.mo - 1, dayS) + zone.toStd.at;
  const daylight = on < off ? clockMs >= on && clockMs < off : clockMs >= on || clockMs < off;
  return daylight ? zone.dst : zone.std;
}

const clocks = new Map();
// What a clock in tz reads at this instant, as clock time. Intl: the slow way, used only
// for a zone the feed did not describe.
function intlClock(ms, tz) {
  if (!clocks.has(tz)) {
    clocks.set(tz, new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    }));
  }
  const p = {};
  for (const part of clocks.get(tz).formatToParts(new Date(ms))) p[part.type] = part.value;
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
}

function intlOk(tz) {
  try {
    intlClock(0, tz);
    return true;
  } catch (e) {
    clocks.delete(tz);
    return false;
  }
}

// The instant when a clock in the zone reads this clock time.
export function toInstant(zone, clockMs) {
  if (!zone.intl) return clockMs - offsetAt(zone, clockMs) * 1000;
  let guess = clockMs;
  for (let i = 0; i < 3; i++) {
    const diff = clockMs - intlClock(guess, zone.tzid);
    if (!diff) break;
    guess += diff;
  }
  return guess;
}

// What a clock in the zone reads at this instant.
export function toClock(zone, ms) {
  if (zone.intl) return intlClock(ms, zone.tzid);
  if (zone.dst === undefined) return ms + zone.std * 1000;
  const std = ms + zone.std * 1000;
  const dst = ms + zone.dst * 1000;
  return offsetAt(zone, dst) === zone.dst && toInstant(zone, dst) === ms ? dst : std;
}

// The start of today on a clock in the zone, as an instant.
export function dayStart(zone, now) {
  const c = toClock(zone, now);
  return toInstant(zone, c - (c % DAY));
}

// ---------------------------------------------------------------- repeating events

// An RRULE as { freq, interval, count, until, days, monthDays, wkst }, or null when it
// has a part this file does not read.
function ruleFrom(text, start) {
  const parts = {};
  for (const kv of text.split(';')) {
    const eq = kv.indexOf('=');
    if (eq > 0) parts[kv.slice(0, eq).toUpperCase()] = kv.slice(eq + 1).toUpperCase();
  }
  for (const k in parts) {
    if (!['FREQ', 'INTERVAL', 'COUNT', 'UNTIL', 'BYDAY', 'BYMONTHDAY', 'BYMONTH', 'WKST'].includes(k)) return null;
  }
  const freq = parts.FREQ;
  if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(freq)) return null;
  const interval = parts.INTERVAL ? +parts.INTERVAL : 1;
  const count = parts.COUNT ? +parts.COUNT : 0;
  if (!Number.isInteger(interval) || interval < 1 || !Number.isInteger(count) || count < 0) return null;
  // A yearly rule may name the month it already falls in. Any other use of BYMONTH is
  // outside what Google's screens make.
  if (parts.BYMONTH && !(freq === 'YEARLY' && +parts.BYMONTH === start.mo && !parts.BYDAY && !parts.BYMONTHDAY)) return null;

  const days = [];
  for (const item of parts.BYDAY ? parts.BYDAY.split(',') : []) {
    const m = /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/.exec(item);
    if (!m) return null;
    days.push({ n: m[1] ? +m[1] : 0, wd: WEEKDAYS.indexOf(m[2]) });
  }
  const monthDays = [];
  for (const item of parts.BYMONTHDAY ? parts.BYMONTHDAY.split(',') : []) {
    if (!/^-?\d{1,2}$/.test(item) || +item === 0 || Math.abs(+item) > 31) return null;
    monthDays.push(+item);
  }
  if (freq === 'YEARLY' && (days.length || monthDays.length)) return null;
  if (freq !== 'MONTHLY' && (monthDays.length || days.some((x) => x.n))) return null;
  if (freq === 'MONTHLY' && days.length && monthDays.length) return null;

  let until = null;
  if (parts.UNTIL) {
    until = when(parts.UNTIL, '');
    if (!until) return null;
  }
  const wkst = parts.WKST ? WEEKDAYS.indexOf(parts.WKST) : 1;
  if (wkst < 0) return null;
  return { freq, interval, count, until, days, monthDays, wkst };
}

// The clock times of one period of a rule (one day, week, month or year), in order.
// p counts periods from the event's first one.
function periodTimes(rule, start, startClock, p) {
  const time = startClock % DAY;
  const day0 = startClock - time;
  const step = p * rule.interval;
  if (rule.freq === 'DAILY') {
    const t = day0 + step * DAY;
    return rule.days.length && !rule.days.some((x) => x.wd === new Date(t).getUTCDay()) ? [] : [t + time];
  }
  if (rule.freq === 'WEEKLY') {
    const startDay = new Date(day0).getUTCDay();
    const week = day0 - ((startDay - rule.wkst + 7) % 7) * DAY + step * 7 * DAY;
    const wds = rule.days.length ? rule.days.map((x) => x.wd) : [startDay];
    return wds.map((wd) => week + ((wd - rule.wkst + 7) % 7) * DAY + time).sort((a, b) => a - b);
  }
  if (rule.freq === 'MONTHLY') {
    const index = start.y * 12 + (start.mo - 1) + step;
    const y = Math.floor(index / 12);
    const mo = (index % 12) + 1;
    const size = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    let dates;
    if (rule.monthDays.length) {
      dates = rule.monthDays.map((d) => (d > 0 ? d : size + d + 1));
    } else if (rule.days.length) {
      dates = [];
      for (const x of rule.days) {
        if (x.n) dates.push(nthWeekday(y, mo, x.n, x.wd));
        else for (let n = 1; n <= 5; n++) dates.push(nthWeekday(y, mo, n, x.wd));
      }
    } else {
      dates = [start.d];
    }
    return [...new Set(dates.filter((d) => d >= 1 && d <= size))].sort((a, b) => a - b).map((d) => Date.UTC(y, mo - 1, d) + time);
  }
  // YEARLY: the same month and day. Feb 29 falls only in leap years.
  const y = start.y + step;
  const t = Date.UTC(y, start.mo - 1, start.d);
  return new Date(t).getUTCMonth() === start.mo - 1 ? [t + time] : [];
}

// The clock times of a repeating event from fromClock on, in order, handed to each()
// until it returns false. Events with no count skip straight to the period before
// fromClock; a count has to be counted from the first date.
function eachTime(rule, start, fromClock, untilClock, each) {
  const startClock = clock(start);
  let p = 0;
  if (!rule.count && fromClock > startClock) {
    const gone = fromClock - startClock;
    if (rule.freq === 'DAILY') p = Math.floor(gone / (rule.interval * DAY)) - 1;
    else if (rule.freq === 'WEEKLY') p = Math.floor(gone / (rule.interval * 7 * DAY)) - 1;
    else if (rule.freq === 'MONTHLY') p = Math.floor(gone / (rule.interval * 31 * DAY)) - 1;
    else p = Math.floor(gone / (rule.interval * 366 * DAY)) - 1;
    if (p < 0) p = 0;
  }
  let made = 0;
  for (let steps = 0; steps < MAX_PERIODS; steps++, p++) {
    for (const t of periodTimes(rule, start, startClock, p)) {
      if (t < startClock) continue;
      if (rule.count && ++made > rule.count) return;
      if (untilClock !== null && t > untilClock) return;
      if (t >= fromClock && each(t) === false) return;
    }
  }
}

// ---------------------------------------------------------------- descriptions

function plain(s, max) {
  return String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function htmlToText(s) {
  return String(s == null ? '' : s)
    // A link keeps its address, so "Sign up: <a href=...>here</a>" still works.
    .replace(/<a\b[^>]*\bhref\s*=\s*["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi, (all, href, inner) => {
      const words = inner.replace(/<[^>]+>/g, '');
      return /^\s*https?:\/\//i.test(words) ? words : words + ' ' + href;
    })
    .replace(/<br\s*\/?>|<\/p>|<\/div>|<\/li>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&amp;/gi, '&');
}

function webLink(s) {
  const m = String(s || '').match(/https?:\/\/[^\s<>"']+/i);
  if (!m) return '';
  try {
    const u = new URL(m[0].replace(/[).,;!]+$/, ''));
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : '';
  } catch (e) {
    return '';
  }
}

// An event's description: { note, link, rsvp }.
//   Sign up: https://...   the title links there, and the page shows no "I'm coming"
//   No RSVP                no "I'm coming" button
// Any other words are the note under the event.
export function describe(raw) {
  let link = '';
  let rsvp = true;
  const keep = [];
  // Only the first stretch is read: a description is a line or two, and a long paste
  // (an email, a web page) must not cost the worker its processor time.
  for (const line of htmlToText(String(raw == null ? '' : raw).slice(0, MAX_DESCRIPTION)).split(/\r?\n/)) {
    const sign = line.match(/^\s*(?:sign[ -]?up|register|tickets?)\s*:\s*(.*)$/i);
    if (sign && webLink(sign[1])) {
      if (!link) link = webLink(sign[1]);
      continue;
    }
    if (/^\s*no rsvps?\.?\s*$/i.test(line)) {
      rsvp = false;
      continue;
    }
    keep.push(line);
  }
  if (link) rsvp = false;
  return { note: plain(keep.join(' '), 240), link, rsvp };
}

// A short, steady name for an event, from its calendar UID and, for one date of a
// repeating event, that date. Not a secret and not a checksum: it only has to stay the
// same from one reading to the next, so RSVPs stay with their event. A plain 53-bit hash
// (cyrb53), run twice.
function hash53(str, seed) {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return [h2 >>> 0, h1 >>> 0];
}

export function eventKey(uid, slot) {
  const words = [...hash53(uid + '|' + slot, 1), ...hash53(uid + '|' + slot, 2)];
  let s = '';
  for (let i = 0; i < 12; i++) s += String.fromCharCode((words[i >> 2] >>> (8 * (i & 3))) & 255);
  return 'ev_' + btoa(s).replace(/\+/g, '-').replace(/\//g, '_');
}

// ---------------------------------------------------------------- the calendar

const USED = /^(?:BEGIN|END|UID|SUMMARY|LOCATION|DESCRIPTION|STATUS|CLASS|ORGANIZER|DTSTART|DTEND|DURATION|RRULE|RDATE|RECURRENCE-ID|EXDATE|TZOFFSETFROM|TZOFFSETTO|TZID|X-WR-TIMEZONE)[;:]/i;
const STARTS_ON = /^DTSTART[^:\r\n]*:(\d{4})(\d{2})(\d{2})/im;
const ENDS_ON = /^DTEND[^:\r\n]*:(\d{4})(\d{2})(\d{2})/im;
const REPEATS = /^(?:RRULE|RDATE|RECURRENCE-ID|DURATION)[;:]/im;

// The lines of one VEVENT as an event record. Alarms and anything else nested inside
// are passed over: an alarm has a DESCRIPTION of its own. Returns the record and the
// text left after END:VEVENT.
function eventFrom(block) {
  const ev = { exdates: [] };
  let skip = 0;
  let at = 0;
  while (at < block.length) {
    let nl = block.indexOf('\n', at);
    if (nl < 0) nl = block.length;
    const raw = block.charCodeAt(nl - 1) === 13 ? block.slice(at, nl - 1) : block.slice(at, nl);
    at = nl + 1;
    if (!raw || !USED.test(raw)) continue;
    const line = splitLine(raw);
    if (!line) continue;
    const { name, value } = line;
    if (name === 'BEGIN') { skip++; continue; }
    if (name === 'END') {
      if (skip) { skip--; continue; }
      return { ev, rest: block.slice(at) };
    }
    if (skip) continue;
    if (name === 'UID') ev.uid = value.trim();
    else if (name === 'SUMMARY') ev.summary = value;
    else if (name === 'LOCATION') ev.location = value;
    else if (name === 'DESCRIPTION') ev.description = value;
    else if (name === 'STATUS') ev.status = value.trim().toUpperCase();
    else if (name === 'CLASS') ev.cls = value.trim().toUpperCase();
    else if (name === 'ORGANIZER') ev.organizer = value.trim().replace(/^mailto:/i, '').toLowerCase();
    else if (name === 'DTSTART') ev.start = when(value, line.params);
    else if (name === 'DTEND') ev.end = when(value, line.params);
    else if (name === 'DURATION') ev.duration = duration(value);
    else if (name === 'RRULE') ev.rule = value.trim();
    else if (name === 'RDATE') ev.rdate = true;
    else if (name === 'RECURRENCE-ID') ev.slot = when(value, line.params);
    else if (name === 'EXDATE') for (const v of value.split(',')) { const w = when(v, line.params); if (w) ev.exdates.push(w); }
  }
  return { ev: null, rest: '' };
}

// Everything in the feed that is not an event: the calendar's zone name, and the
// VTIMEZONE blocks.
function readRest(text, feed) {
  let zone = null;
  let block = null;
  let skip = 0;
  for (const raw of text.split(/\r?\n/)) {
    if (!raw || !USED.test(raw)) continue;
    const line = splitLine(raw);
    if (!line) continue;
    const { name, value } = line;
    if (name === 'BEGIN') {
      const kind = value.trim().toUpperCase();
      if (kind === 'VCALENDAR') feed.seen = true;
      else if (skip) skip++;
      else if (kind === 'VTIMEZONE') zone = { tzid: '', blocks: [] };
      else if (zone && !block && (kind === 'STANDARD' || kind === 'DAYLIGHT')) block = { kind };
      else skip++;
    } else if (name === 'END') {
      const kind = value.trim().toUpperCase();
      if (skip) skip--;
      else if (block && kind === block.kind) { zone.blocks.push(block); block = null; }
      else if (kind === 'VTIMEZONE' && zone) { if (zone.tzid) feed.zones.set(zone.tzid, zone.blocks); zone = null; }
    } else if (skip) {
      continue;
    } else if (block) {
      if (name === 'TZOFFSETFROM') block.from = value;
      else if (name === 'TZOFFSETTO') block.to = value;
      else if (name === 'DTSTART') block.start = value;
      else if (name === 'RRULE') block.rule = value.trim();
      else if (name === 'RDATE') block.rdate = true;
    } else if (zone) {
      if (name === 'TZID') zone.tzid = value.trim();
    } else if (name === 'X-WR-TIMEZONE') {
      feed.tz = value.trim();
    }
  }
}

// Pull the events and time zones out of the text: { events, zones, tz }.
//
// A feed holds every event the calendar ever had, so most of it is long past. The text
// is cut at each BEGIN:VEVENT, and a one-off event whose dates fall outside
// [oldest, newest] is dropped on the strength of its DTSTART and DTEND alone, without
// reading its lines. That keeps a five-year-old calendar as quick to read as a new one.
// An event that repeats, or that gives a DURATION in place of DTEND, is always read.
function scan(ics, oldest, newest) {
  const feed = { events: [], zones: new Map(), tz: '', seen: false };
  const pieces = String(ics).replace(/\r?\n[ \t]/g, '').split(/^BEGIN:VEVENT[ \t]*\r?$/im);
  readRest(pieces[0], feed);
  for (let i = 1; i < pieces.length; i++) {
    const block = pieces[i];
    if (!REPEATS.test(block)) {
      const s = STARTS_ON.exec(block);
      if (!s) continue;
      const first = Date.UTC(+s[1], +s[2] - 1, +s[3]);
      if (first > newest) continue;
      const e = ENDS_ON.exec(block);
      if (Math.max(first, e ? Date.UTC(+e[1], +e[2] - 1, +e[3]) : 0) < oldest) continue;
    }
    const { ev, rest } = eventFrom(block);
    if (ev) feed.events.push(ev);
    // What follows END:VEVENT is usually nothing, or the end of the calendar.
    if (rest.length > 20) readRest(rest, feed);
  }
  if (!feed.seen) throw new Error('not a calendar');
  return feed;
}

// Every event from the start of today (in the calendar's zone) to HORIZON ahead, soonest
// first: { tz, zone, events }. Throws when the text is not a calendar.
//
// opts.organizer is the calendar's own address. With it, an event that names another
// organizer is left off: that is an event some other calendar invited this one to, and
// anyone can send such an invitation. Events made on the calendar itself name no
// organizer, or name the calendar.
export function readCalendar(ics, now, opts) {
  const owner = String((opts && opts.organizer) || '').toLowerCase();
  let strangers = 0;
  // Two days of slack on each side: these rough dates ignore time zones.
  const feed = scan(ics, now - 3 * DAY, now + HORIZON + 2 * DAY);
  const made = new Map();
  const zoneOf = (tzid) => {
    if (!made.has(tzid)) {
      const z = zoneFrom(tzid, feed.zones.get(tzid));
      made.set(tzid, z.intl && !intlOk(tzid) ? null : z);
    }
    return made.get(tzid);
  };
  const tz = zoneOf(feed.tz) ? feed.tz : DEFAULT_TZ;
  const calZone = zoneOf(tz) || { tzid: 'UTC', std: 0 };
  // A time as an instant. UTC as written; a named zone by its rules; an all-day date or
  // a time with no zone by the calendar's own zone.
  const zoneFor = (w) => (w.utc ? null : (w.tzid && zoneOf(w.tzid)) || calZone);
  const instant = (w, clockMs) => {
    const z = zoneFor(w);
    return z ? toInstant(z, clockMs) : clockMs;
  };

  const from = dayStart(calZone, now);
  const to = now + HORIZON;
  const out = [];

  // Each repeating event's own zone, and the dates of it that were changed one at a
  // time. A changed date arrives as an event of its own, marked with the date it replaces.
  const series = new Map();
  for (const e of feed.events) {
    if (e.uid && e.start && e.rule && !e.slot) series.set(e.uid, zoneFor(e.start));
  }
  // The date a RECURRENCE-ID stands for, on the clock of the event it belongs to.
  const slotOf = (e) => {
    if (e.slot.date) return dateStamp(clock(e.slot));
    const z = series.has(e.uid) ? series.get(e.uid) : calZone;
    return dateStamp(z ? toClock(z, instant(e.slot, clock(e.slot))) : instant(e.slot, clock(e.slot)));
  };
  const changed = new Map();
  for (const e of feed.events) {
    if (!e.uid || !e.slot) continue;
    if (!changed.has(e.uid)) changed.set(e.uid, new Set());
    changed.get(e.uid).add(slotOf(e));
  }

  const names = new Set();
  const add = (e, startMs, endMs, slot) => {
    if (endMs <= from || startMs > to) return false;
    const title = plain(unescapeText(e.summary || ''), 160);
    if (!title || e.status === 'CANCELLED' || e.cls === 'PRIVATE' || e.cls === 'CONFIDENTIAL') return false;
    if (owner && e.organizer && e.organizer !== owner) {
      strangers++;
      return false;
    }
    const key = eventKey(e.uid, slot);
    // Two events can only share a name if the feed contradicts itself. Show the first.
    if (names.has(key)) return false;
    names.add(key);
    const d = describe(unescapeText(e.description || ''));
    out.push({
      key,
      title,
      where: plain(unescapeText(e.location || ''), 160).replace(/,\s*(?:USA|United States)$/i, ''),
      start: new Date(startMs).toISOString(),
      end: new Date(endMs).toISOString(),
      allDay: e.start.date,
      note: d.note,
      link: d.link,
      rsvp: d.rsvp,
    });
    return true;
  };

  for (const e of feed.events) {
    if (!e.uid || !e.start) continue;
    const startClock = clock(e.start);
    // How long it runs, on the clock. No end given: two hours, or the day.
    const sameClock = e.end && e.end.date === e.start.date && e.end.utc === e.start.utc && e.end.tzid === e.start.tzid;
    let length = sameClock ? clock(e.end) - startClock : e.end ? 0 : e.duration || 0;
    if (!e.end && !(length > 0)) length = e.start.date ? DAY : 2 * HOUR;

    if (!e.rule || e.slot) {
      // A one-off event, or one changed date of a repeating event. The changed date is
      // named for the date it replaces, so RSVPs stay with it when Bennett moves it.
      const startMs = instant(e.start, startClock);
      let endMs = sameClock || !e.end ? instant(e.start, startClock + length) : instant(e.end, clock(e.end));
      if (!(endMs > startMs)) endMs = startMs + (e.start.date ? DAY : 2 * HOUR);
      add(e, startMs, endMs, e.slot ? slotOf(e) : '');
      continue;
    }

    const rule = e.rdate ? null : ruleFrom(e.rule, e.start);
    if (!rule) {
      console.warn('chorus calendar: left off a repeating event with a rule this reader does not know: ' + e.rule);
      continue;
    }
    // A start and an end in two different zones: keep the length of the first date.
    if (!sameClock && e.end) length = Math.max(instant(e.end, clock(e.end)) - instant(e.start, startClock), 0) || 2 * HOUR;
    const z = zoneFor(e.start);
    const at = (clockMs) => (z ? toInstant(z, clockMs) : clockMs);
    // Where to start looking, on this event's own clock, with a day to spare.
    const fromClock = (z ? toClock(z, from) : from) - length - DAY;
    let untilClock = null;
    if (rule.until) {
      // UNTIL is a UTC instant for timed events, and a plain date for all-day ones.
      untilClock = rule.until.utc && z ? toClock(z, clock(rule.until)) : rule.until.date ? clock(rule.until) + DAY - 1 : clock(rule.until);
    }
    const gone = new Set(e.exdates.map((x) => instant(x, clock(x))));
    const moved = changed.get(e.uid);
    let shown = 0;
    eachTime(rule, e.start, fromClock, untilClock, (t) => {
      const startMs = at(t);
      if (startMs > to) return false;
      // Named for its date on the event's own clock, so a change of hour keeps the RSVPs.
      const slot = dateStamp(t);
      if (gone.has(startMs) || (moved && moved.has(slot))) return true;
      if (add(e, startMs, at(t + length), slot)) shown++;
      return shown < SERIES_SHOWS;
    });
  }

  if (strangers) console.warn('chorus calendar: left off ' + strangers + ' event(s) that another calendar organized');
  out.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : a.title.localeCompare(b.title)));
  return { tz, zone: calZone, events: out.slice(0, MAX_EVENTS) };
}
