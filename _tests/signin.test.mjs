// Tests for the sign-in page (/signin/). Run from the repo root with:
//
//   node --test _tests/signin.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { appLinkFor, formatCode, readParams, schemeFor, spellCode } from '../signin/signin.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFile(path.join(ROOT, file), 'utf8');

test('reads the code and the app from the fragment, encoded or not', () => {
  assert.deepEqual(readParams('#code=12345678&app=fishlog%3A%2F%2Fauth%2Fcallback'), { code: '12345678', scheme: 'fishlog' });
  assert.deepEqual(readParams('#code=123456&app=fishlogstaging://auth/callback'), { code: '123456', scheme: 'fishlogstaging' });
  assert.deepEqual(readParams('#code=123456'), { code: '123456', scheme: 'fishlog' });
});

test('anything that is not a code reads as null', () => {
  for (const hash of ['', '#', '#code=', '#code=12345', '#code=12345678901', '#code=1234567a', '#code=123456%3Cb%3E', '#token=123456', null, undefined]) {
    assert.equal(readParams(hash).code, null, String(hash));
  }
});

test('only a known app is ever opened', () => {
  for (const app of ['javascript:alert(1)', 'https://example.com', 'evil://auth/callback', 'FISHLOG://', '', null]) {
    assert.equal(schemeFor(app), 'fishlog', String(app));
  }
  assert.equal(appLinkFor('123456', 'javascript'), 'fishlog://signin?code=123456');
  assert.equal(appLinkFor('12345678', 'fishlogdev'), 'fishlogdev://signin?code=12345678');
});

test('a code is shown in two halves and read digit by digit', () => {
  assert.equal(formatCode('12345678'), '1234 5678');
  assert.equal(formatCode('1234567'), '1234567');
  assert.equal(spellCode('123456'), '1 2 3 4 5 6');
});

test('the page sends the code nowhere: no request, no analytics, no referrer', async () => {
  const html = await read('signin/index.html');
  assert.match(html, /<meta name="robots" content="noindex">/);
  assert.match(html, /<meta name="referrer" content="no-referrer">/);
  assert.match(html, /connect-src 'none'/);
  assert.ok(!/cloudflareinsights|unsafe-inline/.test(html));
  assert.ok(!/\sstyle="|\son[a-z]+="/.test(html));
  for (const file of ['signin/app.js', 'signin/signin.js']) {
    const js = await read(file);
    for (const call of ['fetch(', 'XMLHttpRequest', 'sendBeacon', 'WebSocket', 'localStorage', 'sessionStorage', 'document.cookie', 'innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write']) {
      assert.ok(!js.includes(call), `${call} in ${file}`);
    }
    for (const auto of ['location.href =', 'location.assign', 'location.replace', 'window.open', '.click()']) {
      assert.ok(!js.includes(auto), `${auto} in ${file}`);
    }
  }
});

test('the page is not in the sitemap, and its stylesheet stamp is current', async () => {
  assert.ok(!(await read('sitemap.xml')).includes('/signin/'));
  const stamp = createHash('sha256').update(await readFile(path.join(ROOT, 'style.css'))).digest('hex').slice(0, 8);
  assert.ok((await read('signin/index.html')).includes(`href="/style.css?v=${stamp}"`));
});
