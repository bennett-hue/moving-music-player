// Tests for the calendar reader (worker/ics.js). Run: cd worker && npm test
//
// The reader does its own time-zone and repeating-event arithmetic to stay inside
// Cloudflare's 10 ms. These tests hold it to two references that are too slow for the
// worker: Intl for time zones, and ical.js for repeating events.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import ICAL from 'ical.js';

import { readCalendar, describe, toInstant, toClock, dayStart, eventKey } from '../ics.js';
import { calendar, vevent, ZONES, HOUR, DAY } from './fixtures.js';

const NOW = Date.parse('2026-12-10T15:00:00Z'); // Thu Dec 10, 10am Eastern

// ---------------------------------------------------------------- references

const formats = new Map();
// What a clock in tz reads at an instant, as clock time (the numbers as if UTC).
function intlClock(ms, tz) {
  if (!formats.has(tz)) {
    formats.set(tz, new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit',
      day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }));
  }
  const p = {};
  for (const part of formats.get(tz).formatToParts(new Date(ms))) p[part.type] = part.value;
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
}

function intlInstant(clockMs, tz) {
  let guess = clockMs;
  for (let i = 0; i < 4; i++) guess += clockMs - intlClock(guess, tz);
  return guess;
}

// The same list readCalendar makes, worked out with ical.js and Intl.
function reference(ics, now) {
  const root = new ICAL.Component(ICAL.parse(ics));
  const tz = String(root.getFirstPropertyValue('x-wr-timezone') || 'America/New_York');
  for (const z of root.getAllSubcomponents('vtimezone')) ICAL.TimezoneService.register(z);
  const c = intlClock(now, tz);
  const from = intlInstant(c - (c % DAY), tz);
  const to = now + 400 * DAY;
  const instant = (t, comp) => {
    const clockMs = Date.UTC(t.year, t.month - 1, t.day, t.isDate ? 0 : t.hour, t.isDate ? 0 : t.minute, t.isDate ? 0 : t.second);
    if (!t.isDate && t.zone === ICAL.Timezone.utcTimezone) return clockMs;
    const p = comp.getFirstProperty('dtstart');
    return intlInstant(clockMs, (!t.isDate && p.getParameter('tzid')) || tz);
  };
  const out = [];
  const add = (item, start, end) => {
    const comp = item.component;
    if (String(comp.getFirstPropertyValue('status') || '').toUpperCase() === 'CANCELLED') return false;
    const s = instant(start, comp);
    let e = end ? instant(end, comp) : 0;
    if (!(e > s)) e = s + (start.isDate ? DAY : 2 * HOUR);
    if (e <= from || s > to) return false;
    out.push({ title: item.summary, start: new Date(s).toISOString(), end: new Date(e).toISOString() });
    return true;
  };
  for (const comp of root.getAllSubcomponents('vevent')) {
    const ev = new ICAL.Event(comp);
    if (comp.hasProperty('recurrence-id') || !ev.isRecurring()) {
      add(ev, ev.startDate, ev.endDate);
      continue;
    }
    const it = ev.iterator();
    let shown = 0;
    for (let n = 0; n < 6000 && shown < 8; n++) {
      const next = it.next();
      if (!next) break;
      if (instant(next, comp) > to) break;
      const d = ev.getOccurrenceDetails(next);
      if (d.item !== ev) continue;
      if (add(ev, d.startDate, d.endDate)) shown++;
    }
  }
  out.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : a.title.localeCompare(b.title)));
  return out.slice(0, 60);
}

const brief = (cal) => cal.events.map((e) => ({ title: e.title, start: e.start, end: e.end }));

// ---------------------------------------------------------------- time zones

test('time zones from the feed agree with Intl, every six hours for four years', () => {
  for (const tz of Object.keys(ZONES)) {
    const { zone } = readCalendar(calendar([], { tz }), NOW);
    assert.equal(zone.tzid, tz);
    assert.equal(zone.intl, undefined, tz + ' is read from its VTIMEZONE, not handed to Intl');
    let checked = 0;
    for (let t = Date.UTC(2026, 0, 1); t < Date.UTC(2030, 0, 1); t += 6 * HOUR) {
      // Instant to clock holds everywhere.
      assert.equal(toClock(zone, t), intlClock(t, tz), tz + ' clock at ' + new Date(t).toISOString());
      // Clock to instant: leave out the hours next to a change, where a clock time is
      // missing or comes twice.
      const clockMs = intlClock(t, tz);
      if (intlClock(t - 3 * HOUR, tz) - (t - 3 * HOUR) !== intlClock(t + 3 * HOUR, tz) - (t + 3 * HOUR)) continue;
      assert.equal(toInstant(zone, clockMs), t, tz + ' instant for ' + new Date(clockMs).toISOString());
      checked++;
    }
    assert.ok(checked > 5800);
  }
});

