// Fish Log Co. home page interactions. No dependencies.
// Everything here is an enhancement: with this file missing the page still
// reads top to bottom, the first scene stays on the stage and every link works.
(function () {
  'use strict';

  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var finePointer = window.matchMedia('(pointer: fine)').matches;

  // ----- Sticky download bar (phones): one button, for this phone's store -----
  var sticky = document.querySelector('.hp-sticky');
  var hero = document.querySelector('.hp-hero');
  var finalCta = document.querySelector('.hp-cta');
  if (sticky) {
    var ua = navigator.userAgent || '';
    var isAndroid = /Android/i.test(ua);
    var isApple = /iPhone|iPad|iPod/i.test(ua);
    sticky.querySelectorAll('[data-store]').forEach(function (a) {
      var store = a.getAttribute('data-store');
      // Unknown device: keep the App Store button only, so the bar stays short.
      a.hidden = isAndroid ? store !== 'android' : store !== 'ios';
    });
    if (isAndroid || isApple || window.matchMedia('(max-width: 600px)').matches) {
      sticky.hidden = false;
    }
  }

  var ticking = false;
  function onScroll() {
    ticking = false;
    if (sticky && hero && finalCta) {
      var pastHero = hero.getBoundingClientRect().bottom < 0;
      var atEnd = finalCta.getBoundingClientRect().top < window.innerHeight * 0.6;
      sticky.classList.toggle('is-shown', pastHero && !atEnd);
    }
  }
  window.addEventListener('scroll', function () {
    if (!ticking) {
      ticking = true;
      requestAnimationFrame(onScroll);
    }
  }, { passive: true });
  onScroll();

  // ----- Feature story: the step in the middle of the screen picks the scene -----
  var steps = Array.prototype.slice.call(document.querySelectorAll('.hp-step'));
  var scenes = Array.prototype.slice.call(document.querySelectorAll('.hp-scene'));
  var tabs = Array.prototype.slice.call(document.querySelectorAll('.hp-tab'));
  var stage = document.querySelector('.hp-stage');
  var TONES = ['tone-aqua', 'tone-orange', 'tone-green', 'tone-gold'];

  var story = document.querySelector('.hp-story');
  var skies = document.querySelector('.hp-skies');
  var skyList = Array.prototype.slice.call(document.querySelectorAll('.hp-sky'));

  function activate(index) {
    if (story && skies) {
      skies.setAttribute('data-sky', String(index));
      skyList.forEach(function (el, i) { el.classList.toggle('is-active', i === index); });
      // Noon and late afternoon are light: the type turns dark over them.
      story.classList.toggle('is-day', index === 1 || index === 2);
      story.classList.toggle('is-warm', index === 2);
    }
    steps.forEach(function (el, i) { el.classList.toggle('is-active', i === index); });
    scenes.forEach(function (el, i) { el.classList.toggle('is-active', i === index); });
    tabs.forEach(function (el, i) { el.classList.toggle('is-active', i === index); });
    if (stage && steps[index]) {
      TONES.forEach(function (t) {
        stage.classList.toggle(t, steps[index].classList.contains(t));
      });
    }
  }

  // Read on every scroll frame rather than observed: a jump straight past the
  // story (the FAQ link, the End key) crosses no step, and would leave it at dawn.
  var current = -1;
  var storyTicking = false;
  function followScroll() {
    storyTicking = false;
    var middle = window.innerHeight * 0.55;
    var index = 0;
    steps.forEach(function (step, i) {
      if (step.getBoundingClientRect().top < middle) index = i;
    });
    if (index !== current) {
      current = index;
      activate(index);
    }
  }

  if (steps.length) {
    story.classList.add('is-live');
    followScroll();
    ['scroll', 'resize'].forEach(function (name) {
      window.addEventListener(name, function () {
        if (storyTicking) return;
        storyTicking = true;
        requestAnimationFrame(followScroll);
      }, { passive: true });
    });
  }

  tabs.forEach(function (tab) {
    tab.addEventListener('click', function () {
      var target = steps[Number(tab.getAttribute('data-go'))];
      if (!target) return;
      var top = target.getBoundingClientRect().top + window.scrollY
        - (window.innerHeight - target.offsetHeight) / 2;
      window.scrollTo({ top: top, behavior: reduced ? 'auto' : 'smooth' });
    });
  });

  // ----- Light and dark: drag to compare -----
  var range = document.querySelector('.hp-compare__range');
  var comparePhone = document.querySelector('.hp-compare__phone');
  function setCompare(value) {
    comparePhone.style.setProperty('--pos', value + '%');
    comparePhone.style.setProperty('--p', String(value / 100));
  }
  if (range && comparePhone) {
    setCompare(Number(range.value));
    range.addEventListener('input', function () {
      nudged = true;
      setCompare(Number(range.value));
    });

    // One gentle sweep the first time it scrolls into view, to show it moves.
    var nudged = false;
    if (!reduced && 'IntersectionObserver' in window) {
      var compareObserver = new IntersectionObserver(function (entries) {
        if (!entries[0].isIntersecting || nudged) return;
        compareObserver.disconnect();
        var start = null;
        function sweep(now) {
          if (nudged) return;
          if (start === null) start = now;
          var t = Math.min((now - start) / 1600, 1);
          var value = 50 + Math.sin(t * Math.PI * 2) * 22;
          range.value = String(value);
          setCompare(value);
          if (t < 1) requestAnimationFrame(sweep);
        }
        requestAnimationFrame(sweep);
      }, { threshold: 0.6 });
      compareObserver.observe(comparePhone);
    }
  }

  // ----- The report form: tap in a catch. A demo; nothing is ever sent. -----
  var FISH = [
    ['Red Drum', 'red-drum'],
    ['Flounder', 'southern-flounder'],
    ['Spotted Seatrout', 'spotted-seatrout'],
    ['Striped Bass', 'striped-bass'],
    ['Weakfish', 'weakfish']
  ];

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
  }

  function buildDemo(phone) {
    var counts = FISH.map(function () { return 0; });
    var demo = el('div', 'demo');
    demo.setAttribute('role', 'group');
    demo.setAttribute('aria-label', 'Demo harvest report');
    demo.appendChild(el('div', 'demo__top', 'Report a catch'));
    var body = el('div', 'demo__body');
    demo.appendChild(body);

    function button(cls, text, label, onClick) {
      var b = el('button', cls, text);
      b.type = 'button';
      if (label) b.setAttribute('aria-label', label);
      b.addEventListener('click', onClick);
      return b;
    }

    function form(focusFirst) {
      body.textContent = '';
      body.appendChild(el('p', 'demo__ask', 'What did you keep?'));
      var list = el('ul', 'demo__list');
      var go = button('demo__go', '', '', done);
      var firstAdd = null;

      function refresh() {
        var total = counts.reduce(function (a, b) { return a + b; }, 0);
        go.disabled = total === 0;
        go.textContent = total === 0 ? 'Add a fish to submit' : 'Submit report';
      }

      FISH.forEach(function (fish, i) {
        var row = el('li', 'demo__row');
        var img = el('img');
        img.src = 'images/fish-' + fish[1] + '.webp';
        img.alt = '';
        var n = el('span', 'demo__n', String(counts[i]));
        n.setAttribute('aria-live', 'polite');
        var less = button('demo__btn', '\u2212', 'Remove one ' + fish[0], function () { change(-1); });
        var more = button('demo__btn', '+', 'Add one ' + fish[0], function () { change(1); });
        function change(by) {
          counts[i] = Math.max(0, Math.min(9, counts[i] + by));
          n.textContent = String(counts[i]);
          less.disabled = counts[i] === 0;
          more.disabled = counts[i] === 9;
          refresh();
        }
        less.disabled = counts[i] === 0;
        if (!firstAdd) firstAdd = more;
        row.appendChild(img);
        row.appendChild(el('span', 'demo__name', fish[0]));
        row.appendChild(less);
        row.appendChild(n);
        row.appendChild(more);
        list.appendChild(row);
      });
      body.appendChild(list);
      body.appendChild(go);
      body.appendChild(el('p', 'demo__foot', 'Demo. Nothing is sent.'));
      refresh();
      if (focusFirst) firstAdd.focus({ preventScroll: true });
    }

    function done() {
      var kept = FISH.map(function (fish, i) { return counts[i] ? counts[i] + ' ' + fish[0] : ''; })
        .filter(Boolean).join(', ');
      counts = FISH.map(function () { return 0; });
      body.textContent = '';
      var box = el('div', 'demo__done');
      box.setAttribute('role', 'status');
      box.appendChild(el('strong', '', 'That\u2019s the whole thing.'));
      box.appendChild(el('p', '', kept + '. In the app you add where and when, it goes to NC DMF, and you get a confirmation number.'));
      box.appendChild(el('p', '', 'This was a demo. Nothing was sent.'));
      body.appendChild(box);
      var again = button('demo__go', 'Start again', '', function () { form(true); });
      body.appendChild(again);
      again.focus({ preventScroll: true });
    }

    form(false);
    phone.textContent = '';
    phone.appendChild(demo);
  }

  document.querySelectorAll('[data-demo]').forEach(buildDemo);

  if (reduced || !finePointer) return;

  // ----- Hero phones lean toward the pointer -----
  var visual = document.querySelector('.hp-hero__visual');
  if (hero && visual) {
    hero.addEventListener('mousemove', function (e) {
      var r = hero.getBoundingClientRect();
      visual.style.setProperty('--tx', (((e.clientX - r.left) / r.width) - 0.5).toFixed(3));
      visual.style.setProperty('--ty', (((e.clientY - r.top) / r.height) - 0.5).toFixed(3));
    });
    hero.addEventListener('mouseleave', function () {
      visual.style.setProperty('--tx', '0');
      visual.style.setProperty('--ty', '0');
    });
  }
})();
