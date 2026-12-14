// Club join page: DOM and wiring. Everything that can be tested without a
// browser lives in club.js.
//
// The only text this page takes from outside is the code in its address, and
// only after club.js has checked it is one. It goes in through textContent,
// never as HTML, and the app link is set as an attribute from the same
// checked code. The page makes no request.

import { readParams, appLinkFor, formatCode, spellCode } from './club.js';

const $ = (id) => document.getElementById(id);

const STATES = ['state-incomplete', 'invite'];

function show(state) {
  for (const id of STATES) $(id).hidden = id !== state;
}

function render(code, env) {
  const shown = formatCode(code);
  for (const id of ['invite-code', 'invite-code-again']) {
    const el = $(id);
    el.textContent = shown;
    el.setAttribute('aria-label', `Code: ${spellCode(code)}`);
  }
  $('open-app').href = appLinkFor(code, env);
  show('invite');
}

async function copyCode(code) {
  const button = $('copy-code');
  try {
    await navigator.clipboard.writeText(formatCode(code));
    button.textContent = 'Copied';
  } catch {
    // No clipboard here (an in-app browser, or permission refused): the code
    // is on the page to read and type.
    button.textContent = 'Could not copy';
  }
  setTimeout(() => {
    button.textContent = 'Copy the code';
  }, 2500);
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
  const params = readParams(window.location.search, window.location.hash);
  $('env-flag').hidden = params.env !== 'dev';

  // A missing or mangled code: say so, and offer no button that would hand
  // the app something that is not a code.
  if (!params.code) {
    show('state-incomplete');
    return;
  }
  render(params.code, params.env);
  $('copy-code').addEventListener('click', () => copyCode(params.code));
}

start();