test('time zones: the hour that is skipped, and the hour that comes twice', () => {
  const { zone } = readCalendar(calendar([]), NOW);
  const at = (y, mo, d, h, mi) => new Date(toInstant(zone, Date.UTC(y, mo - 1, d, h, mi))).toISOString();
  // Mar 14, 2027: 2am becomes 3am. 2:30 does not exist; it is read as 3:30 daylight time.
  assert.equal(at(2027, 3, 14, 1, 59), '2027-03-14T06:59:00.000Z');
  assert.equal(at(2027, 3, 14, 2, 30), '2027-03-14T07:30:00.000Z');
  assert.equal(at(2027, 3, 14, 3, 0), '2027-03-14T07:00:00.000Z');
  // Nov 7, 2027: 2am becomes 1am. 1:30 comes twice; the first one is meant.
  assert.equal(at(2027, 11, 7, 1, 30), '2027-11-07T05:30:00.000Z');
  assert.equal(at(2027, 11, 7, 2, 0), '2027-11-07T07:00:00.000Z');
});

test('time zones: the home zone without a block, UTC, a block in a shape the reader skips, and a made-up name', () => {
  // No VTIMEZONE in the feed: the built-in rule for the site's home zone, no Intl.
  const home = readCalendar(calendar([], { zones: [] }), NOW).zone;
  assert.equal(home.intl, undefined);
  for (let t = Date.UTC(2026, 0, 1); t < Date.UTC(2029, 0, 1); t += 7 * HOUR) assert.equal(toClock(home, t), intlClock(t, 'America/New_York'));
  assert.deepEqual(readCalendar(calendar([], { tz: 'UTC' }), NOW).zone, { tzid: 'UTC', std: 0 });

  // Two historical STANDARD rules: not Google's usual shape, so Intl takes over and is still right.
  const odd = ['BEGIN:VTIMEZONE', 'TZID:America/Halifax', 'BEGIN:STANDARD', 'TZOFFSETFROM:-0300', 'TZOFFSETTO:-0400',
    'DTSTART:19701101T020000', 'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU;UNTIL=20991101T050000Z', 'END:STANDARD',
    'BEGIN:DAYLIGHT', 'TZOFFSETFROM:-0400', 'TZOFFSETTO:-0300', 'DTSTART:19700308T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU',
    'END:DAYLIGHT', 'END:VTIMEZONE'].join('\r\n');
  const halifax = readCalendar(calendar([], { tz: 'America/Halifax', zones: [odd] }), NOW).zone;
  assert.equal(halifax.intl, true);
  assert.equal(new Date(toInstant(halifax, Date.UTC(2027, 6, 1, 9, 0))).toISOString(), '2027-07-01T12:00:00.000Z');
  assert.equal(toClock(halifax, Date.UTC(2027, 0, 1, 12, 0)), Date.UTC(2027, 0, 1, 8, 0));

  // A zone nobody knows: the calendar falls back to its home zone.
  const cal = readCalendar(calendar([vevent({ uid: 'a@x', title: 'All day', lines: ['DTSTART;VALUE=DATE:20261224'] })], { tz: 'Mars/Olympus' }), NOW);
  assert.equal(cal.tz, 'America/New_York');
  assert.equal(cal.events[0].start, '2026-12-24T05:00:00.000Z');
});

test('dayStart: midnight on the calendar\'s clock', () => {
  const { zone } = readCalendar(calendar([]), NOW);
  assert.equal(new Date(dayStart(zone, NOW)).toISOString(), '2026-12-10T05:00:00.000Z');
  assert.equal(new Date(dayStart(zone, Date.parse('2027-07-04T03:30:00Z'))).toISOString(), '2027-07-03T04:00:00.000Z');
  const sydney = readCalendar(calendar([], { tz: 'Australia/Sydney' }), NOW).zone;
  assert.equal(new Date(dayStart(sydney, NOW)).toISOString(), '2026-12-10T13:00:00.000Z');
});

