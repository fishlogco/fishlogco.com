// Chef intake page: DOM and wiring. Everything that can be tested without a
// browser lives in chef.js.
//
// Every piece of text from the server goes in through textContent, never as
// HTML. Photos are re-drawn on a canvas before upload, which drops the location
// and camera details a phone writes into a picture and keeps the upload small.

import {
  PHOTO_INPUT_MAX_BYTES,
  PHOTO_MAX_BYTES,
  LIMITS,
  QA_QUESTIONS,
  buildPayload,
  callFunction,
  describeFailure,
  fitWithin,
  outputTypeFor,
  photoPathsIn,
  readParams,
  validateForm,
} from './chef.js';

const $ = (id) => document.getElementById(id);
const params = readParams(location.search);
const STATES = ['state-loading', 'state-invalid', 'state-error', 'state-done'];

function showState(id) {
  for (const s of STATES) $(s).hidden = s !== id;
  $('form').hidden = id !== 'form';
}

function showForm() {
  for (const s of STATES) $(s).hidden = true;
  $('form').hidden = false;
}

const call = (body) => callFunction(params.env, { ...body, token: params.token }, (url, init) => fetch(url, init));

// =============================================================================
// Photos
// =============================================================================

/** Per photo element: the processed blob, its preview URL and, once sent, its path. */
const photoState = new WeakMap();

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('unreadable'));
    };
    img.src = url;
  });
}

async function decode(file) {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    return await loadImage(file);
  }
}

const toBlob = (canvas, type, quality) =>
  new Promise((resolve) => canvas.toBlob((b) => resolve(b), type, quality));

