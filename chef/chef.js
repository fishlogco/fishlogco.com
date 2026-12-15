// Chef intake page (/chef/): everything that can be tested without a browser.
// The DOM wiring is in app.js.
//
// A chef the owner picked opens a private link, fills in one form and sends it
// to the submit-chef-intake function (fish-log#672). Nothing a chef sends is
// public: the owner reads it first and imports it with the admin tool. The
// payload built here is the shape of that tool's import file, which is why the
// limits below mirror the ones in the admin tool and the database.

export const ENDPOINTS = {
  prod: 'https://ylfsdxgnklubvlhsiapi.supabase.co/functions/v1/submit-chef-intake',
  dev: 'https://qygvvgbateuorpxntdbq.supabase.co/functions/v1/submit-chef-intake',
};

export const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

/** Same bounds as the import file (restaurants-logic.ts) and the tables. */
export const LIMITS = {
  contactName: 120,
  contactEmail: 320,
  name: 120,
  tagline: 140,
  about: 2000,
  town: 80,
  address: 200,
  note: 280,
  accoladeLabel: 120,
  chefTitle: 80,
  chefBio: 1500,
  answer: 600,
  products: 140,
  chefs: 6,
  accolades: 10,
  suppliers: 12,
  recipeTitle: 120,
  recipeSeafood: 80,
  recipeDescription: 600,
  ingredientAmount: 40,
  ingredientItem: 120,
  step: 500,
  ingredients: 20,
  steps: 12,
  maxMinutes: 1440,
  maxServings: 100,
};

/** Asked once, in this order. The owner's import stores the question with the answer. */
export const QA_QUESTIONS = [
  'Favorite local fish to cook?',
  'One tip for home cooks?',
];

export const ACCOLADE_KINDS = [
  ['michelin_recommended', 'Michelin Guide Recommended'],
  ['michelin_bib_gourmand', 'Michelin Bib Gourmand'],
  ['michelin_star', 'Michelin Star'],
  ['james_beard', 'James Beard'],
  ['other', 'Something else'],
];

export const SUPPLIER_KINDS = [
  ['seafood', 'Seafood'],
  ['oysters', 'Oysters'],
  ['farm', 'Farm'],
  ['dairy', 'Dairy'],
  ['bakery', 'Bakery'],
  ['beverage', 'Beverage'],
  ['other', 'Something else'],
];

export const PHOTO_MAX_BYTES = 5 * 1024 * 1024;
/** A photo larger than this is refused before it is decoded. */
export const PHOTO_INPUT_MAX_BYTES = 30 * 1024 * 1024;
export const PHOTO_MAX_SIDE = 1600;

const INSTAGRAM_RE = /^[A-Za-z0-9._]{1,30}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// =============================================================================
// Address
// =============================================================================

/** The invite token and which project to talk to. `env` is 'dev' only for env=dev. */
export function readParams(search) {
  const params = new URLSearchParams(search);
  const raw = params.get('t');
  return {
    token: raw && TOKEN_RE.test(raw) ? raw : null,
    env: params.get('env') === 'dev' ? 'dev' : 'prod',
  };
}

export function endpointFor(env) {
  return env === 'dev' ? ENDPOINTS.dev : ENDPOINTS.prod;
}

// =============================================================================
// Field cleaning
// =============================================================================

const clean = (s) => (typeof s === 'string' ? s.trim() : '');