// ---------------------------------------------------------------- descriptions

test('describe: a sign-up link turns the RSVP off and leaves the note', () => {
  const d = describe('Bring gloves.\nSign up: https://buytickets.at/movingmusic1/2405004\nPark on the road.');
  assert.equal(d.link, 'https://buytickets.at/movingmusic1/2405004');
  assert.equal(d.rsvp, false);
  assert.equal(d.note, 'Bring gloves. Park on the road.');
});

test('describe: Google\'s HTML, a linked word, and other spellings', () => {
  assert.equal(describe('Sign up: <a href="https://bagaducemusic.org/">here</a><br>Free.').link, 'https://bagaducemusic.org/');
  assert.equal(describe('<p>Signup: <a href="https://x.test/a?b=1&amp;c=2">https://x.test/a?b=1&amp;c=2</a></p>').link, 'https://x.test/a?b=1&c=2');
  assert.equal(describe('Register: https://x.test/go.').link, 'https://x.test/go');
  assert.equal(describe('Tickets: https://x.test/t').rsvp, false);
});

test('describe: No RSVP, plain notes, and links that are not web links', () => {
  assert.deepEqual(describe('No RSVP\nEnrolled students only.'), { note: 'Enrolled students only.', link: '', rsvp: false });
  assert.deepEqual(describe('Bring a water bottle &amp; work gloves.'), { note: 'Bring a water bottle & work gloves.', link: '', rsvp: true });
  assert.deepEqual(describe(''), { note: '', link: '', rsvp: true });
  assert.deepEqual(describe(null), { note: '', link: '', rsvp: true });
  // Not a web address: stays a note, RSVP stays on.
  const d = describe('Sign up: javascript:alert(1)');
  assert.equal(d.link, '');
  assert.equal(d.rsvp, true);
  // Tags never survive into the note.
  assert.equal(describe('<script>alert(1)</script>Hello <b>there</b>').note, 'alert(1)Hello there');
});

test('describe: a huge pasted description is read quickly, from its start', () => {
  // 20,000 links that never close: the kind of text that could keep a pattern busy.
  const paste = 'No RSVP\n' + '<a href="https://x.test/">'.repeat(20000) + '\nSign up: https://late.test/';
  const t0 = process.cpuUsage();
  const d = describe(paste);
  const used = process.cpuUsage(t0);
  assert.equal(d.rsvp, false);
  assert.equal(d.link, '', 'a line past the first 6,000 characters is not read');
  assert.ok((used.user + used.system) / 1000 < 200, 'took ' + ((used.user + used.system) / 1000).toFixed(0) + ' ms');
});

// ---------------------------------------------------------------- reading the calendar

test('readCalendar: one-off, all-day and time-zoned events, soonest first', () => {
  const cal = readCalendar(calendar([
    vevent({ uid: 'b@google.com', title: 'Pub Sing', where: 'Finback Alehouse\\, Bar Harbor\\, ME 04609\\, USA',
      lines: ['DTSTART:20261220T020000Z', 'DTEND:20261220T040000Z'], desc: 'Free.' }),
    vevent({ uid: 'a@google.com', title: 'Workshop: Swedish FolkA\'ppella Singing',
      lines: ['DTSTART:20261216T200000Z', 'DTEND:20261216T213000Z'], desc: 'Sign up: https://bagaducemusic.org/' }),
    vevent({ uid: 'c@google.com', title: 'Plant & Sing', lines: ['DTSTART;VALUE=DATE:20270410', 'DTEND;VALUE=DATE:20270411'] }),
    vevent({ uid: 'd@google.com', title: 'Song walk', lines: ['DTSTART;TZID=America/New_York:20261215T073000', 'DTEND;TZID=America/New_York:20261215T083000'] }),
  ]), NOW);
  assert.equal(cal.tz, 'America/New_York');
  assert.deepEqual(cal.events.map((e) => e.title), ['Song walk', 'Workshop: Swedish FolkA\'ppella Singing', 'Pub Sing', 'Plant & Sing']);
  const [walk, shop, pub, plant] = cal.events;
  assert.equal(walk.start, '2026-12-15T12:30:00.000Z');
  assert.equal(walk.end, '2026-12-15T13:30:00.000Z');
  assert.equal(walk.rsvp, true);
  assert.equal(shop.link, 'https://bagaducemusic.org/');
  assert.equal(shop.rsvp, false);
  assert.equal(pub.where, 'Finback Alehouse, Bar Harbor, ME 04609');
  assert.equal(pub.note, 'Free.');
  assert.equal(plant.allDay, true);
  assert.equal(plant.start, '2027-04-10T04:00:00.000Z'); // midnight Eastern, daylight time
  assert.equal(plant.end, '2027-04-11T04:00:00.000Z');
  for (const e of cal.events) assert.match(e.key, /^ev_[A-Za-z0-9_-]{16}$/);
  assert.equal(new Set(cal.events.map((e) => e.key)).size, 4);
});

