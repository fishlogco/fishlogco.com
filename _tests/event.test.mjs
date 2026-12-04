// Tests for the event share page (/e/). Run from the repo root with:
//
//   node --test _tests/event.test.mjs
//
// Only the pure module (e/event.js) is imported; the DOM wiring in e/app.js is
// checked by reading its source.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import {
  ENDPOINTS,
  DEFAULT_DURATION_MS,
  isEventId,
  readParams,
  endpointFor,
  eventRequestUrl,
  appLinkFor,
  pageUrlFor,
  parseEvent,
  loadEvent,
  formatWhen,
  formatInterested,
  safeRegistrationUrl,
  safeEventPhotoUrl,
  mapsUrl,
  icsEscape,
  foldLine,
  icsUtc,
  buildIcs,
  icsFileName,
} from '../e/event.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const E = path.join(ROOT, 'e');
const EM_DASH = String.fromCharCode(0x2014);

const ID = '7b0f1c9e-3d55-4a51-9a47-1f6f0b2a9c01';

// Sat Dec 12 2026 is EST (UTC-5); Sat Jul 4 2026 is EDT (UTC-4).
const DEC12_7AM = '2026-12-12T12:00:00.000Z';
const DEC12_2PM = '2026-12-12T19:00:00.000Z';
const DEC12_MIDNIGHT = '2026-12-12T05:00:00.000Z';
const DEC14_MIDNIGHT = '2026-12-14T05:00:00.000Z';

/** The function's JSON for one event. */
const body = (overrides = {}) => ({
  event: {
    id: ID,
    title: 'Oak Island Flounder Classic',
    event_type: 'tournament',
    description: 'Weigh-in at the pier house.',
    starts_at: DEC12_7AM,
    ends_at: DEC12_2PM,
    all_day: false,
    location_name: 'Oak Island Pier',
    location_address: '705 Ocean Dr, Oak Island, NC',
    host_name: 'Oak Island Anglers Club',
    registration_url: 'https://example.com/register',
    status: 'approved',
    review_note: null,
    interested_count: 3,
    ...overrides,
  },
});

const event = (overrides = {}) => parseEvent(body(overrides));

// ---------------------------------------------------------------------------
// Address bar and endpoints
// ---------------------------------------------------------------------------

test('readParams takes a uuid id, lower-cased, and defaults to production', () => {
  assert.deepEqual(readParams(`?id=${ID}`), { id: ID, env: 'prod' });
  assert.deepEqual(readParams(`?id=${ID.toUpperCase()}&env=dev`), { id: ID, env: 'dev' });
});

test('a missing or malformed id reads as null, so no request is made', () => {
  for (const search of ['', '?', '?id=', '?id=abc', `?id=${ID}x`, `?id=${ID}%3Cscript%3E`, `?other=${ID}`, undefined]) {
    assert.equal(readParams(search).id, null, String(search));
  }
  assert.equal(isEventId(ID), true);
  assert.equal(isEventId(42), false);
});

test('only env=dev selects development', () => {
  for (const env of ['prod', 'DEV', 'development', '', 'dev2']) {
    assert.equal(readParams(`?id=${ID}&env=${env}`).env, 'prod', env);
  }
});

test('endpoints, deep links and page links follow env', () => {
  assert.equal(endpointFor('prod'), ENDPOINTS.prod);
  assert.equal(endpointFor('dev'), ENDPOINTS.dev);
  assert.match(ENDPOINTS.prod, /^https:\/\/ylfsdxgnklubvlhsiapi\.supabase\.co\/functions\/v1\/event-public$/);
  assert.match(ENDPOINTS.dev, /^https:\/\/qygvvgbateuorpxntdbq\.supabase\.co\/functions\/v1\/event-public$/);
  assert.equal(eventRequestUrl(ID, 'prod'), `${ENDPOINTS.prod}?id=${ID}`);
  assert.equal(appLinkFor(ID, 'prod'), `fishlog://event/${ID}`);
  assert.equal(appLinkFor(ID, 'dev'), `fishlogdev://event/${ID}`);
  assert.equal(pageUrlFor(ID, 'prod'), `https://fishlogco.com/e/?id=${ID}`);
  assert.equal(pageUrlFor(ID, 'dev'), `https://fishlogco.com/e/?id=${ID}&env=dev`);
});

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------

const respond = (status, payload) => () =>
  Promise.resolve(new Response(typeof payload === 'string' ? payload : JSON.stringify(payload), { status }));

