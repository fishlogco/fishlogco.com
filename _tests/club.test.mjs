// Tests for the club join page (/c/). Run from the repo root with:
//
//   node --test _tests/club.test.mjs
//
// Only the pure module (c/club.js) is imported; the DOM wiring in c/app.js and
// the page itself are checked by reading their source.
//
// The code check here has to agree with the app's (src/utils/clubCode.ts) and
// the server's (public.club_code_check_char). The vectors were made by the
// server's own functions, so a change on any side that breaks the agreement
// fails this file.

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
} from '../c/club.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const C = path.join(ROOT, 'c');
const EM_DASH = String.fromCharCode(0x2014);

// Made by the server: generate_club_join_code() and club_code_check_char() on
// the development database.
const FROM_THE_SERVER = ['RMUPHDF', '4ZJ4MYC', 'E7SC9MV', '833YURE'];

test('the check character agrees with the server', () => {
  assert.equal(checkChar('222222'), '2');
  assert.equal(checkChar('ZZZZZZ'), 'C');
  assert.equal(checkChar('K7MQ3X'), 'X');
  for (const code of FROM_THE_SERVER) assert.equal(checkChar(code.slice(0, 6)), code[6], code);
  assert.equal(checkChar('K7M0QX'), null);
  assert.equal(checkChar('k7mq3x'), null);
});

test('every code the server makes is taken, however it is written', () => {
  for (const code of FROM_THE_SERVER) {
    assert.ok(isWellFormedCode(code), code);
    assert.ok(isWellFormedCode(code.toLowerCase()));
    assert.ok(isWellFormedCode(`${code.slice(0, 3)}-${code.slice(3)}`));
  }
});