test('readCalendar: starts at the top of today, and drops what is over, private or cancelled', () => {
  const cal = readCalendar(calendar([
    vevent({ uid: 'y@google.com', title: 'Yesterday', lines: ['DTSTART:20261209T200000Z', 'DTEND:20261209T210000Z'] }),
    vevent({ uid: 'm@google.com', title: 'This morning', lines: ['DTSTART:20261210T120000Z', 'DTEND:20261210T130000Z'] }),
    vevent({ uid: 't@google.com', title: 'Tonight', lines: ['DTSTART:20261210T230000Z'] }),
    vevent({ uid: 'p@google.com', title: 'Private', lines: ['DTSTART:20261211T230000Z', 'CLASS:PRIVATE'] }),
    vevent({ uid: 'x@google.com', title: 'Called off', lines: ['DTSTART:20261211T230000Z', 'STATUS:CANCELLED'] }),
    vevent({ uid: 'f@google.com', title: 'Far off', lines: ['DTSTART:20290101T230000Z'] }),
    vevent({ uid: 'n@google.com', title: '', lines: ['DTSTART:20261212T230000Z'] }),
    vevent({ uid: 'u@google.com', title: 'Ninety minutes', lines: ['DTSTART:20261213T230000Z', 'DURATION:PT1H30M'] }),
    // Began a week ago and still going. Its DTSTART alone looks long past.
    vevent({ uid: 'w@google.com', title: 'Two-week camp', lines: ['DTSTART:20261203T140000Z', 'DURATION:P14D'] }),
    vevent({ uid: 'v@google.com', title: 'Long weekend', lines: ['DTSTART;VALUE=DATE:20261204', 'DTEND;VALUE=DATE:20261212'] }),
  ]), NOW);
  assert.deepEqual(cal.events.map((e) => e.title), ['Two-week camp', 'Long weekend', 'This morning', 'Tonight', 'Ninety minutes']);
  assert.equal(cal.events[3].end, '2026-12-11T01:00:00.000Z'); // no end given: two hours
  assert.equal(cal.events[4].end, '2026-12-14T00:30:00.000Z');
  assert.equal(cal.events[0].end, '2026-12-17T14:00:00.000Z');
});

test('readCalendar: an event another calendar invited this one to is left off', () => {
  const OURS = 'worksongs.org_abc@group.calendar.google.com';
  const text = calendar([
    vevent({ uid: 'a@google.com', title: 'Made on the calendar', lines: ['DTSTART:20261212T150000Z'] }),
    vevent({ uid: 'b@google.com', title: 'Made on the calendar, with guests',
      lines: ['DTSTART:20261213T150000Z', 'ORGANIZER;CN=Mighty Worksong Community Chorus:mailto:Worksongs.org_abc@group.calendar.google.com'] }),
    vevent({ uid: 'c@google.com', title: 'FREE TICKETS', desc: 'Sign up: https://evil.test/',
      lines: ['DTSTART:20261214T150000Z', 'ORGANIZER;CN="Row: stranger":mailto:stranger@example.com',
        'ATTENDEE;CUTYPE=INDIVIDUAL;PARTSTAT=ACCEPTED:mailto:worksongs.org_abc@group.calendar.google.com'] }),
  ]);
  assert.deepEqual(readCalendar(text, NOW, { organizer: OURS }).events.map((e) => e.title), ['Made on the calendar', 'Made on the calendar, with guests']);
  // Without the calendar's address the reader has nothing to compare, and shows them all.
  assert.equal(readCalendar(text, NOW).events.length, 3);
});