test('loadEvent: 200 is loaded, and the request carries no key or cookie', async () => {
  const calls = [];
  const r = await loadEvent(ID, 'dev', (url, init) => {
    calls.push({ url, init });
    return respond(200, body())();
  });
  assert.equal(r.kind, 'loaded');
  assert.equal(r.event.title, 'Oak Island Flounder Classic');
  assert.equal(calls[0].url, `${ENDPOINTS.dev}?id=${ID}`);
  assert.equal(calls[0].init.credentials, 'omit');
  assert.deepEqual(Object.keys(calls[0].init.headers), ['Accept']);
});

test('loadEvent: 404 and 400 are not found; 5xx, network and bad bodies are errors', async () => {
  assert.equal((await loadEvent(ID, 'prod', respond(404, { error: 'not_found' }))).kind, 'not_found');
  assert.equal((await loadEvent(ID, 'prod', respond(400, { error: 'invalid_id' }))).kind, 'not_found');
  assert.equal((await loadEvent(ID, 'prod', respond(500, { error: 'internal_error' }))).kind, 'error');
  assert.equal((await loadEvent(ID, 'prod', respond(503, 'Service Unavailable'))).kind, 'error');
  assert.equal((await loadEvent(ID, 'prod', respond(200, 'not json'))).kind, 'error');
  assert.equal((await loadEvent(ID, 'prod', respond(200, { event: { id: ID } }))).kind, 'error');
  assert.equal((await loadEvent(ID, 'prod', () => Promise.reject(new TypeError('offline')))).kind, 'error');
});

test('parseEvent refuses a status the page must never show', () => {
  assert.equal(event({ status: 'pending' }), null);
  assert.equal(event({ status: 'rejected' }), null);
  assert.equal(event({ starts_at: 'soon' }), null);
  assert.equal(parseEvent(null), null);
});

test('parseEvent keeps the note only when cancelled, and cleans the rest', () => {
  assert.equal(event({ review_note: 'x' }).reviewNote, null);
  assert.equal(event({ status: 'cancelled', review_note: 'Small craft advisory.' }).reviewNote, 'Small craft advisory.');
  const e = event({ event_type: 'something-new', description: '  ', interested_count: 'lots', ends_at: 'later' });
  assert.equal(e.eventType, 'other');
  assert.equal(e.description, null);
  assert.equal(e.interestedCount, 0);
  assert.equal(e.endsAt, null);
});

const PHOTO = 'https://qygvvgbateuorpxntdbq.supabase.co/storage/v1/object/public/event-photos/owner_3f2504e0-4f89-41d3-9a0c-0305e82c3301.jpg';

test('safeEventPhotoUrl allows only a public event-photos object on a Supabase project', () => {
  assert.equal(safeEventPhotoUrl(PHOTO), PHOTO);
  const prod = PHOTO.replace('qygvvgbateuorpxntdbq', 'ylfsdxgnklubvlhsiapi').replace('owner_3f2504e0-4f89-41d3-9a0c-0305e82c3301.jpg', 'user_1.webp');
  assert.equal(safeEventPhotoUrl(prod), prod);

  const refused = [
    null,
    undefined,
    42,
    '',
    'not a url',
    PHOTO.replace('https:', 'http:'),
    PHOTO.replace('https://', 'HTTPS://'),
    PHOTO.replace('https://', '//'),
    PHOTO.replace('.supabase.co', '.supabase.co.example.com'),
    PHOTO.replace('qygvvgbateuorpxntdbq.supabase.co', 'evil.example/qygvvgbateuorpxntdbq.supabase.co'),
    PHOTO.replace('qygvvgbateuorpxntdbq.supabase.co', 'supabase.co'),
    PHOTO.replace('qygvvgbateuorpxntdbq.supabase.co', 'a.b.supabase.co'),
    PHOTO.replace('qygvvgbateuorpxntdbq.supabase.co', 'qygvvgbateuorpxntdbq.supabase.co:8443'),
    PHOTO.replace('https://', 'https://user:pass@'),
    PHOTO.replace('event-photos', 'catch-photos'),
    PHOTO.replace('/public/', '/sign/'),
    PHOTO.replace('event-photos/', 'event-photos/../catch-photos/'),
    PHOTO.replace('event-photos/', 'event-photos/sub/'),
    PHOTO.replace('owner_', 'owner%2F'),
    PHOTO.replace(/owner_.*$/, ''),
    `${PHOTO}?width=200`,
    `${PHOTO}#x`,
    `${PHOTO} onerror=alert(1)`,
    'javascript:alert(1)',
    'data:image/png;base64,AAAA',
  ];
  for (const value of refused) assert.equal(safeEventPhotoUrl(value), null, String(value));
});

