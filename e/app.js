// Event share page: DOM and wiring. Everything that can be tested without a
// browser lives in event.js.
//
// Every piece of event text goes in through textContent, never as HTML:
// the text is written by anglers, and this page must never run it as markup.
// Links are set as attributes only after event.js has vetted them.

import {
  TYPE_LABELS,
  readParams,
  loadEvent,
  appLinkFor,
  pageUrlFor,
  formatWhen,
  formatInterested,
  mapsUrl,
  safeRegistrationUrl,
  buildIcs,
  icsFileName,
} from './event.js';

const $ = (id) => document.getElementById(id);

const STATES = ['state-loading', 'state-not-found', 'state-error', 'event'];

function show(state) {
  for (const id of STATES) $(id).hidden = id !== state;
}

function setText(id, value) {
  const el = $(id);
  el.textContent = value ?? '';
  return el;
}

/** Show a row only when it has a value. */
function setOptional(rowId, textId, value) {
  $(rowId).hidden = !value;
  setText(textId, value);
}

let current = null;

/**
 * The cover photo, only when event.js vetted its URL. The element is in the
 * page from the start with its size and attributes; a photo that fails to
 * load is removed rather than left as a broken image.
 */
function renderPhoto(url) {
  const img = $('event-photo');
  if (!img) return;
  if (!url) {
    img.hidden = true;
    img.removeAttribute('src');
    return;
  }
  img.addEventListener('error', () => img.remove(), { once: true });
  img.src = url;
  img.hidden = false;
}

function render(event, env) {
  current = event;
  const cancelled = event.status === 'cancelled';

  document.title = `${cancelled ? 'Cancelled: ' : ''}${event.title} – Fish Log Co.`;
  setText('event-type', cancelled ? `${TYPE_LABELS[event.eventType]} · Cancelled` : TYPE_LABELS[event.eventType]);
  setText('event-title', event.title);

  $('event').classList.toggle('event-card--cancelled', cancelled);
  renderPhoto(event.imageUrl);
  $('cancelled').hidden = !cancelled;
  $('cancelled-note').hidden = !event.reviewNote;
  setText('cancelled-note', event.reviewNote);

  setText('event-when', formatWhen(event));
  setText('event-place', event.locationName);
  $('event-address').hidden = !event.locationAddress;
  setText('event-address', event.locationAddress);
  $('event-map').href = mapsUrl(event);

  setOptional('event-host-row', 'event-host', event.hostName);

  const interested = formatInterested(event.interestedCount);
  $('event-interested').hidden = !interested;
  setText('event-interested', interested);

  setOptional('event-description-row', 'event-description', event.description);

  // Only a well-formed https link is ever rendered; anything else is left out.
  const registration = cancelled ? null : safeRegistrationUrl(event.registrationUrl);
  $('event-register-row').hidden = !registration;
  if (registration) $('event-register').href = registration;

  $('open-app').href = appLinkFor(event.id, env);
  // A cancelled event gets no calendar button, so no file is ever made for one.
  $('add-calendar').hidden = cancelled;

  show('event');
}

function downloadCalendar(env) {
  if (!current || current.status === 'cancelled') return;
  const ics = buildIcs(current, { pageUrl: pageUrlFor(current.id, env) });
  if (!ics) return;
  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = icsFileName(current.title);
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Long enough for the browser to start the download.
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

async function load(params) {
  show('state-loading');
  const result = await loadEvent(params.id, params.env, (url, init) => fetch(url, init));
  if (result.kind === 'loaded') render(result.event, params.env);
  else if (result.kind === 'not_found') show('state-not-found');
  else show('state-error');
}

function wireNav() {
  // Mobile nav: the same behaviour as the other pages, kept here because this
  // page's Content-Security-Policy allows no inline script.
  const toggle = document.querySelector('.nav__toggle');
  const links = document.querySelector('.nav__links');
  if (!toggle || !links) return;
  const setOpen = (open) => {
    links.classList.toggle('nav__links--open', open);
    toggle.setAttribute('aria-expanded', String(open));
  };
  toggle.addEventListener('click', (e) => {
    e.stopPropagation();
    setOpen(toggle.getAttribute('aria-expanded') !== 'true');
  });
  links.addEventListener('click', (e) => {
    if (e.target.closest('a')) setOpen(false);
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.nav')) setOpen(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') {
      setOpen(false);
      toggle.focus();
    }
  });
}

function start() {
  wireNav();
  const params = readParams(window.location.search);
  $('env-flag').hidden = params.env !== 'dev';
  $('retry').addEventListener('click', () => load(params));
  $('add-calendar').addEventListener('click', () => downloadCalendar(params.env));

  // A missing or malformed id is "not available" with no request made.
  if (!params.id) {
    show('state-not-found');
    return;
  }
  load(params);
}

start();