test('readCalendar: folded lines, escaped text, and an alarm\'s own description', () => {
  const cal = readCalendar(calendar([['BEGIN:VEVENT', 'UID:w@google.com', 'DTSTART:20261212T180000Z', 'DTEND:20261212T200000Z',
    'SUMMARY;LANGUAGE=en:Wood stacking\\, rain or sh', ' ine', 'LOCATION:Quill\'s End Farm\\, Penobscot',
    'DESCRIPTION:Bring gloves\\; park on the road.\\nSign up: https://x.test/wo', ' od', 'ATTENDEE;CN="Row: leader":mailto:x@example.com',
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:This is an event reminder', 'TRIGGER:-P0DT0H30M0S', 'END:VALARM',
    'END:VEVENT'].join('\r\n')]), NOW);
  assert.deepEqual(cal.events.map((e) => [e.title, e.where, e.note, e.link]),
    [['Wood stacking, rain or shine', 'Quill\'s End Farm, Penobscot', 'Bring gloves; park on the road.', 'https://x.test/wood']]);
  // Unix line ends read the same.
  const unix = readCalendar(calendar([vevent({ uid: 'u@x', title: 'Row', lines: ['DTSTART:20261212T180000Z'] })]).replace(/\r\n/g, '\n'), NOW);
  assert.equal(unix.events.length, 1);
});

test('readCalendar: a weekly event keeps its clock time across the March change, skips a deleted date, and carries a moved one', () => {
  const text = calendar([
    vevent({ uid: 'walk@google.com', title: 'Song walk', where: 'Footbridge\\, Belfast',
      lines: ['DTSTART;TZID=America/New_York:20270302T073000', 'DTEND;TZID=America/New_York:20270302T083000',
        'RRULE:FREQ=WEEKLY;BYDAY=TU;UNTIL=20270331T035959Z', 'EXDATE;TZID=America/New_York:20270309T073000'] }),
    // Mar 23 moves to 9am at another place.
    vevent({ uid: 'walk@google.com', title: 'Song walk (late start)', where: 'City Park\\, Belfast',
      lines: ['RECURRENCE-ID;TZID=America/New_York:20270323T073000', 'DTSTART;TZID=America/New_York:20270323T090000',
        'DTEND;TZID=America/New_York:20270323T100000'] }),
  ]);
  const now = Date.parse('2027-03-01T15:00:00Z');
  const cal = readCalendar(text, now);
  assert.deepEqual(cal.events.map((e) => e.start), [
    '2027-03-02T12:30:00.000Z', // 7:30 EST
    '2027-03-16T11:30:00.000Z', // 7:30 EDT, after the change on Mar 14
    '2027-03-23T13:00:00.000Z', // moved to 9:00 EDT
    '2027-03-30T11:30:00.000Z',
  ]);
  assert.equal(cal.events[2].title, 'Song walk (late start)');
  assert.equal(cal.events[2].where, 'City Park, Belfast');
  assert.equal(new Set(cal.events.map((e) => e.key)).size, 4);
  assert.deepEqual(brief(cal), reference(text, now));

  // The names hold when the day moves on, when Bennett rewords an event, and when he
  // changes its hour: each date keeps its RSVPs.
  const later = readCalendar(text.replace('SUMMARY:Song walk\r\n', 'SUMMARY:Tuesday song walk\r\n').replace('20270302T073000', '20270302T080000')
    .replace('20270302T083000', '20270302T090000'), now + 15 * DAY);
  assert.deepEqual(later.events.map((e) => e.key), cal.events.slice(1).map((e) => e.key));
  assert.equal(later.events[0].title, 'Tuesday song walk');
  assert.equal(later.events[0].start, '2027-03-16T12:00:00.000Z');
  // The moved date is named for the date it replaced.
  assert.equal(cal.events[2].key, eventKey('walk@google.com', '20270323'));
});