test('anything that is not a code is refused', () => {
  for (const bad of ['RMUPHDG', 'RMUPHD', 'RMUPHD0', '', null, undefined, 42, {}, 'RMUPHDF<script>', 'RMUPHDF&x=1']) {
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
  assert.equal(cleanCode('rmu-phdf'), 'RMUPHDF');
  assert.equal(formatCode('RMUPHDF'), 'RMU-PHDF');
  assert.equal(spellCode('RMUPHDF'), 'R M U P H D F');
});

test('readParams takes the code from the fragment and env from the query', () => {
  assert.deepEqual(readParams('', '#rmu-phdf'), { code: 'RMUPHDF', env: 'prod' });
  assert.deepEqual(readParams('?env=dev', '#RMUPHDF'), { code: 'RMUPHDF', env: 'dev' });
  assert.deepEqual(readParams('', '#RMU%2DPHDF'), { code: 'RMUPHDF', env: 'prod' });
});

test('a missing or mangled code reads as null, so no button is offered', () => {
  for (const hash of ['', '#', '#RMUPHDG', '#hello', '#RMUPHDF%3Cscript%3E', '#%E0%A4%A', null, undefined]) {
    assert.equal(readParams('', hash).code, null, String(hash));
  }
  // A code in the query is not where the app puts it.
  assert.equal(readParams('?code=RMUPHDF', '').code, null);
});

test('only env=dev selects the development app', () => {
  for (const env of ['prod', 'DEV', 'staging', '']) {
    assert.equal(readParams(`?env=${env}`, '#RMUPHDF').env, 'prod');
  }
});

test('the app link and the page link carry the code and follow env', () => {
  assert.equal(appLinkFor('RMUPHDF', 'prod'), 'fishlog://club/RMUPHDF');
  assert.equal(appLinkFor('RMUPHDF', 'dev'), 'fishlogdev://club/RMUPHDF');
  assert.equal(pageUrlFor('RMUPHDF', 'prod'), 'https://fishlogco.com/c/#RMUPHDF');
  assert.equal(pageUrlFor('RMUPHDF', 'dev'), 'https://fishlogco.com/c/?env=dev#RMUPHDF');
  assert.equal(appLinkFor('rmu-phdf&x=<b>', 'prod'), 'fishlog://club/RMUPHDF');
});

test('the page is noindex, makes no request, and has a CSP with no inline script or style', async () => {
  const html = await readFile(path.join(C, 'index.html'), 'utf8');
  assert.match(html, /<meta name="robots" content="noindex">/);
  assert.ok(!html.includes("'unsafe-inline'"));
  assert.ok(!/\sstyle="/.test(html), 'inline style attribute');
  assert.ok(!/\son[a-z]+="/.test(html), 'inline event handler');
  for (const m of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)) {
    assert.match(m[0], /\ssrc="/, 'inline script');
    assert.equal(m[1].trim(), '', 'inline script body');
  }
  const csp = html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]*)"/)[1];
  const directive = (name) => csp.split(';').map((d) => d.trim()).find((d) => d.startsWith(`${name} `));
  assert.equal(directive('connect-src'), 'connect-src https://cloudflareinsights.com');
  assert.equal(directive('img-src'), "img-src 'self'");
  assert.ok(!/supabase/i.test(html), 'the page talks to no database');

  for (const file of ['app.js', 'club.js']) {
    const js = await readFile(path.join(C, file), 'utf8');
    for (const call of ['fetch(', 'XMLHttpRequest', 'sendBeacon', 'WebSocket', 'localStorage', 'sessionStorage', 'document.cookie']) {
      assert.ok(!js.includes(call), `${call} in ${file}`);
    }
  }
});

test('the link preview says nothing about which club it is', async () => {
  const html = await readFile(path.join(C, 'index.html'), 'utf8');
  assert.match(html, /og:title" content="You're invited to join your club on Fish Log"/);
  assert.match(html, /og:image" content="https:\/\/fishlogco\.com\/images\/og-image\.png"/);
});

test('the page offers the app first and the code as the fallback, and never opens the app by itself', async () => {
  const html = await readFile(path.join(C, 'index.html'), 'utf8');
  const open = html.indexOf('id="open-app"');
  const code = html.indexOf('id="invite-code"');
  assert.ok(open > 0 && code > open, 'the button comes before the code');
  assert.ok(html.includes("If the button doesn't open the app"));
  assert.ok(html.includes('Join a club'));
  assert.ok(html.includes('Paste code'));
  assert.ok(html.includes("This club link isn't complete"));
  assert.match(html, /<article id="invite"[^>]*\shidden>/);
  assert.match(html, /<div id="state-incomplete"[^>]*\shidden>/);
  assert.match(html, /<a id="open-app"[^>]*href="#"/);
  assert.ok(!/ournament|Events/.test(html), 'tournament wording left over');

  const js = await readFile(path.join(C, 'app.js'), 'utf8');
  assert.ok(js.includes('window.location.hash'), 'reads the code from the fragment');
  for (const auto of ['location.href =', 'location.assign', 'location.replace', 'window.open', '.click()']) {
    assert.ok(!js.includes(auto), auto);
  }
});

test('the stylesheet stamp matches style.css (the pre-commit hook skips subfolders)', async () => {
  const html = await readFile(path.join(C, 'index.html'), 'utf8');
  const stamp = createHash('sha256').update(await readFile(path.join(ROOT, 'style.css'))).digest('hex').slice(0, 8);
  assert.ok(html.includes(`href="/style.css?v=${stamp}"`), `set the stylesheet link in c/index.html to /style.css?v=${stamp}`);
});

test('app.js never writes HTML', async () => {
  const js = await readFile(path.join(C, 'app.js'), 'utf8');
  for (const sink of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write']) {
    assert.ok(!js.includes(sink), sink);
  }
});

test('no file under /c/ has an em-dash or an API key', async () => {
  const names = await readdir(C);
  const texts = await Promise.all(names.map((f) => readFile(path.join(C, f), 'utf8')));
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
  assert.ok(!sitemap.includes('/c/'));
});
