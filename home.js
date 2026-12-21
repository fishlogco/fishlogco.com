// Fish Log Co. home page interactions. No dependencies.
// Everything here is an enhancement: with this file missing the page still
// reads top to bottom, the first scene stays on the stage and every link works.
(function () {
  'use strict';

  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var finePointer = window.matchMedia('(pointer: fine)').matches;

  // ----- Scroll progress bar under the nav edge -----
  var bar = document.createElement('div');
  bar.className = 'hp-progress';
  bar.setAttribute('aria-hidden', 'true');
  document.body.appendChild(bar);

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
    var doc = document.documentElement;
    var max = doc.scrollHeight - window.innerHeight;
    bar.style.setProperty('--scroll', max > 0 ? (window.scrollY / max).toFixed(4) : '0');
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

  function activate(index) {
    steps.forEach(function (el, i) { el.classList.toggle('is-active', i === index); });
    scenes.forEach(function (el, i) { el.classList.toggle('is-active', i === index); });
    tabs.forEach(function (el, i) { el.classList.toggle('is-active', i === index); });
    if (stage && steps[index]) {
      TONES.forEach(function (t) {
        stage.classList.toggle(t, steps[index].classList.contains(t));
      });
    }
  }

  if (steps.length && 'IntersectionObserver' in window) {
    activate(0);
    var stepObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) activate(steps.indexOf(entry.target));
      });
    }, { rootMargin: '-48% 0px -48% 0px', threshold: 0 });
    steps.forEach(function (el) { stepObserver.observe(el); });
  } else {
    // No observer: show every step at full strength.
    steps.forEach(function (el) { el.classList.add('is-active'); });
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

  // ----- Count up the species number once -----
  var counter = document.querySelector('[data-count]');
  if (counter && !reduced && 'IntersectionObserver' in window) {
    var total = Number(counter.getAttribute('data-count'));
    var countObserver = new IntersectionObserver(function (entries) {
      if (!entries[0].isIntersecting) return;
      countObserver.disconnect();
      var began = null;
      function tick(now) {
        if (began === null) began = now;
        var t = Math.min((now - began) / 1100, 1);
        var eased = 1 - Math.pow(1 - t, 3);
        counter.textContent = String(Math.round(total * eased));
        if (t < 1) requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    }, { threshold: 0.8 });
    countObserver.observe(counter);
  }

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

  // ----- Tiles: a soft light follows the pointer -----
  document.querySelectorAll('.hp-tile').forEach(function (tile) {
    tile.addEventListener('mousemove', function (e) {
      var r = tile.getBoundingClientRect();
      tile.style.setProperty('--mx', (e.clientX - r.left) + 'px');
      tile.style.setProperty('--my', (e.clientY - r.top) + 'px');
    });
  });
})();
