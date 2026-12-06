// Calendar text for the tests, in the shape Google Calendar's public feed has.

export const HOUR = 3600000;
export const DAY = 24 * HOUR;

// 20261216T200000Z
export const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');

const zoneBlock = (tzid, parts) => ['BEGIN:VTIMEZONE', 'TZID:' + tzid, 'X-LIC-LOCATION:' + tzid, ...parts, 'END:VTIMEZONE'].join('\r\n');
const change = (kind, from, to, name, start, rule) => ['BEGIN:' + kind, 'TZOFFSETFROM:' + from, 'TZOFFSETTO:' + to, 'TZNAME:' + name,
  'DTSTART:' + start, ...(rule ? ['RRULE:' + rule] : []), 'END:' + kind];

export const ZONES = {
  'America/New_York': zoneBlock('America/New_York', [
    ...change('DAYLIGHT', '-0500', '-0400', 'EDT', '19700308T020000', 'FREQ=YEARLY;BYMONTH=3;BYDAY=2SU'),
    ...change('STANDARD', '-0400', '-0500', 'EST', '19701101T020000', 'FREQ=YEARLY;BYMONTH=11;BYDAY=1SU')]),
  'Europe/Stockholm': zoneBlock('Europe/Stockholm', [
    ...change('DAYLIGHT', '+0100', '+0200', 'CEST', '19700329T020000', 'FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU'),
    ...change('STANDARD', '+0200', '+0100', 'CET', '19701025T030000', 'FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU')]),
  'Europe/London': zoneBlock('Europe/London', [
    ...change('DAYLIGHT', '+0000', '+0100', 'BST', '19700329T010000', 'FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU'),
    ...change('STANDARD', '+0100', '+0000', 'GMT', '19701025T020000', 'FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU')]),
  // South of the equator, daylight time runs across the new year.
  'Australia/Sydney': zoneBlock('Australia/Sydney', [
    ...change('STANDARD', '+1100', '+1000', 'AEST', '19700405T030000', 'FREQ=YEARLY;BYMONTH=4;BYDAY=1SU'),
    ...change('DAYLIGHT', '+1000', '+1100', 'AEDT', '19701004T020000', 'FREQ=YEARLY;BYMONTH=10;BYDAY=1SU')]),
  'Asia/Tokyo': zoneBlock('Asia/Tokyo', change('STANDARD', '+0900', '+0900', 'JST', '19700101T000000')),
  'Asia/Kolkata': zoneBlock('Asia/Kolkata', change('STANDARD', '+0530', '+0530', 'IST', '19700101T000000')),
};

export function calendar(events, opts = {}) {
  const tz = opts.tz === undefined ? 'America/New_York' : opts.tz;
  const zones = opts.zones || (ZONES[tz] ? [tz] : []);
  return ['BEGIN:VCALENDAR', 'PRODID:-//Google Inc//Google Calendar 70.9054//EN', 'VERSION:2.0', 'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH', 'X-WR-CALNAME:Mighty Worksong Community Chorus', ...(tz ? ['X-WR-TIMEZONE:' + tz] : []),
    ...zones.map((z) => ZONES[z] || z), ...events, 'END:VCALENDAR', ''].join('\r\n');
}

// One VEVENT. lines carries DTSTART and the rest; where and desc are already escaped.
export function vevent(o) {
  return ['BEGIN:VEVENT', 'UID:' + o.uid, 'DTSTAMP:20261206T120000Z', ...(o.lines || []),
    'SUMMARY:' + ('title' in o ? o.title : 'An event'), ...(o.where ? ['LOCATION:' + o.where] : []),
    ...(o.desc ? ['DESCRIPTION:' + o.desc] : []), 'END:VEVENT'].join('\r\n');
}