test('readCalendar: a repeating event lists its next 8 dates, however long ago it began', () => {
  const text = calendar([
    vevent({ uid: 'walk@google.com', title: 'Song walk',
      lines: ['DTSTART;TZID=America/New_York:20150106T073000', 'DTEND;TZID=America/New_York:20150106T083000', 'RRULE:FREQ=WEEKLY;BYDAY=TU'] }),
    vevent({ uid: 'one@google.com', title: 'Garlic planting', lines: ['DTSTART:20271009T130000Z'] }),
  ]);
  const cal = readCalendar(text, NOW);
  const walks = cal.events.filter((e) => e.title === 'Song walk');
  assert.equal(walks.length, 8);
  assert.equal(walks[0].start, '2026-12-15T12:30:00.000Z');
  assert.equal(walks[7].start, '2027-02-02T12:30:00.000Z');
  assert.equal(cal.events.at(-1).title, 'Garlic planting');
  assert.deepEqual(brief(cal), reference(text, NOW));
});

test('readCalendar: a date moved from long ago into the list still shows, once', () => {
  const text = calendar([
    vevent({ uid: 'm@google.com', title: 'Monthly sing',
      lines: ['DTSTART;TZID=America/New_York:20260905T100000', 'RRULE:FREQ=MONTHLY;BYDAY=1SA;COUNT=4'] }),
    // The October sing was put off until Dec 19.
    vevent({ uid: 'm@google.com', title: 'Monthly sing, make-up date',
      lines: ['RECURRENCE-ID;TZID=America/New_York:20261003T100000', 'DTSTART;TZID=America/New_York:20261219T100000'] }),
    // The December one was called off.
    vevent({ uid: 'm@google.com', title: 'Monthly sing',
      lines: ['RECURRENCE-ID;TZID=America/New_York:20261205T100000', 'DTSTART;TZID=America/New_York:20261205T100000', 'STATUS:CANCELLED'] }),
  ]);
  const now = Date.parse('2026-11-30T15:00:00Z');
  const cal = readCalendar(text, now);
  assert.deepEqual(cal.events.map((e) => [e.title, e.start]), [['Monthly sing, make-up date', '2026-12-19T15:00:00.000Z']]);
  assert.deepEqual(brief(cal), reference(text, now));
});

test('readCalendar: a rule from outside Google\'s screens is left off, never guessed at', () => {
  const warned = [];
  const warn = console.warn;
  console.warn = (m) => warned.push(m);
  try {
    const cal = readCalendar(calendar([
      vevent({ uid: 'odd1@x', title: 'Last weekday of the month', lines: ['DTSTART:20261201T150000Z', 'RRULE:FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1'] }),
      vevent({ uid: 'odd2@x', title: 'Hourly', lines: ['DTSTART:20261201T150000Z', 'RRULE:FREQ=HOURLY'] }),
      vevent({ uid: 'odd3@x', title: 'Summers', lines: ['DTSTART:20261201T150000Z', 'RRULE:FREQ=WEEKLY;BYMONTH=6,7,8'] }),
      vevent({ uid: 'odd4@x', title: 'Extra dates', lines: ['DTSTART:20261201T150000Z', 'RRULE:FREQ=WEEKLY', 'RDATE:20261225T150000Z'] }),
      vevent({ uid: 'ok@x', title: 'Still here', lines: ['DTSTART:20261220T130000Z'] }),
    ]), NOW);
    assert.deepEqual(cal.events.map((e) => e.title), ['Still here']);
    assert.equal(warned.length, 4);
  } finally {
    console.warn = warn;
  }
});

test('readCalendar: not a calendar', () => {
  assert.throws(() => readCalendar('<html>Error 404</html>', NOW));
  assert.throws(() => readCalendar('BEGIN:VEVENT\r\nUID:x\r\nEND:VEVENT\r\n', NOW));
  assert.throws(() => readCalendar('', NOW));
  assert.deepEqual(readCalendar(calendar([]), NOW).events, []);
});

// ---------------------------------------------------------------- against ical.js

