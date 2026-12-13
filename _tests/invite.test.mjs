// Tests for the tournament invite page (/t/). Run from the repo root with:
//
//   node --test _tests/invite.test.mjs
//
// Only the pure module (t/invite.js) is imported; the DOM wiring in t/app.js
// and the page itself are checked by reading their source.
//
// The code check here has to agree with the app's and the server's. The
// vectors were made by the server's own function, so a change on any side
// that breaks the agreement fails this file.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import {
  CODE_ALPHABET,
  cleanCode,
  checkChar,
  isWellFormedCode,
  formatCode,
  spellCode,
  readParams,
  appLinkFor,
  pageUrlFor,
} from '../t/invite.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = path.join(ROOT, 't');
const EM_DASH = String.fromCharCode(0x2014);

// Made by the server: generate_tournament_join_code() and
// tournament_code_check_char() on the development database.
const FROM_THE_SERVER = ['9QM3KMZ', 'EJCFZH2', 'G6NV2P6', 'FAFM75T'];

test('the check character agrees with the server', () => {
  assert.equal(checkChar('222222'), '2');
  assert.equal(checkChar('ZZZZZZ'), 'Y');
  assert.equal(checkChar('K7M2QX'), '7');
  for (const code of FROM_THE_SERVER) assert.equal(checkChar(code.slice(0, 6)), code[6], code);
  // A zero, or lower case, is not in the alphabet.
  assert.equal(checkChar('K7M0QX'), null);
  assert.equal(checkChar('k7m2qx'), null);
});

test('every code the server makes is taken, however it is written', () => {
  for (const code of FROM_THE_SERVER) {
    assert.ok(isWellFormedCode(code), code);
    assert.ok(isWellFormedCode(code.toLowerCase()));
    assert.ok(isWellFormedCode(`${code.slice(0, 3)}-${code.slice(3)}`));
    assert.ok(isWellFormedCode(` ${code.slice(0, 3)} ${code.slice(3)} `));
  }
});

test('anything that is not a code is refused', () => {
  for (const bad of ['9QM3KMY', '9QM3KZM', '9QM3KM', '9QM3KM0', '', null, undefined, 42, {}, '9QM3KMZ<script>', '9QM3KMZ&x=1']) {
    assert.equal(isWellFormedCode(bad), false, String(bad));
  }
});

test('any one wrong character in a real code is caught', () => {
  const code = FROM_THE_SERVER[0];
  for (let at = 0; at < code.length; at += 1) {
    for (const other of CODE_ALPHABET) {
      if (other === code[at]) continue;
      assert.equal(isWellFormedCode(code.slice(0, at) + other + code.slice(at + 1)), false);
    }
  }
});

test('a code is shown with a dash and read aloud letter by letter', () => {
  assert.equal(cleanCode('k7m-2qx7'), 'K7M2QX7');
  assert.equal(formatCode('K7M2QX7'), 'K7M-2QX7');
  assert.equal(spellCode('K7M2QX7'), 'K 7 M 2 Q X 7');
  assert.equal(cleanCode(null), '');
});

test('readParams takes a well-formed code, bare and upper case, and defaults to production', () => {
  assert.deepEqual(readParams('?code=9qm-3kmz'), { code: '9QM3KMZ', env: 'prod' });
  assert.deepEqual(readParams('?code=9QM3KMZ&env=dev'), { code: '9QM3KMZ', env: 'dev' });
});

test('a missing or mangled code reads as null, so no button is offered', () => {
  for (const search of ['', '?', '?code=', '?code=9QM3KMY', '?code=hello', '?id=9QM3KMZ', '?code=9QM3KMZ%3Cscript%3E', null, undefined]) {
    assert.equal(readParams(search).code, null, String(search));
  }
});

test('only env=dev selects the development app', () => {
  for (const env of ['prod', 'DEV', 'staging', '']) {
    assert.equal(readParams(`?code=9QM3KMZ&env=${env}`).env, 'prod');
  }
});

test('the app link and the page link carry the code and follow env', () => {
  assert.equal(appLinkFor('9QM3KMZ', 'prod'), 'fishlog://t?code=9QM3KMZ');
  assert.equal(appLinkFor('9QM3KMZ', 'dev'), 'fishlogdev://t?code=9QM3KMZ');
  assert.equal(pageUrlFor('9QM3KMZ', 'prod'), 'https://fishlogco.com/t/?code=9QM3KMZ');
  assert.equal(pageUrlFor('9QM3KMZ', 'dev'), 'https://fishlogco.com/t/?code=9QM3KMZ&env=dev');
  // Whatever is handed in, only the characters of a code come out.
  assert.equal(appLinkFor('9qm-3kmz&x=<b>', 'prod'), 'fishlog://t?code=9QM3KMZ');
});

