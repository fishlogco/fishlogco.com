// Tests for the chef intake page (/chef/). Run from the repo root with:
//
//   node --test _tests/chef.test.mjs
//
// Only the pure module (chef/chef.js) is imported; the DOM wiring in
// chef/app.js and the page itself are checked by reading their source.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import {
  ENDPOINTS,
  QA_QUESTIONS,
  buildPayload,
  callFunction,
  cleanInstagram,
  cleanUrl,
  describeFailure,
  fitWithin,
  hasRecipe,
  outputTypeFor,
  photoPathsIn,
  readParams,
  validateForm,
} from '../chef/chef.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EM_DASH = String.fromCharCode(0x2014);
const TOKEN = 'A'.repeat(43);

const valid = () => ({
  contactName: 'Pat',
  contactEmail: 'pat@example.com',
  consent: true,
  restaurant: { name: 'Manna', tagline: '', about: '', town: 'Wilmington', address: '', website: 'example.com', reservations: '', instagram: '@manna', dockAndDine: false, dockNote: '', logo: null, cover: null },
  accolades: [{ kind: 'michelin_recommended', label: 'Michelin Guide Recommended', year: '2026', source: '' }],
  chefs: [{ name: 'Chef A', title: '', bio: '', instagram: '', headshot: null, answers: ['Sea bass', ''] }],
  suppliers: [{ kind: 'farm', name: 'Red Beard Farms', products: 'Produce', town: '', buyDirect: '' }],
});

test('the link is read from the address, and only a real token counts', () => {
  assert.deepEqual(readParams(`?t=${TOKEN}`), { token: TOKEN, env: 'prod' });
  assert.deepEqual(readParams(`?t=${TOKEN}&env=dev`), { token: TOKEN, env: 'dev' });
  assert.equal(readParams('?t=short').token, null);
  assert.equal(readParams('').token, null);
  assert.equal(readParams(`?t=${TOKEN}&env=other`).env, 'prod');
});

test('links are made https and junk is refused', () => {
  assert.equal(cleanUrl('example.com/menu'), 'https://example.com/menu');
  assert.equal(cleanUrl('http://example.com'), 'https://example.com');
  assert.equal(cleanUrl('  '), '');
  for (const bad of ['not a url', 'javascript:alert(1)', 'ftp://example.com', 'localhost', 'a b.com']) {
    assert.equal(cleanUrl(bad), null, bad);
  }
});

test('an Instagram handle or link becomes a handle', () => {
  assert.equal(cleanInstagram('@manna'), 'manna');
  assert.equal(cleanInstagram('https://www.instagram.com/manna/?hl=en'), 'manna');
  assert.equal(cleanInstagram(''), '');
  assert.equal(cleanInstagram('not a handle!'), null);
});

test('a complete form has no problems', () => {
  assert.deepEqual(validateForm(valid()), []);
});

test('what is required is named, with the field it belongs to', () => {
  const v = valid();
  v.contactName = '';
  v.contactEmail = 'nope';
  v.restaurant.name = ' ';
  v.accolades[0].year = '';
  v.chefs[0].name = '';
  v.suppliers[0].name = '';
  v.consent = false;
  const paths = validateForm(v).map((e) => e.path);
  for (const p of ['contactName', 'contactEmail', 'restaurant.name', 'accolades.0.year', 'chefs.0.name', 'suppliers.0.name', 'consent']) {
    assert.ok(paths.includes(p), p);
  }
});

test('an award needs a real year', () => {
  for (const year of ['26', '1949', '2101', 'abcd', '20.5']) {
    const v = valid();
    v.accolades[0].year = year;
    assert.ok(validateForm(v).some((e) => e.path === 'accolades.0.year'), year);
  }
});

test('over-long text and bad links are caught', () => {
  const v = valid();
  v.restaurant.tagline = 'x'.repeat(141);
  v.restaurant.website = 'not a url';
  v.chefs[0].bio = 'x'.repeat(1501);
  const paths = validateForm(v).map((e) => e.path);
  assert.ok(paths.includes('restaurant.tagline'));
  assert.ok(paths.includes('restaurant.website'));
  assert.ok(paths.includes('chefs.0.bio'));
});

