// Event share page: the pure parts.
//
// A plain ES module with no DOM and no storage. The page (app.js) and the Node
// tests (_tests/event.test.mjs) import this same file, so what the tests prove
// is what runs in a visitor's browser. The one function that talks to the
// network, loadEvent, takes its fetch as an argument.
//
// Event times are North Carolina wall-clock times. A tournament that starts at
// 7:00 AM starts at 7:00 AM Eastern, whatever zone the visitor's phone is in,
// so every date here goes through Intl with timeZone America/New_York and
// nothing reads the device's zone.

export const NC_TIME_ZONE = 'America/New_York';

export const ENDPOINTS = Object.freeze({
  prod: 'https://ylfsdxgnklubvlhsiapi.supabase.co/functions/v1/event-public',
  dev: 'https://qygvvgbateuorpxntdbq.supabase.co/functions/v1/event-public',
});

export const APP_SCHEMES = Object.freeze({
  prod: 'fishlog',
  dev: 'fishlogdev',
});

export const PAGE_BASE = 'https://fishlogco.com/e/';

export const TYPE_LABELS = Object.freeze({
  tournament: 'Tournament',
  meetup: 'Meet up',
  other: 'Event',
});

/** How long a timed event without an end lasts in a calendar. */
export const DEFAULT_DURATION_MS = 2 * 60 * 60 * 1000;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---------------------------------------------------------------------------
// The address bar
// ---------------------------------------------------------------------------

export function isEventId(value) {
  return typeof value === 'string' && UUID_RE.test(value);
}

/**
 * What the page was asked for. `id` is null when it is missing or is not a
 * uuid: the page shows "not available" without making a request. `env` is
 * 'dev' only for an explicit env=dev; anything else is production.
 */
export function readParams(search) {
  const params = new URLSearchParams(typeof search === 'string' ? search : '');
  const raw = params.get('id');
  const id = isEventId(raw) ? raw.toLowerCase() : null;
  const env = params.get('env') === 'dev' ? 'dev' : 'prod';
  return { id, env };
}

export function endpointFor(env) {
  return env === 'dev' ? ENDPOINTS.dev : ENDPOINTS.prod;
}

export function eventRequestUrl(id, env) {
  return `${endpointFor(env)}?id=${encodeURIComponent(id)}`;
}

/** The app's deep link: fishlog://event/<id>, or fishlogdev:// for env=dev. */
export function appLinkFor(id, env) {
  const scheme = env === 'dev' ? APP_SCHEMES.dev : APP_SCHEMES.prod;
  return `${scheme}://event/${encodeURIComponent(id)}`;
}

/** This page's own address for an event, as the app shares it. */
export function pageUrlFor(id, env) {
  const base = `${PAGE_BASE}?id=${encodeURIComponent(id)}`;
  return env === 'dev' ? `${base}&env=dev` : base;
}

// ---------------------------------------------------------------------------
// The function's answer
// ---------------------------------------------------------------------------

const optText = (v) => (typeof v === 'string' && v.trim() !== '' ? v : null);

/**
 * The event from the function's JSON, or null when the body is not the shape
 * the page can show. Never trusts a field's type.
 */
export function parseEvent(body) {
  const e = body && typeof body === 'object' ? body.event : null;
  if (!e || typeof e !== 'object') return null;
  if (!isEventId(e.id)) return null;
  if (typeof e.title !== 'string' || e.title.trim() === '') return null;
  if (typeof e.location_name !== 'string' || e.location_name.trim() === '') return null;
  if (typeof e.starts_at !== 'string' || Number.isNaN(Date.parse(e.starts_at))) return null;
  if (e.status !== 'approved' && e.status !== 'cancelled') return null;
  const endsAt = typeof e.ends_at === 'string' && !Number.isNaN(Date.parse(e.ends_at)) ? e.ends_at : null;
  const count = Number.isFinite(e.interested_count) ? Math.max(0, Math.floor(e.interested_count)) : 0;
  return {
    id: e.id.toLowerCase(),
    title: e.title,
    eventType: Object.prototype.hasOwnProperty.call(TYPE_LABELS, e.event_type) ? e.event_type : 'other',
    description: optText(e.description),
    startsAt: e.starts_at,
    endsAt,
    allDay: e.all_day === true,
    locationName: e.location_name,
    locationAddress: optText(e.location_address),
    hostName: optText(e.host_name),
    registrationUrl: optText(e.registration_url),
    status: e.status,
    reviewNote: e.status === 'cancelled' ? optText(e.review_note) : null,
    interestedCount: count,
    imageUrl: safeEventPhotoUrl(e.image_url),
  };
}

/**
 * Ask the function for one event. Never throws.
 *   { kind: 'loaded', event }   shown
 *   { kind: 'not_found' }       unknown, removed or not approved (404), or an id it refused (400)
 *   { kind: 'error' }           network failure, a 5xx, or an answer the page cannot read: retry
 */