/** Re-draw a chosen file as a JPEG or PNG within 1600 px and 5 MB; null when it is not an image. */
async function processPhoto(file) {
  const wanted = outputTypeFor(file.type);
  if (!wanted || file.size > PHOTO_INPUT_MAX_BYTES) return null;
  const bitmap = await decode(file);
  let scale = 1;
  let type = wanted;
  for (let attempt = 0; attempt < 4; attempt++) {
    const { width, height } = fitWithin(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (type === 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
    }
    ctx.drawImage(bitmap, 0, 0, width, height);
    const blob = await toBlob(canvas, type, 0.88);
    if (blob && blob.size <= PHOTO_MAX_BYTES) return blob;
    // Too big as a PNG, or still too big: flatten to a JPEG and shrink a little.
    type = 'image/jpeg';
    scale *= 0.75;
  }
  return null;
}

function setPhotoError(photo, message) {
  const el = photo.querySelector('.field__error');
  el.textContent = message ?? '';
  el.hidden = !message;
}

function clearPhoto(photo) {
  const state = photoState.get(photo);
  if (state?.previewUrl) URL.revokeObjectURL(state.previewUrl);
  photoState.delete(photo);
  const img = photo.querySelector('.photo__preview');
  img.hidden = true;
  img.removeAttribute('src');
  photo.querySelector('.photo__remove').hidden = true;
  photo.querySelector('.photo__input').value = '';
  photo.querySelector('.photo__pick-text').textContent = 'Choose a photo';
  setPhotoError(photo, null);
}

function wirePhoto(photo) {
  const input = photo.querySelector('.photo__input');
  input.addEventListener('change', async () => {
    const file = input.files && input.files[0];
    if (!file) return;
    setPhotoError(photo, null);
    let blob = null;
    try {
      blob = await processPhoto(file);
    } catch {
      blob = null;
    }
    if (!blob) {
      clearPhoto(photo);
      setPhotoError(photo, 'We could not use that photo. Please choose a JPEG, PNG or WebP picture.');
      return;
    }
    const old = photoState.get(photo);
    if (old?.previewUrl) URL.revokeObjectURL(old.previewUrl);
    const previewUrl = URL.createObjectURL(blob);
    photoState.set(photo, { blob, type: blob.type, previewUrl, path: null });
    const img = photo.querySelector('.photo__preview');
    img.src = previewUrl;
    img.hidden = false;
    photo.querySelector('.photo__remove').hidden = false;
    photo.querySelector('.photo__pick-text').textContent = 'Choose a different photo';
    markDirty();
  });
  photo.querySelector('.photo__remove').addEventListener('click', () => {
    clearPhoto(photo);
    markDirty();
  });
}

// =============================================================================
// Repeating groups
// =============================================================================

const GROUPS = {
  accolades: { container: 'accolades', template: 'tpl-accolade', add: 'add-accolade', max: LIMITS.accolades, title: 'Award' },
  chefs: { container: 'chefs', template: 'tpl-chef', add: 'add-chef', max: LIMITS.chefs, title: 'Chef' },
  suppliers: { container: 'suppliers', template: 'tpl-supplier', add: 'add-supplier', max: LIMITS.suppliers, title: 'Supplier' },
  ingredients: { container: 'ingredients', template: 'tpl-ingredient', add: 'add-ingredient', max: LIMITS.ingredients, title: 'Ingredient' },
  steps: { container: 'steps', template: 'tpl-step', add: 'add-step', max: LIMITS.steps, title: 'Step' },
};

function items(group) {
  return [...$(GROUPS[group].container).querySelectorAll(':scope > [data-item]')];
}

function renumber(group) {
  const g = GROUPS[group];
  items(group).forEach((item, i) => {
    const title = item.querySelector('.repeat__title');
    if (title) title.textContent = `${g.title} ${i + 1}`;
  });
  $(g.add).hidden = items(group).length >= g.max;
}

function addItem(group) {
  const g = GROUPS[group];
  if (items(group).length >= g.max) return null;
  const node = $(g.template).content.firstElementChild.cloneNode(true);
  node.querySelector('.repeat__remove').addEventListener('click', () => {
    node.querySelectorAll('.photo').forEach(clearPhoto);
    node.remove();
    renumber(group);
    markDirty();
  });
  node.querySelectorAll('.photo').forEach(wirePhoto);
  $(g.container).append(node);
  renumber(group);
  return node;
}

// =============================================================================
// Reading the form, showing problems
// =============================================================================

const val = (root, name) => {
  const el = root.querySelector(`[name="${name}"]`);
  return el ? el.value : '';
};

function photoPath(photo) {
  return photoState.get(photo)?.path ?? null;
}

function readValues() {
  const form = $('form');
  const rootPhoto = (key) => form.querySelector(`[data-photo="${key}"]`);
  return {
    contactName: val(form, 'contactName'),
    contactEmail: val(form, 'contactEmail'),
    consent: form.querySelector('[name="consent"]').checked,
    restaurant: {
      name: val(form, 'restaurant.name'),
      tagline: val(form, 'restaurant.tagline'),
      about: val(form, 'restaurant.about'),
      town: val(form, 'restaurant.town'),
      address: val(form, 'restaurant.address'),
      website: val(form, 'restaurant.website'),
      reservations: val(form, 'restaurant.reservations'),
      instagram: val(form, 'restaurant.instagram'),
      dockAndDine: form.querySelector('[name="restaurant.dockAndDine"]').checked,
      dockNote: val(form, 'restaurant.dockNote'),
      logo: photoPath(rootPhoto('logo')),
      cover: photoPath(rootPhoto('cover')),
    },
    accolades: items('accolades').map((el) => ({
      kind: val(el, 'kind'),
      label: val(el, 'label'),
      year: val(el, 'year'),
      source: val(el, 'source'),
    })),
    chefs: items('chefs').map((el) => ({
      name: val(el, 'name'),
      title: val(el, 'title'),
      bio: val(el, 'bio'),
      instagram: val(el, 'instagram'),
      headshot: photoPath(el.querySelector('[data-photo="headshot"]')),
      answers: QA_QUESTIONS.map((_, i) => val(el, `answer.${i}`)),
    })),
    suppliers: items('suppliers').map((el) => ({
      kind: val(el, 'kind'),
      name: val(el, 'name'),
      products: val(el, 'products'),
      town: val(el, 'town'),
      buyDirect: val(el, 'buyDirect'),
    })),
    recipe: {
      title: val(form, 'recipe.title'),
      seafood: val(form, 'recipe.seafood'),
      description: val(form, 'recipe.description'),
      prepMinutes: val(form, 'recipe.prepMinutes'),
      cookMinutes: val(form, 'recipe.cookMinutes'),
      servings: val(form, 'recipe.servings'),
      ingredients: items('ingredients').map((el) => ({ amount: val(el, 'amount'), item: val(el, 'item') })),
      steps: items('steps').map((el) => val(el, 'text')),
    },
  };
}

/** The input a validation path points at, and its wrapper, or null. */
function locate(path) {
  const form = $('form');
  const parts = path.split('.');
  let input = null;
  if (parts[0] === 'recipe' && (parts[1] === 'ingredients' || parts[1] === 'steps')) {
    const item = items(parts[1])[Number(parts[2])];
    input = item ? item.querySelector(`[name="${parts[3] ?? 'text'}"]`) : null;
  } else if (parts[0] === 'accolades' || parts[0] === 'chefs' || parts[0] === 'suppliers') {
    const item = items(parts[0])[Number(parts[1])];
    const name = parts[2] === 'answers' ? `answer.${parts[3]}` : parts[2];
    input = item ? item.querySelector(`[name="${name}"]`) : null;
  } else {
    input = form.querySelector(`[name="${path}"]`);
  }
  return input ? { input, wrap: input.closest('.field, .check') } : null;
}

function clearErrors() {
  for (const wrap of $('form').querySelectorAll('.field--error')) wrap.classList.remove('field--error');
  for (const el of $('form').querySelectorAll('.field__error')) {
    if (!el.closest('.photo')) {
      el.hidden = true;
      el.textContent = '';
    }
  }
  $('form-errors').hidden = true;
  $('form-error-list').replaceChildren();
}

function showErrors(errors) {
  clearErrors();
  const list = $('form-error-list');
  let first = null;
  for (const e of errors) {
    const where = locate(e.path);
    if (where?.wrap) {
      where.wrap.classList.add('field--error');
      const slot = where.wrap.querySelector('.field__error') ?? $('consent-error');
      slot.textContent = e.message;
      slot.hidden = false;
      first = first ?? where.input;
    }
    const li = document.createElement('li');
    li.textContent = e.message;
    list.append(li);
  }
  $('form-errors').hidden = false;
  if (first) first.focus({ preventScroll: false });
}

function setStatus(message, isError = false) {
  const el = $('send-status');
  el.textContent = message ?? '';
  el.hidden = !message;
  el.classList.toggle('chef-status--error', isError);
}

// =============================================================================
// Sending
// =============================================================================

let dirty = false;
let sent = false;
function markDirty() {
  dirty = true;
}
window.addEventListener('beforeunload', (e) => {
  if (dirty && !sent) {
    e.preventDefault();
    e.returnValue = '';
  }
});

/** Every photo slot on the page that holds a photo not yet uploaded. */
function pendingPhotos() {
  return [...$('form').querySelectorAll('.photo')].filter((p) => {
    const s = photoState.get(p);
    return s && !s.path;
  });
}

async function uploadPending() {
  const pending = pendingPhotos();
  if (pending.length === 0) return { ok: true };
  const files = pending.map((p) => ({ content_type: photoState.get(p).type, bytes: photoState.get(p).blob.size }));
  const res = await call({ action: 'upload_urls', files });
  if (!res.ok) return { ok: false, failure: res };
  for (const [i, photo] of pending.entries()) {
    const target = res.data.uploads[i];
    const body = new FormData();
    body.append('cacheControl', '3600');
    body.append('', photoState.get(photo).blob);
    let put;
    try {
      put = await fetch(target.signed_url, { method: 'PUT', body });
    } catch {
      return { ok: false, failure: { code: 'network' } };
    }
    if (!put.ok) return { ok: false, failure: { code: 'upload_failed' } };
    photoState.get(photo).path = target.path;
  }
  return { ok: true };
}

async function onSubmit(event) {
  event.preventDefault();
  if ($('send').disabled) return;
  const errors = validateForm(readValues());
  if (errors.length > 0) {
    showErrors(errors);
    setStatus(null);
    return;
  }
  clearErrors();
  $('send').disabled = true;
  try {
    setStatus(pendingPhotos().length > 0 ? 'Uploading your photos…' : 'Sending…');
    const uploaded = await uploadPending();
    if (!uploaded.ok) {
      const text = uploaded.failure.code === 'upload_failed'
        ? 'A photo did not upload. Please try again, or remove it and send without it.'
        : describeFailure(uploaded.failure).text;
      setStatus(text, true);
      return;
    }
    const values = readValues();
    const payload = buildPayload(values);
    setStatus('Sending…');
    const res = await call({
      action: 'submit',
      contact_name: values.contactName.trim(),
      contact_email: values.contactEmail.trim(),
      consent: true,
      payload,
      photo_paths: photoPathsIn(payload),
    });
    if (!res.ok) {
      const d = describeFailure(res);
      if (d.invite) {
        showState('state-invalid');
        return;
      }
      setStatus(d.text, true);
      return;
    }
    sent = true;
    $('done-email').textContent = values.contactEmail.trim();
    showState('state-done');
    window.scrollTo({ top: 0 });
  } finally {
    $('send').disabled = false;
  }
}

// =============================================================================
// Start
// =============================================================================

function setUpForm() {
  const form = $('form');
  form.querySelectorAll('.photo').forEach(wirePhoto);
  for (const group of Object.keys(GROUPS)) {
    $(GROUPS[group].add).addEventListener('click', () => {
      const node = addItem(group);
      if (node) {
        markDirty();
        node.querySelector('input, textarea')?.focus();
      }
    });
  }
  addItem('chefs');
  for (let i = 0; i < 3; i++) {
    addItem('ingredients');
    addItem('steps');
  }
  form.querySelector('[name="restaurant.dockAndDine"]').addEventListener('change', (e) => {
    $('dock-note').hidden = !e.target.checked;
  });
  form.addEventListener('input', markDirty);
  form.addEventListener('submit', onSubmit);
}

async function start() {
  if (params.env === 'dev') $('env-flag').hidden = false;
  if (!params.token) {
    showState('state-invalid');
    return;
  }
  showState('state-loading');
  const res = await call({ action: 'check' });
  if (!res.ok) {
    showState(describeFailure(res).invite ? 'state-invalid' : 'state-error');
    return;
  }
  $('greeting').textContent = `Welcome, ${res.data.label}`;
  showForm();
}

$('retry').addEventListener('click', start);
setUpForm();
start();
