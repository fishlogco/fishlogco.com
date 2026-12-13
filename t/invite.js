// Tournament invite page: the pure parts.
//
// A plain ES module with no DOM, no storage and no network. The page (app.js)
// and the Node tests (_tests/invite.test.mjs) import this same file, so what
// the tests prove is what runs in a visitor's browser.
//
// The page is handed a join code in its address and nothing else. It makes no
// request and shows nothing about the tournament: what a code leads to is
// only ever shown by the app, to a signed-in angler. All this page does is
// hand the code to the app, and show it for whoever has to type it.

/** No 0, O, 1, I or L: a code is read aloud and typed on a phone. The app's alphabet. */
export const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const CODE_LENGTH = 7;

export const APP_SCHEMES = Object.freeze({
  prod: 'fishlog',
  dev: 'fishlogdev',
});

export const PAGE_BASE = 'https://fishlogco.com/t/';

/** What was written, as the characters of a code: upper case, nothing else, seven at most. */
export function cleanCode(value) {
  if (typeof value !== 'string') return '';
  return value
    .toUpperCase()
    .split('')
    .filter((c) => /[A-Z0-9]/.test(c))
    .join('')
    .slice(0, CODE_LENGTH);
}

/** The last character a code must end in, as the server computes it. Null for a body it would not make. */
export function checkChar(body) {
  let sum = 0;
  for (let i = 0; i < body.length; i += 1) {
    const index = CODE_ALPHABET.indexOf(body[i]);
    if (index < 0) return null;
    sum += (i + 3) * index;
  }
  return CODE_ALPHABET[sum % CODE_ALPHABET.length];
}

/**
 * True when the text could be a code: seven characters from the alphabet,
 * ending in the right check character. A link somebody mangled, or made up,
 * fails here and is never handed to the app.
 */
export function isWellFormedCode(value) {
  const code = cleanCode(value);
  if (code.length !== CODE_LENGTH) return false;
  // The whole text must be the code (bar a dash or spaces), not merely contain one.
  if (typeof value !== 'string' || !/^[A-Za-z0-9\s-]+$/.test(value)) return false;
  return checkChar(code.slice(0, CODE_LENGTH - 1)) === code[CODE_LENGTH - 1];
}

/** "K7M-2QX7": how a code is shown. */
export function formatCode(code) {
  const clean = cleanCode(code);
  return clean.length > 3 ? `${clean.slice(0, 3)}-${clean.slice(3)}` : clean;
}

/** A code read aloud by a screen reader, letter by letter. */
export function spellCode(code) {
  return cleanCode(code).split('').join(' ');
}

/**
 * What the page was asked for. `code` is null when it is missing or is not a
 * well-formed code: the page says the link is not complete and offers no
 * button. `env` is 'dev' only for an explicit env=dev; anything else is
 * production.
 */
export function readParams(search) {
  const params = new URLSearchParams(typeof search === 'string' ? search : '');
  const raw = params.get('code');
  const code = isWellFormedCode(raw) ? cleanCode(raw) : null;
  const env = params.get('env') === 'dev' ? 'dev' : 'prod';
  return { code, env };
}

/** The app's deep link: fishlog://t?code=<CODE>, or fishlogdev:// for env=dev. */
export function appLinkFor(code, env) {
  const scheme = env === 'dev' ? APP_SCHEMES.dev : APP_SCHEMES.prod;
  return `${scheme}://t?code=${encodeURIComponent(cleanCode(code))}`;
}

/** This page's own address for a code, as the app shares it. */
export function pageUrlFor(code, env) {
  const base = `${PAGE_BASE}?code=${encodeURIComponent(cleanCode(code))}`;
  return env === 'dev' ? `${base}&env=dev` : base;
}