export async function loadEvent(id, env, fetchImpl) {
  let res;
  try {
    res = await fetchImpl(eventRequestUrl(id, env), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
  } catch {
    return { kind: 'error' };
  }
  if (res.status === 404 || res.status === 400) return { kind: 'not_found' };
  if (!res.ok) return { kind: 'error' };
  let body;
  try {
    body = await res.json();
  } catch {
    return { kind: 'error' };
  }
  const event = parseEvent(body);
  return event ? { kind: 'loaded', event } : { kind: 'error' };
}

// ---------------------------------------------------------------------------
// Eastern dates
// ---------------------------------------------------------------------------

let dayFormatter = null;
let timeFormatter = null;
let partsFormatter = null;

// Newer ICU puts a narrow no-break space before AM/PM; show a plain one.
const plainSpaces = (s) => s.replace(/[  ]/g, ' ');

/** 'Sat, Dec 12, 2026' in Eastern time. */
export function formatDay(iso) {
  dayFormatter ??= new Intl.DateTimeFormat('en-US', {
    timeZone: NC_TIME_ZONE,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  return plainSpaces(dayFormatter.format(new Date(iso)));
}

/** '7:00 AM' in Eastern time. */
export function formatTime(iso) {
  timeFormatter ??= new Intl.DateTimeFormat('en-US', {
    timeZone: NC_TIME_ZONE,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  return plainSpaces(timeFormatter.format(new Date(iso)));
}

/** The Eastern calendar date of an instant: { year, month (1-12), day }. */
export function easternDate(iso) {
  partsFormatter ??= new Intl.DateTimeFormat('en-US', {
    timeZone: NC_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = partsFormatter.formatToParts(new Date(iso));
  const num = (type) => Number(parts.find((p) => p.type === type).value);
  return { year: num('year'), month: num('month'), day: num('day') };
}

const sameDate = (a, b) => a.year === b.year && a.month === b.month && a.day === b.day;

/**
 * When the event happens, in North Carolina time:
 *
 *   'Sat, Dec 12, 2026 · 7:00 AM to 2:00 PM ET'
 *   'Sat, Dec 12, 2026 · 7:00 AM ET'                       no end
 *   'Sat, Dec 12, 2026 · 7:00 AM to Sun, Dec 13, 2026 · 2:00 PM ET'
 *   'Sat, Dec 12, 2026 · All day'
 *   'Sat, Dec 12, 2026 to Mon, Dec 14, 2026 · All day'     several days
 *
 * The year is always written: a shared link can be opened long after.
 * For an all-day event `endsAt` names the last day (inclusive).
 */
export function formatWhen(event) {
  const start = event.startsAt;
  const end = event.endsAt && Date.parse(event.endsAt) > Date.parse(start) ? event.endsAt : null;

  if (event.allDay) {
    if (end && !sameDate(easternDate(start), easternDate(end))) {
      return `${formatDay(start)} to ${formatDay(end)} · All day`;
    }
    return `${formatDay(start)} · All day`;
  }

  const startLine = `${formatDay(start)} · ${formatTime(start)}`;
  if (!end) return `${startLine} ET`;
  if (sameDate(easternDate(start), easternDate(end))) return `${startLine} to ${formatTime(end)} ET`;
  return `${startLine} to ${formatDay(end)} · ${formatTime(end)} ET`;
}

/** '14 interested', or null when nobody is. */
export function formatInterested(count) {
  if (!Number.isFinite(count) || count <= 0) return null;
  return `${Math.floor(count)} interested`;
}

// ---------------------------------------------------------------------------
// Links out
// ---------------------------------------------------------------------------

/** The registration link only when it is a well-formed https URL; null otherwise. */
export function safeRegistrationUrl(value) {
  if (typeof value !== 'string' || !value.startsWith('https://')) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname !== '' ? url.href : null;
  } catch {
    return null;
  }
}

const PHOTO_HOST_RE = /^[a-z0-9]+\.supabase\.co$/;
const PHOTO_PATH_PREFIX = '/storage/v1/object/public/event-photos/';
const PHOTO_NAME_RE = /^[A-Za-z0-9_.-]+$/;

/**
 * The event's cover photo URL only when it is a public object in a Supabase
 * project's event-photos bucket: https, a <ref>.supabase.co host with no
 * port or credentials, that bucket's public path and a plain object name, no
 * query or fragment. Anything else is null and the page shows no photo, so a
 * stored URL can never make a visitor's browser load an image from elsewhere.
 * The page's img-src allows only the two project hosts on top of this.
 */
export function safeEventPhotoUrl(value) {
  if (typeof value !== 'string' || !value.startsWith('https://')) return null;
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  if (!PHOTO_HOST_RE.test(url.hostname)) return null;
  if (url.search || url.hash) return null;
  if (!url.pathname.startsWith(PHOTO_PATH_PREFIX)) return null;
  if (!PHOTO_NAME_RE.test(url.pathname.slice(PHOTO_PATH_PREFIX.length))) return null;
  return url.href;
}

/**
 * A Google Maps search for the place (it opens in the browser or the Maps app
 * on any phone). The address when there is one, otherwise the place name,
 * with ', NC' added when no state is written, as the app does.
 */
export function mapsUrl(event) {
  const place = event.locationAddress ?? event.locationName;
  const query = /,\s*[A-Z]{2}\b/.test(place) ? place : `${place}, NC`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

// ---------------------------------------------------------------------------
// Calendar file (RFC 5545)
// ---------------------------------------------------------------------------

/** Escape a TEXT value: backslash, semicolon, comma and line breaks. */
export function icsEscape(value) {
  return String(value)
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

const utf8Length = (s) => new TextEncoder().encode(s).length;

/**
 * Fold a content line so no physical line is longer than 75 octets, breaking
 * only between characters (never inside a UTF-8 sequence or a surrogate pair).
 */
export function foldLine(line) {
  const out = [];
  let current = '';
  let currentBytes = 0;
  for (const ch of line) {
    const bytes = utf8Length(ch);
    // Continuation lines start with a space, which counts toward the 75.
    const limit = out.length === 0 ? 75 : 74;
    if (currentBytes + bytes > limit) {
      out.push(current);
      current = '';
      currentBytes = 0;
    }
    current += ch;
    currentBytes += bytes;
  }
  out.push(current);
  return out.join('\r\n ');
}

const pad = (n, width = 2) => String(n).padStart(width, '0');

/** '20261212T120000Z'. */
export function icsUtc(ms) {
  const d = new Date(ms);
  return (
    `${pad(d.getUTCFullYear(), 4)}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`
  );
}

/** '20261212' for an Eastern date, moved by `addDays`. */
export function icsDate({ year, month, day }, addDays = 0) {
  const d = new Date(Date.UTC(year, month - 1, day + addDays));
  return `${pad(d.getUTCFullYear(), 4)}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;
}

/**
 * The .ics text for an event, CRLF line endings, or null for a cancelled event
 * (the page offers no calendar button for one, so there is never a
 * STATUS:CANCELLED file to make).
 *
 * Timed events are written in UTC. All-day events are VALUE=DATE in Eastern
 * dates, with DTEND the day after the last day, as RFC 5545 requires. A timed
 * event with no end, or an end not after its start, lasts DEFAULT_DURATION_MS.
 */
export function buildIcs(event, { now = Date.now(), pageUrl } = {}) {
  if (event.status === 'cancelled') return null;

  const startMs = Date.parse(event.startsAt);
  const endMs = event.endsAt ? Date.parse(event.endsAt) : NaN;
  const hasEnd = Number.isFinite(endMs) && endMs > startMs;

  const dates = [];
  if (event.allDay) {
    const first = easternDate(event.startsAt);
    const last = hasEnd ? easternDate(event.endsAt) : first;
    dates.push(`DTSTART;VALUE=DATE:${icsDate(first)}`, `DTEND;VALUE=DATE:${icsDate(last, 1)}`);
  } else {
    dates.push(
      `DTSTART:${icsUtc(startMs)}`,
      `DTEND:${icsUtc(hasEnd ? endMs : startMs + DEFAULT_DURATION_MS)}`,
    );
  }

  const location = event.locationAddress
    ? `${event.locationName}, ${event.locationAddress}`
    : event.locationName;

  const notes = [];
  if (event.description) notes.push(event.description);
  if (event.hostName) notes.push(`Hosted by ${event.hostName}`);
  const registration = safeRegistrationUrl(event.registrationUrl);
  if (registration) notes.push(`Register: ${registration}`);
  if (pageUrl) notes.push(pageUrl);

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Fish Log Co.//Events//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${event.id}@fishlogco.com`,
    `DTSTAMP:${icsUtc(now)}`,
    ...dates,
    `SUMMARY:${icsEscape(event.title)}`,
    `LOCATION:${icsEscape(location)}`,
  ];
  if (notes.length > 0) lines.push(`DESCRIPTION:${icsEscape(notes.join('\n\n'))}`);
  if (pageUrl) lines.push(`URL:${pageUrl}`);
  lines.push('END:VEVENT', 'END:VCALENDAR');

  return lines.map(foldLine).join('\r\n') + '\r\n';
}

/** 'oak-island-flounder-classic.ics'; 'event.ics' when the title has no letters or digits. */
export function icsFileName(title) {
  const slug = String(title)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
  return `${slug || 'event'}.ics`;
}