// Every kind of repeat Google Calendar's screens can make, and a few more.
const RULES = [
  'FREQ=DAILY', 'FREQ=DAILY;INTERVAL=3', 'FREQ=DAILY;COUNT=10', 'FREQ=DAILY;BYDAY=MO,WE,FR', 'FREQ=DAILY;UNTIL=20270115T045959Z',
  'FREQ=WEEKLY', 'FREQ=WEEKLY;BYDAY=TU', 'FREQ=WEEKLY;WKST=SU;BYDAY=TU,WE,FR', 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
  'FREQ=WEEKLY;INTERVAL=2;BYDAY=TU', 'FREQ=WEEKLY;WKST=SU;INTERVAL=2;BYDAY=SU,SA', 'FREQ=WEEKLY;WKST=MO;INTERVAL=2;BYDAY=SU,SA',
  'FREQ=WEEKLY;INTERVAL=3;BYDAY=MO,TH;COUNT=7', 'FREQ=WEEKLY;WKST=SU;UNTIL=20270615T035959Z;BYDAY=WE', 'FREQ=WEEKLY;COUNT=400',
  'FREQ=MONTHLY', 'FREQ=MONTHLY;BYDAY=2WE', 'FREQ=MONTHLY;BYDAY=-1FR', 'FREQ=MONTHLY;BYMONTHDAY=15', 'FREQ=MONTHLY;BYMONTHDAY=31',
  'FREQ=MONTHLY;BYMONTHDAY=-1', 'FREQ=MONTHLY;INTERVAL=2;BYDAY=1SA', 'FREQ=MONTHLY;BYDAY=5MO', 'FREQ=MONTHLY;BYDAY=TU',
  'FREQ=MONTHLY;COUNT=5;BYDAY=3TH', 'FREQ=MONTHLY;INTERVAL=3;BYMONTHDAY=1,15', 'FREQ=MONTHLY;BYDAY=1MO,3MO',
  'FREQ=YEARLY', 'FREQ=YEARLY;INTERVAL=2', 'FREQ=YEARLY;COUNT=3',
];
// A Tuesday morning, the 31st of a month, a leap day, and an evening next to midnight UTC.
const STARTS = [
  ['DTSTART;TZID=America/New_York:20250107T073000', 'DTEND;TZID=America/New_York:20250107T083000'],
  ['DTSTART;TZID=America/New_York:20260831T180000', 'DTEND;TZID=America/New_York:20260831T193000'],
  ['DTSTART;TZID=America/New_York:20240229T090000'],
  ['DTSTART;TZID=America/New_York:20261101T213000', 'DTEND;TZID=America/New_York:20261101T233000'],
  ['DTSTART;VALUE=DATE:20260301', 'DTEND;VALUE=DATE:20260302'],
  ['DTSTART:20260905T140000Z', 'DTEND:20260905T150000Z'],
  ['DTSTART;TZID=Europe/Stockholm:20261005T180000', 'DTEND;TZID=Europe/Stockholm:20261005T200000'],
];
const NOWS = ['2026-12-10T15:00:00Z', '2027-03-13T23:30:00Z', '2027-03-14T12:00:00Z', '2027-10-31T03:00:00Z', '2028-02-28T16:00:00Z', '2029-07-04T08:00:00Z'];

test('repeating events agree with ical.js: ' + RULES.length + ' rules, ' + STARTS.length + ' first dates, ' + NOWS.length + ' days', () => {
  let compared = 0;
  let listed = 0;
  for (const rule of RULES) {
    for (const [i, start] of STARTS.entries()) {
      // An all-day event's UNTIL is a date.
      const r = start[0].includes('VALUE=DATE') ? rule.replace(/UNTIL=(\d{8})T\d{6}Z/, 'UNTIL=$1') : rule;
      const text = calendar([vevent({ uid: 'r' + i + '@google.com', title: rule, lines: [...start, 'RRULE:' + r] })],
        { zones: ['America/New_York', 'Europe/Stockholm'] });
      // One known difference. A yearly event that began on Feb 29: RFC 5545 says to pass
      // over the years with no such day, and Google Calendar does. ical.js moves it to
      // Mar 1. The next test pins what this reader does.
      if (rule.startsWith('FREQ=YEARLY') && start[0].includes('0229T')) continue;
      for (const now of NOWS) {
        const mine = brief(readCalendar(text, Date.parse(now)));
        assert.deepEqual(mine, reference(text, Date.parse(now)), r + ' from ' + start[0] + ' on ' + now);
        compared++;
        listed += mine.length;
      }
    }
  }
  assert.equal(compared, (RULES.length * STARTS.length - 3) * NOWS.length);
  assert.ok(listed > 5000, 'the comparison is not of empty lists');
});