test('parseEvent carries only a vetted image_url', () => {
  assert.equal(event({ image_url: PHOTO }).imageUrl, PHOTO);
  assert.equal(event({ image_url: null }).imageUrl, null);
  assert.equal(event().imageUrl, null); // an endpoint without the field yet
  assert.equal(event({ image_url: 'https://tracker.example/pixel.gif' }).imageUrl, null);
  assert.equal(event({ image_url: { url: PHOTO } }).imageUrl, null);
  // A bad photo never costs the visitor the event.
  assert.equal(event({ image_url: 'nonsense' }).title, 'Oak Island Flounder Classic');
});

// ---------------------------------------------------------------------------
// Dates, in North Carolina time
// ---------------------------------------------------------------------------

test('formatWhen: same day with an end, in Eastern time with ET', () => {
  assert.equal(formatWhen(event()), 'Sat, Dec 12, 2026 · 7:00 AM to 2:00 PM ET');
});

test('formatWhen: no end, and an end not after the start', () => {
  assert.equal(formatWhen(event({ ends_at: null })), 'Sat, Dec 12, 2026 · 7:00 AM ET');
  assert.equal(formatWhen(event({ ends_at: DEC12_7AM })), 'Sat, Dec 12, 2026 · 7:00 AM ET');
});

test('formatWhen: across days', () => {
  assert.equal(
    formatWhen(event({ ends_at: '2026-12-13T19:00:00.000Z' })),
    'Sat, Dec 12, 2026 · 7:00 AM to Sun, Dec 13, 2026 · 2:00 PM ET',
  );
});

test('formatWhen: summer is EDT', () => {
  assert.equal(
    formatWhen(event({ starts_at: '2026-07-04T11:00:00.000Z', ends_at: null })),
    'Sat, Jul 4, 2026 · 7:00 AM ET',
  );
});

test('formatWhen: late evening Eastern is still that Eastern day, not the UTC one', () => {
  // 11:30 PM EST on Dec 12 is 04:30 UTC on Dec 13.
  assert.equal(
    formatWhen(event({ starts_at: '2026-12-13T04:30:00.000Z', ends_at: null })),
    'Sat, Dec 12, 2026 · 11:30 PM ET',
  );
});

test('formatWhen: all day, one day and several', () => {
  assert.equal(formatWhen(event({ all_day: true, starts_at: DEC12_MIDNIGHT, ends_at: null })), 'Sat, Dec 12, 2026 · All day');
  assert.equal(
    formatWhen(event({ all_day: true, starts_at: DEC12_MIDNIGHT, ends_at: DEC14_MIDNIGHT })),
    'Sat, Dec 12, 2026 to Mon, Dec 14, 2026 · All day',
  );
});

test('formatInterested', () => {
  assert.equal(formatInterested(0), null);
  assert.equal(formatInterested(-1), null);
  assert.equal(formatInterested(NaN), null);
  assert.equal(formatInterested(14), '14 interested');
});

// ---------------------------------------------------------------------------
// Links
// ---------------------------------------------------------------------------

test('safeRegistrationUrl allows only well-formed https', () => {
  assert.equal(safeRegistrationUrl('https://example.com/register'), 'https://example.com/register');
  for (const bad of ['http://example.com', 'javascript:alert(1)', 'HTTPS://example.com', ' https://example.com', 'https://', 'data:text/html,x', null, 42]) {
    assert.equal(safeRegistrationUrl(bad), null, String(bad));
  }
});

test('mapsUrl uses the address, else the name with NC', () => {
  assert.equal(
    mapsUrl(event()),
    'https://www.google.com/maps/search/?api=1&query=705%20Ocean%20Dr%2C%20Oak%20Island%2C%20NC',
  );
  assert.equal(
    mapsUrl(event({ location_address: null })),
    'https://www.google.com/maps/search/?api=1&query=Oak%20Island%20Pier%2C%20NC',
  );
});

// ---------------------------------------------------------------------------
// Calendar file
// ---------------------------------------------------------------------------

const NOW = Date.parse('2026-11-17T15:00:00.000Z');
const PAGE = `https://fishlogco.com/e/?id=${ID}`;
const unfold = (ics) => ics.replace(/\r\n /g, '');
const icsLines = (ics) => unfold(ics).split('\r\n');

test('icsEscape escapes per RFC 5545', () => {
  assert.equal(icsEscape('a\\b;c,d\ne\r\nf'), 'a\\\\b\\;c\\,d\\ne\\nf');
});