test('the payload has the import file shape, with empty fields left out', () => {
  const p = buildPayload(valid());
  assert.equal(p.name, 'Manna');
  assert.equal(p.website, 'https://example.com');
  assert.equal(p.instagram, '@manna');
  assert.equal('tagline' in p, false);
  assert.equal(p.dock_and_dine, false);
  assert.deepEqual(p.accolades, [{ kind: 'michelin_recommended', label: 'Michelin Guide Recommended', year: 2026 }]);
  assert.deepEqual(p.chefs[0].qa, [{ question: QA_QUESTIONS[0], answer: 'Sea bass' }]);
  assert.deepEqual(p.suppliers[0], { kind: 'farm', name: 'Red Beard Farms', products: 'Produce' });
  assert.equal('slug' in p, false);
});

test('dock and dine is true, or a note', () => {
  const v = valid();
  v.restaurant.dockAndDine = true;
  assert.equal(buildPayload(v).dock_and_dine, true);
  v.restaurant.dockNote = 'Six slips';
  assert.deepEqual(buildPayload(v).dock_and_dine, { note: 'Six slips' });
});

test('uploaded photos become private references, listed once', () => {
  const v = valid();
  v.restaurant.logo = 'inv/aaa.png';
  v.chefs[0].headshot = 'inv/bbb.jpg';
  v.restaurant.cover = 'inv/aaa.png';
  const p = buildPayload(v);
  assert.equal(p.logo, 'private:inv/aaa.png');
  assert.equal(p.chefs[0].headshot, 'private:inv/bbb.jpg');
  assert.deepEqual(photoPathsIn(p).sort(), ['inv/aaa.png', 'inv/bbb.jpg']);
});

test('photos are scaled down to fit, never up', () => {
  assert.deepEqual(fitWithin(3000, 2000), { width: 1600, height: 1067 });
  assert.deepEqual(fitWithin(768, 1600), { width: 768, height: 1600 });
  assert.deepEqual(fitWithin(800, 600), { width: 800, height: 600 });
  assert.equal(outputTypeFor('image/jpeg'), 'image/jpeg');
  assert.equal(outputTypeFor('image/webp'), 'image/png');
  assert.equal(outputTypeFor('image/gif'), null);
});

test('a call answers ok or the failure the function gave', async () => {
  const ok = await callFunction('dev', { action: 'check' }, async (url) => {
    assert.equal(url, ENDPOINTS.dev);
    return { ok: true, json: async () => ({ label: 'Manna' }) };
  });
  assert.deepEqual(ok, { ok: true, data: { label: 'Manna' } });
  const bad = await callFunction('prod', {}, async () => ({ ok: false, status: 404, json: async () => ({ error: 'invalid_invite' }) }));
  assert.equal(bad.code, 'invalid_invite');
  const down = await callFunction('prod', {}, async () => { throw new Error('offline'); });
  assert.equal(down.code, 'network');
  const odd = await callFunction('prod', {}, async () => ({ ok: false, status: 502, json: async () => { throw new Error('html'); } }));
  assert.equal(odd.code, 'unknown');
});

test('only a dead link sends the chef to the "not active" screen', () => {
  assert.equal(describeFailure({ code: 'invalid_invite' }).invite, true);
  for (const code of ['network', 'rate_limited', 'upload_limit', 'invalid_request', 'unknown']) {
    assert.equal(describeFailure({ code }).invite, false, code);
  }
});

test('the page keeps its promises: no inline script or style, no em dash, current stylesheet stamp', async () => {
  const html = await readFile(path.join(ROOT, 'chef', 'index.html'), 'utf8');
  const css = await readFile(path.join(ROOT, 'style.css'), 'utf8');
  const stamp = createHash('sha256').update(css).digest('hex').slice(0, 8);
  assert.ok(html.includes(`/style.css?v=${stamp}`), 'stylesheet stamp is stale');
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), 'inline script');
  assert.ok(!/\sstyle=/i.test(html), 'inline style attribute');
  assert.ok(!/\son[a-z]+=/i.test(html), 'inline event handler');
  assert.ok(html.includes('noindex'), 'must stay out of search');
  assert.ok(!html.includes("'unsafe-inline'"));
  for (const f of ['chef/index.html', 'chef/chef.js', 'chef/app.js', 'chef/chef.css']) {
    assert.ok(!(await readFile(path.join(ROOT, f), 'utf8')).includes(EM_DASH), `${f} has an em dash`);
  }
});

test('the app code writes server text only as text', async () => {
  const app = await readFile(path.join(ROOT, 'chef', 'app.js'), 'utf8');
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(app));
});

// ----- The recipe card -----