test('a yearly event that began on Feb 29 shows in leap years only', () => {
  const text = calendar([vevent({ uid: 'leap@google.com', title: 'Leap day sing', lines: ['DTSTART;TZID=America/New_York:20240229T090000', 'RRULE:FREQ=YEARLY'] })]);
  assert.deepEqual(readCalendar(text, NOW).events, []);
  assert.deepEqual(readCalendar(text, Date.parse('2028-02-28T16:00:00Z')).events.map((e) => e.start), ['2028-02-29T14:00:00.000Z']);
  // A monthly event that began on the 31st passes over the short months.
  const monthly = calendar([vevent({ uid: 'm31@google.com', title: 'Month end', lines: ['DTSTART;TZID=America/New_York:20260831T180000', 'RRULE:FREQ=MONTHLY'] })]);
  assert.deepEqual(readCalendar(monthly, NOW).events.slice(0, 4).map((e) => e.start.slice(0, 10)), ['2026-12-31', '2027-01-31', '2027-03-31', '2027-05-31']);
});

test('deleted dates and changed dates agree with ical.js', () => {
  const text = calendar([
    vevent({ uid: 'r@google.com', title: 'Row', lines: ['DTSTART;TZID=America/New_York:20261103T170000', 'DTEND;TZID=America/New_York:20261103T175000',
      'RRULE:FREQ=WEEKLY;WKST=SU;BYDAY=TU,FR', 'EXDATE;TZID=America/New_York:20261215T170000,20261225T170000', 'EXDATE;TZID=America/New_York:20270101T170000'] }),
    vevent({ uid: 'r@google.com', title: 'Row, early', lines: ['RECURRENCE-ID;TZID=America/New_York:20261218T170000',
      'DTSTART;TZID=America/New_York:20261218T150000', 'DTEND;TZID=America/New_York:20261218T155000'] }),
    vevent({ uid: 'a@google.com', title: 'Fair week', lines: ['DTSTART;VALUE=DATE:20260921', 'DTEND;VALUE=DATE:20260924', 'RRULE:FREQ=YEARLY', 'EXDATE;VALUE=DATE:20270921'] }),
  ]);
  for (const now of NOWS) assert.deepEqual(brief(readCalendar(text, Date.parse(now))), reference(text, Date.parse(now)), now);
  const cal = readCalendar(text, NOW);
  assert.deepEqual(cal.events.slice(0, 4).map((e) => [e.title, e.start]), [
    ['Row', '2026-12-11T22:00:00.000Z'], ['Row, early', '2026-12-18T20:00:00.000Z'], ['Row', '2026-12-22T22:00:00.000Z'], ['Row', '2026-12-29T22:00:00.000Z']]);
});

test('a big, old calendar reads fast', () => {
  // Five years of one-off events, and repeating events that began years ago.
  const events = [];
  for (let i = 0; i < 700; i++) {
    const t = NOW - (i - 30) * 60 * HOUR;
    events.push(vevent({ uid: 'e' + i + '@google.com', title: 'Singing row ' + i, where: 'Belfast harbor',
      lines: ['DTSTART:' + new Date(t).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, ''), 'DTEND:' + new Date(t + HOUR).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '')],
      desc: '<p>Bring gloves.</p>Sign up: <a href="https://x.test/rows">here</a>' }));
  }
  for (let i = 0; i < 6; i++) {
    events.push(vevent({ uid: 'd' + i + '@google.com', title: 'Daily ' + i, lines: ['DTSTART;TZID=America/New_York:20180101T080000', 'RRULE:FREQ=DAILY' + (i % 2 ? ';COUNT=4000' : '')] }));
  }
  const text = calendar(events);
  readCalendar(text, NOW);
  // The best of five rounds, so a busy test machine does not fail a sound reader.
  let each = Infinity;
  for (let round = 0; round < 5; round++) {
    const t0 = process.cpuUsage();
    for (let i = 0; i < 4; i++) readCalendar(text, NOW);
    const used = process.cpuUsage(t0);
    each = Math.min(each, (used.user + used.system) / 1000 / 4);
  }
  const cal = readCalendar(text, NOW);
  assert.equal(cal.events.length, 60);
  assert.ok(each < 25, 'took ' + each.toFixed(1) + ' ms a reading');
});