test('foldLine keeps lines to 75 octets and never splits a character', () => {
  const long = `DESCRIPTION:${'é'.repeat(100)}🎣${'x'.repeat(50)}`;
  const folded = foldLine(long);
  for (const line of folded.split('\r\n')) {
    assert.ok(new TextEncoder().encode(line).length <= 75, line);
  }
  assert.equal(folded.replace(/\r\n /g, ''), long);
  assert.equal(foldLine('SHORT:x'), 'SHORT:x');
});

test('buildIcs: a timed event in UTC', () => {
  const ics = buildIcs(event(), { now: NOW, pageUrl: PAGE });
  assert.ok(ics.endsWith('\r\n'));
  assert.ok(!/[^\r]\n/.test(ics), 'every line ends in CRLF');
  const lines = icsLines(ics);
  assert.equal(lines[0], 'BEGIN:VCALENDAR');
  assert.ok(lines.includes('VERSION:2.0'));
  assert.ok(lines.includes(`UID:${ID}@fishlogco.com`));
  assert.ok(lines.includes('DTSTAMP:20261117T150000Z'));
  assert.ok(lines.includes('DTSTART:20261212T120000Z'));
  assert.ok(lines.includes('DTEND:20261212T190000Z'));
  assert.ok(lines.includes('SUMMARY:Oak Island Flounder Classic'));
  assert.ok(lines.includes('LOCATION:Oak Island Pier\\, 705 Ocean Dr\\, Oak Island\\, NC'));
  assert.ok(lines.includes(`URL:${PAGE}`));
  const description = lines.find((l) => l.startsWith('DESCRIPTION:'));
  assert.ok(description.includes('Hosted by Oak Island Anglers Club'));
  assert.ok(description.includes('Register: https://example.com/register'));
  assert.ok(!lines.some((l) => l.startsWith('STATUS:')));
});

test('buildIcs: no end gets the default length', () => {
  const lines = icsLines(buildIcs(event({ ends_at: null }), { now: NOW }));
  assert.ok(lines.includes(`DTEND:${icsUtc(Date.parse(DEC12_7AM) + DEFAULT_DURATION_MS)}`));
  assert.ok(lines.includes('DTEND:20261212T140000Z'));
});

test('buildIcs: all day uses Eastern dates with an exclusive end', () => {
  const one = icsLines(buildIcs(event({ all_day: true, starts_at: DEC12_MIDNIGHT, ends_at: null }), { now: NOW }));
  assert.ok(one.includes('DTSTART;VALUE=DATE:20261212'));
  assert.ok(one.includes('DTEND;VALUE=DATE:20261213'));
  const three = icsLines(buildIcs(event({ all_day: true, starts_at: DEC12_MIDNIGHT, ends_at: DEC14_MIDNIGHT }), { now: NOW }));
  assert.ok(three.includes('DTSTART;VALUE=DATE:20261212'));
  assert.ok(three.includes('DTEND;VALUE=DATE:20261215'));
  // Across a month end.
  const dec31 = icsLines(buildIcs(event({ all_day: true, starts_at: '2026-12-31T05:00:00.000Z', ends_at: null }), { now: NOW }));
  assert.ok(dec31.includes('DTEND;VALUE=DATE:20270101'));
});

test('buildIcs: event text cannot add properties or break lines', () => {
  const ics = buildIcs(
    event({ title: 'Evil\r\nATTENDEE:mailto:x@example.com', description: 'a;b,c\\d', registration_url: 'javascript:alert(1)' }),
    { now: NOW },
  );
  const lines = icsLines(ics);
  assert.ok(lines.includes('SUMMARY:Evil\\nATTENDEE:mailto:x@example.com'));
  assert.ok(!lines.some((l) => l.startsWith('ATTENDEE')));
  const description = lines.find((l) => l.startsWith('DESCRIPTION:'));
  assert.ok(description.includes('a\\;b\\,c\\\\d'));
  assert.ok(!description.includes('javascript'));
});

test('buildIcs: a cancelled event never gets a file', () => {
  assert.equal(buildIcs(event({ status: 'cancelled' }), { now: NOW }), null);
});

test('icsFileName', () => {
  assert.equal(icsFileName('Oak Island Flounder Classic'), 'oak-island-flounder-classic.ics');
  assert.equal(icsFileName('Café Meetup!'), 'cafe-meetup.ics');
  assert.equal(icsFileName('🎣🎣'), 'event.ics');
  assert.ok(icsFileName('x'.repeat(200)).length <= 64);
});

// ---------------------------------------------------------------------------
// The page itself
// ---------------------------------------------------------------------------