test('the page is noindex, makes no request, and has a CSP with no inline script or style', async () => {
  const html = await readFile(path.join(T, 'index.html'), 'utf8');
  assert.match(html, /<meta name="robots" content="noindex">/);
  assert.ok(!html.includes("'unsafe-inline'"));
  assert.ok(!/\sstyle="/.test(html), 'inline style attribute');
  assert.ok(!/\son[a-z]+="/.test(html), 'inline event handler');
  for (const m of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)) {
    assert.match(m[0], /\ssrc="/, 'inline script');
    assert.equal(m[1].trim(), '', 'inline script body');
  }
  assert.match(html, /static\.cloudflareinsights\.com\/beacon\.min\.js/);

  const csp = html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]*)"/)[1];
  const directive = (name) => csp.split(';').map((d) => d.trim()).find((d) => d.startsWith(`${name} `));
  // Nothing to fetch but the analytics beacon, and no image from anywhere else.
  assert.equal(directive('connect-src'), 'connect-src https://cloudflareinsights.com');
  assert.equal(directive('img-src'), "img-src 'self'");
  assert.ok(!/supabase/i.test(html), 'the page talks to no database');

  for (const file of ['app.js', 'invite.js']) {
    const js = await readFile(path.join(T, file), 'utf8');
    for (const call of ['fetch(', 'XMLHttpRequest', 'sendBeacon', 'WebSocket', 'localStorage', 'sessionStorage', 'document.cookie']) {
      assert.ok(!js.includes(call), `${call} in ${file}`);
    }
  }
});

test('the link preview says nothing about which tournament it is', async () => {
  const html = await readFile(path.join(T, 'index.html'), 'utf8');
  assert.match(html, /og:title" content="You're invited to a tournament on Fish Log"/);
  assert.match(html, /og:image" content="https:\/\/fishlogco\.com\/images\/og-image\.png"/);
});

test('the page offers the app first and the code as the fallback, and never opens the app by itself', async () => {
  const html = await readFile(path.join(T, 'index.html'), 'utf8');
  const open = html.indexOf('id="open-app"');
  const code = html.indexOf('id="invite-code"');
  assert.ok(open > 0 && code > open, 'the button comes before the code');
  assert.ok(html.includes("If the button doesn't open the app"));
  assert.ok(html.includes('Have a code?'));
  assert.ok(html.includes("This invite link isn't complete"));
  // Both the invite and the incomplete state start hidden: the script shows one.
  assert.match(html, /<article id="invite"[^>]*\shidden>/);
  assert.match(html, /<div id="state-incomplete"[^>]*\shidden>/);
  // The button has no destination until the script has checked the code.
  assert.match(html, /<a id="open-app"[^>]*href="#"/);

  // Opening the app is the visitor's tap. A page that redirects by itself
  // shows an error on a phone without the app.
  const js = await readFile(path.join(T, 'app.js'), 'utf8');
  for (const auto of ['location.href =', 'location.assign', 'location.replace', 'window.open', '.click()']) {
    assert.ok(!js.includes(auto), auto);
  }
});

test('the page says nothing about money', async () => {
  const html = await readFile(path.join(T, 'index.html'), 'utf8');
  const body = html.slice(html.indexOf('<body>')).replace(/<[^>]*>/g, ' ');
  assert.ok(!/\bfee\b|\$\d|venmo|\bcash\b|buy.?in|\bpay\b|wager|\bbet\b|prize/i.test(body));
});

test('the stylesheet stamp matches style.css (the pre-commit hook skips subfolders)', async () => {
  const html = await readFile(path.join(T, 'index.html'), 'utf8');
  const stamp = createHash('sha256').update(await readFile(path.join(ROOT, 'style.css'))).digest('hex').slice(0, 8);
  assert.ok(html.includes(`href="/style.css?v=${stamp}"`), `set the stylesheet link in t/index.html to /style.css?v=${stamp}`);
});

test('app.js never writes HTML', async () => {
  const js = await readFile(path.join(T, 'app.js'), 'utf8');
  for (const sink of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write']) {
    assert.ok(!js.includes(sink), sink);
  }
});

test('no file under /t/ has an em-dash or an API key', async () => {
  const names = await readdir(T);
  const texts = await Promise.all(names.map((f) => readFile(path.join(T, f), 'utf8')));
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
  assert.ok(!sitemap.includes('/t/'));
});
