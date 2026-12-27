// Sign-in page: DOM and wiring. Everything that can be tested without a
// browser lives in signin.js.
//
// The page verifies nothing, so opening it (a mail scanner, a preview, the
// wrong browser) uses nothing up. The code goes in through textContent, never
// as HTML, and into the app link from the same checked value. The page makes
// no request.

import { readParams, appLinkFor, formatCode, spellCode } from './signin.js';

const $ = (id) => document.getElementById(id);

const STATES = ['state-incomplete', 'signin'];

function show(state) {
  for (const id of STATES) $(id).hidden = id !== state;
}

function render({ code, scheme }) {
  const el = $('signin-code');
  el.textContent = formatCode(code);
  el.setAttribute('aria-label', `Code: ${spellCode(code)}`);
  $('open-app').href = appLinkFor(code, scheme);
  show('signin');
}

let shownCode = '';

async function copyCode() {
  const button = $('copy-code');
  try {
    await navigator.clipboard.writeText(shownCode);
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

function update() {
  const params = readParams(window.location.hash);
  $('env-flag').hidden = params.scheme === 'fishlog';
  shownCode = params.code ?? '';
  // A missing or mangled code: say so, and offer no button that would hand
  // the app something that is not a code.
  if (!params.code) {
    show('state-incomplete');
    return;
  }
  render(params);
}

wireNav();
$('copy-code').addEventListener('click', copyCode);
// A newer email opened in the same tab changes only the fragment.
window.addEventListener('hashchange', update);
update();