test('the page is noindex, has a CSP with no inline script or style, and the beacon', async () => {
  const html = await readFile(path.join(E, 'index.html'), 'utf8');
  assert.match(html, /<meta name="robots" content="noindex">/);
  assert.match(html, /http-equiv="Content-Security-Policy"/);
  assert.ok(!html.includes("'unsafe-inline'"));
  assert.ok(!/\sstyle="/.test(html), 'inline style attribute');
  assert.ok(!/\son[a-z]+="/.test(html), 'inline event handler');
  for (const m of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)) {
    assert.match(m[0], /\ssrc="/, 'inline script');
    assert.equal(m[1].trim(), '', 'inline script body');
  }
  assert.match(html, /static\.cloudflareinsights\.com\/beacon\.min\.js/);
  assert.match(html, /og:image" content="https:\/\/fishlogco\.com\/images\/og-image\.png"/);
  // Both function hosts are allowed to be fetched.
  assert.ok(html.includes(new URL(ENDPOINTS.prod).origin));
  assert.ok(html.includes(new URL(ENDPOINTS.dev).origin));
  // Images: this site and exactly the two project hosts, nothing wider.
  const csp = html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]*)"/)[1];
  const imgSrc = csp.split(';').map((d) => d.trim()).find((d) => d.startsWith('img-src '));
  assert.deepEqual(
    imgSrc.split(/\s+/).slice(1).sort(),
    ["'self'", new URL(ENDPOINTS.dev).origin, new URL(ENDPOINTS.prod).origin].sort(),
  );
});

test('the cover photo element: eager, async, empty alt, no referrer, sized, hidden until vetted', async () => {
  const html = await readFile(path.join(E, 'index.html'), 'utf8');
  const img = html.match(/<img\s+id="event-photo"[^>]*>/)[0];
  for (const attr of ['alt=""', 'loading="eager"', 'decoding="async"', 'referrerpolicy="no-referrer"', 'width="1600"', 'height="900"']) {
    assert.ok(img.includes(attr), attr);
  }
  assert.match(img, /\shidden\s*>/);
  assert.ok(!/\ssrc=/.test(img), 'no src until the script has vetted one');
  // Above the when/where facts, inside the card.
  const card = html.indexOf('<article id="event"');
  assert.ok(card < html.indexOf('id="event-photo"') && html.indexOf('id="event-photo"') < html.indexOf('class="event-facts"'));

  const css = await readFile(path.join(E, 'event.css'), 'utf8');
  const rule = css.match(/\.event-photo \{[^}]*\}/)[0];
  assert.match(rule, /aspect-ratio:/);
  assert.match(rule, /object-fit: cover/);
  assert.match(rule, /border-radius:/);

  const js = await readFile(path.join(E, 'app.js'), 'utf8');
  assert.match(js, /addEventListener\('error', \(\) => img\.remove\(\)/);
  assert.match(js, /renderPhoto\(event\.imageUrl\)/);
});

test('the page has the not-found copy and the registration link is noopener', async () => {
  const html = await readFile(path.join(E, 'index.html'), 'utf8');
  assert.ok(html.includes("This event isn't available. It may have been removed or not approved yet."));
  const register = html.match(/<a id="event-register"[^>]*>/)[0];
  assert.match(register, /rel="noopener noreferrer"/);
});

test('the stylesheet stamp matches style.css (the pre-commit hook skips subfolders)', async () => {
  const html = await readFile(path.join(E, 'index.html'), 'utf8');
  const stamp = createHash('sha256').update(await readFile(path.join(ROOT, 'style.css'))).digest('hex').slice(0, 8);
  assert.ok(html.includes(`href="/style.css?v=${stamp}"`), `set the stylesheet link in e/index.html to /style.css?v=${stamp}`);
});

test('app.js never writes HTML', async () => {
  const js = await readFile(path.join(E, 'app.js'), 'utf8');
  for (const sink of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write']) {
    assert.ok(!js.includes(sink), sink);
  }
});

test('no file under /e/ has an em-dash or an API key', async () => {
  const names = await readdir(E);
  const texts = await Promise.all(names.map((f) => readFile(path.join(E, f), 'utf8')));
  texts.push(await readFile(fileURLToPath(import.meta.url), 'utf8'));
  for (const [i, text] of texts.entries()) {
    assert.ok(!text.includes(EM_DASH), `em-dash in ${names[i] ?? 'tests'}`);
    if (i < names.length) {
      assert.ok(!/apikey|eyJhbGci|sb_publishable_|sb_secret_/i.test(text), `key-like text in ${names[i]}`);
    }
  }
});

test('the page is not in the sitemap', async () => {
  const sitemap = await readFile(path.join(ROOT, 'sitemap.xml'), 'utf8');
  assert.ok(!sitemap.includes('/e/'));
});
