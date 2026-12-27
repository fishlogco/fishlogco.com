// Sign-in page: the pure parts.
//
// A plain ES module with no DOM, no storage and no network. The page (app.js)
// and the Node tests (_tests/signin.test.mjs) import this same file.
//
// The sign-in email links here with the emailed code in the fragment, which a
// browser never sends to the web host:
//
//   https://fishlogco.com/signin/#code=12345678&app=fishlog%3A%2F%2Fauth%2Fcallback
//
// `app` is the address of the app that asked for the email, as Supabase's
// {{ .RedirectTo }} writes it. Only its scheme is used, and only a known one.

export const DEFAULT_SCHEME = 'fishlog';
export const APP_SCHEMES = Object.freeze(['fishlog', 'fishlogstaging', 'fishlogdev']);

/** Six to ten digits: the lengths Supabase allows. */
export function isCode(value) {
  return typeof value === 'string' && /^[0-9]{6,10}$/.test(value);
}

/** The app to open. Anything but a known scheme is the store app. */
export function schemeFor(app) {
  const scheme = typeof app === 'string' ? app.split('://')[0] : '';
  return APP_SCHEMES.includes(scheme) ? scheme : DEFAULT_SCHEME;
}

/** What the page was asked for. `code` is null when it is missing or is not a code. */
export function readParams(hash) {
  const params = new URLSearchParams(typeof hash === 'string' ? hash.replace(/^#/, '') : '');
  const code = params.get('code');
  return { code: isCode(code) ? code : null, scheme: schemeFor(params.get('app')) };
}

/** The app's deep link. */
export function appLinkFor(code, scheme) {
  return `${schemeFor(`${scheme}://`)}://signin?code=${encodeURIComponent(code)}`;
}

/** "1234 5678": an even code in two halves, any other as it is. */
export function formatCode(code) {
  const half = code.length / 2;
  return Number.isInteger(half) ? `${code.slice(0, half)} ${code.slice(half)}` : code;
}

/** A code read aloud by a screen reader, digit by digit. */
export function spellCode(code) {
  return code.split('').join(' ');
}