const recipe = (over = {}) => ({
  title: 'Pan-seared flounder',
  seafood: 'Southern flounder',
  description: 'Brown butter and lemon.',
  prepMinutes: '10',
  cookMinutes: '8',
  servings: '2',
  ingredients: [{ amount: '1 lb', item: 'Flounder fillets' }, { amount: '', item: '' }, { amount: '2 tbsp', item: 'Butter' }],
  steps: ['Dry the fillets.', '', 'Sear, then baste with butter.'],
  ...over,
});

test('two questions are asked, and the flounder one is gone', () => {
  assert.equal(QA_QUESTIONS.length, 2);
  assert.ok(!QA_QUESTIONS.some((q) => /flounder/i.test(q)));
});

test('an empty recipe card sends nothing and asks for nothing', () => {
  const blank = recipe({ title: '', seafood: '', description: '', prepMinutes: '', cookMinutes: '', servings: '', ingredients: [{ amount: '', item: '' }], steps: [''] });
  assert.equal(hasRecipe(blank), false);
  assert.deepEqual(validateForm({ ...valid(), recipe: blank }), []);
  assert.equal('recipe' in buildPayload({ ...valid(), recipe: blank }), false);
  assert.equal('recipe' in buildPayload(valid()), false);
});

test('a filled recipe becomes the payload, blank rows dropped', () => {
  const v = { ...valid(), recipe: recipe() };
  assert.deepEqual(validateForm(v), []);
  assert.deepEqual(buildPayload(v).recipe, {
    title: 'Pan-seared flounder',
    seafood: 'Southern flounder',
    description: 'Brown butter and lemon.',
    ingredients: [{ amount: '1 lb', item: 'Flounder fillets' }, { amount: '2 tbsp', item: 'Butter' }],
    steps: ['Dry the fillets.', 'Sear, then baste with butter.'],
    prep_minutes: 10,
    cook_minutes: 8,
    servings: 2,
  });
});

test('a recipe needs a name, an ingredient and a step once anything is typed', () => {
  const paths = (r) => validateForm({ ...valid(), recipe: r }).map((e) => e.path);
  assert.ok(paths(recipe({ title: '' })).includes('recipe.title'));
  assert.ok(paths(recipe({ ingredients: [{ amount: '', item: '' }] })).includes('recipe.ingredients.0.item'));
  assert.ok(paths(recipe({ steps: ['', ''] })).includes('recipe.steps.0'));
  assert.ok(paths(recipe({ ingredients: [{ amount: '1 lb', item: '' }] })).includes('recipe.ingredients.0.item'));
});

test('recipe numbers must be whole and in range, and may be left blank', () => {
  const paths = (r) => validateForm({ ...valid(), recipe: r }).map((e) => e.path);
  assert.deepEqual(paths(recipe({ prepMinutes: '', cookMinutes: '', servings: '' })), []);
  assert.ok(paths(recipe({ prepMinutes: '1.5' })).includes('recipe.prepMinutes'));
  assert.ok(paths(recipe({ cookMinutes: '1441' })).includes('recipe.cookMinutes'));
  assert.ok(paths(recipe({ servings: '0' })).includes('recipe.servings'));
  assert.ok(paths(recipe({ servings: '101' })).includes('recipe.servings'));
  const built = buildPayload({ ...valid(), recipe: recipe({ prepMinutes: '', cookMinutes: '', servings: '' }) }).recipe;
  assert.equal('prep_minutes' in built || 'cook_minutes' in built || 'servings' in built, false);
});

test('recipe text is held to its limits', () => {
  const paths = (r) => validateForm({ ...valid(), recipe: r }).map((e) => e.path);
  assert.ok(paths(recipe({ title: 'x'.repeat(121) })).includes('recipe.title'));
  assert.ok(paths(recipe({ description: 'x'.repeat(601) })).includes('recipe.description'));
  assert.ok(paths(recipe({ steps: ['x'.repeat(501)] })).includes('recipe.steps.0'));
  assert.ok(paths(recipe({ ingredients: [{ amount: 'x'.repeat(41), item: 'Salt' }] })).includes('recipe.ingredients.0.amount'));
});

test('the page has the recipe card and its row templates, and no flounder question', async () => {
  const html = await readFile(path.join(ROOT, 'chef/index.html'), 'utf8');
  for (const id of ['h-recipe', 'ingredients', 'steps', 'add-ingredient', 'add-step', 'tpl-ingredient', 'tpl-step']) {
    assert.ok(html.includes(`id="${id}"`), id);
  }
  assert.ok(!/never do to a flounder/i.test(html));
  assert.equal((html.match(/name="answer\.\d"/g) ?? []).length, QA_QUESTIONS.length);
});