/** "@name" or an instagram.com link -> "name". Returns '' for blank, null for junk. */
export function cleanInstagram(raw) {
  const text = clean(raw);
  if (!text) return '';
  const fromUrl = text.match(/^https?:\/\/(?:www\.)?instagram\.com\/([^/?#]+)/i);
  const handle = (fromUrl ? fromUrl[1] : text).replace(/^@/, '');
  return INSTAGRAM_RE.test(handle) ? handle : null;
}

/**
 * A link a chef typed, as an https link. "example.com" gets https:// and
 * "http://example.com" is upgraded, because the app only shows https links.
 * Returns '' for blank, null when it is not a web address.
 */
export function cleanUrl(raw) {
  const text = clean(raw);
  if (!text) return '';
  if (/\s/.test(text)) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`;
  const upgraded = withScheme.replace(/^http:\/\//i, 'https://');
  try {
    const url = new URL(upgraded);
    if (url.protocol !== 'https:' || !url.hostname.includes('.')) return null;
    return upgraded;
  } catch {
    return null;
  }
}

// =============================================================================
// Validation
// =============================================================================

/**
 * Check the form's values. Returns a list of { path, message }, empty when it
 * can be sent. `path` names the field so the page can mark and focus it, for
 * example "restaurant.name" or "chefs.1.name".
 */
export function validateForm(v) {
  const errors = [];
  const add = (path, message) => errors.push({ path, message });
  const tooLong = (path, label, value, max) => {
    if (clean(value).length > max) add(path, `${label} is too long (at most ${max} characters).`);
  };

  if (!clean(v.contactName)) add('contactName', 'Tell us your name.');
  tooLong('contactName', 'Your name', v.contactName, LIMITS.contactName);
  if (!clean(v.contactEmail)) add('contactEmail', 'Add an email so we can reach you.');
  else if (!EMAIL_RE.test(clean(v.contactEmail))) add('contactEmail', 'That does not look like an email address.');

  const r = v.restaurant ?? {};
  if (!clean(r.name)) add('restaurant.name', 'Add the restaurant name.');
  tooLong('restaurant.name', 'The name', r.name, LIMITS.name);
  tooLong('restaurant.tagline', 'The tagline', r.tagline, LIMITS.tagline);
  tooLong('restaurant.about', 'The description', r.about, LIMITS.about);
  tooLong('restaurant.town', 'The town', r.town, LIMITS.town);
  tooLong('restaurant.address', 'The address', r.address, LIMITS.address);
  tooLong('restaurant.dockNote', 'The dock note', r.dockNote, LIMITS.note);
  if (cleanUrl(r.website) === null) add('restaurant.website', 'That does not look like a web address.');
  if (cleanUrl(r.reservations) === null) add('restaurant.reservations', 'That does not look like a web address.');
  if (cleanInstagram(r.instagram) === null) add('restaurant.instagram', 'Use a handle like @yourrestaurant.');

  (v.accolades ?? []).forEach((a, i) => {
    const p = `accolades.${i}`;
    if (!clean(a.label)) add(`${p}.label`, 'Name the award.');
    tooLong(`${p}.label`, 'The award', a.label, LIMITS.accoladeLabel);
    const year = Number(clean(String(a.year ?? '')));
    if (!Number.isInteger(year) || year < 1950 || year > 2100) add(`${p}.year`, 'Add the year you received it.');
    if (cleanUrl(a.source) === null) add(`${p}.source`, 'That does not look like a web address.');
  });

  (v.chefs ?? []).forEach((c, i) => {
    const p = `chefs.${i}`;
    if (!clean(c.name)) add(`${p}.name`, 'Add the chef\'s name.');
    tooLong(`${p}.name`, 'The name', c.name, LIMITS.name);
    tooLong(`${p}.title`, 'The title', c.title, LIMITS.chefTitle);
    tooLong(`${p}.bio`, 'The bio', c.bio, LIMITS.chefBio);
    if (cleanInstagram(c.instagram) === null) add(`${p}.instagram`, 'Use a handle like @chefname.');
    (c.answers ?? []).forEach((answer, j) => tooLong(`${p}.answers.${j}`, 'That answer', answer, LIMITS.answer));
  });

  (v.suppliers ?? []).forEach((s, i) => {
    const p = `suppliers.${i}`;
    if (!clean(s.name)) add(`${p}.name`, 'Add the supplier\'s name.');
    tooLong(`${p}.name`, 'The name', s.name, LIMITS.name);
    tooLong(`${p}.products`, 'That', s.products, LIMITS.products);
    tooLong(`${p}.town`, 'The town', s.town, LIMITS.town);
    tooLong(`${p}.buyDirect`, 'That', s.buyDirect, LIMITS.note);
  });

  validateRecipe(v.recipe, add, tooLong);

  if (!v.consent) add('consent', 'Please tick the box so we know we may use this.');
  return errors;
}

/** The recipe rows a chef actually filled in: a row with no text is ignored. */
export function recipeRows(recipe) {
  const r = recipe ?? {};
  return {
    ingredients: (r.ingredients ?? []).map((row, index) => ({ row, index })).filter(({ row }) => clean(row.item) || clean(row.amount)),
    steps: (r.steps ?? []).map((text, index) => ({ text, index })).filter(({ text }) => clean(text)),
  };
}

const text = (value) => clean(String(value ?? ''));

/** True when the chef typed anything into the recipe card. */
export function hasRecipe(recipe) {
  const r = recipe ?? {};
  const rows = recipeRows(r);
  return Boolean(
    clean(r.title) || clean(r.seafood) || clean(r.description) || text(r.prepMinutes) || text(r.cookMinutes) ||
      text(r.servings) || rows.ingredients.length > 0 || rows.steps.length > 0,
  );
}

/** A whole number between min and max typed as text, or null. Blank is not an error here. */
function wholeNumber(raw, min, max) {
  const text = clean(String(raw ?? ''));
  if (!text) return '';
  if (!/^\d{1,5}$/.test(text)) return null;
  const n = Number(text);
  return n >= min && n <= max ? n : null;
}

function validateRecipe(recipe, add, tooLong) {
  if (!hasRecipe(recipe)) return;
  const r = recipe ?? {};
  if (!clean(r.title)) add('recipe.title', 'Name the recipe, or clear the recipe section.');
  tooLong('recipe.title', 'The name', r.title, LIMITS.recipeTitle);
  tooLong('recipe.seafood', 'That', r.seafood, LIMITS.recipeSeafood);
  tooLong('recipe.description', 'The description', r.description, LIMITS.recipeDescription);
  if (wholeNumber(r.prepMinutes, 0, LIMITS.maxMinutes) === null) add('recipe.prepMinutes', 'Use whole minutes, for example 15.');
  if (wholeNumber(r.cookMinutes, 0, LIMITS.maxMinutes) === null) add('recipe.cookMinutes', 'Use whole minutes, for example 20.');
  if (wholeNumber(r.servings, 1, LIMITS.maxServings) === null) add('recipe.servings', 'Use a whole number, for example 4.');

  const rows = recipeRows(r);
  if (rows.ingredients.length === 0) add('recipe.ingredients.0.item', 'Add at least one ingredient.');
  for (const { row, index } of rows.ingredients) {
    const p = `recipe.ingredients.${index}`;
    if (!clean(row.item)) add(`${p}.item`, 'Name the ingredient.');
    tooLong(`${p}.item`, 'The ingredient', row.item, LIMITS.ingredientItem);
    tooLong(`${p}.amount`, 'The amount', row.amount, LIMITS.ingredientAmount);
  }
  if (rows.steps.length === 0) add('recipe.steps.0', 'Add at least one step.');
  for (const { text, index } of rows.steps) tooLong(`recipe.steps.${index}`, 'That step', text, LIMITS.step);
}

// =============================================================================
// Payload
// =============================================================================

const set = (obj, key, value) => {
  if (value !== '' && value !== null && value !== undefined) obj[key] = value;
};

/** `private:<path>` for an uploaded photo, or nothing. */
const photoRef = (path) => (path ? `private:${path}` : '');

/**
 * The submission's payload: the admin import file's shape, empty fields left
 * out. Photos are the object paths the upload step returned. The values must
 * already pass validateForm.
 */
export function buildPayload(v) {
  const r = v.restaurant;
  const payload = {};
  set(payload, 'name', clean(r.name));
  set(payload, 'tagline', clean(r.tagline));
  set(payload, 'about', clean(r.about));
  set(payload, 'town', clean(r.town));
  set(payload, 'address', clean(r.address));
  set(payload, 'website', cleanUrl(r.website));
  set(payload, 'reservations', cleanUrl(r.reservations));
  const ig = cleanInstagram(r.instagram);
  set(payload, 'instagram', ig ? `@${ig}` : '');
  set(payload, 'logo', photoRef(r.logo));
  set(payload, 'cover_photo', photoRef(r.cover));
  payload.dock_and_dine = r.dockAndDine ? (clean(r.dockNote) ? { note: clean(r.dockNote) } : true) : false;

  payload.accolades = (v.accolades ?? []).map((a) => {
    const out = { kind: a.kind || 'other', label: clean(a.label), year: Number(clean(String(a.year))) };
    set(out, 'source', cleanUrl(a.source));
    return out;
  });

  payload.chefs = (v.chefs ?? []).map((c) => {
    const out = {};
    set(out, 'name', clean(c.name));
    set(out, 'title', clean(c.title));
    set(out, 'bio', clean(c.bio));
    set(out, 'headshot', photoRef(c.headshot));
    const handle = cleanInstagram(c.instagram);
    set(out, 'instagram', handle ? `@${handle}` : '');
    const qa = (c.answers ?? [])
      .map((answer, i) => ({ question: QA_QUESTIONS[i], answer: clean(answer) }))
      .filter((pair) => pair.question && pair.answer);
    if (qa.length > 0) out.qa = qa;
    return out;
  });

  payload.suppliers = (v.suppliers ?? []).map((s) => {
    const out = { kind: s.kind || 'other' };
    set(out, 'name', clean(s.name));
    set(out, 'products', clean(s.products));
    set(out, 'town', clean(s.town));
    set(out, 'buy_direct', clean(s.buyDirect));
    return out;
  });

  if (hasRecipe(v.recipe)) {
    const r = v.recipe;
    const rows = recipeRows(r);
    const recipe = {};
    set(recipe, 'title', clean(r.title));
    set(recipe, 'seafood', clean(r.seafood));
    set(recipe, 'description', clean(r.description));
    recipe.ingredients = rows.ingredients.map(({ row }) => {
      const out = {};
      set(out, 'amount', clean(row.amount));
      set(out, 'item', clean(row.item));
      return out;
    });
    recipe.steps = rows.steps.map(({ text }) => clean(text));
    const prep = wholeNumber(r.prepMinutes, 0, LIMITS.maxMinutes);
    const cook = wholeNumber(r.cookMinutes, 0, LIMITS.maxMinutes);
    const servings = wholeNumber(r.servings, 1, LIMITS.maxServings);
    if (prep !== '' && prep !== null) recipe.prep_minutes = prep;
    if (cook !== '' && cook !== null) recipe.cook_minutes = cook;
    if (servings !== '' && servings !== null) recipe.servings = servings;
    payload.recipe = recipe;
  }

  return payload;
}

/** Every uploaded photo path the payload names, once each. */
export function photoPathsIn(payload) {
  const refs = [payload.logo, payload.cover_photo, ...(payload.chefs ?? []).map((c) => c.headshot)];
  return [...new Set(refs.filter(Boolean).map((r) => r.replace(/^private:/, '')))];
}

// =============================================================================
// Photos
// =============================================================================

/** Scale (w, h) down to fit within `max` on the long side; never up. */
export function fitWithin(w, h, max = PHOTO_MAX_SIDE) {
  const longSide = Math.max(w, h);
  if (longSide <= max) return { width: w, height: h };
  const scale = max / longSide;
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

/** What a chosen file will be re-encoded as, or null when it is not a usable image. */
export function outputTypeFor(fileType) {
  if (fileType === 'image/jpeg') return 'image/jpeg';
  if (fileType === 'image/png' || fileType === 'image/webp') return 'image/png';
  return null;
}

// =============================================================================
// The function
// =============================================================================

/**
 * One call to the submit-chef-intake function. Resolves { ok: true, data } or
 * { ok: false, code, field, status }; a network failure is code "network".
 */
export async function callFunction(env, body, fetchImpl) {
  let res;
  try {
    res = await fetchImpl(endpointFor(env), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    return { ok: false, code: 'network', field: null, status: 0 };
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    // A body that is not JSON is handled below as an unknown failure.
  }
  if (res.ok && data) return { ok: true, data };
  return {
    ok: false,
    code: data && typeof data.error === 'string' ? data.error : 'unknown',
    field: data && typeof data.field === 'string' ? data.field : null,
    status: res.status,
  };
}

/** What to tell the chef about a failed call. `invite` means the link itself is no good. */
export function describeFailure(failure) {
  switch (failure.code) {
    case 'invalid_invite':
      return { invite: true, text: 'This link is no longer active.' };
    case 'rate_limited':
      return { invite: false, text: 'This link has been used a lot today. Please try again tomorrow, or email us.' };
    case 'upload_limit':
      return { invite: false, text: 'Too many photos have been uploaded with this link. Please email us your photos instead.' };
    case 'payload_too_large':
      return { invite: false, text: 'That was too much to send at once. Please shorten the longest answers and try again.' };
    case 'network':
      return { invite: false, text: 'We could not reach Fish Log. Check your connection and try again. Nothing you typed is lost.' };
    case 'invalid_request':
      return { invite: false, text: 'Something in the form was not accepted. Please check your answers and try again.' };
    default:
      return { invite: false, text: 'Something went wrong on our end. Please try again in a minute.' };
  }
}
